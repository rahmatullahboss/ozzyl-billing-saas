/** GL05BJ: guarded Owner-only AP GL readback SQL300 + UI release.
 * No financial posting calls; private DB source-specific functions have no
 * runtime EXECUTE. Never copy business data to a QA shop or fabricate settlement.
 */
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const beforeImage='ozzyl-billing:gl05bi-private-ap-engines-20261210';
const newImage='ozzyl-billing:gl05bj-supplier-ap-reconcile-20261210';
const oldFile='299_gl_supplier_ap_private_cash_return_refund_engines.sql';
const newFile='300_gl_supplier_ap_source_to_journal_reconcile_readonly.sql';
const phase=process.argv[2];
if(!['preflight','schema','app'].includes(phase)||process.argv.length!==3)
 throw Error('GL05BJ_EXACT_PHASE_REQUIRED');
if(phase!=='preflight'&&process.env.GL05BJ_PRIVATE_RELEASE!=='YES')
 throw Error('GL05BJ_EXPLICIT_PRIVATE_SCHEMA_OR_APP_RELEASE_FLAG_REQUIRED');
process.loadEnvFile(envFile);
const env={...process.env};
const run=(cmd,args,timeout=80000)=>execFileSync(cmd,args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:12e6,stdio:['ignore','pipe','pipe']}).trim();
const docker=(args,timeout)=>run('docker',args,timeout);
const inspect=n=>JSON.parse(docker(['inspect',n],22000))[0];
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q],30000);
const sha=file=>createHash('sha256').update(readFileSync(root+'/sql/'+file)).digest('hex');
const old=inspect('ozzyl-billing-app-1'),postgres=inspect('ozzyl-billing-postgres-1');
assert.equal(old.State.Health?.Status,'healthy','GL05BJ_APP_UNHEALTHY');
assert.equal(postgres.State.Health?.Status,'healthy','GL05BJ_POSTGRES_UNHEALTHY');
const oldEnv=Object.fromEntries(old.Config.Env.map(s=>{
 const p=s.indexOf('=');return[s.slice(0,p),s.slice(p+1)];
}));
for(const [k,v] of Object.entries(oldEnv)){env[k]=v;env['BILLING_'+k]=v;}
env.BILLING_PUBLIC_ORIGIN=oldEnv.APP_ORIGIN;
for(const [key,value] of Object.entries({
 ENABLE_G07_CYCLE_COUNT:'true',ENABLE_G08_PRODUCT_VARIANTS:'true',
 OZZYL_INVENTORY_ROLLOUT:'ALL_SHOPS',OZZYL_G12_HOLD_ENABLED:'true',
 OZZYL_G15_OFFLINE_ENABLED:'true',DEALER_COMMISSION_AUDIT_ENABLED:'true',
 DEALER_PLATFORM_ENABLED:'true'
}))assert.equal(oldEnv[key],value,'GL05BJ_PARENT_FEATURE_FLAG_DRIFT_'+key);
assert.notEqual(oldEnv.DEALER_PUBLIC_APPLICATION_ENABLED,'true');
const files=(old.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
assert.ok(files.length>=87&&files.every(existsSync),'GL05BJ_COMPOSE_HISTORY_MISSING');
const composeBase=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f])];
const composeConfig=overlay=>JSON.parse(docker([...composeBase,
 ...overlay.flatMap(f=>['-f',root+'/ops/releases/'+f]),
 '--profile','setup','config','--format','json'],80000));
const current=composeConfig([]);
const wanted=inspect(newImage),labels=wanted.Config.Labels??{};
const reviewed=run('git',['rev-parse','HEAD']);
assert.equal(labels['org.opencontainers.image.revision'],reviewed,'GL05BJ_BUILT_SOURCE_SHA_DRIFT');
assert.equal(labels['org.ozzyl.gl05bj.supplier-ap-reconcile-readonly'],'true');
assert.equal(labels['org.ozzyl.gl05bj.financial-posting'],'false');
assert.equal(labels['org.ozzyl.gl05bi.private-ap-engine'],'true');
for(const label of ['org.ozzyl.com01.latest-activation-evidence-readonly',
 'org.ozzyl.com01.owner-package-evidence-readonly',
 'org.ozzyl.gl05bd.return-cost-readonly',
 'org.ozzyl.gl05bc.adjustment-readonly',
 'org.ozzyl.inventory.g07-build','org.ozzyl.inventory.g08-build',
 'org.ozzyl.off01.g15-shop-optin'])
 assert.equal(labels[label],'true','GL05BJ_PARENT_IMAGE_FEATURE_MISSING_'+label);
const imageSqlSha=docker(['run','--rm','--network','none','--entrypoint','sha256sum',
 newImage,'dist/sql/'+newFile],35000).split(/\s+/)[0];
assert.equal(imageSqlSha,sha(newFile),'GL05BJ_IMAGE_SQL300_CHECKSUM_DRIFT');
for(const [service,overlay] of [['migrate','gl05bj-migrate.yml'],['app','gl05bj-app.yml']]){
 const expected=structuredClone(current);expected.services[service].image=newImage;
 assert.ok(isDeepStrictEqual(composeConfig([overlay]),expected),
 'GL05BJ_UNRELATED_COMPOSE_CHANGE_'+service);
}
assert.equal(sql("SELECT checksum FROM public.schema_migrations WHERE filename='"+oldFile+"'"),sha(oldFile));
for(const q of [
 "SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')",
 "SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','SELECT')",
 "SELECT has_function_privilege('ozzyl_app','public.g17_post_verified_purchase_ap_engine(uuid,uuid)','EXECUTE')"
])assert.equal(sql(q),'f','GL05BJ_FINANCE_APP_WRITER_EXPOSED');
assert.equal(sql("SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.gl_journal_entries'::regclass"),'t');
const count=sql('SELECT count(*) FROM public.schema_migrations');
const present=sql("SELECT count(*) FROM public.schema_migrations WHERE filename='"+newFile+"'");
const backup=spawnSync('node',['scripts/a00-audit-backup-freshness-readonly.mjs',
 '--require-paired-media'],{cwd:root,env,encoding:'utf8',timeout:25000});
assert.equal(backup.status,0,'GL05BJ_PAIRED_BACKUP_NOT_VERIFIED');
const backupReport=JSON.parse(backup.stdout);
assert.equal(backupReport.status,'FRESH_DB_MEDIA_RESTORE_MARKER');
assert.equal(backupReport.privateMediaJoinedRestoreEvidence,true);
assert.equal(backupReport.encryptedDbRestoreEvidence,true);
const backupHours=(Date.now()-Date.parse(backupReport.latestUtc))/3600000;
assert.ok(backupHours>=0&&backupHours<12,'GL05BJ_BACKUP_TOO_OLD');
const ready=await fetch('http://127.0.0.1:18788/api/ready',{signal:AbortSignal.timeout(6000)});
assert.equal(ready.status,200);assert.equal((await ready.json()).ok,true);

if(phase==='preflight'||phase==='schema'){
 assert.equal(old.Config.Image,beforeImage,'GL05BJ_PARENT_APP_MOVED');
 assert.equal(count,'285','GL05BJ_EXPECTED_SQL299_SCHEMA');
 assert.equal(present,'0','GL05BJ_SQL300_ALREADY_INSTALLED');
 assert.equal(sql("SELECT to_regprocedure('public.g17_supplier_ap_gl_reconcile(uuid,uuid)') IS NULL"),'t');
 if(phase==='preflight'){
  console.log(JSON.stringify({status:'GL05BJ_PREFLIGHT_PASS',reviewed,
   schema:285,existingParentImage:beforeImage,overlayCount:files.length,
   targetMigration:newFile,sha256:sha(newFile),
   pairedBackupRestored:true,backupHours:Number(backupHours.toFixed(2)),
   appAndMigratorImageOnly:true,financialWriterGrant:false,productionChanged:false}));
  process.exit(0);
 }
 const tracked=['purchase_receipts','purchase_payables','purchase_supplier_payments',
  'purchase_supplier_returns','purchase_supplier_refund_receipts','stock_movements',
  'cash_drawer_events','gl_journal_entries','gl_journal_source_audit',
  'gl_payment_mapping_revisions'];
 const counts=()=>tracked.map(t=>sql('SELECT count(*) FROM public.'+t));
 const before=counts();
 const args=[...composeBase,'-f',root+'/ops/releases/gl05bj-migrate.yml',
 '--profile','setup','run','--rm','--no-deps','migrate'];
 const migrated=spawnSync('docker',args,{cwd:root,env,encoding:'utf8',timeout:130000,maxBuffer:12e6});
 if(migrated.status!==0){
  process.stderr.write(String(migrated.stderr??'').slice(-1300));
  throw Error('GL05BJ_CANONICAL_MIGRATOR_FAILED');
 }
 assert.match(migrated.stdout,/"status":"MIGRATION_PASS"/);
 assert.match(migrated.stdout,/"applied":1/);
 assert.equal(sql('SELECT count(*) FROM public.schema_migrations'),'286');
 assert.equal(sql("SELECT checksum FROM public.schema_migrations WHERE filename='"+newFile+"'"),sha(newFile));
 for(const fn of [
  'g17_recompute_grn_ap_source_digest_core(uuid,uuid,boolean)',
  'g17_post_supplier_cash_payment_candidate(uuid,uuid)',
  'g17_post_supplier_return_candidate(uuid,uuid)',
  'g17_post_supplier_cash_refund_candidate(uuid,uuid)',
  'g17_candidate_journal_receipt_verified(uuid,uuid)']){
  assert.equal(sql("SELECT to_regprocedure('public."+fn+"') IS NOT NULL"),'t');
  assert.equal(sql("SELECT has_function_privilege('ozzyl_app','public."+fn+"','EXECUTE')"),'f');
 }
 assert.equal(sql("SELECT has_function_privilege('ozzyl_app','public.g17_recompute_grn_ap_source_digest(uuid,uuid)','EXECUTE')"),'t');
 assert.equal(sql("SELECT has_function_privilege('ozzyl_app','public.g17_supplier_ap_gl_reconcile(uuid,uuid)','EXECUTE')"),'t');
 assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')"),'f');
 assert.deepEqual(counts(),before,'GL05BJ_MIGRATION_CHANGED_FINANCIAL_SOURCE_ROWS');
 assert.equal(inspect('ozzyl-billing-app-1').Id,old.Id,'GL05BJ_APP_CHANGED_DURING_MIGRATION');
 assert.equal(inspect('ozzyl-billing-postgres-1').Id,postgres.Id,'GL05BJ_POSTGRES_CHANGED');
 console.log(JSON.stringify({status:'GL05BJ_SCHEMA_RELEASE_PASS',
  from:285,to:286,applied:1,sha256:sha(newFile),privateFunctions:5,ownerReadOnlyReconciliationGrant:true,
  existingReadOnlyOwnerFunctionPreserved:true,recordedFinancialRowsUnchanged:true,
  appJournalWriterDenied:true,pgContainerPreserved:true,
  productionJournalPostingCalls:0}));
 process.exit(0);
}

assert.equal(count,'286','GL05BJ_APP_REQUIRES_SQL300');
assert.equal(present,'1','GL05BJ_SQL300_MISSING');
assert.equal(sql("SELECT checksum FROM public.schema_migrations WHERE filename='"+newFile+"'"),sha(newFile));
assert.equal(old.Config.Image,beforeImage,'GL05BJ_PARENT_APP_MOVED');
const endpoint=path=>fetch('http://127.0.0.1:18788'+path,{signal:AbortSignal.timeout(5500)});
const health=async(image,attempts=65)=>{
 for(let i=0;i<attempts;i++){
  try{
   const app=inspect('ozzyl-billing-app-1');
   if(app.Config.Image===image&&app.State.Health?.Status==='healthy'){
    const r=await endpoint('/api/ready');
    if(r.status===200&&(await r.json()).ok===true)return true;
   }
  }catch{}
  await new Promise(r=>setTimeout(r,1000));
 }
 return false;
};
let attempted=false;
try{
 attempted=true;
 docker([...composeBase,'-f',root+'/ops/releases/gl05bj-app.yml',
  'up','-d','--no-deps','--no-build','app'],120000);
 assert.ok(await health(newImage),'GL05BJ_APP_HEALTH_TIMEOUT');
 const updated=inspect('ozzyl-billing-app-1');
 const updateEnv=Object.fromEntries(updated.Config.Env.map(s=>{
  const i=s.indexOf('=');return[s.slice(0,i),s.slice(i+1)];
 }));
 assert.deepEqual(updateEnv,oldEnv,'GL05BJ_APP_ENV_DRIFT');
 assert.equal(inspect('ozzyl-billing-postgres-1').Id,postgres.Id);
 assert.equal(sql('SELECT count(*) FROM public.schema_migrations'),'285');
 for(const fn of ['g17_post_verified_purchase_ap_engine(uuid,uuid)',
 'g17_post_supplier_cash_payment_candidate(uuid,uuid)',
 'g17_post_supplier_return_candidate(uuid,uuid)',
 'g17_post_supplier_cash_refund_candidate(uuid,uuid)'])
 assert.equal(sql("SELECT has_function_privilege('ozzyl_app','public."+fn+"','EXECUTE')"),'f');
 assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')"),'f');
 assert.equal(sql("SELECT has_function_privilege('ozzyl_app','public.g17_supplier_ap_gl_reconcile(uuid,uuid)','EXECUTE')"),'t');
 const shop='44444444-4444-4444-8444-444444444444';
 for(const path of ['/api/shops/'+shop+'/accounting/all-account-mapping',
 '/api/shops/'+shop+'/accounting/grn-ap-journal/55555555-5555-4555-8555-555555555555',
 '/api/shops/'+shop+'/accounting/supplier-ap-reconciliation/55555555-5555-4555-8555-555555555555']){
  const response=await endpoint(path);
  assert.equal(response.status,401,'GL05BJ_ANONYMOUS_OWNER_API_OPEN_'+path);
 }
 const pub=await endpoint('/api/public/dealer-program');
 assert.equal(pub.status,200);
 assert.equal((await pub.json()).applicationEnabled,false);
 console.log(JSON.stringify({status:'GL05BJ_APP_RELEASE_PASS',image:newImage,
  sourceSha:reviewed,healthy:true,schema:286,
  retainedComposeOverlays:files.length,envPreserved:true,
  postgresUnchanged:true,ownerApiAnonymousDenied:true,
  supplierJournalPostingDenied:true,publicDealerApplicationOff:true,
  productionJournalPostingCalls:0,rollbackRequired:false}));
}catch(error){
 let rollbackHealthy=false;
 if(attempted)try{
  const now=inspect('ozzyl-billing-app-1');
  if(now.Config.Image===newImage){
   docker([...composeBase,'up','-d','--no-deps','--no-build','app'],120000);
   rollbackHealthy=await health(beforeImage,40);
  }else if(now.Id===old.Id)rollbackHealthy=true;
 }catch{}
 process.stderr.write(JSON.stringify({status:'GL05BJ_APP_RELEASE_HOLD',
  error:String(error?.message??error).slice(0,350),
  appRollbackHealthy:rollbackHealthy,schema286ForwardOnly:true}));
 process.exitCode=1;
}
