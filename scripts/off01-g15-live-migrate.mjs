import{execFileSync,spawnSync}from'node:child_process';
import{createHash}from'node:crypto';
import{readFileSync}from'node:fs';
import assert from'node:assert/strict';
const root='/data/pos/pos-offline-safe-draft-20261208',
 envFile='/data/pos/ozzyl-billing-production/.env.production';
process.loadEnvFile(envFile);const env={...process.env};
const docker=(args,timeout=30000)=>execFileSync('docker',args,{cwd:root,env,encoding:'utf8',timeout,maxBuffer:3e6}).trim();
const app=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0],
 db=JSON.parse(docker(['inspect','ozzyl-billing-postgres-1']))[0];
assert.equal(app.Config.Image,'ozzyl-billing:gl05av-owner-ap-review-20261208');
assert.equal(app.State.Health?.Status,'healthy');assert.equal(db.State.Health?.Status,'healthy');
const vars=Object.fromEntries(app.Config.Env.map(v=>[v.slice(0,v.indexOf('=')),v.slice(v.indexOf('=')+1)]));
for(const[k,v]of Object.entries(vars)){env[k]=v;env['BILLING_'+k]=v}env.BILLING_PUBLIC_ORIGIN=vars.APP_ORIGIN;
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-U','ozzyl_owner','-d','ozzyl_billing','-c',q]);
assert.equal(sql('SELECT count(*) FROM schema_migrations'),'270');
assert.equal(sql("SELECT to_regclass('public.shop_g15_draft_preferences') IS NULL"),'t');
const backup=spawnSync('node',['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],{
 cwd:root,encoding:'utf8',timeout:20000
});
assert.equal(backup.status,0,'FRESH_PAIRED_BACKUP_REQUIRED');
assert.equal(JSON.parse(backup.stdout).status,'FRESH_DB_MEDIA_RESTORE_MARKER');
const files=app.Config.Labels['com.docker.compose.project.config_files'].split(',');
const args=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f]),
 '-f',root+'/ops/releases/off01-g15-optin-migrate.yml',
 '--profile','setup','run','--rm','--no-deps','migrate'];
const result=spawnSync('docker',args,{cwd:root,env,encoding:'utf8',timeout:90000,maxBuffer:3e6});
if(result.status!==0)throw Error('OFF01_CANONICAL_MIGRATOR_FAILED');
assert.match(result.stdout,/"status":"MIGRATION_PASS"/);
assert.match(result.stdout,/"applied":1/);
assert.equal(sql('SELECT count(*) FROM schema_migrations'),'271');
const hash=createHash('sha256').update(readFileSync(root+'/sql/285_g15_shop_offline_draft_optin.sql')).digest('hex');
assert.equal(sql("SELECT checksum FROM schema_migrations WHERE filename='285_g15_shop_offline_draft_optin.sql'"),hash);
assert.equal(sql("SELECT count(*) FROM shop_g15_draft_preferences"),'0');
assert.equal(sql("SELECT count(*) FROM shop_g15_draft_preference_events"),'0');
assert.equal(sql("SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.shop_g15_draft_preferences'::regclass"),'t');
assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.shop_g15_draft_preferences','UPDATE')"),'f');
assert.equal(sql("SELECT has_table_privilege('ozzyl_auth_control_writer','public.shop_g15_draft_preferences','UPDATE')"),'f');
assert.equal(sql("SELECT has_function_privilege('ozzyl_auth_control_writer','public.g15_publish_shop_offline_draft_preference(uuid,text,uuid,text,bigint,boolean)','EXECUTE')"),'t');
assert.equal(JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0].Id,app.Id);
assert.equal(JSON.parse(docker(['inspect','ozzyl-billing-postgres-1']))[0].Id,db.Id);
console.log(JSON.stringify({status:'OFF01_G15_SQL285_PRODUCTION_SCHEMA_PASS',
 migrationLedger:271,applied:1,checksumVerified:true,pairedBackupFresh:true,
 defaultOffShops:0,rlsForce:true,appAndControlRawUpdateDenied:true,
 appUnchanged:true,postgresUnchanged:true}));
