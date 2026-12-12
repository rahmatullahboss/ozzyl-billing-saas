import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {mkdtempSync,writeFileSync,symlinkSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {makeSyntheticHmsRightsReview,makeSyntheticHmsReviewerRegistry} from './helpers/hms-rights-fixture.mjs';
import {makeHmsReviewerRegistryPayload,verifyHmsReviewerRegistry,
 hmsUnsignedReviewerIdentity,readSignedHmsReviewerRegistryFile} from '../src/pharmacy/hms-reviewer-trust-registry.mjs';

const owner=()=>makeSyntheticHmsRightsReview('a'.repeat(64),2);
const reviewed=o=>({reviewerId:o.manifest.reviewerId,keySpkiBase64:o.publicKeySpkiBase64,
 status:'ACTIVE',validFrom:o.manifest.approvedOn,validUntil:o.manifest.expiresOn});
const verify=(trust,signer,other={})=>verifyHmsReviewerRegistry(
 Buffer.from(JSON.stringify(trust.manifest)),trust.sha256,trust.rootSpkiBase64,
 signer.manifest.reviewerId,signer.manifest.approvedOn,...(other.date?[other.date]:[]));

test('root signature + exact pinned registry allows active reviewer within validity',()=>{
 const signer=owner();
 const result=verify(signer.trustRegistry,signer);
 assert.equal(result.reviewerId,signer.manifest.reviewerId);
 assert.equal(result.keySpkiBase64,signer.publicKeySpkiBase64);
 assert.equal(result.registryDigest,signer.trustRegistry.sha256);
 assert.equal(result.registryRevision,1);
 assert.deepEqual(hmsUnsignedReviewerIdentity(Buffer.from(JSON.stringify(signer.manifest))),
  {reviewerId:signer.manifest.reviewerId,approvedOn:signer.manifest.approvedOn});
});
test('revoked reviewer signature is rejected immediately even if original review is unexpired',()=>{
 const s=owner();
 const registry=makeSyntheticHmsReviewerRegistry([{...reviewed(s),status:'REVOKED'}]);
 assert.throws(()=>verify(registry,s),/REVOKED_OR_UNKNOWN/);
 const removed=makeSyntheticHmsReviewerRegistry([{
  ...reviewed(s),reviewerId:'OTHER_REVIEWER'
 }]);
 assert.throws(()=>verify(removed,s),/REVOKED_OR_UNKNOWN/);
});
test('root-signed registry rollback must fail independent current SHA pin',()=>{
 const s=owner();
 const first=s.trustRegistry;
 const newRegistry=makeSyntheticHmsReviewerRegistry([{
  ...reviewed(s),status:'REVOKED'
 }],{revision:2});
 assert.throws(()=>verifyHmsReviewerRegistry(Buffer.from(JSON.stringify(first.manifest)),
  newRegistry.sha256,first.rootSpkiBase64,s.manifest.reviewerId,s.manifest.approvedOn),
  /PIN_MISMATCH/);
 assert.throws(()=>verifyHmsReviewerRegistry(Buffer.from(JSON.stringify(newRegistry.manifest)),
  first.sha256,newRegistry.rootSpkiBase64,s.manifest.reviewerId,s.manifest.approvedOn),
  /PIN_MISMATCH/);
});
test('tampered registry or untrusted root key cannot replace revocation truth',()=>{
 const s=owner(),trust=s.trustRegistry;
 const tampered={...trust.manifest,reviewers:[{...reviewed(s),status:'REVOKED'}]};
 assert.throws(()=>verifyHmsReviewerRegistry(Buffer.from(JSON.stringify(tampered)),
  createHash('sha256').update(JSON.stringify(tampered)).digest('hex'),
  trust.rootSpkiBase64,s.manifest.reviewerId,s.manifest.approvedOn),
  /SIGNATURE_INVALID/);
 const alt=makeSyntheticHmsReviewerRegistry([reviewed(s)]);
 assert.throws(()=>verifyHmsReviewerRegistry(Buffer.from(JSON.stringify(trust.manifest)),
  trust.sha256,alt.rootSpkiBase64,s.manifest.reviewerId,s.manifest.approvedOn),
  /SIGNATURE_INVALID/);
});
test('rotation requires fresh reviewer identity/key and trusted newest registry',()=>{
 const old=owner();
 const changed=makeSyntheticHmsRightsReview('b'.repeat(64),2,
  {reviewerId:'SYNTHETIC_REVIEWER_ROTATED'});
 const registry=makeSyntheticHmsReviewerRegistry([
  {...reviewed(old),status:'REVOKED'},
  reviewed(changed)
 ],{revision:2});
 assert.throws(()=>verify(registry,old),/REVOKED_OR_UNKNOWN/);
 assert.equal(verify(registry,changed).keySpkiBase64,changed.publicKeySpkiBase64);
 assert.notEqual(old.publicKeySpkiBase64,changed.publicKeySpkiBase64);
});
test('expired, future, invalid and reused reviewer key entries are rejected',()=>{
 const s=owner(),entry=reviewed(s);
 const invalid=makeSyntheticHmsReviewerRegistry([entry],{expiresOn:'2020-01-01',issuedOn:'2019-01-01'});
 assert.throws(()=>verify(invalid,s),/EXPIRED_OR_FUTURE/);
 const future=makeSyntheticHmsReviewerRegistry([entry],{issuedOn:'2099-01-01',expiresOn:'2100-01-01'});
 assert.throws(()=>verify(future,s),/EXPIRED_OR_FUTURE/);
 const duplicates=[entry,{...entry,reviewerId:'OTHER_REVIEWER'}];
 assert.throws(()=>makeSyntheticHmsReviewerRegistry(duplicates),/REGISTRY_INVALID/);
 const backwards=[{...entry,validFrom:'2100-01-01'}];
 assert.throws(()=>makeSyntheticHmsReviewerRegistry(backwards),/REGISTRY_INVALID/);
 const {publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const otherFormat=publicKey.export({format:'der',type:'spki'}).toString('base64');
 assert.throws(()=>makeSyntheticHmsReviewerRegistry([{...entry,keySpkiBase64:otherFormat}]),/KEY_INVALID/);
 assert.throws(()=>makeHmsReviewerRegistryPayload({...s.trustRegistry.manifest,signature:undefined}),
  /REGISTRY_INVALID/);
});
test('reviewer key allowed only in approved period and never after key expiry',()=>{
 const s=owner(),entry=reviewed(s);
 const now=new Date().toISOString().slice(0,10);
 const obsolete=makeSyntheticHmsReviewerRegistry([{...entry,validFrom:'2018-01-01',validUntil:'2020-01-01'}]);
 assert.throws(()=>verify(obsolete,s),/OUTSIDE_VALIDITY/);
 const future=makeSyntheticHmsReviewerRegistry([{...entry,validFrom:'2099-01-01',validUntil:'2100-01-01'}]);
 assert.throws(()=>verify(future,s),/OUTSIDE_VALIDITY/);
 assert.match(now,/^\d{4}-/);
});
test('trust registry files reject symlinks and allow ordinary private files',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ops04-reviewer-registry-'));
 try{
  const s=owner(),f=join(dir,'registry.json'),l=join(dir,'alias.json');
  writeFileSync(f,JSON.stringify(s.trustRegistry.manifest),{mode:0o600});
  symlinkSync(f,l);
  await assert.rejects(readSignedHmsReviewerRegistryFile(l),/FILE_INVALID/);
  assert.deepEqual(await readSignedHmsReviewerRegistryFile(f),Buffer.from(JSON.stringify(s.trustRegistry.manifest)));
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('noncanonical DER cannot disguise duplicate reviewer keys or root keys',()=>{
 const s=owner(),entry=reviewed(s);
 const alias=Buffer.concat([Buffer.from(entry.keySpkiBase64,'base64'),Buffer.from([0])]).toString('base64');
 assert.notEqual(alias,entry.keySpkiBase64);
 assert.throws(()=>makeSyntheticHmsReviewerRegistry([{...entry,keySpkiBase64:alias}]),/KEY_INVALID/);
 assert.throws(()=>makeSyntheticHmsReviewerRegistry([entry,{...entry,reviewerId:'OTHER_REVIEWER',keySpkiBase64:alias}]),/KEY_INVALID/);
 const trust=s.trustRegistry;
 const rootAlias=Buffer.concat([Buffer.from(trust.rootSpkiBase64,'base64'),Buffer.from([0])]).toString('base64');
 assert.throws(()=>verifyHmsReviewerRegistry(Buffer.from(JSON.stringify(trust.manifest)),
  trust.sha256,rootAlias,s.manifest.reviewerId,s.manifest.approvedOn),/KEY_INVALID/);
});
test('root authority cannot also be listed as a reviewer',()=>{
 const s=owner(),entry=reviewed(s);
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const root=publicKey.export({format:'der',type:'spki'}).toString('base64');
 for(const status of ['ACTIVE','REVOKED']){
  const {signature:discard,...record}=s.trustRegistry.manifest;
  record.reviewers=[{...entry,keySpkiBase64:root,status}];
  const signature=sign(null,makeHmsReviewerRegistryPayload(record),privateKey).toString('base64');
  const bytes=Buffer.from(JSON.stringify({...record,signature}));
  assert.throws(()=>verifyHmsReviewerRegistry(bytes,createHash('sha256').update(bytes).digest('hex'),
   root,entry.reviewerId,entry.validFrom),/ROOT_KEY_REUSED/);
 }
});
