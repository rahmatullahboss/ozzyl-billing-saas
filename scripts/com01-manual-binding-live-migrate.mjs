import{execFileSync,spawnSync}from'node:child_process';
import{createHash}from'node:crypto';
import{readFileSync}from'node:fs';
import assert from'node:assert/strict';
const root='/data/pos/pos-com01-source-binding-release-20261208',
 envFile='/data/pos/ozzyl-billing-production/.env.production';
process.loadEnvFile(envFile);const env={...process.env};
const run=(args,t=30000)=>execFileSync('docker',args,{cwd:root,env,
 encoding:'utf8',timeout:t,maxBuffer:3e6}).trim();
const app=JSON.parse(run(['inspect','ozzyl-billing-app-1']))[0],
 db=JSON.parse(run(['inspect','ozzyl-billing-postgres-1']))[0];
assert.equal(app.Config.Image,'ozzyl-billing:gl05bb-journal-receipt-digest-20261208');
assert.equal(app.State.Health?.Status,'healthy');assert.equal(db.State.Health?.Status,'healthy');
const oldEnv=Object.fromEntries(app.Config.Env.map(v=>[
 v.slice(0,v.indexOf('=')),v.slice(v.indexOf('=')+1)]));
for(const[k,v]of Object.entries(oldEnv)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=oldEnv.APP_ORIGIN;
assert.notEqual(oldEnv.COM01_MANUAL_SOURCE_BINDING_ENABLED,'true');
const sql=q=>run(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-U','ozzyl_owner','-d','ozzyl_billing','-c',q]);
assert.equal(sql('SELECT count(*) FROM schema_migrations'),'278');
assert.equal(sql("SELECT to_regclass('public.platform_subscription_manual_receipt_links') IS NULL"),'t');
const back=spawnSync('node',['scripts/a00-audit-backup-freshness-readonly.mjs',
 '--require-paired-media'],{cwd:root,encoding:'utf8',timeout:30000});
assert.equal(back.status,0,'PAIRED_BACKUP_RESTORE_MARKER_REQUIRED');
assert.equal(JSON.parse(back.stdout).status,'FRESH_DB_MEDIA_RESTORE_MARKER');
const files=app.Config.Labels['com.docker.compose.project.config_files'].split(',');
const cmd=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f]),
 '-f',root+'/ops/releases/com01-manual-binding-migrate.yml',
 '--profile','setup','run','--rm','--no-deps','migrate'];
const result=spawnSync('docker',cmd,{cwd:root,env,encoding:'utf8',
 timeout:110000,maxBuffer:3e6});
assert.equal(result.status,0,'COM01_MANUAL_SOURCE_MIGRATE_FAILED');
assert.match(result.stdout,/"status":"MIGRATION_PASS"/);
assert.match(result.stdout,/"applied":1/);
assert.equal(sql('SELECT count(*) FROM schema_migrations'),'279');
const checksum=createHash('sha256').update(readFileSync(
 root+'/sql/293_platform_subscription_manual_receipt_binding.sql')).digest('hex');
assert.equal(sql("SELECT checksum FROM schema_migrations WHERE filename='293_platform_subscription_manual_receipt_binding.sql'"),checksum);
const signature='public.platform_bind_manual_receipt_to_plan(uuid,text,uuid,uuid,uuid,text,text)';
assert.equal(sql("SELECT has_function_privilege('ozzyl_app','"+signature+"','EXECUTE')"),'f');
assert.equal(sql("SELECT has_function_privilege('ozzyl_dealer_platform','"+signature+"','EXECUTE')"),'f');
assert.equal(sql("SELECT has_function_privilege('ozzyl_auth_control_writer','"+signature+"','EXECUTE')"),'t');
assert.equal(sql("SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.platform_subscription_manual_receipt_links'::regclass"),'t');
assert.equal(sql("SELECT has_table_privilege('ozzyl_auth_control_writer','public.platform_subscription_manual_receipt_links','INSERT')"),'f');
assert.equal(sql('SELECT count(*) FROM public.platform_subscription_manual_receipt_links'),'0');
assert.equal(JSON.parse(run(['inspect','ozzyl-billing-app-1']))[0].Id,app.Id);
assert.equal(JSON.parse(run(['inspect','ozzyl-billing-postgres-1']))[0].Id,db.Id);
console.log(JSON.stringify({status:'COM01_MANUAL_LINK_SQL293_LIVE_SCHEMA_PASS',
 ledger:279,applied:1,sourceChecksumVerified:true,freshPairedBackup:true,
 immutableSourceLinks:0,forceRls:true,independentAuthControlExecuteOnly:true,
 appUnchanged:true,postgresUnchanged:true,noPaymentOrRenewalPosting:true}));
