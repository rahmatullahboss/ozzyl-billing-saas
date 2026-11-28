/**
 * A00 V1-232 review-only installed lineage reconciler.
 * Verifies the unchanged reviewed 231 prefix plus the scoped-Owner ACL 246
 * successor; never authorizes or applies SQL. No DB/network access.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,realpathSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {validate231Proposal,reconcile231} from './a00-v1-231-reconcile-installations-offline.mjs';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const evidence='docs/coordination/tasks/';
const proposalFile=join(root,evidence,'A00-G11-OWNER-232-REVIEW-MANIFEST-20261129.json');
const prefixFile=join(root,evidence,'A00-G11-G16-231-REVIEW-MANIFEST-20261127.json');
const issue=(code,details)=>({code,details});
const sha=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const expectedPath='sql/review/a00_g11_marketing_scoped_owner_acl_UNNUMBERED.sql';
const expectedName='246_a00_g11_marketing_scoped_owner_acl.sql';
const HEX=/^[0-9a-f]{64}$/,BLOB=/^[0-9a-f]{40}$/;
function file(path){
 if(typeof path!=='string'||isAbsolute(path)||!path.startsWith('sql/')||
    path.includes('..')||path.includes('\\'))throw Error('INVALID_SQL_SOURCE_PATH');
 const resolved=realpathSync(resolve(root,path));
 if(!resolved.startsWith(join(root,'sql')+'/'))throw Error('SQL_SOURCE_SYMLINK_OUTSIDE_ROOT');
 return readFileSync(resolved);
}
export function validate232Proposal(packet,prefix,readSource=file){
 const issues=validate231Proposal(prefix,readSource);
 if(packet?.schemaVersion!==1||packet.registeredCount!==87||
    packet.registered?.length!==87||packet.forward?.length!==145||
    packet.targetRange?.first!==102||packet.targetRange?.last!==246||
    packet.decision!=='ADMISSION_HOLD'||packet.productionSqlAuthorized!==false||
    packet.a00NumberReservationApproved!==false||
    packet.derivedFrom!=='docs/coordination/tasks/A00-G11-G16-231-REVIEW-MANIFEST-20261127.json')
  issues.push(issue('FINAL_232_PACKET_OR_HOLD_INVALID','87 registered + 145 review-only 102–246 required'));
 if(JSON.stringify(packet?.registered)!==JSON.stringify(prefix?.registered)||
    JSON.stringify(packet?.forward?.slice(0,144))!==JSON.stringify(prefix?.forward))
  issues.push(issue('FINAL_232_HISTORICAL_PREFIX_DRIFT','Never modify original 87 or reviewed 144'));
 const last=packet?.forward?.[144];
 if(!last||last.order!==232||last.forwardOrder!==145||last.proposedNumber!==246||
    last.proposedFilename!==expectedName||last.sourcePath!==expectedPath||
    last.sourceKind!=='A00_G11_MARKETING_SCOPED_OWNER_READ_CORRECTION'||
    last.admission!=='A00_G11_OWNER_AND_INDEPENDENT_REVIEW_NOT_ADMITTED'||
    last.strippedSourceTransaction!==false||!HEX.test(last.sha256||'')||
    !HEX.test(last.sourceSha256||'')||!BLOB.test(last.gitBlob||'')||
    !Number.isSafeInteger(last.bytes))
  issues.push(issue('FINAL_232_G11_SCOPED_OWNER_ENTRY_INVALID','Provisional 246 must be last and unadmitted'));
 try{
  const bytes=readSource(expectedPath);
  const value=sha(bytes);
  if(value!==last?.sha256||value!==last?.sourceSha256||
     bytes.length!==last?.bytes||blob(bytes)!==last?.gitBlob)
   issues.push(issue('FINAL_232_G11_SCOPED_OWNER_SOURCE_DRIFT','Exact staged bytes/SHA/blob required'));
  const sql=bytes.toString('utf8');
  for(const marker of ['GRANT SELECT ON public.pos_sms_owner_membership',
    'REVOKE SELECT ON public.shops,public.memberships',
    'CREATE OR REPLACE FUNCTION public.g11_campaign_insert_owner',
    'G11_MARKETING_OWNER_SCOPE_ACL_UNSAFE'])
   if(!sql.includes(marker))
    issues.push(issue('FINAL_232_G11_SCOPED_OWNER_INVARIANT_MISSING',marker));
 }catch{issues.push(issue('FINAL_232_G11_SOURCE_UNAVAILABLE',expectedPath))}
 const identities=[...(packet?.registered||[]).map(x=>({path:x.path,hash:x.sha256})),
   ...(packet?.forward||[]).map(x=>({path:x.sourcePath,hash:x.sha256}))];
 if(new Set(identities.map(x=>x.path)).size!==232||
    new Set(identities.map(x=>x.hash)).size!==232)
  issues.push(issue('FINAL_232_DUPLICATE_SQL_IDENTITY','All 232 paths and hashes must be distinct'));
 return issues;
}
export function reconcile232(packet,prefix,roster,load,readSource=file,now=Date.now()){
 const prior=reconcile231(prefix,roster,load,readSource,now);
 const currentIssues=validate232Proposal(packet,prefix,readSource);
 const issues=[...prior.issues,...currentIssues];
 return {
  ...prior,registeredExpected:87,proposedForward:145,proposedTotal:232,
  technicalReconciliationPassed:prior.technicalReconciliationPassed&&currentIssues.length===0,
  issues,admission:'A00_G11_246_OWNER_AND_INDEPENDENT_REVIEW_HOLD',
  productionSqlAuthorized:false,ownerAuthorizationEstablished:false
 };
}
function evidenceFile(rosterPath,filename){
 if(isAbsolute(filename)||filename.includes('\0'))throw Error('UNSAFE_EVIDENCE_PATH');
 const folder=realpathSync(dirname(rosterPath));
 const path=realpathSync(resolve(folder,filename)),rel=relative(folder,path);
 if(!rel||rel==='..'||rel.startsWith('../')||isAbsolute(rel))
  throw Error('EVIDENCE_OUTSIDE_ROSTER');
 return JSON.parse(readFileSync(path,'utf8'));
}
function main(){
 assert.equal(process.argv.length,3,'Usage: node scripts/a00-v1-232-reconcile-installations-offline.mjs ROSTER.json');
 const rosterPath=resolve(process.argv[2]);
 const packet=JSON.parse(readFileSync(proposalFile,'utf8'));
 const prefix=JSON.parse(readFileSync(prefixFile,'utf8'));
 const roster=JSON.parse(readFileSync(rosterPath,'utf8'));
 const report=reconcile232(packet,prefix,roster,filename=>evidenceFile(rosterPath,filename));
 process.stdout.write(JSON.stringify(report,null,2)+'\n');
 if(!report.technicalReconciliationPassed)process.exitCode=2;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main();
