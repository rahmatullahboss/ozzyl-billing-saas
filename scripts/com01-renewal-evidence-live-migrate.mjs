import{execFileSync,spawnSync}from'node:child_process';
import{createHash}from'node:crypto';
import{readFileSync}from'node:fs';
import assert from'node:assert/strict';
const root='/data/pos/pos-com01-plan-receipt-reconcile-20261208',
 envFile='/data/pos/ozzyl-billing-production/.env.production';
process.loadEnvFile(envFile);const env={...process.env};
const run=(a,t=30000)=>execFileSync('docker',a,{cwd:root,env,encoding:'utf8',
 timeout:t,maxBuffer:3e6}).trim();
const app=JSON.parse(run(['inspect','ozzyl-billing-app-1']))[0],
 db=JSON.parse(run(['inspect','ozzyl-billing-postgres-1']))[0];
assert.equal(app.Config.Image,'ozzyl-billing:com01-owner-lifecycle-20261208');
assert.equal(app.State.Health?.Status,'healthy');
assert.equal(db.State.Health?.Status,'healthy');
const values=Object.fromEntries(app.Config.Env.map(v=>[
 v.slice(0,v.indexOf('=')),v.slice(v.indexOf('=')+1)]));
for(const[k,v]of Object.entries(values)){env[k]=v;env['BILLING_'+k]=v}
env.BILLING_PUBLIC_ORIGIN=values.APP_ORIGIN;
const sql=q=>run(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
 '-U','ozzyl_owner','-d','ozzyl_billing','-c',q]);
assert.equal(sql('SELECT count(*) FROM schema_migrations'),'275');
assert.equal(sql("SELECT to_regprocedure('public.platform_admin_subscription_renewal_evidence(uuid,text,timestamptz,uuid,integer)') IS NULL"),'t');
const backup=spawnSync('node',['scripts/a00-audit-backup-freshness-readonly.mjs',
 '--require-paired-media'],{cwd:root,encoding:'utf8',timeout:25000});
assert.equal(backup.status,0,'FRESH_PAIRED_RECOVERY_REQUIRED');
assert.equal(JSON.parse(backup.stdout).status,'FRESH_DB_MEDIA_RESTORE_MARKER');
const files=app.Config.Labels['com.docker.compose.project.config_files'].split(',');
const cmd=['compose','--env-file',envFile,...files.flatMap(f=>['-f',f]),
 '-f',root+'/ops/releases/com01-renewal-evidence-migrate.yml',
 '--profile','setup','run','--rm','--no-deps','migrate'];
const result=spawnSync('docker',cmd,{cwd:root,env,encoding:'utf8',timeout:100000,maxBuffer:3e6});
assert.equal(result.status,0,'COM01_RENEWAL_SQL290_MIGRATE_FAILED');
assert.match(result.stdout,/"status":"MIGRATION_PASS"/);
assert.match(result.stdout,/"applied":1/);
assert.equal(sql('SELECT count(*) FROM schema_migrations'),'276');
const sha=createHash('sha256').update(readFileSync(
 root+'/sql/290_platform_plan_renewal_evidence_readonly.sql')).digest('hex');
assert.equal(sql("SELECT checksum FROM schema_migrations WHERE filename='290_platform_plan_renewal_evidence_readonly.sql'"),sha);
const signature='public.platform_admin_subscription_renewal_evidence(uuid,text,timestamptz,uuid,integer)';
assert.equal(sql("SELECT has_function_privilege('ozzyl_app','"+signature+"','EXECUTE')"),'f');
assert.equal(sql("SELECT has_function_privilege('ozzyl_dealer_platform','"+signature+"','EXECUTE')"),'f');
assert.equal(sql("SELECT has_function_privilege('ozzyl_auth_control_writer','"+signature+"','EXECUTE')"),'t');
assert.equal(JSON.parse(run(['inspect','ozzyl-billing-app-1']))[0].Id,app.Id);
assert.equal(JSON.parse(run(['inspect','ozzyl-billing-postgres-1']))[0].Id,db.Id);
console.log(JSON.stringify({status:'COM01_RENEWAL_SQL290_PRODUCTION_SCHEMA_PASS',
 ledger:276,applied:1,checksumVerified:true,freshPairedBackup:true,
 appUnchanged:true,dbUnchanged:true,noFinancialWriterAdded:true}));
