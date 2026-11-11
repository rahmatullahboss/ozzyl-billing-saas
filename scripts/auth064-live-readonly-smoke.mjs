/**
 * Read-only postdeploy verification for AUTH064 Ozzyl Billing.
 * Never logs DB passwords, session tokens, Google ID values or customer data.
 * No registration, login, payment, consent mutation, email, migration, or
 * provider request is performed. Safe to rerun as an operator smoke check.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {evaluateBackup} from './backup-watchdog.mjs';

const report={status:'HOLD',readOnly:true};
const liveProject='ozzyl-billing',release='/data/pos/ozzyl-billing-release-auth064-20261112';
assert.equal(process.env.BILLING_COMPOSE_PROJECT,liveProject,
  'not in canonical production Billing context');

function command(program,args,timeout=10000){
  const result=spawnSync(program,args,{encoding:'utf8',timeout,
    maxBuffer:512*1024});
  if(result.error||result.status!==0)
    throw Error('AUTH064_READONLY_COMMAND_FAILED: '+program);
  return result.stdout.trim();
}
try{
  const status=command('docker',['inspect','--format',
    '{{.State.Health.Status}}','ozzyl-billing-app-1']);
  assert.equal(status,'healthy','Billing app not healthy');
  const source=command('docker',['inspect','--format',
    '{{index .Config.Labels "com.docker.compose.project.working_dir"}}',
    'ozzyl-billing-app-1']);
  assert.equal(source,release,'wrong production code checkout');
  const env=command('docker',['exec','ozzyl-billing-app-1','node','-e',
    "const e=process.env;console.log(JSON.stringify({"+
      "session:!!e.AUTH_SESSION_DATABASE_URL,control:!!e.AUTH_CONTROL_DATABASE_URL,"+
      "consent:!!e.CONSENT_WRITER_DATABASE_URL,cashRefund:!!e.CASH_REFUND_DATABASE_URL,"+
      "media:e.OZZYL_MEDIA_STORAGE==='local'&&e.OZZYL_MEDIA_DIR==='/app/product-media',"+
      "ownerCredentialAbsent:!e.DATABASE_OWNER_URL}))"]);
  const features=JSON.parse(env);
  assert.ok(Object.values(features).every(Boolean),
    'production auth, media or cash-refund environment incomplete');
  const mountInfo=JSON.parse(command('docker',['inspect','--format',
    '{{json .Mounts}}','ozzyl-billing-app-1']));
  assert.ok(mountInfo.some(m=>m.Destination==='/app/product-media'&&
    m.Source==='/data/pos/ozzyl-billing-private-media'),
    'private product media mount lost');

  const sql=`SELECT json_build_object(
    'ledger',(SELECT count(*) FROM public.schema_migrations),
    '064Applied',(SELECT count(*)=1 FROM public.schema_migrations
      WHERE filename='064_membership_row_lock_anchor.sql'),
    'appBillingRead',has_table_privilege('ozzyl_app','public.invoices','SELECT'),
    'appSessionMint',has_any_column_privilege('ozzyl_app','public.sessions','INSERT'),
    'appOwnerForge',has_any_column_privilege('ozzyl_app','public.memberships','INSERT'),
    'appOwnerReactivate',has_column_privilege('ozzyl_app','public.memberships','active','UPDATE'),
    'appGoogleForge',has_any_column_privilege('ozzyl_app','public.google_identities','INSERT'),
    'appConsentForge',has_any_column_privilege('ozzyl_app','public.marketing_consent_events','INSERT'),
    'appPasswordChange',has_column_privilege('ozzyl_app','public.users','password_hash','UPDATE'),
    'writerGroupsNoLogin',(SELECT count(*)=3 AND bool_and(NOT rolcanlogin AND
       NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole)
       FROM pg_roles WHERE rolname IN
       ('ozzyl_auth_session_writer','ozzyl_auth_control_writer','ozzyl_consent_writer')),
    'appNotElevated',(NOT pg_has_role('ozzyl_app','ozzyl_auth_session_writer','MEMBER')
        AND NOT pg_has_role('ozzyl_app','ozzyl_auth_control_writer','MEMBER')
        AND NOT pg_has_role('ozzyl_app','ozzyl_consent_writer','MEMBER'))
  )`;
  const privileges=JSON.parse(command('docker',['exec','ozzyl-billing-postgres-1',
    'psql','-U','ozzyl_owner','-d','ozzyl_billing','-X','-A','-t',
    '-v','ON_ERROR_STOP=1','-c',sql]));
  assert.equal(Number(privileges.ledger),60,'unreviewed migration ledger');
  for(const key of ['064Applied','appBillingRead','writerGroupsNoLogin','appNotElevated'])
    assert.equal(privileges[key],true,'missing security invariant: '+key);
  for(const key of ['appSessionMint','appOwnerForge','appOwnerReactivate',
    'appGoogleForge','appConsentForge','appPasswordChange'])
    assert.equal(privileges[key],false,'privilege escalation: '+key);

  const request=async(path)=>fetch('http://127.0.0.1:18788'+path,{
    redirect:'manual',signal:AbortSignal.timeout(5000)});
  const ready=await request('/api/ready');
  assert.equal(ready.status,200);
  assert.equal((await ready.json()).ok,true);
  const publicConfig=await request('/api/public-config');
  assert.equal(publicConfig.status,200);
  const publicInfo=await publicConfig.json();
  assert.ok(typeof publicInfo.googleClientId==='string'&&
    publicInfo.googleClientId.endsWith('.apps.googleusercontent.com')&&
    publicInfo.googleClientId.length<300,'GIS Client ID not configured');
  const anonymousMe=await request('/api/me');
  assert.equal(anonymousMe.status,401,'anonymous identity access must fail');
  const googleNonce=await request('/api/auth/google/nonce');
  assert.equal(googleNonce.status,200);
  const nonceCookie=googleNonce.headers.get('set-cookie')??'';
  assert.ok(nonceCookie.includes('ozzyl_google_nonce=')&&
    /;\s*secure/i.test(nonceCookie)&&/;\s*httponly/i.test(nonceCookie)&&
    /;\s*samesite=strict/i.test(nonceCookie),'Google nonce cookie unsafe');
  const nonce=await googleNonce.json();
  assert.equal(typeof nonce.nonce,'string');
  assert.ok(nonce.nonce.length>=16);

  const backup=await readFile('/data/pos/ozzyl-billing-production/logs/offsite-backup.log','utf8');
  const freshness=evaluateBackup(backup,new Date(),{requireMedia:true});
  assert.equal(freshness.status,'HEALTHY','R2 paired backup stale or unverified');
  const cron=command('crontab',['-l']);
  const rows=cron.split(/\r?\n/);
  assert.equal(rows.filter(x=>x.startsWith('25 3 * * * cd /data/pos/ozzyl-billing-')).length,1);
  assert.equal(rows.filter(x=>x.startsWith(
    '25 3 * * * cd /data/pos/ozzyl-billing-release-auth064-20261112 ')).length,1,
    'backup cron points to old restore checker');
  assert.equal(rows.filter(x=>x==='# OZZYL-BILLING-WATCHDOG-20261105').length,1);
  assert.ok(rows.some(x=>x.startsWith('10 */2 * * * cd /data/pos/ozzyl-billing-')),
    'backup watchdog missing');

  Object.assign(report,{status:'AUTH064_LIVE_READONLY_SMOKE_PASS',
    liveAppHealthy:true,dedicatedServerWriters:3,appOwnerCredentialAbsent:true,
    legacyBillingAllowed:true,escalatingGenericSqlDenied:true,
    migrationCount:60,mediaAndRefundConfigPreserved:true,
    googleGISConfigured:true,secureGoogleNonceCookie:true,
    anonymousAccessDenied:true,pairedR2BackupHealthy:true,
    latestBackupTime:freshness.latestTime,backupCronPreserved:true,
    externalGoogleIdTokenVerification:'NOT_TESTED_REQUIRES_REAL_ACCOUNT',
    cloudflareChallenge:'NOT_ALTERED'});
}catch(e){
  report.failedReason=String(e?.message??e).slice(0,230);
  process.exitCode=1;
}
console.log(JSON.stringify(report));
