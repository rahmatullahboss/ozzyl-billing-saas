/**
 * Agent6 complete V1 G11/G12/G13 source-coverage proposal.
 * Read-only by default; --build writes reviewed JSON in this task worktree;
 * --stage writes ONLY a disposable /tmp/ozzyl-agent6-* SQL tree.
 * Never changes src/migration-manifest.ts, registered SQL or a database.
 */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,readdirSync,existsSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,join,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {verifyPinnedG11Sources} from './g11-forward-admission-gap.mjs';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const bytes=p=>readFileSync(join(root,p));
const sha=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const oldPath='docs/coordination/tasks/AGENT6-FINANCE-CORRECTED-FORWARD-MANIFEST-20261126.json';
const outPath='docs/coordination/tasks/AGENT6-COMPLETE-V1-FORWARD-MANIFEST-20261126.json';
const reviewPath='docs/coordination/tasks/AGENT6-COMPLETE-V1-OMITTED-SQL-REVIEW-20261126.json';
const old=JSON.parse(bytes(oldPath));
assert.notEqual(process.env.NODE_ENV,'production');
assert.equal(old.registered.length,87);
assert.equal(old.forward.length,135);
assert.equal(old.targetRange.last,236);
assert.equal(old.productionSqlAuthorized,false);
assert.equal(old.a00NumberReservationApproved,false);
verifyPinnedG11Sources();

const add=[
 ['sql/candidates/agent09l_rewards_unreserved.sql','G11_LOYALTY'],
 ['sql/candidates/agent09l_pricing_unreserved.sql','G11_PRICING_AFTER_LOYALTY'],
 ['sql/candidates/g11_coupon_eligibility_unreserved.sql','G11_COUPON_AFTER_LEDGER_065'],
 ['sql/candidates/agent09m_g11_marketing_campaigns.sql','G11_MARKETING_SCHEMA_PROVIDER_OFF'],
 ['sql/candidates/agent09m_g11_verified_marketing_m4.sql','G11_MARKETING_M4_PROVIDER_OFF'],
 ['sql/candidates/agent09m_g11_campaign_completion_m5.sql','G11_MARKETING_M5_PROVIDER_OFF'],
 ['sql/candidates/070_g12_held_carts.sql','G12_HELD_CARTS_AUTH_SESSION'],
 ['sql/074_g13_manual_settlement_reconciliation.sql','G13_MANUAL_UNVERIFIED_RECONCILIATION']
];
const exceptions=[
 ['sql/candidates/102_g10_non_cash_exchange_allocation.sql','DUPLICATE_BYTES','sql/candidates/079_g10_non_cash_exchange_allocation.sql'],
 ['sql/candidates/UNNUMBERED_auth_p0_session_delete_lockdown.sql','SEMANTIC_DUPLICATE_COMMENTS_ONLY','sql/086_auth_session_delete_lockdown.sql'],
 ['sql/candidates/pos-elec05-electronics-serial.sql','DUPLICATE_BYTES','sql/097_electronics_serial.sql'],
 ['sql/candidates/pos_emi_01_forward_only_UNNUMBERED.sql','DUPLICATE_BYTES','sql/095_showroom_emi.sql'],
 ['sql/candidates/pos_invoice_03_customer_shares.sql','DUPLICATE_BYTES','sql/096_customer_invoice_shares.sql'],
 ['sql/candidates/pos_sms_04_share_links_nonrevoking_UNNUMBERED.sql','DUPLICATE_BYTES','sql/098_customer_invoice_nonrevoking_links.sql'],
 ['sql/candidates/pos_sms_04_forward_only_UNNUMBERED.sql','DUPLICATE_BYTES','sql/099_pos_transactional_sms.sql'],
 ['sql/candidates/g12_held_carts_forward_only.sql','RETIRED_INSECURE_DRAFT','sql/candidates/070_g12_held_carts.sql'],
 ['sql/candidates/g16_original_manual_drawer_authority_UNNUMBERED.sql','RETIRED_ALTERNATE_FINANCIAL_WRITER','proposed:220'],
 ['sql/candidates/agent3_g16_partial_refund_method_repair_UNNUMBERED.sql','FINANCE_ALTERNATE_AGENT3_REVIEW','proposed:236'],
 ['sql/candidates/pos_sms_04_restricted_roles_UNNUMBERED.sql','SMS_DEFERRED_DIVERGENT_ACL','sql/100_pos_sms_restricted_roles.sql'],
 ['sql/candidates/a00_sealed_loose_return_compat_UNNUMBERED.sql','SERIAL_CUSTODY_SEMANTIC_REVIEW','effective numbered pack/return writers'],
 ['sql/candidates/agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql','COGS_PHARMACY_SEMANTIC_REVIEW','effective numbered claim/salvage writer'],
 ['sql/candidates/serial_p0_g16_exact_partial_return_UNNUMBERED.sql','SERIAL_CUSTODY_SEMANTIC_REVIEW','effective numbered partial return writer'],
 ['sql/candidates/serial_p0_g16_nonstock_disposition_UNNUMBERED.sql','COGS_DISPOSITION_SEMANTIC_REVIEW','effective numbered nonstock disposition'],
 ['sql/candidates/serial_p0_joint_nonstock_disposition_UNNUMBERED.sql','COGS_DISPOSITION_SEMANTIC_REVIEW','effective numbered nonstock disposition'],
 ['sql/candidates/serial_p0_joint_partial_nonstock_UNNUMBERED.sql','COGS_DISPOSITION_SEMANTIC_REVIEW','effective numbered partial nonstock writer'],
 ['sql/candidates/serial_p0_sealed_sale_custody_UNNUMBERED.sql','SERIAL_CUSTODY_SEMANTIC_REVIEW','effective numbered sealed sale writer']
];
const norm=b=>b.toString('utf8').split(/\r?\n/).map(x=>x.replace(/--.*$/,'').trim()).filter(Boolean).join('\n');
const all=['sql/074_g13_manual_settlement_reconciliation.sql',...readdirSync(join(root,'sql/candidates'))
  .filter(x=>x.endsWith('.sql')).map(x=>'sql/candidates/'+x)];
const seen=new Set([...old.registered.map(x=>x.path),...old.forward.map(x=>x.sourcePath)]);
const omitted=all.filter(x=>!seen.has(x)).sort();
const expected=[...add.map(x=>x[0]),...exceptions.map(x=>x[0])].sort();
assert.equal(omitted.length,26,'Source coverage count changed; re-audit before building');
assert.deepEqual(omitted,expected,'Source paths changed; review individually before building');

const names=b=>[...new Set([...b.toString('utf8').matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?([a-z_][a-z_0-9]*)\s*\(/ig)].map(x=>x[1].toLowerCase()))];
const allStagedNames=new Map();
for(const e of old.forward){
  for(const name of names(bytes(e.sourcePath))) {
    const arr=allStagedNames.get(name)||[];
    arr.push(e.proposedNumber);
    allStagedNames.set(name,arr);
  }
}
const review=[];
for(const path of omitted){
 const b=bytes(path);
 const append=add.find(x=>x[0]===path),exception=exceptions.find(x=>x[0]===path);
 assert.ok(Boolean(append)!==Boolean(exception));
 const row={path,sha256:sha(b),gitBlob:blob(b),bytes:b.length,
   disposition:append?'ADD_TO_QA_ONLY_FORWARD_PACKET':exception[1],
   evidence:append?append[1]:exception[2],
   declaredFunctions:names(b),
   overlappingNumberedWriterNames:names(b).filter(name=>allStagedNames.has(name))
     .map(name=>({name,numbers:allStagedNames.get(name)}))
 };
 if(exception?.[1]==='DUPLICATE_BYTES'){
   assert.ok(bytes(exception[2]).equals(b),'Nonidentical duplicate requires review: '+path);
   row.exactByteIdentityVerified=true;
 }
 if(exception?.[1]==='SEMANTIC_DUPLICATE_COMMENTS_ONLY'){
   assert.equal(norm(b),norm(bytes(exception[2])),'Auth SQL is not comment-only duplicate');
   row.commentFreeStatementIdentityVerified=true;
 }
 if(exception?.[1]==='RETIRED_INSECURE_DRAFT'){
   assert.match(b.toString('utf8'),/RETIRED — DO NOT APPLY/);
   assert.match(b.toString('utf8'),/shop-only RLS/);
   row.retirementMarkerVerified=true;
 }
 if(exception?.[1]==='SMS_DEFERRED_DIVERGENT_ACL'){
   assert.ok(!b.equals(bytes(exception[2])),'Expected divergent ACL candidate');
   row.nonidenticalToRegistered100=true;
 }
 row.authority='A00_REVIEW_REQUIRED_NO_PRODUCTION_SQL';
 review.push(row);
}
const out=old.forward.slice(),previousHash=old.forward.map(x=>x.sha256);
function prepared(path){
 const original=bytes(path);
 const sql=original.toString('utf8');
 const begins=(sql.match(/^BEGIN;\s*$/gm)||[]).length;
 const commits=(sql.match(/^COMMIT;\s*$/gm)||[]).length;
 assert.equal(begins,commits,'Top level SQL transaction mismatch '+path);
 assert.ok(begins<=1,'Nested transaction not safely convertible '+path);
 if(!begins)return original;
 return Buffer.from(sql.replace(/^BEGIN;\s*\r?\n/m,'').replace(/^COMMIT;\s*(?:\r?\n|$)/m,''));
}
for(let i=0;i<add.length;i++){
 const [path,kind]=add[i],original=bytes(path),preparedBytes=prepared(path),n=237+i;
 const stem=basename(path,'.sql').replace(/^\d{3}_/,'').replace(/_UNNUMBERED$/,'')
   .replace(/[^a-zA-Z0-9_]/g,'_').toLowerCase();
 const filename=String(n).padStart(3,'0')+'_agent6_v1_'+stem+'.sql';
 out.push({order:old.registered.length+out.length+1,forwardOrder:out.length+1,
  proposedNumber:n,proposedFilename:filename,sourcePath:path,sha256:sha(preparedBytes),
  gitBlob:blob(preparedBytes),bytes:preparedBytes.length,sourceSha256:sha(original),
  strippedSourceTransaction:!preparedBytes.equals(original),sourceKind:kind,
  admission:'A00_REVIEW_REQUIRED_NOT_ADMITTED'});
}
assert.equal(out.length,143);
assert.ok(out.every((x,i)=>x.proposedNumber===102+i&&x.forwardOrder===i+1));
assert.deepEqual(out.slice(0,135).map(x=>x.sha256),previousHash);
for(const o of old.registered)assert.equal(sha(bytes(o.path)),o.sha256,'Original historical SQL drift '+o.path);
for(const o of old.forward)assert.equal(sha(bytes(o.sourcePath)),o.sourceSha256,'Previous proposal source drift '+o.sourcePath);
const manifest={...old,schemaVersion:1,baseSha:'e8a0deda8f44abb9faefe0c75b08f53e63ae5836',
 reviewDate:'2026-11-26',decision:'ADMISSION_HOLD',
 productionSqlAuthorized:false,a00NumberReservationApproved:false,
 reviewStatus:'SOURCE_COMPLETE_26_PATHS_ACCOUNTED_FINANCE_CUSTODY_REVIEW_REQUIRED',
 targetRange:{first:102,last:244},derivedFrom:oldPath,
 addedV1:{coreG11:3,g12:1,g13:1,marketingSchemaProviderOff:3,added:8,originalOmissions:26,
  excludedDuplicatesRetiredAlternates:18},
 instructions:'QA-only complete-source proposal. Historical 87 + earlier 135 unchanged. A00 solely approves numbering, installed-lineage, finance/serial/COGS semantics and live release. SMS/provider activity remains OFF.',
 registered:old.registered,forward:out};
const fmt=x=>JSON.stringify(x,null,2)+'\n';
const report={auditBase:'e8a0deda8f44abb9faefe0c75b08f53e63ae5836',
 previousCount:222,newCount:230,omittedCount:26,reviewedPaths:review,
 unresolvedSemanticReview:review.filter(x=>/_SEMANTIC_REVIEW$|^FINANCE_ALTERNATE|^SMS_DEFERRED/.test(x.disposition)).map(x=>x.path),
 admitted:false,productionSqlAuthorized:false};
if(process.argv.includes('--build')){
 writeFileSync(join(root,outPath),fmt(manifest));
 writeFileSync(join(root,reviewPath),fmt(report));
}else{
 assert.equal(bytes(outPath).toString('utf8'),fmt(manifest),'Proposal differs; run --build after review');
 assert.equal(bytes(reviewPath).toString('utf8'),fmt(report),'Source review differs; run --build after review');
}
const stageArg=process.argv.find(x=>x.startsWith('--stage='));
if(stageArg){
 const dir=resolve(stageArg.slice('--stage='.length));
 assert.ok(dir.startsWith('/tmp/ozzyl-agent6-'),'Unsafe staging directory');
 const command=spawnSync(process.execPath,['scripts/agent6-finance-successor-222-package.mjs','--stage='+dir],
   {cwd:root,env:{...process.env,NODE_ENV:'test'},encoding:'utf8',timeout:30000});
 assert.equal(command.status,0,command.stderr||command.stdout);
 const staged=JSON.parse(readFileSync(join(dir,'ordered-manifest.json'),'utf8'));
 assert.deepEqual(staged.forward.map(x=>x.sha256),previousHash);
 for(const entry of out.slice(135)){
   writeFileSync(join(dir,'sql',entry.proposedFilename),prepared(entry.sourcePath));
   assert.equal(sha(readFileSync(join(dir,'sql',entry.proposedFilename))),entry.sha256);
 }
 writeFileSync(join(dir,'ordered-manifest.json'),fmt(manifest));
 console.log('AGENT6_V1_230_DISPOSABLE_STAGE_PASS '+JSON.stringify({dir,total:230,added:8}));
}
console.log('AGENT6_V1_COMPLETE_SOURCE_PROPOSAL_PASS '+JSON.stringify({
 historical:87,retainedForward:135,added:8,total:230,omissions:review.length,
 unresolvedSemanticReview:report.unresolvedSemanticReview.length,
 financeAndCustodyPending:true,admission:'HOLD',productionSqlAuthorized:false
}));
