/**
 * Independently signed reviewer trust registry for offline HMS source admission.
 * Registry revocation/rotation is enforced before consulting reviewer signatures.
 * The operator must pin the exact ROOT-signed registry SHA256 in private config:
 * historical signed registries may not silently become trusted again.
 * No key, licence or approval is shipped by this code.
 */
import {createHash,createPublicKey,verify} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat,open} from 'node:fs/promises';

const domain='OZZYL_HMS_REVIEWER_TRUST_REGISTRY_V1\n';
const bdDomain='OZZYL_BDMEDDATA_REVIEWER_TRUST_REGISTRY_V1\n';
const registryFields=['schemaVersion','dataset','usageScope','revision','issuedOn','expiresOn','reviewers'];
const reviewerFields=['reviewerId','keySpkiBase64','status','validFrom','validUntil'];
const maxBytes=65536;
const exact=(x,fields)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k));
const b64=s=>typeof s==='string'&&s.length>0&&s.length%4===0&&
 /^[A-Za-z0-9+/]+={0,2}$/.test(s)&&Buffer.from(s,'base64').toString('base64')===s;
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const reviewerId=s=>typeof s==='string'&&/^[A-Z0-9][A-Z0-9_-]{7,119}$/.test(s);
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&
 !Number.isNaN(new Date(s+'T00:00:00Z').valueOf())&&
 new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
function parseEd25519Spki(s){
 if(!b64(s))throw Error('HMS_REVIEWER_REGISTRY_KEY_INVALID');
 let key;try{key=createPublicKey({key:Buffer.from(s,'base64'),format:'der',type:'spki'});}
 catch{throw Error('HMS_REVIEWER_REGISTRY_KEY_INVALID');}
 if(key.asymmetricKeyType!=='ed25519'||key.export({format:'der',type:'spki'}).toString('base64')!==s)
  throw Error('HMS_REVIEWER_REGISTRY_KEY_INVALID');
 return key;
}
export function makeHmsReviewerRegistryPayload(value,source='HMS'){ 
 if(!['HMS','BDMEDDATA'].includes(source))throw Error('INVALID_REVIEWER_REGISTRY_SOURCE');
 const dataset=source==='HMS'?'HMS_MASTER_DRUGS':'BDMEDDATA_V5';
 if(!exact(value,registryFields)||value.schemaVersion!==1||
  value.dataset!==dataset||
  value.usageScope!=='OZZYL_POS_COMMERCIAL_MEDICINE_REFERENCE'||
  !Number.isSafeInteger(value.revision)||value.revision<1||
  !date(value.issuedOn)||!date(value.expiresOn)||
  value.issuedOn>value.expiresOn||
  !Array.isArray(value.reviewers)||value.reviewers.length<1||value.reviewers.length>100)
  throw Error('HMS_REVIEWER_REGISTRY_INVALID');
 let previous='',seenKeys=new Set();
 for(const item of value.reviewers){
  if(!exact(item,reviewerFields)||!reviewerId(item.reviewerId)||
   item.reviewerId<=previous||!['ACTIVE','REVOKED'].includes(item.status)||
   !date(item.validFrom)||!date(item.validUntil)||item.validFrom>item.validUntil||
   !b64(item.keySpkiBase64)||seenKeys.has(item.keySpkiBase64))
   throw Error('HMS_REVIEWER_REGISTRY_INVALID');
  parseEd25519Spki(item.keySpkiBase64);
  seenKeys.add(item.keySpkiBase64);
  previous=item.reviewerId;
 }
 const canonical=Object.fromEntries(registryFields.map(k=>[k,k==='reviewers'
  ?value.reviewers.map(item=>Object.fromEntries(reviewerFields.map(f=>[f,item[f]]))):value[k]]));
 return Buffer.from((source==='HMS'?domain:bdDomain)+JSON.stringify(canonical),'utf8');
}
export function verifyHmsReviewerRegistry(bytes,expectedSha,rootSpki,reviewer,reviewApprovedOn,now=new Date(),source='HMS'){
 if(!Buffer.isBuffer(bytes)||bytes.length===0||bytes.length>maxBytes)
  throw Error('HMS_REVIEWER_REGISTRY_FILE_INVALID');
 if(!hash(expectedSha)||createHash('sha256').update(bytes).digest('hex')!==expectedSha)
  throw Error('HMS_REVIEWER_REGISTRY_PIN_MISMATCH');
 let manifest;
 try{manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
 catch{throw Error('HMS_REVIEWER_REGISTRY_INVALID');}
 if(!exact(manifest,[...registryFields,'signature'])||!b64(manifest.signature))
  throw Error('HMS_REVIEWER_REGISTRY_INVALID');
 const {signature,...rest}=manifest;
 const payload=makeHmsReviewerRegistryPayload(rest,source);
 const root=parseEd25519Spki(rootSpki);
 if(manifest.reviewers.some(item=>item.keySpkiBase64===rootSpki))
  throw Error('HMS_REVIEWER_REGISTRY_ROOT_KEY_REUSED');
 const sig=Buffer.from(signature,'base64');
 if(sig.length!==64||!verify(null,payload,root,sig))
  throw Error('HMS_REVIEWER_REGISTRY_SIGNATURE_INVALID');
 if(!(now instanceof Date)||Number.isNaN(now.valueOf()))
  throw Error('HMS_REVIEWER_REGISTRY_DATE_INVALID');
 const today=now.toISOString().slice(0,10);
 if(manifest.issuedOn>today||manifest.expiresOn<today)
  throw Error('HMS_REVIEWER_REGISTRY_EXPIRED_OR_FUTURE');
 const entry=manifest.reviewers.find(x=>x.reviewerId===reviewer);
 if(!entry||entry.status!=='ACTIVE')throw Error('HMS_REVIEWER_REVOKED_OR_UNKNOWN');
 if(!date(reviewApprovedOn)||reviewApprovedOn<entry.validFrom||
  reviewApprovedOn>entry.validUntil||today<entry.validFrom||today>entry.validUntil)
  throw Error('HMS_REVIEWER_OUTSIDE_VALIDITY');
 return {reviewerId:entry.reviewerId,keySpkiBase64:entry.keySpkiBase64,
  registryDigest:expectedSha,registryRevision:manifest.revision};
}
/** Signed rights-review is untrusted until its signature is checked with the resolved key. */
export function hmsUnsignedReviewerIdentity(rightsReviewBytes){
 if(!Buffer.isBuffer(rightsReviewBytes)||rightsReviewBytes.length===0||
  rightsReviewBytes.length>16384)throw Error('HMS_REVIEWER_IDENTITY_INVALID');
 let obj;
 try{obj=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(rightsReviewBytes));}
 catch{throw Error('HMS_REVIEWER_IDENTITY_INVALID');}
 if(!obj||typeof obj!=='object'||Array.isArray(obj)||
  !reviewerId(obj.reviewerId)||!date(obj.approvedOn))
  throw Error('HMS_REVIEWER_IDENTITY_INVALID');
 return {reviewerId:obj.reviewerId,approvedOn:obj.approvedOn};
}
export async function readSignedHmsReviewerRegistryFile(path){
 const before=await lstat(path,{bigint:true});
 if(!before.isFile()||before.isSymbolicLink()||before.size===0n||
    before.size>BigInt(maxBytes))throw Error('HMS_REVIEWER_REGISTRY_FILE_INVALID');
 const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const initial=await fd.stat({bigint:true});
  if(initial.ino!==before.ino||initial.dev!==before.dev||
    initial.size!==before.size||initial.mtimeNs!==before.mtimeNs)
    throw Error('HMS_REVIEWER_REGISTRY_CHANGED_DURING_OPEN');
  const bytes=await fd.readFile();
  const current=await fd.stat({bigint:true});
  const pathStat=await lstat(path,{bigint:true});
  for(const next of [current,pathStat])
   if(next.ino!==before.ino||next.dev!==before.dev||
    next.size!==before.size||next.mtimeNs!==before.mtimeNs)
    throw Error('HMS_REVIEWER_REGISTRY_CHANGED_DURING_READ');
  return bytes;
 }finally{await fd.close().catch(()=>undefined);}
}
