/** GL05BN app-only release: Owner mapping readiness + fiscal mock QA repair.
 * No migration, no finance source/journal changes, no posting permission.
 */
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const original='ozzyl-billing:gl05bk-owner-mapping-readiness-20261210';
const target='ozzyl-billing:gl05bn-receipt-picker-20261211';
const phase=process.argv[2];
if(!['preflight','app'].includes(phase)||process.argv.length!==3)
 throw Error('GL05BN_PHASE_MUST_BE_PREFLIGHT_OR_APP');
if(phase==='app'&&process.env.GL05BN_APP_ONLY_RELEASE!=='YES')
 throw Error('GL05BN_EXPLICIT_APP_ONLY_RELEASE_FLAG_REQUIRED');
process.loadEnvFile(envFile);
const env={...process.env};
const run=(program,args,timeout=60000)=>execFileSync(program,args,{
 cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout,maxBuffer:12e6}).trim();
const docker=(args,timeout)=>run('docker',args,timeout);
const inspect=n=>JSON.parse(docker(['inspect',n],20000))[0];
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql',
 '-X','-qAt','-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q],20000);
const localHash=file=>createHash('sha256').update(readFileSync(root+'/sql/'+file)).digest('hex');
const app=inspect('ozzyl-billing-app-1');
const pg=inspect('ozzyl-billing-postgres-1');
assert.equal(app.State.Health?.Status,'healthy','GL05BN_PARENT_APP_UNHEALTHY');
assert.equal(pg.State.Health?.Status,'healthy','GL05BN_POSTGRES_UNHEALTHY');
assert.equal(app.Config.Image,original,'GL05BN_PARENT_APP_IMAGE_DRIFT');
const oldEnv=Object.fromEntries(app.Config.Env.map(e=>{
 const i=e.indexOf('=');return[e.slice(0,i),e.slice(i+1)];
}));
for(const [k,v] of Object.entries(oldEnv)){env[k]=v;env['BILLING_'+k]=v;}
env.BILLING_PUBLIC_ORIGIN=oldEnv.APP_ORIGIN;
for(const [key,value] of Object.entries({
 ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true',
 OZZYL_INVENTORY_ROLLOUT:'ALL_SHOPS',OZZYL_G12_HOLD_ENABLED:'true',
 OZZYL_G15_OFFLINE_ENABLED:'true',DEALER_COMMISSION_AUDIT_ENABLED:'true',
 DEALER_PLATFORM_ENABLED:'true'
}))assert.equal(oldEnv[key],value,'GL05BN_FEATURE_FLAG_DRIFT_'+key);
assert.notEqual(oldEnv.DEALER_PUBLIC_APPLICATION_ENABLED,'true');
const files=(app.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
assert.ok(files.length>=92&&files.every(existsSync),'GL05BN_COMPOSE_HISTORY_MISSING');
const base=['compose','--env-file',envFile,...files.flatMap(x=>['-f',x])];
// A once-deployed Compose stack is NOT reconstructible from file names alone.
// Deleted worktrees may be restored from a later, materially different commit.
// Require the exact effective service hash of the currently healthy app before
// any rollout, even if a locally reconstructed config differs only in image.
const effectiveHash=docker([...base,'--profile','setup','config','--hash','app'],75000)
 .match(/[a-f0-9]{64}/)?.[0]??null;
assert.equal(effectiveHash,app.Config.Labels?.['com.docker.compose.config-hash'],
 'GL05BN_PARENT_COMPOSE_CONFIG_HASH_DRIFT');
const parsed=add=>JSON.parse(docker([...base,...add.flatMap(x=>['-f',root+'/ops/releases/'+x]),
 '--profile','setup','config','--format','json'],75000));
const current=parsed([]);
const next=structuredClone(current);next.services.app.image=target;
assert.ok(isDeepStrictEqual(parsed(['gl05bn-app.yml']),next),
 'GL05BN_UNEXPECTED_COMPOSE_CHANGE');
const newImage=inspect(target),labels=newImage.Config.Labels??{};
const sha=run('git',['rev-parse','HEAD']);
assert.equal(labels['org.opencontainers.image.revision'],sha,'GL05BN_SOURCE_PIN_DRIFT');
assert.equal(labels['org.ozzyl.gl05bn.receipt-picker'],'true');
assert.equal(labels['org.ozzyl.gl05bk.owner-mapping-readiness'],'true');
assert.equal(labels['org.ozzyl.gl05bn.financial-posting'],'false');
assert.equal(labels['org.ozzyl.gl05bj.supplier-ap-reconcile-readonly'],'true');
assert.equal(labels['org.ozzyl.gl05bi.private-ap-engine'],'true');
for(const label of ['org.ozzyl.com01.latest-activation-evidence-readonly',
 'org.ozzyl.inventory.g07-build','org.ozzyl.inventory.g08-build',
 'org.ozzyl.off01.g15-shop-optin'])
 assert.equal(labels[label],'true','GL05BN_FEATURE_IMAGE_DRIFT_'+label);
const sql300='300_gl_supplier_ap_source_to_journal_reconcile_readonly.sql';
assert.equal(sql("SELECT count(*) FROM public.schema_migrations"),'286','GL05BN_SCHEMA_VERSION_DRIFT');
assert.equal(sql("SELECT checksum FROM public.schema_migrations WHERE filename='"+sql300+"'"),
 localHash(sql300),'GL05BN_SQL300_CHECKSUM_DRIFT');
const originalSourceHash=docker(['run','--rm','--network','none',
 '--entrypoint','sha256sum',target,'dist/sql/'+sql300],35000).split(/\s+/)[0];
assert.equal(originalSourceHash,localHash(sql300),'GL05BN_IMAGE_SCHEMA_SOURCE_DRIFT');
for(const q of [
 "SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')",
 "SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','SELECT')",
 "SELECT has_function_privilege('ozzyl_app','public.g17_post_supplier_return_candidate(uuid,uuid)','EXECUTE')",
 "SELECT has_function_privilege('ozzyl_app','public.g17_post_supplier_cash_refund_candidate(uuid,uuid)','EXECUTE')",
 "SELECT has_function_privilege('ozzyl_app','public.g17_post_supplier_cash_payment_candidate(uuid,uuid)','EXECUTE')"
])assert.equal(sql(q),'f','GL05BN_FINANCE_RUNTIME_WRITER_UNSAFE_'+q);
assert.equal(sql("SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.gl_journal_entries'::regclass"),'t');
const snapshots=[
 'purchase_receipts','purchase_payables','purchase_supplier_payments',
 'purchase_supplier_returns','purchase_supplier_refund_receipts',
 'gl_journal_entries','gl_journal_source_audit','gl_payment_mapping_revisions'
];
const countRows=()=>snapshots.map(t=>sql('SELECT count(*) FROM public.'+t));
const before=countRows();
const backup=spawnSync('node',['scripts/a00-audit-backup-freshness-readonly.mjs',
 '--require-paired-media'],{cwd:root,env,encoding:'utf8',timeout:25000});
assert.equal(backup.status,0,'GL05BN_BACKUP_RESTORE_EVIDENCE_MISSING');
const proof=JSON.parse(backup.stdout);
assert.equal(proof.status,'FRESH_DB_MEDIA_RESTORE_MARKER');
assert.equal(proof.privateMediaJoinedRestoreEvidence,true);
assert.equal(proof.encryptedDbRestoreEvidence,true);
const hours=(Date.now()-Date.parse(proof.latestUtc))/3600000;
assert.ok(hours>=0&&hours<12,'GL05BN_BACKUP_FRESHNESS_GATE');
const get=path=>fetch('http://127.0.0.1:18788'+path,{signal:AbortSignal.timeout(6000)});
const isReady=async(image,max=65)=>{
 for(let i=0;i<max;i++){
  try{
   const x=inspect('ozzyl-billing-app-1');
   if(x.Config.Image===image&&x.State.Health?.Status==='healthy'){
    const r=await get('/api/ready');
    if(r.status===200&&(await r.json()).ok===true)return true;
   }
  }catch{}
  await new Promise(r=>setTimeout(r,1000));
 }
 return false;
};
assert.ok(await isReady(original,1),'GL05BN_PARENT_API_NOT_READY');
if(phase==='preflight'){
 console.log(JSON.stringify({status:'GL05BN_PREFLIGHT_PASS',reviewedSha:sha,
  schema:286,previousImage:original,newImage:target,overlayCount:files.length,
  exactAppOnlyComposeDiff:true,backupRestoreVerified:true,backupAgeHours:+hours.toFixed(2),
  financeRuntimePostingDenied:true,productionChanged:false}));
 process.exit(0);
}
let attempted=false;
try{
 attempted=true;
 docker([...base,'-f',root+'/ops/releases/gl05bn-app.yml',
  'up','-d','--no-deps','--no-build','app'],120000);
 assert.ok(await isReady(target),'GL05BN_NEW_APP_NOT_READY');
 const installed=inspect('ozzyl-billing-app-1');
 const envNext=Object.fromEntries(installed.Config.Env.map(e=>{
  const i=e.indexOf('=');return[e.slice(0,i),e.slice(i+1)];
 }));
 assert.deepEqual(envNext,oldEnv,'GL05BN_ENV_CHANGED');
 assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'GL05BN_PG_CONTAINER_CHANGED');
 assert.equal(sql('SELECT count(*) FROM public.schema_migrations'),'286');
 assert.deepEqual(countRows(),before,'GL05BN_AP_FINANCE_DATA_CHANGED');
 for(const q of [
 "SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')",
 "SELECT has_function_privilege('ozzyl_app','public.g17_post_supplier_return_candidate(uuid,uuid)','EXECUTE')"
 ])assert.equal(sql(q),'f');
 const shop='44444444-4444-4444-8444-444444444444';
 for(const endpoint of [
 '/api/shops/'+shop+'/accounting/all-account-mapping',
 '/api/shops/'+shop+'/accounting/supplier-ap-receipts',
 '/api/shops/'+shop+'/accounting/supplier-ap-reconciliation/55555555-5555-4555-8555-555555555555'
 ]){
  const response=await get(endpoint);
  assert.equal(response.status,401,'GL05BN_ANONYMOUS_OWNER_ENDPOINT_OPEN_'+endpoint);
 }
 const dealer=await get('/api/public/dealer-program');
 assert.equal(dealer.status,200);
 assert.equal((await dealer.json()).applicationEnabled,false);
 console.log(JSON.stringify({status:'GL05BN_APP_RELEASE_PASS',image:target,
  sourceSha:sha,schema:286,healthy:true,overlayCount:files.length,
  envPreserved:true,pgContainerUnchanged:true,financeDataUnchanged:true,
  ownerEndpointsAnonymousDenied:true,financialPostingOff:true,
  productionJournalPostingCalls:0,rollbackRequired:false}));
}catch(e){
 let rolledBack=false;
 if(attempted)try{
  const now=inspect('ozzyl-billing-app-1');
  if(now.Config.Image===target){
   docker([...base,'up','-d','--no-deps','--no-build','app'],120000);
   rolledBack=await isReady(original,40);
  }else if(now.Id===app.Id)rolledBack=true;
 }catch{}
 process.stderr.write(JSON.stringify({status:'GL05BN_APP_HOLD',
  error:String(e?.message??e).slice(0,300),rollbackHealthy:rolledBack}));
 process.exitCode=1;
}
