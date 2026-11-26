import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {config} from '../src/config.js';

const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
if(config.production||process.env.NODE_ENV==='production'||
  owner.hostname!=='127.0.0.1'||app.hostname!=='127.0.0.1'||
  owner.port!=='55492'||app.port!=='55492'||
  owner.username!=='ozzyl_owner'||app.username!=='ozzyl_app'||
  owner.pathname!=='/ozzyl_billing'||app.pathname!=='/ozzyl_billing')
  throw Error('REFUSE_NON_DISPOSABLE_POSTGRES');
const tag=randomBytes(8).toString('hex');
const name='ozzyl_a00_ri57_'+tag;
const consentLogin='ozzyl_agent5_consent_'+tag;
const consentPassword=randomBytes(24).toString('hex');
const adminUrl=new URL(owner);adminUrl.pathname='/postgres';
const runtime=new URL(app),qaOwner=new URL(owner);
runtime.pathname=qaOwner.pathname='/'+name;
const consentUrl=new URL(qaOwner);
consentUrl.username=consentLogin;
consentUrl.password=consentPassword;
const env={...process.env,NODE_ENV:'test',DATABASE_URL:runtime.toString(),
  DATABASE_OWNER_URL:qaOwner.toString(),DATABASE_APP_PASSWORD:config.appPassword,
  CONSENT_WRITER_DATABASE_URL:consentUrl.toString(),A00_RI57_REAL_PG:'1'};
const admin=new pg.Client({connectionString:adminUrl.toString()});
let created=false,consentCreated=false;
function exec(label,command,args,timeout=80000){
  const x=spawnSync(command,args,{env,cwd:process.cwd(),timeout,
    encoding:'utf8',maxBuffer:18*1024*1024});
  const out=(x.stdout??'')+'\n'+(x.stderr??'');
  const summary=out.split('\n').filter(line=>
    /MIGRATION_PASS|# tests |# pass |# fail |# skipped |not ok /.test(line));
  console.log(JSON.stringify({label,exitCode:x.status,summary:summary.slice(-25),
    error:x.status!==0?out.slice(-3000):undefined}));
  if(x.error||x.status!==0)throw Error(label+': failed');
}
try{
  await admin.connect();
  const ver=await admin.query("SELECT current_setting('server_version_num')::int AS ver");
  if(ver.rows[0].ver<180000||ver.rows[0].ver>=190000)throw Error('REQUIRE_PG18');
  await admin.query('CREATE DATABASE "'+name+'"');created=true;
  exec('FRESH_MIGRATION','npm',['run','db:migrate']);
  exec('REPLAY_MIGRATION','npm',['run','db:migrate']);
  const privilege=await admin.query(`SELECT rolcanlogin FROM pg_roles WHERE rolname='ozzyl_consent_writer'`);
  if(privilege.rowCount!==1||privilege.rows[0].rolcanlogin)throw Error('RESTRICTED_CONSENT_WRITER_ROLE_NOT_READY');
  await admin.query('CREATE ROLE '+consentLogin+" LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '"+consentPassword+"'");
  consentCreated=true;
  await admin.query('GRANT ozzyl_consent_writer TO '+consentLogin+' WITH INHERIT TRUE, SET FALSE, ADMIN FALSE');
  exec('CORE_TESTS','node',['--import','tsx','--test',
    'tests/ri05-cogs-core.test.ts','tests/ri07-consent-core.test.ts',
    'tests/ri07-consent-routes.test.ts']);
  exec('A00_REAL_DB','node',['--import','tsx','--test','tests/a00-ri05-ri07-pg.test.ts']);
  console.log('A00_RI05_RI07_PG18_PASS');
}catch(error){console.error('A00_RI05_RI07_PG18_FAIL',String(error));process.exitCode=1;}
finally{
  if(created)try{await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
    console.log('A00_RI05_RI07_DISPOSABLE_DATABASE_DROPPED');
  }catch(e){console.error('A00_RI05_RI07_CLEANUP_FAIL',String(e));process.exitCode=1;}
  if(consentCreated)try{await admin.query('DROP ROLE '+consentLogin);
    console.log('A00_RI05_RI07_RESTRICTED_LOGIN_DROPPED');
  }catch(e){console.error('A00_RI05_RI07_ROLE_CLEANUP_FAIL',String(e));process.exitCode=1;}
  await admin.end().catch(()=>undefined);
}
