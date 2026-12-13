/** Test-only synthetic review key. Never load this into a real application config. */
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {makeHmsRowProvenancePayload,digestHmsProjectedRow} from '../../src/pharmacy/hms-row-provenance.mjs';
import {mapHmsMedicineRow} from '../../src/pharmacy/hms-reference-input.mjs';
import {makeHmsRightsReviewPayload} from '../../src/pharmacy/hms-source-rights-review.mjs';
import {makeHmsReviewerRegistryPayload} from '../../src/pharmacy/hms-reviewer-trust-registry.mjs';

export function makeSyntheticHmsRightsReview(sha256,rows,changes={}){
 const approvedOn=new Date(Date.now()-86400000).toISOString().slice(0,10);
 const expiresOn=new Date(Date.now()+30*86400000).toISOString().slice(0,10);
 const record={
  schemaVersion:1,dataset:'HMS_MASTER_DRUGS',
  rightsBasis:'INDEPENDENTLY_COLLECTED_PRIMARY_DATA',
  sourceOrigin:'SYNTHETIC QA ONLY, not a commercial grant',
  usageScope:'OZZYL_POS_COMMERCIAL_MEDICINE_REFERENCE',
  rightsDocumentReference:'SYNTHETIC_QA_NO_LICENCE_GRANTED',
  reviewerId:'SYNTHETIC_OFFLINE_TEST_REVIEWER',
  approvedOn,expiresOn,exportSha256:sha256,expectedSourceRows:rows,...changes
 };
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const trustRegistry=makeSyntheticHmsReviewerRegistry([{
  reviewerId:record.reviewerId,
  keySpkiBase64:publicKey.export({format:'der',type:'spki'}).toString('base64'),
  status:'ACTIVE',validFrom:approvedOn,validUntil:expiresOn
 }],{issuedOn:approvedOn,expiresOn});
 const signature=sign(null,makeHmsRightsReviewPayload(record),privateKey).toString('base64');
 const publicKeySpkiBase64=publicKey.export({format:'der',type:'spki'}).toString('base64');
 const manifest={...record,signature};
 const reviewDigest=createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
 const signRowProvenance=(rawRows,overrides={})=>{
  const records=rawRows.map(raw=>{
   const mapped=mapHmsMedicineRow(raw);
   if(!mapped)throw Error('SYNTHETIC_PROVENANCE_INVALID_SOURCE_ROW');
   return {sourceKey:mapped[0],recordSha256:digestHmsProjectedRow(mapped),
    originType:'INDEPENDENT_PRIMARY_RECORD',originName:'Synthetic manually curated QA',
    originRecordId:'SYNTHETIC_RECORD_'+mapped[0],
    rightsEvidenceRef:'SYNTHETIC_QA_SOURCE_NOT_LICENCED'};
  }).sort((a,b)=>a.sourceKey<b.sourceKey?-1:a.sourceKey>b.sourceKey?1:0);
  const payload={schemaVersion:1,dataset:'HMS_MASTER_DRUGS',exportSha256:sha256,
   sourceRightsReviewDigest:reviewDigest,expectedSourceRows:rows,records,...overrides};
  const signature=sign(null,makeHmsRowProvenancePayload(payload),privateKey).toString('base64');
  return {...payload,signature};
 };
 return {manifest,publicKeySpkiBase64,signRowProvenance,trustRegistry};
}

/** Test-only fake root authority, never persist any private key in a repository. */
export function makeSyntheticHmsReviewerRegistry(reviewers,overrides={}){
 const today=new Date();
 const issuedOn=new Date(today.valueOf()-86400000).toISOString().slice(0,10);
 const expiresOn=new Date(today.valueOf()+30*86400000).toISOString().slice(0,10);
 const record={
  schemaVersion:1,dataset:'HMS_MASTER_DRUGS',
  usageScope:'OZZYL_POS_COMMERCIAL_MEDICINE_REFERENCE',
  revision:1,issuedOn,expiresOn,
  reviewers:[...reviewers].sort((a,b)=>a.reviewerId.localeCompare(b.reviewerId)),
  ...overrides
 };
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 const signature=sign(null,makeHmsReviewerRegistryPayload(record),privateKey).toString('base64');
 const manifest={...record,signature};
 const bytes=Buffer.from(JSON.stringify(manifest));
 return {manifest,sha256:createHash('sha256').update(bytes).digest('hex'),
  rootSpkiBase64:publicKey.export({format:'der',type:'spki'}).toString('base64')};
}
