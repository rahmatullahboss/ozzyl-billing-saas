import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {makeSyntheticHmsRightsReview} from './helpers/hms-rights-fixture.mjs';
import {makeHmsRightsReviewPayload,verifyHmsRightsReview} from '../src/pharmacy/hms-source-rights-review.mjs';
const sha=randomBytes(32).toString('hex');
const create=(change={})=>makeSyntheticHmsRightsReview(sha,2,change);
const run=(v,publicKey,rows=2,hash=sha,now)=>verifyHmsRightsReview(Buffer.from(JSON.stringify(v)),hash,rows,publicKey,now);

test('synthetic signed rights review binds exact hash/rows and explicitly cannot establish legal rights',()=>{
 const {manifest,publicKeySpkiBase64}=create();
 const result=run(manifest,publicKeySpkiBase64);
 assert.equal(result.signedReviewVerified,true);
 assert.equal(result.commercialRightsIndependentlyConfirmedBySoftware,false);
 assert.match(result.reviewDigest,/^[a-f0-9]{64}$/);
});
test('rejects untrusted key and tampered rights statements without any DB lookup',()=>{
 const {manifest,publicKeySpkiBase64}=create();
 assert.throws(()=>run(manifest,''),/KEY_MISSING/);
 assert.throws(()=>run(manifest,'not-a-key'),/KEY_MISSING/);
 const other=create();
 assert.throws(()=>run(manifest,other.publicKeySpkiBase64),/SIGNATURE_INVALID/);
 assert.throws(()=>run({...manifest,rightsBasis:'DIRECT_WRITTEN_COMMERCIAL_GRANT'},publicKeySpkiBase64),/SIGNATURE_INVALID/);
 assert.throws(()=>run({...manifest,expectedSourceRows:3},publicKeySpkiBase64),/EXPORT_NOT_ATTESTED/);
 assert.throws(()=>run(manifest,publicKeySpkiBase64,3),/EXPORT_NOT_ATTESTED/);
 assert.throws(()=>run(manifest,publicKeySpkiBase64,2,'0'.repeat(64)),/EXPORT_NOT_ATTESTED/);
});
test('rejects expired, future, missing and structurally invalid rights records',()=>{
 const signed=create({expiresOn:'2020-01-01',approvedOn:'2019-12-31'});
 assert.throws(()=>run(signed.manifest,signed.publicKeySpkiBase64),/EXPIRED_OR_FUTURE/);
 const future=create({approvedOn:'2099-01-01',expiresOn:'2100-01-01'});
 assert.throws(()=>run(future.manifest,future.publicKeySpkiBase64),/EXPIRED_OR_FUTURE/);
 const {manifest,publicKeySpkiBase64}=create();
 assert.throws(()=>run({...manifest,extra:'yes'},publicKeySpkiBase64),/MANIFEST_INVALID/);
 assert.throws(()=>makeHmsRightsReviewPayload({...manifest,signature:undefined}),/MANIFEST_INVALID/);
 assert.throws(()=>makeHmsRightsReviewPayload({...manifest,dataset:'MEDEX'}),/MANIFEST_INVALID/);
 assert.throws(()=>makeHmsRightsReviewPayload({...manifest,rightsDocumentReference:'X'}),/MANIFEST_INVALID/);
 assert.throws(()=>verifyHmsRightsReview(Buffer.alloc(16385),sha,2,publicKeySpkiBase64),/FILE_INVALID/);
});
