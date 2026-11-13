/**
 * Complete old POS billing/stock regression against a fresh canonical PG18
 * database and dedicated Auth Session/Auth Control roles.
 * NEVER use shared/live databases; QA mail is delivered only to local Mailpit.
 */
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {config} from '../src/config.js';

const rootOwner=new URL(config.ownerUrl),rootApp=new URL(config.databaseUrl);
if(process.env.NODE_ENV==='production'||
  rootOwner.protocol!=='postgres:'||rootOwner.hostname!=='127.0.0.1'||
  rootOwner.port!=='55492'||rootOwner.pathname!=='/ozzyl_billing'||
  rootOwner.username!=='ozzyl_owner'||!rootOwner.password||
  rootApp.protocol!=='postgres:'||rootApp.hostname!=='127.0.0.1'||
  rootApp.port!=='55492'||rootApp.pathname!=='/ozzyl_billing'||
  rootApp.username!=='ozzyl_app'||!rootApp.password)
  throw Error('POS_LEGACY_QA_LOCAL_DISPOSABLE_ONLY');

const tag=randomBytes(6).toString('hex');
const dbName='ozzyl_billing_legacyqa_'+tag;
const sessionRole='ozzyl_legacy_sess_'+tag,controlRole='ozzyl_legacy_ctrl_'+tag;
const sessionPass=randomBytes(24).toString('hex'),controlPass=randomBytes(24).toString('hex');
const adminUrl=new URL(rootOwner);adminUrl.pathname='/postgres';
const qaOwner=new URL(rootOwner);qaOwner.pathname='/'+dbName;
const qaApp=new URL(rootApp);qaApp.pathname='/'+dbName;
const qaSession=new URL(qaOwner);qaSession.username=sessionRole;qaSession.password=sessionPass;
const qaControl=new URL(qaOwner);qaControl.username=controlRole;qaControl.password=controlPass;
const admin=new pg.Client({connectionString:adminUrl.toString()});
let databaseCreated=false,sessionCreated=false,controlCreated=false;
try {
  await admin.connect();
  const identity=await admin.query(
    "SELECT current_database() AS database,current_user AS actor,current_setting('server_version_num')::int AS version");
  if(identity.rows[0].database!=='postgres'||identity.rows[0].actor!=='ozzyl_owner'||
    identity.rows[0].version<180000||identity.rows[0].version>=190000)
    throw Error('POS_LEGACY_QA_PG18_OWNER_GUARD');
  await admin.query('CREATE DATABASE "'+dbName+'"');databaseCreated=true;
  config.databaseUrl=qaApp.toString();config.ownerUrl=qaOwner.toString();
  await (await import('../src/migrate.js')).migrate();
  await admin.query("CREATE ROLE "+sessionRole+" LOGIN INHERIT PASSWORD '"+sessionPass+
    "' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS");
  sessionCreated=true;
  await admin.query("GRANT ozzyl_auth_session_writer TO "+sessionRole+
    " WITH INHERIT TRUE, SET FALSE");
  await admin.query("CREATE ROLE "+controlRole+" LOGIN INHERIT PASSWORD '"+controlPass+
    "' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS");
  controlCreated=true;
  await admin.query("GRANT ozzyl_auth_control_writer TO "+controlRole+
    " WITH INHERIT TRUE, SET FALSE");

  const env={...process.env,NODE_ENV:'test',ENABLE_LOCAL_SIGNUP:'true',
    DATABASE_OWNER_URL:qaOwner.toString(),DATABASE_URL:qaApp.toString(),
    AUTH_SESSION_DATABASE_URL:qaSession.toString(),
    AUTH_CONTROL_DATABASE_URL:qaControl.toString(),
    DEALER_DATABASE_URL:'',CONSENT_WRITER_DATABASE_URL:'',CASH_REFUND_DATABASE_URL:'',
    SMTP_URL:'smtp://127.0.0.1:55494',SMTP_FROM:'Ozzyl Local QA <qa@example.invalid>',
    EMAIL_PROVIDER:'smtp'};
  const files=['tests/api.test.ts','tests/stock.test.ts','tests/retail-staff-restore.test.ts'];
  for(const file of files) {
    const result=spawnSync(process.execPath,['--import','tsx','--test',file],
      {cwd:process.cwd(),env,encoding:'utf8',timeout:90_000,maxBuffer:8*1024*1024});
    const lines=(result.stdout||'').split(/\r?\n/);
    const summary=lines.filter(line=>/^# (tests|pass|fail|skip|cancelled) /.test(line));
    process.stdout.write(JSON.stringify({file,exit:result.status,summary,
      failures:lines.filter(line=>/^not ok \d+ - /.test(line)).slice(0,8)})+'\n');
    if(result.error||result.status!==0){
      process.stderr.write((result.stdout||'').slice(-4000));
      process.stderr.write((result.stderr||'').slice(-900));
      throw Error('POS_LEGACY_DISPOSABLE_REGRESSION_FAILED: '+file);
    }
  }
  process.stdout.write('POS_LEGACY_DISPOSABLE_PG18_AUTH_REGRESSION_PASS\n');
} finally {
  if(databaseCreated)await admin.query('DROP DATABASE "'+dbName+'" WITH (FORCE)').catch(error=>{
    process.stderr.write('POS_LEGACY_QA_DB_CLEANUP_FAILED: '+String(error).slice(0,150)+'\n');
    process.exitCode=1;
  });
  for(const [created,role] of [[controlCreated,controlRole],[sessionCreated,sessionRole]] as const){
    if(created)await admin.query('DROP ROLE IF EXISTS '+role).catch(error=>{
      process.stderr.write('POS_LEGACY_QA_ROLE_CLEANUP_FAILED: '+String(error).slice(0,150)+'\n');
      process.exitCode=1;
    });
  }
  await admin.end().catch(()=>undefined);
}
