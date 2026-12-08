import{execFileSync,spawnSync}from'node:child_process';
import{createHash}from'node:crypto';
import{readFileSync}from'node:fs';
import assert from'node:assert/strict';
const root='/data/pos/pos-com01-lifecycle-20261208',
 envFile='/data/pos/ozzyl-billing-production/.env.production';
process.loadEnvFile(envFile);const env={...process.env};
const docker=(args,t=30000)=>execFileSync('docker',args,{
 cwd:root,env,encoding:'utf8',timeout:t,maxBuffer:3e6}).trim();
const app=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0],
 db=JSON.parse(docker(['inspect','ozzyl-billing-postgres-1']))[0];
assert.equal(app.Config.Image,'ozzyl-billing:gl05az-owner-ap-journal-readback-20261208');
assert.equal(app.State.Health?.Status,'healthy');
assert.equal(db.State.Health?.Status,'healthy');
const vars=Object.fromEntries(app.Config.Env.map(s=>[s.slice(0,s.indexOf('=')),s.slice(s.indexOf('=')+1)]));
for(const[k,v]of Object.entries(vars)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=vars.APP_ORIGIN;
const sql=q=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-U','ozzyl_owner','-d','ozzyl_billing','-c',q]);
assert.equal(sql('SELECT count(*) FROM schema_migrations'),'274');
assert.equal(sql("SELECT to_regprocedure('public.platform_owner_subscription_lifecycle(uuid,text,uuid)') IS NULL"),'t');
const backup=spawnSync('node',['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],
 {cwd:root,encoding:'utf8',timeout:20000});
assert.equal(backup.status,0,'PAIRED_DB_AND_MEDIA_RECOVERY_MARKER_REQUIRED');
assert.equal(JSON.parse(backup.stdout).status,'FRESH_DB_MEDIA_RESTORE_MARKER');
const files=app.Config.Labels['com.docker.compose.project.config_files'].split(',');
const cmd=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f]),
 '-f',root+'/ops/releases/com01-lifecycle-migrate.yml',
 '--profile','setup','run','--rm','--no-deps','migrate'];
const result=spawnSync('docker',cmd,{cwd:root,env,encoding:'utf8',
 timeout:90000,maxBuffer:3e6});
if(result.status!==0)throw Error('COM01_OWNER_LIFECYCLE_CANONICAL_MIGRATION_FAILED');
assert.match(result.stdout,/"status":"MIGRATION_PASS"/);
assert.match(result.stdout,/"applied":1/);
assert.equal(sql('SELECT count(*) FROM schema_migrations'),'275');
const checksum=createHash('sha256').update(readFileSync(
 root+'/sql/289_shop_owner_subscription_lifecycle_readonly.sql')).digest('hex');
assert.equal(sql("SELECT checksum FROM schema_migrations WHERE filename='289_shop_owner_subscription_lifecycle_readonly.sql'"),checksum);
const sig='public.platform_owner_subscription_lifecycle(uuid,text,uuid)';
assert.equal(sql("SELECT has_function_privilege('ozzyl_app','"+sig+"','EXECUTE')"),'f');
assert.equal(sql("SELECT has_function_privilege('ozzyl_auth_control_writer','"+sig+"','EXECUTE')"),'t');
assert.equal(JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0].Id,app.Id);
assert.equal(JSON.parse(docker(['inspect','ozzyl-billing-postgres-1']))[0].Id,db.Id);
console.log(JSON.stringify({status:'COM01_LIFECYCLE_SQL289_PRODUCTION_PASS',
 ledger:275,applied:1,checksumVerified:true,freshPairedBackup:true,
 appContainerUnchanged:true,postgresContainerUnchanged:true,readOnlyFunction:true}));
