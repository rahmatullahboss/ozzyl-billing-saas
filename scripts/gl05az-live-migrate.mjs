/** GL05AZ read-only SQL288 forward release; never posts financial data. */
import{execFileSync,spawnSync}from'node:child_process';
import{readFileSync}from'node:fs';
import{createHash}from'node:crypto';
import assert from'node:assert/strict';
const root='/data/pos/pos-gl05az-release-20261208';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
process.loadEnvFile(envFile);
if(process.env.GL05AZ_SCHEMA_RELEASE!=='YES')
 throw Error('GL05AZ_SQL288_EXPLICIT_RELEASE_FLAG_REQUIRED');
const pre=spawnSync(process.execPath,[root+'/scripts/gl05az-live-preflight.mjs'],{
 cwd:root,encoding:'utf8',timeout:95000,maxBuffer:5e6});
assert.equal(pre.status,0,'GL05AZ_FRESH_PREFLIGHT_REQUIRED');
assert.match(pre.stdout,/GL05AZ_OWNER_READBACK_RELEASE_PREFLIGHT_PASS/);
const env={...process.env};
const docker=(args,timeout=60000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:5e6,stdio:['ignore','pipe','pipe']}).trim();
const inspect=name=>JSON.parse(docker(['inspect',name],30000))[0];
const app=inspect('ozzyl-billing-app-1'),db=inspect('ozzyl-billing-postgres-1');
assert.equal(app.Config.Image,'ozzyl-billing:gl05ax-owner-ap-config-only-20261208');
const vars=Object.fromEntries(app.Config.Env.map(x=>{
 const i=x.indexOf('=');return[x.slice(0,i),x.slice(i+1)]
}));
for(const[k,v]of Object.entries(vars)){env[k]=v;env['BILLING_'+k]=v;}
env.BILLING_PUBLIC_ORIGIN=vars.APP_ORIGIN;
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q],30000);
assert.equal(sql('SELECT count(*) FROM schema_migrations'),'273');
const tables=['gl_journal_entries','gl_journal_source_audit','purchase_receipts',
 'purchase_payables','purchase_supplier_payments','purchase_supplier_returns',
 'gl_payment_mapping_revisions','stock_movements'];
const counts=()=>tables.map(t=>sql('SELECT count(*) FROM public.'+t));
const before=counts();
const base=app.Config.Labels['com.docker.compose.project.config_files'].split(',');
assert.ok(base.length>=78);
const command=['compose','--env-file',envFile,...base.flatMap(x=>['-f',x]),
 '-f',root+'/ops/releases/gl05az-readback-migrate.yml',
 '--profile','setup','run','--rm','--no-deps','migrate'];
const result=spawnSync('docker',command,{cwd:root,env,encoding:'utf8',
 timeout:110000,maxBuffer:5e6});
if(result.status!==0){
 console.error(String(result.stderr??'').slice(-950));
 throw Error('GL05AZ_CANONICAL_MIGRATOR_FAILED');
}
assert.match(result.stdout,/"status":"MIGRATION_PASS"/);
assert.match(result.stdout,/"applied":1/);
assert.equal(sql('SELECT count(*) FROM schema_migrations'),'274');
const filename='288_gl_grn_ap_journal_readback_readonly.sql';
const sha=createHash('sha256').update(readFileSync(root+'/sql/'+filename)).digest('hex');
assert.equal(sql("SELECT checksum FROM schema_migrations WHERE filename='"+filename+"'"),sha);
const fn='public.g17_grn_ap_journal_readback(uuid,uuid)';
assert.equal(sql("SELECT to_regprocedure('"+fn+"') IS NOT NULL"),'t');
assert.equal(sql("SELECT prosecdef AND provolatile='s' FROM pg_proc WHERE oid='"+fn+"'::regprocedure"),'t');
assert.equal(sql("SELECT has_function_privilege('ozzyl_app','"+fn+"','EXECUTE')"),'t');
assert.equal(sql("SELECT has_function_privilege('ozzyl_app','public.g17_post_verified_purchase_ap_engine(uuid,uuid)','EXECUTE')"),'f');
assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')"),'f');
assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','SELECT')"),'f');
assert.equal(sql("SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.gl_journal_entries'::regclass"),'t');
assert.deepEqual(counts(),before,'GL05AZ_FINANCIAL_SOURCE_MODIFIED');
assert.equal(inspect('ozzyl-billing-app-1').Id,app.Id,'GL05AZ_APP_CHANGED');
assert.equal(inspect('ozzyl-billing-postgres-1').Id,db.Id,'GL05AZ_PG_CHANGED');
console.log(JSON.stringify({
 status:'GL05AZ_SQL288_READONLY_SCHEMA_RELEASE_PASS',
 migrationReceipts:274,migrationsApplied:1,sqlSha256:sha,
 ownerReadbackFunctionInstalled:true,ownerReadbackExecuteGranted:true,
 restrictedPostingFunctionStillDenied:true,genericJournalDmlDenied:true,
 forceRls:true,merchantSourceCountsUnchanged:true,
 applicationContainerUnchanged:true,postgresContainerUnchanged:true,
 journalPostingPerformed:false
}));
