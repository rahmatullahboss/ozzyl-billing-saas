/** GL05AY: guarded forward-only SQL287 migration, NO journal execution. */
import{execFileSync,spawnSync}from'node:child_process';
import{readFileSync}from'node:fs';
import{createHash}from'node:crypto';
import assert from'node:assert/strict';
const root='/data/pos/pos-gl05ay-schema-release-20261208';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
process.loadEnvFile(envFile);
if(process.env.GL05AY_SCHEMA_RELEASE!=='YES')
 throw Error('GL05AY_SCHEMA_EXPLICIT_RELEASE_FLAG_REQUIRED');
const pre=spawnSync(process.execPath,[root+'/scripts/gl05ay-live-preflight.mjs'],{
 cwd:root,encoding:'utf8',timeout:95000,maxBuffer:4e6});
assert.equal(pre.status,0,'GL05AY_PREVIOUS_272_PREFLIGHT_NOT_PASSED');
assert.match(pre.stdout,/GL05AY_RESTRICTED_SCHEMA_PREFLIGHT_PASS/);
const env={...process.env};
const docker=(args,timeout=70000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:5e6,
 stdio:['ignore','pipe','pipe']}).trim();
const inspect=name=>JSON.parse(docker(['inspect',name],30000))[0];
const app=inspect('ozzyl-billing-app-1'),db=inspect('ozzyl-billing-postgres-1');
assert.equal(app.Config.Image,'ozzyl-billing:gl05ax-owner-ap-config-only-20261208');
const vars=Object.fromEntries(app.Config.Env.map(s=>{
 const i=s.indexOf('=');return[s.slice(0,i),s.slice(i+1)];
}));
for(const[k,v]of Object.entries(vars)){env[k]=v;env['BILLING_'+k]=v;}
env.BILLING_PUBLIC_ORIGIN=vars.APP_ORIGIN;
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q],30000);
const receiptCount=()=>sql('SELECT count(*) FROM schema_migrations');
assert.equal(receiptCount(),'272');
const tracked=['gl_payment_mapping_revisions','gl_journal_entries',
 'gl_journal_source_audit','purchase_receipts','purchase_payables',
 'purchase_supplier_payments','purchase_supplier_returns'];
const counts=()=>tracked.map(t=>sql('SELECT count(*) FROM public.'+t));
const before=counts();
const base=app.Config.Labels['com.docker.compose.project.config_files'].split(',');
assert.ok(base.length>=78);
const files=['compose','--env-file',envFile,...base.flatMap(f=>['-f',f]),
 '-f',root+'/ops/releases/gl05ay-restricted-migrate.yml'];
const result=spawnSync('docker',[...files,'--profile','setup','run','--rm',
 '--no-deps','migrate'],{
 cwd:root,env,encoding:'utf8',timeout:110000,maxBuffer:5e6
});
if(result.status!==0){
 console.error(String(result.stderr??'').slice(-900));
 throw Error('GL05AY_RESTRICTED_CANONICAL_MIGRATION_FAILED');
}
assert.match(result.stdout,/"status":"MIGRATION_PASS"/);
assert.match(result.stdout,/"applied":1/);
assert.equal(receiptCount(),'273','GL05AY_SCHEMA_LEDGER_NOT_273');
const filename='287_gl_verified_original_purchase_ap_post_restricted.sql';
const sha=createHash('sha256').update(readFileSync(root+'/sql/'+filename)).digest('hex');
assert.equal(sql("SELECT checksum FROM schema_migrations WHERE filename='"+filename+"'"),sha);
const fn='public.g17_post_verified_purchase_ap_engine(uuid,uuid)';
assert.equal(sql("SELECT to_regprocedure('"+fn+"') IS NOT NULL"),'t');
assert.equal(sql("SELECT prosecdef AND provolatile='v' FROM pg_proc WHERE oid='"+fn+"'::regprocedure"),'t');
assert.equal(sql("SELECT has_function_privilege('ozzyl_app','"+fn+"','EXECUTE')"),'f');
assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')"),'f');
assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','SELECT')"),'f');
assert.equal(sql("SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.gl_journal_entries'::regclass"),'t');
assert.deepEqual(counts(),before,'GL05AY_FINANCIAL_SOURCE_ROWS_CHANGED');
assert.equal(inspect('ozzyl-billing-app-1').Id,app.Id,'GL05AY_APPLICATION_CHANGED');
assert.equal(inspect('ozzyl-billing-postgres-1').Id,db.Id,'GL05AY_DB_CONTAINER_CHANGED');
console.log(JSON.stringify({
 status:'GL05AY_SQL287_RESTRICTED_SCHEMA_RELEASE_PASS',
 migrationReceipts:273,applied:1,sha256:sha,
 restrictedEngineInstalled:true,appRoleExecuteDenied:true,
 genericJournalDmlDenied:true,forceRlsPreserved:true,
 merchantSourceCountsUnchanged:true,noMerchantJournalCreated:true,
 appImageUnchanged:true,appContainerUnchanged:true,pgContainerUnchanged:true,
 fullApLedgerAndBankSettlementStillUnverified:true
}));
