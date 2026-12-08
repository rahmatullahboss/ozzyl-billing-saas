/** GL05AX SQL286 forward-only release. App stays on prior image until separately approved. */
import{execFileSync,spawnSync}from'node:child_process';
import{createHash}from'node:crypto';
import{readFileSync}from'node:fs';
import assert from'node:assert/strict';
const root='/data/pos/pos-gl05ax-release-20261208';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
process.loadEnvFile(envFile);
if(process.env.GL05AX_SCHEMA_RELEASE!=='YES')throw Error('GL05AX_SCHEMA_EXPLICIT_FLAG_REQUIRED');
const pre=spawnSync(process.execPath,[root+'/scripts/gl05ax-live-preflight.mjs'],{
 cwd:root,encoding:'utf8',timeout:85000,maxBuffer:3e6});
assert.equal(pre.status,0,'GL05AX_PRE_MIGRATION_PREFLIGHT_FAILED');
assert.match(pre.stdout,/GL05AX_CONFIG_ONLY_PREFLIGHT_PASS/);
const env={...process.env};
const docker=(args,timeout=35000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout,maxBuffer:5e6,stdio:['ignore','pipe','pipe']}).trim();
const inspect=name=>JSON.parse(docker(['inspect',name]))[0];
const original=inspect('ozzyl-billing-app-1'),pg=inspect('ozzyl-billing-postgres-1');
assert.equal(original.Config.Image,'ozzyl-billing:com02-cp79-commission-audit-20261208');
const vars=Object.fromEntries(original.Config.Env.map(s=>{
 const i=s.indexOf('=');return[s.slice(0,i),s.slice(i+1)];
}));
for(const[k,v]of Object.entries(vars)){env[k]=v;env['BILLING_'+k]=v;}
env.BILLING_PUBLIC_ORIGIN=vars.APP_ORIGIN;
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',q]);
const ledger=()=>sql('SELECT count(*) FROM schema_migrations');
assert.equal(ledger(),'271');
const tracked=[
 'gl_payment_mapping_revisions','gl_journal_entries','purchase_payables',
 'purchase_supplier_payments','purchase_supplier_returns'
];
const counts=()=>tracked.map(t=>sql('SELECT count(*) FROM '+t));
const before=counts();
const files=original.Config.Labels['com.docker.compose.project.config_files'].split(',');
const args=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f]),
 '-f',root+'/ops/releases/gl05ax-migrate.yml',
 '--profile','setup','run','--rm','--no-deps','migrate'];
const op=spawnSync('docker',args,{cwd:root,env,encoding:'utf8',timeout:100000,maxBuffer:5e6});
if(op.status!==0)throw Error('GL05AX_CANONICAL_MIGRATOR_FAILED_'+String(op.stderr??'').slice(-250));
assert.match(op.stdout,/\"status\":\"MIGRATION_PASS\"/);
assert.match(op.stdout,/\"applied\":1/);
assert.equal(ledger(),'272','GL05AX_SCHEMA_LEDGER_NOT_272');
const file='286_gl_supplier_ap_liability_mapping_config_only.sql';
const digest=createHash('sha256').update(readFileSync(root+'/sql/'+file)).digest('hex');
assert.equal(sql("SELECT checksum FROM schema_migrations WHERE filename='"+file+"'"),digest);
assert.equal(sql("SELECT position('SUPPLIER_AP_PAYABLE' IN pg_get_functiondef('public.g17_all_account_mapping_put(uuid,uuid,bigint,jsonb)'::regprocedure))>0"),'t');
assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')"),'f');
assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.gl_journal_entries','SELECT')"),'f');
assert.deepEqual(counts(),before,'GL05AX_FINANCE_SOURCE_CHANGED_DURING_MIGRATION');
assert.equal(inspect('ozzyl-billing-app-1').Id,original.Id,'GL05AX_APP_CHANGED_DURING_MIGRATION');
assert.equal(inspect('ozzyl-billing-postgres-1').Id,pg.Id,'GL05AX_PG_CONTAINER_CHANGED');
console.log(JSON.stringify({
 status:'GL05AX_SQL286_SCHEMA_RELEASE_PASS',
 previousImageRemainsLive:true,previousLedger:271,ledger:272,
 sha256:digest,apMappingFunctionPresent:true,
 noJournalOrPaymentWriterIntroduced:true,
 financialSourceCountsUnchanged:true,
 appAndDatabaseContainersUnchanged:true,
 migrationApplied:1
}));
