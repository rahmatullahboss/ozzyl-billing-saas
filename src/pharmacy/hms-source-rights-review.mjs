/**
 * Signed, independently reviewed source-rights gate for HMS offline medicine imports.
 * A valid signature attests a specific review record, NOT that a law/licence is valid.
 * Reviewers must assess upstream-derived, MedEx and mixed-origin HMS entries separately.
 * No trusted reviewer key is provisioned by this repository or its QA fixtures.
 */
import {createHash,createPublicKey,verify} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat,open} from 'node:fs/promises';

const fields=[
 'schemaVersion','dataset','rightsBasis','sourceOrigin','usageScope',
 'rightsDocumentReference','reviewerId','approvedOn','expiresOn',
 'exportSha256','expectedSourceRows'
];
const rightsBases=new Set(['DIRECT_WRITTEN_COMMERCIAL_GRANT','INDEPENDENTLY_COLLECTED_PRIMARY_DATA']);
const usageScope='OZZYL_POS_COMMERCIAL_MEDICINE_REFERENCE';
const strictB64=s=>typeof s==='string'&&s.length>0&&s.length%4===0&&
 /^[A-Za-z0-9+/]+={0,2}$/.test(s)&&Buffer.from(s,'base64').toString('base64')===s;
const text=(v,min,max)=>typeof v==='string'&&v.length>=min&&v.length<=max&&
 !/[\x00-\x1f\x7f]/.test(v)&&v.trim()===v;
function day(s){
 if(typeof s!=='string'||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s))return false;
 const parsed=new Date(s+'T00:00:00Z');
 return !Number.isNaN(parsed.getTime())&&parsed.toISOString().slice(0,10)===s;
}
export function makeHmsRightsReviewPayload(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||
  !fields.every(k=>Object.hasOwn(value,k))||
  Object.keys(value).some(k=>!fields.includes(k)))throw Error('HMS_RIGHTS_MANIFEST_INVALID');
 if(value.schemaVersion!==1||value.dataset!=='HMS_MASTER_DRUGS'||
  !rightsBases.has(value.rightsBasis)||value.usageScope!==usageScope||
  !text(value.sourceOrigin,12,200)||!text(value.rightsDocumentReference,16,240)||
  !text(value.reviewerId,8,120)||!day(value.approvedOn)||!day(value.expiresOn)||
  value.expiresOn<value.approvedOn||
  !/^[a-f0-9]{64}$/.test(value.exportSha256)||
  !Number.isSafeInteger(value.expectedSourceRows)||value.expectedSourceRows<1||
  value.expectedSourceRows>100000)throw Error('HMS_RIGHTS_MANIFEST_INVALID');
 const canonical=Object.fromEntries(fields.map(k=>[k,value[k]]));
 return Buffer.from('OZZYL_HMS_SOURCE_RIGHTS_REVIEW_V1\n'+JSON.stringify(canonical),'utf8');
}
/** Return only the receipt/digest; never treat a signature as source regulatory approval. */
export function verifyHmsRightsReview(bytes,expectedSha,expectedRows,spkiBase64,now=new Date()){
 if(!Buffer.isBuffer(bytes)||bytes.length===0||bytes.length>16384)
  throw Error('HMS_RIGHTS_MANIFEST_FILE_INVALID');
 let record;
 try{record=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
 catch{throw Error('HMS_RIGHTS_MANIFEST_INVALID');}
 if(!record||typeof record!=='object'||Array.isArray(record)||
  Object.keys(record).length!==fields.length+1||
  !Object.hasOwn(record,'signature')||!strictB64(record.signature))
  throw Error('HMS_RIGHTS_MANIFEST_INVALID');
 const {signature,...unsigned}=record;
 const payload=makeHmsRightsReviewPayload(unsigned);
 if(record.exportSha256!==expectedSha||record.expectedSourceRows!==expectedRows)
  throw Error('HMS_RIGHTS_EXPORT_NOT_ATTESTED');
 if(!(now instanceof Date)||Number.isNaN(now.getTime())||
  record.approvedOn>now.toISOString().slice(0,10)||
  record.expiresOn<now.toISOString().slice(0,10))
  throw Error('HMS_RIGHTS_REVIEW_EXPIRED_OR_FUTURE');
 if(!strictB64(spkiBase64))throw Error('HMS_RIGHTS_REVIEW_KEY_MISSING');
 let publicKey;
 try{publicKey=createPublicKey({key:Buffer.from(spkiBase64,'base64'),format:'der',type:'spki'});}
 catch{throw Error('HMS_RIGHTS_REVIEW_KEY_INVALID');}
 if(publicKey.asymmetricKeyType!=='ed25519')throw Error('HMS_RIGHTS_REVIEW_KEY_INVALID');
 const signatureBytes=Buffer.from(signature,'base64');
 if(signatureBytes.length!==64||!verify(null,payload,publicKey,signatureBytes))
  throw Error('HMS_RIGHTS_REVIEW_SIGNATURE_INVALID');
 return {
  signedReviewVerified:true,sourceRightsManuallyReviewed:true,
  reviewDigest:createHash('sha256').update(bytes).digest('hex'),
  rightsBasis:record.rightsBasis,approvedOn:record.approvedOn,expiresOn:record.expiresOn,
  // These are signed claims only; source rights still require external due diligence.
  commercialRightsIndependentlyConfirmedBySoftware:false
 };
}
/** Open a private rights-review artifact without following symlinks or accepting substitution. */
export async function readSignedHmsRightsFile(path){
 const prior=await lstat(path,{bigint:true});
 if(!prior.isFile()||prior.isSymbolicLink()||prior.size===0n||prior.size>16384n)
  throw Error('HMS_RIGHTS_MANIFEST_FILE_INVALID');
 const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const opened=await fd.stat({bigint:true});
  if(opened.ino!==prior.ino||opened.dev!==prior.dev||
   opened.mtimeNs!==prior.mtimeNs||opened.size!==prior.size)
    throw Error('HMS_RIGHTS_MANIFEST_CHANGED');
  const bytes=await fd.readFile();
  const afterFd=await fd.stat({bigint:true});
  const afterPath=await lstat(path,{bigint:true});
  for(const next of [afterFd,afterPath])if(next.ino!==prior.ino||next.dev!==prior.dev||
   next.mtimeNs!==prior.mtimeNs||next.size!==prior.size)
    throw Error('HMS_RIGHTS_MANIFEST_CHANGED');
  return bytes;
 }finally{await fd.close().catch(()=>undefined);}
}
