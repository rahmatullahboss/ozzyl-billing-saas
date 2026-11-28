/**
 * A00 full V1-231 installed migration census. OFFLINE, read-only file inputs:
 * never connects to PostgreSQL/Docker, writes SQL, or authorizes admission.
 * Unlike historical Agent6 134/135 gate, validates proposed 144 forwards.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,realpathSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inspectSnapshot} from './agent6-reconcile-installations-offline.mjs';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const REVIEW=join(root,'docs/coordination/tasks/A00-G11-G16-231-REVIEW-MANIFEST-20261127.json');
const sha=b=>createHash('sha256').update(b).digest('hex');
const issue=(code,details)=>({code,details});
const ID=/^[a-zA-Z0-9_-]{3,80}$/;
const NAME=/^([0-9]{3})_[a-z0-9_]+\.sql$/;

export function validate231Proposal(manifest,readSource){
 const issues=[];
 if(manifest?.schemaVersion!==1||manifest.registeredCount!==87||
    manifest.registered?.length!==87||manifest.forward?.length!==144||
    manifest.targetRange?.first!==102||manifest.targetRange?.last!==245||
    manifest.decision!=='ADMISSION_HOLD'||
    manifest.productionSqlAuthorized!==false||manifest.a00NumberReservationApproved!==false)
  issues.push(issue('FINAL_231_PROPOSAL_NOT_UNADMITTED','87 registered + 144 provisional 102–245 mandatory'));
 const all=new Set(),registeredNumbers=new Set(),sourcePaths=new Map(),stagedHashes=new Map();
 const HEX=/^[a-f0-9]{64}$/,BLOB=/^[a-f0-9]{40}$/;
 const gitBlob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
 // The numbered candidate is one canonical migrator transaction, so the
 // historical proposal builder strips only an outer BEGIN/COMMIT pair.
 // Recompute the *packaged* identity, not just the raw source checksum.
 function packaged(source,path){
  const sql=source.toString('utf8');
  const begins=(sql.match(/^BEGIN;\s*$/gm)||[]).length;
  const commits=(sql.match(/^COMMIT;\s*$/gm)||[]).length;
  if(begins!==commits||begins>1)throw Error('Invalid outer transaction in '+path);
  return begins===0?source:Buffer.from(sql.replace(/^BEGIN;\s*\r?\n/m,'').replace(/^COMMIT;\s*(?:\r?\n|$)/m,''));
 }
 for(const [kind,items] of [['registered',manifest?.registered||[]],['forward',manifest?.forward||[]]]){
  for(let i=0;i<items.length;i++){
   const r=items[i];
   const name=kind==='registered'?r.filename:r.proposedFilename;
   const path=kind==='registered'?r.path:r.sourcePath;
   const expected=kind==='registered'?r.sha256:r.sourceSha256;
   const ordinal=kind==='registered'?i+1:102+i;
   if(typeof name!=='string'||!NAME.test(name)||all.has(name)||
      typeof path!=='string'||!path.startsWith('sql/')||
      path.includes('..')||path.includes('\\')||path.includes('//')||
      !HEX.test(expected||'')||
      (kind==='registered'?
       r.order!==i+1||r.registered!==true||path!=='sql/'+name||
       registeredNumbers.has(Number(name.slice(0,3)))||Number(name.slice(0,3))>=102:
       r.order!==88+i||r.forwardOrder!==i+1||r.proposedNumber!==ordinal||
       Number(name.slice(0,3))!==ordinal||!HEX.test(r.sha256||'')||
       !BLOB.test(r.gitBlob||'')||
       typeof r.strippedSourceTransaction!=='boolean'))
   {issues.push(issue('FINAL_231_SOURCE_IDENTITY_INVALID',String(name)));continue;}
   all.add(name);
   if(sourcePaths.has(path))issues.push(issue('FINAL_231_DUPLICATE_SOURCE_PATH',sourcePaths.get(path)+' vs '+name));
   else sourcePaths.set(path,name);
   if(kind==='registered')registeredNumbers.add(Number(name.slice(0,3)));
   if(kind==='forward'&&r.admission!==(i===143?
      'A00_FINANCE_AND_G11_OWNER_REVIEW_NOT_ADMITTED':
      'A00_REVIEW_REQUIRED_NOT_ADMITTED'))
    issues.push(issue('FINAL_231_SOURCE_ADMISSION_INVALID',name));
   try{
    const source=readSource(path);
    if(sha(source)!==expected)
     issues.push(issue('FINAL_231_SOURCE_HASH_MISMATCH',path));
    const packagedBytes=kind==='registered'?source:packaged(source,path);
    const actualStagedHash=sha(packagedBytes);
    if(stagedHashes.has(actualStagedHash))issues.push(issue('FINAL_231_DUPLICATE_STAGED_SQL',stagedHashes.get(actualStagedHash)+' vs '+name));
    else stagedHashes.set(actualStagedHash,name);
    if(!Number.isSafeInteger(r.bytes)||r.bytes!==packagedBytes.length)
     issues.push(issue('FINAL_231_SOURCE_SIZE_MISMATCH',name));
    if(kind==='forward'){
     if(actualStagedHash!==r.sha256||
       !packagedBytes.equals(source)!==r.strippedSourceTransaction)
      issues.push(issue('FINAL_231_STAGED_HASH_MISMATCH',name));
     if(gitBlob(packagedBytes)!==r.gitBlob)
      issues.push(issue('FINAL_231_SOURCE_GIT_BLOB_MISMATCH',name));
    }
   }catch(e){issues.push(issue('FINAL_231_SOURCE_UNAVAILABLE',path));}
  }
 }
 if(all.size!==231)issues.push(issue('FINAL_231_UNIQUE_SOURCE_COUNT_INVALID',String(all.size)));
 return issues;
}

export function reconcile231(manifest,roster,load,readSource,now=Date.now()){
 const issues=validate231Proposal(manifest,readSource);
 if(roster?.schemaVersion!==1||!Array.isArray(roster.installations)||
    !roster.installations.length)
  issues.push(issue('INSTALLATION_ROSTER_MISSING','Requires nonempty complete roster'));
 if(roster?.inventoryDeclaredComplete!==true)
  issues.push(issue('INSTALLATION_CENSUS_NOT_ATTESTED','Owner must attest every actually deployed Billing PostgreSQL installation (if any beyond canonical), including offline installations; legacy POSNEXT/Dealer branch names alone are not installations'));
 if(roster?.allInstallationsInspected!==true)
  issues.push(issue('NOT_ALL_INSTALLATIONS_INSPECTED','Fresh authorized raw checksum evidence required for each installation'));
 if(!Array.isArray(roster?.unenumeratedInstallations)||roster.unenumeratedInstallations.length)
  issues.push(issue('UNENUMERATED_INSTALLATIONS_REMAIN','Cannot certify incomplete historical estate'));
 const installations=[];
 const ids=new Set();
 for(const entry of roster?.installations||[]){
  if(!entry||typeof entry.id!=='string'||!ID.test(entry.id)||ids.has(entry.id)||
     typeof entry.evidenceFile!=='string'||!entry.evidenceFile)
  {issues.push(issue('INVALID_OR_DUPLICATE_INSTALLATION','Installation identity invalid'));continue;}
  ids.add(entry.id);
  let findings=[];
  let installedRows=null;
  try{
   const snapshot=load(entry.evidenceFile);
   if(snapshot?.installationId!==entry.id)
    findings.push(issue('INSTALLATION_ID_MISMATCH',entry.id));
   findings.push(...inspectSnapshot(manifest,snapshot,now));
   if(findings.length===0)installedRows=snapshot.rows.length;
  }catch(e){findings.push(issue('READ_ONLY_SNAPSHOT_UNAVAILABLE',entry.id));}
  installations.push({installationId:entry.id,verified:findings.length===0,
    installedRows,findings});
 }
 const technicalReconciliationPassed=issues.length===0&&installations.length>0&&
  installations.every(x=>x.verified);
 return {schemaVersion:1,registeredExpected:87,proposedForward:144,
  proposedTotal:231,technicalReconciliationPassed,issues,installations,
  admission:'A00_OWNER_AND_EXACT_SHA_REVIEW_HOLD',productionSqlAuthorized:false,
  ownerAuthorizationEstablished:false};
}
function resolveEvidence(rosterPath,filename){
 if(isAbsolute(filename)||filename.includes('\0'))throw Error('Unsafe absolute evidence path');
 const folder=realpathSync(dirname(rosterPath));
 const path=resolve(folder,filename),rel=relative(folder,path);
 if(!rel||rel==='..'||rel.startsWith('../')||isAbsolute(rel))
  throw Error('Evidence path outside provided roster');
 const actual=realpathSync(path),real=relative(folder,actual);
 if(!real||real==='..'||real.startsWith('../')||isAbsolute(real))
  throw Error('Evidence symlink escapes roster directory');
 return JSON.parse(readFileSync(actual,'utf8'));
}
function readPinned(path){
 if(isAbsolute(path)||!path.startsWith('sql/'))throw Error('Invalid SQL source path');
 const real=resolve(root,path);
 if(!real.startsWith(join(root,'sql')+'/'))throw Error('Outside SQL source directory');
 return readFileSync(real);
}
function main(){
 assert.equal(process.argv.length,3,'Usage: node scripts/a00-v1-231-reconcile-installations-offline.mjs ROSTER.json');
 const rosterPath=resolve(process.argv[2]);
 const manifest=JSON.parse(readFileSync(REVIEW,'utf8'));
 const roster=JSON.parse(readFileSync(rosterPath,'utf8'));
 const result=reconcile231(manifest,roster,f=>resolveEvidence(rosterPath,f),readPinned);
 process.stdout.write(JSON.stringify(result,null,2)+'\n');
 if(!result.technicalReconciliationPassed)process.exitCode=2;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main();
