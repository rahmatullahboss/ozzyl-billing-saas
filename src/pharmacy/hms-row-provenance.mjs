/**
 * Offline per-row medicine source-lineage gate. A signature attests claims;
 * neither source rights nor regulatory status can be established by software.
 * No rows or proof bodies are logged or persisted by this validator.
 */
import {createHash,createPublicKey,verify} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat,open} from 'node:fs/promises';
import {mapHmsMedicineRow} from './hms-reference-input.mjs';

const prefix='OZZYL_HMS_ROW_PROVENANCE_V1\n';
const recordFields=['sourceKey','recordSha256','originType','originName','originRecordId','rightsEvidenceRef'];
const proofFields=['schemaVersion','dataset','exportSha256','sourceRightsReviewDigest','expectedSourceRows','records'];
const allFields=[...proofFields,'signature'];
const limit=48*1024*1024;
const clean=(s,min,max)=>typeof s==='string'&&s.length>=min&&s.length<=max&&
 s.trim()===s&&!/[\x00-\x1f\x7f]/.test(s);
const sha=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const b64=s=>typeof s==='string'&&s.length>0&&s.length%4===0&&
 /^[A-Za-z0-9+/]+={0,2}$/.test(s)&&Buffer.from(s,'base64').toString('base64')===s;
const exact=(obj,fields)=>obj!==null&&typeof obj==='object'&&!Array.isArray(obj)&&
 Object.keys(obj).length===fields.length&&fields.every(k=>Object.hasOwn(obj,k));
const allowedOrigins=new Set(['INDEPENDENT_PRIMARY_RECORD','LICENSED_THIRD_PARTY_RECORD']);
export function digestHmsProjectedRow(row){
 if(!Array.isArray(row)||row.length!==8||typeof row[0]!=='string')
  throw Error('HMS_PROVENANCE_INVALID_ROW');
 return createHash('sha256').update('OZZYL_HMS_ROW_IDENTITY_V1\n'+JSON.stringify(row)).digest('hex');
}
/** Validates a canonical record order and prevents omitted/ambiguous evidence fields. */
export function makeHmsRowProvenancePayload(value){
 if(!exact(value,proofFields)||value.schemaVersion!==1||
  value.dataset!=='HMS_MASTER_DRUGS'||!sha(value.exportSha256)||
  !sha(value.sourceRightsReviewDigest)||
  !Number.isSafeInteger(value.expectedSourceRows)||value.expectedSourceRows<1||
  value.expectedSourceRows>100000||!Array.isArray(value.records)||
  value.records.length!==value.expectedSourceRows)throw Error('HMS_PROVENANCE_MANIFEST_INVALID');
 let last='';
 for(const entry of value.records){
  if(!exact(entry,recordFields)||!clean(entry.sourceKey,1,160)||
   !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(entry.sourceKey)||
   entry.sourceKey<=last||!sha(entry.recordSha256)||
   !allowedOrigins.has(entry.originType)||!clean(entry.originName,4,160)||
   !clean(entry.originRecordId,2,180)||!clean(entry.rightsEvidenceRef,12,240))
   throw Error('HMS_PROVENANCE_MANIFEST_INVALID');
  if(entry.originType==='INDEPENDENT_PRIMARY_RECORD'&&
   /medex|medicinedb|wsayan/i.test(entry.originName))
   throw Error('HMS_PROVENANCE_THIRD_PARTY_NOT_PRIMARY');
  last=entry.sourceKey;
 }
 const canonical=Object.fromEntries(proofFields.map(k=>[k,k==='records'
  ?value.records.map(r=>Object.fromEntries(recordFields.map(f=>[f,r[f]]))):value[k]]));
 return Buffer.from(prefix+JSON.stringify(canonical),'utf8');
}
/** Convert the shared strict HMS projection into exact source identity hashes. */
export function projectHmsProvenanceRows(bytes){
 if(!Buffer.isBuffer(bytes)||bytes.length===0||bytes.length>32*1024*1024)
  throw Error('HMS_PROVENANCE_EXPORT_INVALID');
 let input;
 try{input=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
 catch{throw Error('HMS_PROVENANCE_EXPORT_INVALID');}
 const rows=new Map();
 for(const line of input.split(/\r?\n/u)){
  if(!line.trim())continue;
  if(line.length>12000)throw Error('HMS_PROVENANCE_EXPORT_INVALID');
  let raw;try{raw=JSON.parse(line);}catch{throw Error('HMS_PROVENANCE_EXPORT_INVALID');}
  const projected=mapHmsMedicineRow(raw);
  if(!projected||rows.has(projected[0])||rows.size>=100000)
   throw Error('HMS_PROVENANCE_EXPORT_INVALID');
  rows.set(projected[0],projected);
 }
 if(rows.size===0)throw Error('HMS_PROVENANCE_EXPORT_INVALID');
 return rows;
}
/** Verify signed per-row lineage BEFORE any initial import or refresh DB read. */
export function verifyHmsRowProvenance(bytes,sourceRows,review,exportSha256,publicKeySpki){
 if(!Buffer.isBuffer(bytes)||bytes.length===0||bytes.length>limit)
  throw Error('HMS_PROVENANCE_FILE_INVALID');
 let manifest;
 try{manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
 catch{throw Error('HMS_PROVENANCE_MANIFEST_INVALID');}
 if(!exact(manifest,allFields)||!b64(manifest.signature))
  throw Error('HMS_PROVENANCE_MANIFEST_INVALID');
 const {signature,...payload}=manifest;
 const signBytes=makeHmsRowProvenancePayload(payload);
 if(!review||review.signedReviewVerified!==true||
  !sha(review.reviewDigest)||!sha(exportSha256)||
  manifest.sourceRightsReviewDigest!==review.reviewDigest||
  manifest.exportSha256!==exportSha256||
  !(sourceRows instanceof Map)||sourceRows.size!==manifest.expectedSourceRows)
  throw Error('HMS_PROVENANCE_SCOPE_MISMATCH');
 if(!b64(publicKeySpki))throw Error('HMS_PROVENANCE_REVIEWER_KEY_MISSING');
 let key;
 try{key=createPublicKey({key:Buffer.from(publicKeySpki,'base64'),format:'der',type:'spki'});}
 catch{throw Error('HMS_PROVENANCE_REVIEWER_KEY_INVALID');}
 if(key.asymmetricKeyType!=='ed25519')throw Error('HMS_PROVENANCE_REVIEWER_KEY_INVALID');
 if(Buffer.from(signature,'base64').length!==64||
  !verify(null,signBytes,key,Buffer.from(signature,'base64')))
  throw Error('HMS_PROVENANCE_SIGNATURE_INVALID');
 let independent=0,licensed=0;
 for(const record of manifest.records){
  const source=sourceRows.get(record.sourceKey);
  if(!source||digestHmsProjectedRow(source)!==record.recordSha256)
   throw Error('HMS_PROVENANCE_ROW_MISMATCH');
  if(record.originType==='LICENSED_THIRD_PARTY_RECORD'){
   if(review.rightsBasis!=='DIRECT_WRITTEN_COMMERCIAL_GRANT')
    throw Error('HMS_PROVENANCE_THIRD_PARTY_GRANT_REQUIRED');
   licensed++;
  }else independent++;
 }
 return {
  signedRowProvenanceVerified:true,
  provenanceDigest:createHash('sha256').update(bytes).digest('hex'),
  recordedRows:sourceRows.size,independentPrimaryRows:independent,
  licensedThirdPartyRows:licensed,
  commercialRightsIndependentlyConfirmedBySoftware:false
 };
}
/** Reject symlinks, truncation and replacement; never mutate an evidence file. */
export async function readSignedHmsRowProvenanceFile(path){
 const stat=await lstat(path,{bigint:true});
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size===0n||
    stat.size>BigInt(limit))throw Error('HMS_PROVENANCE_FILE_INVALID');
 const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const opened=await fd.stat({bigint:true});
  if(opened.ino!==stat.ino||opened.dev!==stat.dev||
   opened.mtimeNs!==stat.mtimeNs||opened.size!==stat.size)
   throw Error('HMS_PROVENANCE_FILE_CHANGED');
  const data=await fd.readFile();
  const after=await fd.stat({bigint:true});
  const atPath=await lstat(path,{bigint:true});
  for(const value of [after,atPath])
   if(value.ino!==stat.ino||value.dev!==stat.dev||
      value.mtimeNs!==stat.mtimeNs||value.size!==stat.size)
    throw Error('HMS_PROVENANCE_FILE_CHANGED');
  return data;
 }finally{await fd.close().catch(()=>undefined);}
}
