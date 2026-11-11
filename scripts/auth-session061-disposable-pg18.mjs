/** Provisional 061: disposable PG18 only. Never targets live data.
 * AUTH061_LOCAL_ONLY=YES AUTH061_EXPECTED_SHA=<exact branch SHA>
 * node --import tsx scripts/auth-session061-disposable-pg18.mjs
 */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

assert.equal(process.env.AUTH061_LOCAL_ONLY,'YES');
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.CI&&!process.env.GITHUB_ACTIONS);
assert.match(process.env.AUTH061_EXPECTED_SHA??'',/^[a-f0-9]{40}$/);
function cmd(bin,args,env=process.env,timeout=110000){
  const r=spawnSync(bin,args,{cwd:process.cwd(),env,timeout,
    encoding:'utf8',maxBuffer:3*1024*1024});
  return {code:r.status,err:r.error?.code,stdout:r.stdout??'',stderr:r.stderr??''};
}
function must(bin,args,env=process.env){
  const r=cmd(bin,args,env,45000);
  if(r.code!==0||r.err)throw Error('LOCAL_QA_COMMAND_FAILED_'+bin+'_'+args[0]);
  return r.stdout.trim();
}
assert.equal(must('git',['rev-parse','HEAD']),process.env.AUTH061_EXPECTED_SHA);
assert.equal(MIGRATION_FILES.length,57);
assert.equal(MIGRATION_FILES.at(-1),'061_auth_session_writer_boundary.sql');

const tag=randomBytes(6).toString('hex');
const docker='ozzyl-auth061-'+tag;
const db='ozzyl_billing',ownerPassword=randomBytes(20).toString('hex');
const appPassword=randomBytes(20).toString('hex');
const writerPassword=randomBytes(20).toString('hex');
const writerRole='ozzyl_auth061_qa_'+tag;
let containerStarted=false,owner,app,writer,removed=false,stage='START';
let closeAuthPool=null,closeGenericPool=null;
const report={status:'AUTH061_NOT_RUN',productionDatabaseMutated:false,
  sourceSha:process.env.AUTH061_EXPECTED_SHA,authorizationReleaseApproved:false};
try{
  stage='START_DISPOSABLE_PG18';
  must('docker',['run','-d','--rm','--pull=never',
    '--name',docker,'--label','ozzyl.qa=auth061',
    '--publish','127.0.0.1::5432',
    '--tmpfs','/var/lib/postgresql:rw,size=1536m',
    '-e','POSTGRES_USER=ozzyl_owner','-e','POSTGRES_DB='+db,
    '-e','POSTGRES_PASSWORD='+ownerPassword,'postgres:18-alpine']);
  containerStarted=true;
  assert.equal(must('docker',['inspect','--format',
    '{{index .Config.Labels "ozzyl.qa"}}',docker]),'auth061');
  const portText=must('docker',['port',docker,'5432/tcp']);
  const port=/127\.0\.0\.1:(\d+)/.exec(portText)?.[1];
  assert.ok(port,'Docker must publish localhost only');
  const host='127.0.0.1:'+port+'/'+db;
  const ownerUrl='postgres://ozzyl_owner:'+ownerPassword+'@'+host;
  const appUrl='postgres://ozzyl_app:'+appPassword+'@'+host;
  const writerUrl='postgres://'+writerRole+':'+writerPassword+'@'+host;
  const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,
    DATABASE_URL:appUrl,DATABASE_APP_PASSWORD:appPassword,
    DEALER_PLATFORM_ENABLED:'false',DEALER_DATABASE_URL:'',
    CASH_REFUND_DATABASE_URL:'',AUTH_SESSION_DATABASE_URL:writerUrl,
    SMTP_URL:'smtp://127.0.0.1:55494',SMTP_FROM:'QA <qa@example.invalid>'};
  stage='CONNECT_OWNER';
  for(let i=0;i<80;i++){
    try{
      owner=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1100});
      await owner.connect();break;
    }catch{
      await owner?.end().catch(()=>undefined);owner=null;
      await new Promise(resolve=>setTimeout(resolve,150));
    }
  }
  assert.ok(owner);
  const version=await owner.query('SHOW server_version_num');
  const ver=Number(version.rows[0].server_version_num);
  assert.ok(ver>=180000&&ver<190000);
  stage='APPLY_REPLAY';
  const parse=(r)=>r.stdout.split('\n').map(x=>{
    try{return JSON.parse(x);}catch{return null;}
  }).find(x=>x?.status==='MIGRATION_PASS');
  const first=cmd(process.execPath,['--import','tsx','src/migrate.ts'],env);
  assert.equal(first.code,0,'migration apply failed');
  assert.deepEqual([parse(first)?.applied,parse(first)?.ledgerEntries],[57,57]);
  const replay=cmd(process.execPath,['--import','tsx','src/migrate.ts'],env);
  assert.equal(replay.code,0,'migration replay failed');
  assert.deepEqual([parse(replay)?.applied,parse(replay)?.skipped],[0,57]);

  stage='PROVISION_SYNTHETIC_WRITER';
  await owner.query('CREATE ROLE '+writerRole+
    " LOGIN INHERIT PASSWORD '"+writerPassword+
    "' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS");
  await owner.query('GRANT ozzyl_auth_session_writer TO '+
    writerRole+' WITH INHERIT TRUE, SET FALSE');
  app=new pg.Client({connectionString:appUrl});
  writer=new pg.Client({connectionString:writerUrl});
  await app.connect();await writer.connect();

  stage='ACL_CHECKS';
  const acl=(await owner.query(`SELECT
    has_table_privilege('ozzyl_app','public.sessions','SELECT') AS read_sessions,
    has_table_privilege('ozzyl_app','public.sessions','INSERT') AS insert_sessions,
    has_any_column_privilege('ozzyl_app','public.sessions','INSERT') AS column_insert,
    has_table_privilege('ozzyl_app','public.sessions','DELETE') AS revoke_sessions,
    has_any_column_privilege('ozzyl_auth_session_writer','public.sessions','INSERT')
       AS writer_insert,
    has_table_privilege('ozzyl_auth_session_writer','public.sessions','SELECT')
       AS writer_select,
    pg_has_role('ozzyl_app','ozzyl_auth_session_writer','MEMBER') AS app_in_writer,
    has_column_privilege('ozzyl_app','public.users','password_hash','UPDATE')
       AS unsafe_password_update,
    has_table_privilege('ozzyl_app','public.memberships','INSERT')
       AS unsafe_membership_insert,
    has_table_privilege('ozzyl_app','public.google_identities','INSERT')
       AS unsafe_google_binding,
    has_table_privilege('ozzyl_app','public.marketing_consent_events','INSERT')
       AS consent_insert`)).rows[0];
  assert.equal(acl.read_sessions,true);
  assert.equal(acl.insert_sessions,false);
  assert.equal(acl.column_insert,false);
  assert.equal(acl.revoke_sessions,true);
  assert.equal(acl.writer_insert,true);
  assert.equal(acl.writer_select,false);
  assert.equal(acl.app_in_writer,false);
  assert.equal(acl.consent_insert,false);

  stage='FORGED_SESSION_DENIAL';
  const user=randomUUID(),forged=randomBytes(32).toString('hex');
  await owner.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
    VALUES($1,$2,'Synthetic Owner','synthetic',now())`,
    [user,'auth061-'+tag+'@example.invalid']);
  let sqlState='';
  try{
    await app.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
      VALUES($1,$2,now()+interval '7 days')`,[forged,user]);
  }catch(error){sqlState=error.code??'';}
  assert.equal(sqlState,'42501');

  stage='AUTHORIZED_SESSION_PERSISTENCE';
  process.env.DATABASE_URL=appUrl;
  process.env.DATABASE_OWNER_URL=ownerUrl;
  process.env.AUTH_SESSION_DATABASE_URL=writerUrl;
  process.env.DATABASE_APP_PASSWORD=appPassword;
  process.env.DEALER_DATABASE_URL='';
  process.env.CASH_REFUND_DATABASE_URL='';
  const {insertAuthenticatedSession,closeAuthSessionWriterForLocalQa}=await import('../src/auth-session-writer.js');
  closeAuthPool=closeAuthSessionWriterForLocalQa;
  const trusted=randomBytes(32).toString('hex');
  await insertAuthenticatedSession(trusted,user);
  const visible=await app.query('SELECT user_id FROM sessions WHERE token_hash=$1',[trusted]);
  assert.equal(visible.rows[0]?.user_id,user);
  let writerReadDenied='';
  try{await writer.query('SELECT user_id FROM sessions LIMIT 1');}
  catch(error){writerReadDenied=error.code??'';}
  assert.equal(writerReadDenied,'42501');
  stage='AUTH_CREATE_SESSION_AND_COOKIE_ROUNDTRIP';
  // Exercise the actual reusable HTTP identity path, not only the DB adapter.
  const {pool:genericPool}=await import('../src/db.js');
  closeGenericPool=()=>genericPool.end();
  const {createSession,actorFromRequest,cookieName}=await import('../src/auth.js');
  let issuedCookie=null;
  await createSession(user,{
    setCookie(name,token,options){issuedCookie={name,token,options};}
  });
  assert.equal(issuedCookie?.name,cookieName);
  assert.equal(issuedCookie?.options?.httpOnly,true);
  const roundTripActor=await actorFromRequest({
    cookies:{[cookieName]:issuedCookie.token}
  });
  assert.equal(roundTripActor?.id,user);
  const residual=Boolean(acl.unsafe_password_update||acl.unsafe_membership_insert||
    acl.unsafe_google_binding);
  report.status=residual?'AUTH061_SESSION_CONTAINMENT_PASS_GLOBAL_AUTH_HOLD':
    'AUTH061_SESSION_CONTAINMENT_PASS_IDENTITY_REVIEW_REQUIRED';
  Object.assign(report,{migrationCount:57,replayedChecksums:57,
    genericSessionInsertDenied:true,authorizedSessionPersisted:true,
    authenticatedCookieRoundTrip:true,
    writerSessionReadDenied:true,genericSessionRevokeStillAllowed:true,
    consentWriteStillFailClosed:true,
    residualCredentialUpdateGrant:acl.unsafe_password_update,
    residualOwnerMembershipInsertGrant:acl.unsafe_membership_insert,
    residualGoogleBindingInsertGrant:acl.unsafe_google_binding});
}catch(e){
  report.status='AUTH061_QA_FAILED';
  report.failedStage=stage;
  report.error=String(e?.message??e).slice(0,180);
  process.exitCode=1;
}finally{
  if(closeAuthPool){
    try{await closeAuthPool();}
    catch{report.authPoolCleanupHold=true;process.exitCode=1;}
  }
  if(closeGenericPool){
    try{await closeGenericPool();}
    catch{report.genericPoolCleanupHold=true;process.exitCode=1;}
  }
  await writer?.end().catch(()=>undefined);
  await app?.end().catch(()=>undefined);
  await owner?.end().catch(()=>undefined);
  if(containerStarted){
    try{
      assert.equal(must('docker',['inspect','--format',
        '{{index .Config.Labels "ozzyl.qa"}}',docker]),'auth061');
      must('docker',['rm','-f',docker]);removed=true;
    }catch{report.cleanupHold=true;process.exitCode=1;}
  }
}
report.disposableDockerRemoved=removed;
console.log(JSON.stringify(report));
