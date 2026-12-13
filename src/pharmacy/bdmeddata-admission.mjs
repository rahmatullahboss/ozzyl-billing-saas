/** Immutable official v5 snapshot validation + independent source review. */
import {createHash,createPublicKey,verify} from 'node:crypto';
import {constants} from 'node:fs';
import {open,lstat} from 'node:fs/promises';
import {verifyHmsReviewerRegistry} from './hms-reviewer-trust-registry.mjs';
export const SNAPSHOT=Object.freeze({
 dataset:'BDMEDDATA_V5',version:5,datasetId:8100082,license:'CC0: Public Domain',
 archiveSha256:'31fde15fdf8c3ffc2fec0c82abaed5b860b5e4203a38990513d48d9f814fbbd5',
 sourceSha256:'56b8116e0de1ad9d313b8e3dad4404bae95a0d0122deb499a7b809b4cd99ba46',
 candidateSha256:'9bc8ba4d13be34d880ac9627a10c3500510bbec8397d76d418f0a3dd0661f89f',
 count:32777
});
const digest=b=>createHash('sha256').update(b).digest('hex');
const fields=['schemaVersion','dataset','datasetId','version','license','archiveSha256','sourceSha256','candidateSha256','count','usageScope','rightsEvidenceRef','reviewerId','approvedOn','expiresOn'];
const exact=(x,ks)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const day=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const text=(s,min,max)=>typeof s==='string'&&s.length>=min&&s.length<=max&&s===s.trim()&&!/[\u0000-\u001f\u007f]/u.test(s);
const b64=s=>typeof s==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(s)&&Buffer.from(s,'base64').toString('base64')===s;
function decode(b){return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b))}
export async function readStableFile(path,max){
 const before=await lstat(path,{bigint:true});
 if(!before.isFile()||before.isSymbolicLink()||before.size===0n||before.size>BigInt(max))throw Error('INVALID_BDMEDDATA_FILE');
 const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const same=s=>s.ino===before.ino&&s.dev===before.dev&&s.size===before.size&&s.mtimeNs===before.mtimeNs;
  if(!same(await fd.stat({bigint:true})))throw Error('BDMEDDATA_FILE_CHANGED');
  const b=await fd.readFile();
  if(b.length!==Number(before.size)||!same(await fd.stat({bigint:true}))||!same(await lstat(path,{bigint:true})))throw Error('BDMEDDATA_FILE_CHANGED');
  return b;
 }finally{await fd.close()}
}
export function parseBdmeddataCandidates(bytes){
 if(!Buffer.isBuffer(bytes)||bytes.length>32*1024*1024||digest(bytes)!==SNAPSHOT.candidateSha256)throw Error('BDMEDDATA_SNAPSHOT_HASH_MISMATCH');
 const rows=new TextDecoder('utf-8',{fatal:true}).decode(bytes).trimEnd().split('\n').map(JSON.parse);
 const keys=new Set(),sourceRows=new Set();
 if(rows.length!==SNAPSHOT.count)throw Error('BDMEDDATA_ROW_COUNT_MISMATCH');
 for(const r of rows){
  if(r.source!=='BDMEDDATA'||r.source_version!==5||r.source_sha256!==SNAPSHOT.sourceSha256||
   !/^identity-sha256:[a-f0-9]{64}$/.test(r.source_key)||keys.has(r.source_key)||
   !Number.isSafeInteger(r.source_row)||r.source_row<1||r.source_row>35015||sourceRows.has(r.source_row)||
   r.registration_no!==null||r.pack_size!==null||r.mrp_minor!==null||r.source_verified!==false||r.dispensing_enabled!==false||
   !Object.entries({brand_name:160,generic_name:160,strength:120,dosage_form:120,manufacturer:160}).every(([k,n])=>text(r[k],1,n)))throw Error('BDMEDDATA_INVALID_REFERENCE');
  keys.add(r.source_key);sourceRows.add(r.source_row);
 }
 return rows;
}
export function makeBdmeddataAdmissionPayload(review){
 if(!exact(review,fields)||review.schemaVersion!==1||
  Object.entries(SNAPSHOT).some(([k,v])=>review[k]!==v)||
  review.usageScope!=='OZZYL_POS_COMMERCIAL_MEDICINE_REFERENCE'||
  !text(review.rightsEvidenceRef,16,240)||!text(review.reviewerId,8,120)||
  !day(review.approvedOn)||!day(review.expiresOn)||review.approvedOn>review.expiresOn)
  throw Error('BDMEDDATA_ADMISSION_INVALID');
 return Buffer.from('OZZYL_BDMEDDATA_SOURCE_ADMISSION_V1\n'+JSON.stringify(Object.fromEntries(fields.map(k=>[k,review[k]]))));
}
export function verifyBdmeddataAdmission(reviewBytes,registryBytes,registrySha,rootSpki,now=new Date()){
 if(!Buffer.isBuffer(reviewBytes)||reviewBytes.length>16384)throw Error('BDMEDDATA_ADMISSION_INVALID');
 const review=decode(reviewBytes);
 if(!exact(review,[...fields,'signature'])||!b64(review.signature))throw Error('BDMEDDATA_ADMISSION_INVALID');
 const {signature,...unsigned}=review,payload=makeBdmeddataAdmissionPayload(unsigned);
 const today=now.toISOString().slice(0,10);
 if(review.approvedOn>today||review.expiresOn<today)throw Error('BDMEDDATA_ADMISSION_EXPIRED_OR_FUTURE');
 const trusted=verifyHmsReviewerRegistry(registryBytes,registrySha,rootSpki,review.reviewerId,review.approvedOn,now,'BDMEDDATA');
 const pub=createPublicKey({key:Buffer.from(trusted.keySpkiBase64,'base64'),format:'der',type:'spki'});
 const sig=Buffer.from(signature,'base64');
 if(sig.length!==64||!verify(null,payload,pub,sig))throw Error('BDMEDDATA_ADMISSION_SIGNATURE_INVALID');
 return {admissionSha256:digest(reviewBytes),registrySha256:registrySha,reviewerId:review.reviewerId};
}
