/** GL05BD SQL295 forward-only READ-only release. Never invokes posting engine. */
import{execFileSync,spawnSync}from'node:child_process';
import{readFileSync}from'node:fs';
import{createHash}from'node:crypto';
import assert from'node:assert/strict';
const root='/data/pos/pos-gl05bd-release-20261209';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
process.loadEnvFile(envFile);
if(process.env.GL05BD_SCHEMA_RELEASE!=='YES')
 throw Error('GL05BD_EXPLICIT_SQL295_RELEASE_FLAG_REQUIRED');
const pre=spawnSync(process.execPath,[root+'/scripts/gl05bd-live-preflight.mjs'],{
 cwd:root,encoding:'utf8',timeout:100000,maxBuffer:4e6});
assert.equal(pre.status,0,'GL05BD_FRESH_COM01_PREFLIGHT_REQUIRED');
assert.match(pre.stdout,/GL05BD_RETURN_COST_READONLY_PREFLIGHT_PASS/);
const env={...process.env};
const docker=(args,timeout=60000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:7e6,
 stdio:['ignore','pipe','pipe']}).trim();
const inspect=name=>JSON.parse(docker(['inspect',name],30000))[0];
const app=inspect('ozzyl-billing-app-1'),db=inspect('ozzyl-billing-postgres-1');
assert.equal(app.Config.Image,'ozzyl-billing:gl05bc-grn-ap-recorded-adjustments-20261209');
const vars=Object.fromEntries(app.Config.Env.map(x=>{
 const i=x.indexOf('=');return[x.slice(0,i),x.slice(i+1)];
}));
for(const[k,v]of Object.entries(vars)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=vars.APP_ORIGIN;
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q],28000);
assert.equal(sql('SELECT count(*) FROM public.schema_migrations'),'280');
const tracked=['gl_journal_entries','gl_journal_source_audit','purchase_receipts',
 'purchase_payables','purchase_supplier_payments','purchase_supplier_returns',
 'stock_movements','gl_payment_mapping_revisions'];
const counts=()=>tracked.map(t=>sql('SELECT count(*) FROM public.'+t));
const before=counts();
const files=app.Config.Labels['com.docker.compose.project.config_files'].split(',');
assert.ok(files.length>=81);
const args=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f]),
 '-f',root+'/ops/releases/gl05bd-migrate.yml',
 '--profile','setup','run','--rm','--no-deps','migrate'];
const op=spawnSync('docker',args,{cwd:root,env,encoding:'utf8',timeout:110000,maxBuffer:7e6});
if(op.status!==0){
 console.error(String(op.stderr??'').slice(-1200));
 throw Error('GL05BD_SQL295_CANONICAL_MIGRATION_FAILED');
}
assert.match(op.stdout,/"status":"MIGRATION_PASS"/);
assert.match(op.stdout,/"applied":1/);
assert.equal(sql('SELECT count(*) FROM public.schema_migrations'),'281');
const filename='295_gl_grn_ap_supplier_return_carrying_cost_readonly.sql';
const digest=createHash('sha256').update(readFileSync(root+'/sql/'+filename)).digest('hex');
assert.equal(sql("SELECT checksum FROM public.schema_migrations WHERE filename='"+filename+"'"),digest);
const fn='public.g17_grn_ap_supplier_return_cost_readback(uuid,uuid)';
assert.equal(sql("SELECT to_regprocedure('"+fn+"') IS NOT NULL"),'t');
assert.equal(sql("SELECT prosecdef AND provolatile='s' FROM pg_proc WHERE oid='"+fn+"'::regprocedure"),'t');
assert.equal(sql("SELECT has_function_privilege('ozzyl_app','"+fn+"','EXECUTE')"),'t');
assert.equal(sql("SELECT has_function_privilege('ozzyl_app','public.g17_post_verified_purchase_ap_engine(uuid,uuid)','EXECUTE')"),'f');
assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')"),'f');
assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','SELECT')"),'f');
assert.equal(sql("SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.gl_journal_entries'::regclass"),'t');
assert.deepEqual(counts(),before,'GL05BD_FINANCIAL_SOURCE_ROW_COUNTS_CHANGED');
assert.equal(inspect('ozzyl-billing-app-1').Id,app.Id,'GL05BD_APP_CHANGED_DURING_SCHEMA');
assert.equal(inspect('ozzyl-billing-postgres-1').Id,db.Id,'GL05BD_PG_CHANGED_DURING_SCHEMA');
console.log(JSON.stringify({status:'GL05BD_SQL295_READONLY_SCHEMA_RELEASE_PASS',
 previousReceipts:280,canonicalReceipts:281,applied:1,sha256:digest,
 adjustmentReadGrant:true,restrictedWriterGrant:false,genericJournalDml:false,
 journalForceRls:true,financialSourceRowCountsUnchanged:true,
 previousAppImageStillRunning:true,appAndDatabaseContainersUnchanged:true,
 productionJournalPostingCalls:0}));
