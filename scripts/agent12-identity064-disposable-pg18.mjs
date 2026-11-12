/** Agent12 061-064 current-main disposable PG18 only. Never targets live data.
 * AUTH062_LOCAL_ONLY=YES AUTH062_EXPECTED_SHA=<exact branch SHA>
 * node --import tsx scripts/auth-session061-disposable-pg18.mjs
 */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

assert.equal(process.env.AUTH062_LOCAL_ONLY,'YES');
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.CI&&!process.env.GITHUB_ACTIONS);
assert.match(process.env.AUTH062_EXPECTED_SHA??'',/^[a-f0-9]{40}$/);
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
assert.equal(must('git',['rev-parse','HEAD']),process.env.AUTH062_EXPECTED_SHA);
assert.equal(MIGRATION_FILES.length,60);
assert.equal(MIGRATION_FILES.at(-1),'064_membership_row_lock_anchor.sql');

const tag=randomBytes(6).toString('hex');
const docker='ozzyl-auth062-'+tag;
const db='ozzyl_billing',ownerPassword=randomBytes(20).toString('hex');
const appPassword=randomBytes(20).toString('hex');
const writerPassword=randomBytes(20).toString('hex');
const controlPassword=randomBytes(20).toString('hex');
const writerRole='ozzyl_auth061_qa_'+tag;
const controlRole='ozzyl_auth062_control_qa_'+tag;
let containerStarted=false,owner,app,writer,control,removed=false,stage='START';
let closeAuthPool=null,closeControlPool=null,closeGenericPool=null;
const report={status:'AUTH062_NOT_RUN',productionDatabaseMutated:false,
  sourceSha:process.env.AUTH062_EXPECTED_SHA,authorizationReleaseApproved:false};
try{
  stage='START_DISPOSABLE_PG18';
  must('docker',['run','-d','--rm','--pull=never',
    '--name',docker,'--label','ozzyl.qa=auth062',
    '--publish','127.0.0.1::5432',
    '--tmpfs','/var/lib/postgresql:rw,size=1536m',
    '-e','POSTGRES_USER=ozzyl_owner','-e','POSTGRES_DB='+db,
    '-e','POSTGRES_PASSWORD='+ownerPassword,'postgres:18-alpine']);
  containerStarted=true;
  assert.equal(must('docker',['inspect','--format',
    '{{index .Config.Labels "ozzyl.qa"}}',docker]),'auth062');
  const portText=must('docker',['port',docker,'5432/tcp']);
  const port=/127\.0\.0\.1:(\d+)/.exec(portText)?.[1];
  assert.ok(port,'Docker must publish localhost only');
  const host='127.0.0.1:'+port+'/'+db;
  const ownerUrl='postgres://ozzyl_owner:'+ownerPassword+'@'+host;
  const appUrl='postgres://ozzyl_app:'+appPassword+'@'+host;
  const writerUrl='postgres://'+writerRole+':'+writerPassword+'@'+host;
  const controlUrl='postgres://'+controlRole+':'+controlPassword+'@'+host;
  const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,
    DATABASE_URL:appUrl,DATABASE_APP_PASSWORD:appPassword,
    DEALER_PLATFORM_ENABLED:'false',DEALER_DATABASE_URL:'',
    CASH_REFUND_DATABASE_URL:'',AUTH_SESSION_DATABASE_URL:writerUrl,AUTH_CONTROL_DATABASE_URL:controlUrl,ENABLE_LOCAL_SIGNUP:'false',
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
  assert.deepEqual([parse(first)?.applied,parse(first)?.ledgerEntries],[60,60]);
  const replay=cmd(process.execPath,['--import','tsx','src/migrate.ts'],env);
  assert.equal(replay.code,0,'migration replay failed');
  assert.deepEqual([parse(replay)?.applied,parse(replay)?.skipped],[0,60]);

  stage='PROVISION_SYNTHETIC_WRITER';
  await owner.query('CREATE ROLE '+writerRole+
    " LOGIN INHERIT PASSWORD '"+writerPassword+
    "' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS");
  await owner.query('GRANT ozzyl_auth_session_writer TO '+
    writerRole+' WITH INHERIT TRUE, SET FALSE');
  await owner.query('CREATE ROLE '+controlRole+
    " LOGIN INHERIT PASSWORD '"+controlPassword+
    "' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS");
  await owner.query('GRANT ozzyl_auth_control_writer TO '+
    controlRole+' WITH INHERIT TRUE, SET FALSE');
  app=new pg.Client({connectionString:appUrl});
  writer=new pg.Client({connectionString:writerUrl});
  control=new pg.Client({connectionString:controlUrl});
  await app.connect();await writer.connect();await control.connect();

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

  stage='FORGED_IDENTITY_WRITE_DENIALS';
  const forbidden=[
    ["password","UPDATE users SET password_hash='hacked' WHERE id=$1",[randomUUID()]],
    ["user","INSERT INTO users(id,email,display_name,password_hash) VALUES($1,$2,'Forged','x')",
      [randomUUID(),'forged-'+tag+'@example.invalid']],
    ["membership","INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER')",
      [randomUUID(),randomUUID()]],
    ["google","INSERT INTO google_identities(google_sub,user_id,email_at_link) VALUES($1,$2,$3)",
      ['fake-'+tag,randomUUID(),'fake@example.invalid']],
    ["token","INSERT INTO identity_tokens(token_hash,user_id,purpose,expires_at) VALUES($1,$2,'PASSWORD_RESET',now()+interval '1 day')",
      ['fake-'+tag,randomUUID()]],
    ["shop-policy","UPDATE shops SET subscription_mode='ONGOING' WHERE id=$1",[randomUUID()]],
    ["google-audience","UPDATE platform_settings SET google_client_id='forged' WHERE singleton_id=1",[]]
  ];
  for(const [label,sql,args] of forbidden){
    let errorCode='';
    try{await app.query(sql,args);}catch(e){errorCode=e.code??'';}
    assert.equal(errorCode,'42501',label);
  }
  const extra=(await owner.query(`SELECT
    has_any_column_privilege('ozzyl_app','public.users','INSERT') AS u,
    has_any_column_privilege('ozzyl_app','public.memberships','INSERT') AS m,
    has_any_column_privilege('ozzyl_app','public.google_identities','INSERT') AS g,
    has_any_column_privilege('ozzyl_app','public.identity_tokens','INSERT') AS t,
    has_column_privilege('ozzyl_app','public.users','password_hash','UPDATE') AS p,
    has_column_privilege('ozzyl_app','public.memberships','active','UPDATE') AS a,
    has_column_privilege('ozzyl_app','public.platform_settings','google_client_id','UPDATE') AS c
  `)).rows[0];
  assert.ok(Object.values(extra).every(value=>value===false));
  stage='TRUSTED_CONTROL_MUTATION';
  const syntheticUser=randomUUID(),syntheticShop=randomUUID();
  await owner.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
    VALUES($1,$2,'Synthetic Owner','synthetic',now())`,
    [syntheticUser,'control-'+tag+'@example.invalid']);
  await owner.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until)
    VALUES($1,$2,'Synthetic Shop',$3,now()+interval '60 days')`,
    [syntheticShop,'control-'+tag,syntheticUser]);
  process.env.DATABASE_URL=appUrl;
  process.env.DATABASE_OWNER_URL=ownerUrl;
  process.env.DATABASE_APP_PASSWORD=appPassword;
  process.env.AUTH_SESSION_DATABASE_URL=writerUrl;
  process.env.AUTH_CONTROL_DATABASE_URL=controlUrl;
  process.env.ENABLE_LOCAL_SIGNUP='false';
  const {authControlClient,scopedAuthControlTx,closeAuthControlPoolForLocalQa}=
    await import('../src/auth-control-db.js');
  closeControlPool=closeAuthControlPoolForLocalQa;
  const trustedControl=await authControlClient();
  try{
    const updated=await trustedControl.query(
      'UPDATE users SET password_hash=$2 WHERE id=$1 RETURNING id',
      [syntheticUser,'test-hash-updated']);
    assert.equal(updated.rows[0]?.id,syntheticUser);
    const inserted=await trustedControl.query(
      "INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true) RETURNING user_id",
      [syntheticShop,syntheticUser]);
    assert.equal(inserted.rows[0]?.user_id,syntheticUser);
  }finally{trustedControl.release();}
  const scoped=await scopedAuthControlTx(syntheticShop,tx=>
    tx.query('SELECT id FROM shops WHERE id=$1',[syntheticShop]));
  assert.equal(scoped.rows[0]?.id,syntheticShop);
  Object.assign(report,{genericIdentityForgedWritesDenied:forbidden.length,
    trustedControlWriterWorks:true});

  stage='HTTP_PASSWORD_AND_GOOGLE_SESSION_FLOW';
  const {passwordHash}=await import('../src/auth.js');
  const password='Synthetic062-Secure-Password!';
  const passwordDigest=await passwordHash(password);
  await control.query('UPDATE users SET password_hash=$2 WHERE id=$1',
    [syntheticUser,passwordDigest]);
  const sampleGoogleId='google-test-'+tag;
  const clientId='1234567890-auth062test.apps.googleusercontent.com';
  await control.query(
    'UPDATE platform_settings SET google_client_id=$1 WHERE singleton_id=1',[clientId]);
  await control.query(
    'INSERT INTO google_identities(google_sub,user_id,email_at_link) VALUES($1,$2,$3)',
    [sampleGoogleId,syntheticUser,'control-'+tag+'@example.invalid']);
  let nonceForVerifier='';
  const {buildApp}=await import('../src/app.js');
  const server=await buildApp({googleVerifier:async()=>{
    return {sub:sampleGoogleId,email:'control-'+tag+'@example.invalid',
      emailVerified:true,name:'Synthetic Owner',hostedDomain:null,
      nonce:nonceForVerifier,authoritative:true};
  }});
  const {pool:qaGenericPool}=await import('../src/db.js');
  closeGenericPool=()=>qaGenericPool.end();
  try{
    const login=await server.inject({method:'POST',url:'/api/auth/login',
      headers:{'x-ozzyl-client':'1'},
      payload:{email:'control-'+tag+'@example.invalid',password}});
    assert.equal(login.statusCode,200,'password login: '+login.body.slice(0,180));
    const sessionCookie=login.cookies.find(x=>x.name==='ozzyl_session');
    assert.ok(sessionCookie?.value,'password login session cookie');
    const me=await server.inject({method:'GET',url:'/api/me',
      headers:{cookie:'ozzyl_session='+sessionCookie.value}});
    assert.equal(me.statusCode,200);
    assert.equal(me.json().user.id,syntheticUser);

    const nonceReply=await server.inject({method:'GET',url:'/api/auth/google/nonce'});
    assert.equal(nonceReply.statusCode,200,'Google nonce: '+nonceReply.body.slice(0,180));
    nonceForVerifier=nonceReply.json().nonce;
    const nonceCookie=nonceReply.cookies.find(x=>x.name==='ozzyl_google_nonce');
    assert.ok(nonceCookie?.value,'Google nonce cookie');
    const google=await server.inject({method:'POST',url:'/api/auth/google',
      headers:{'x-ozzyl-client':'1',
        cookie:'ozzyl_google_nonce='+nonceCookie.value},
      payload:{credential:'x'.repeat(140)}});
    assert.equal(google.statusCode,200,
      'mocked-GIS Google login: '+google.body.slice(0,180));
    assert.ok(google.cookies.some(x=>x.name==='ozzyl_session'),
      'Google login must mint trusted session');
    stage='POST_064_AUTH_LIFECYCLE';
    const badCookie=randomBytes(32).toString('base64url');
    const {actorFromRequest:actorCheck,shopActor:membershipCheck,
      cookieName:cookieKey}=await import('../src/auth.js');
    const hash=value=>createHash('sha256').update(value).digest('hex');
    assert.equal(await actorCheck({cookies:{[cookieKey]:badCookie}}),null);

    // Signup is not reopened for legacy browser testing. The registered route
    // stays disabled, while a synthetic, trusted control-writer fixture creates
    // only the accounts needed for positive/negative identity regression.
    const off=await server.inject({method:'POST',url:'/api/auth/register',
      headers:{'x-ozzyl-client':'1'},payload:{
        email:'not-enabled-'+tag+'@example.invalid',
        displayName:'Disabled Account',shopName:'Disabled Shop',
        password:'QATestNoSignup!064'}});
    assert.equal(off.statusCode,403,'signup must remain disabled');

    const cashierId=randomUUID(),cashierEmail='cashier-'+tag+'@example.invalid';
    const invite=randomBytes(32).toString('base64url');
    await control.query(`INSERT INTO users(id,email,display_name,password_hash)
      VALUES($1,$2,'Synthetic Cashier','!INVITED!')`,[cashierId,cashierEmail]);
    await control.query(`INSERT INTO memberships(shop_id,user_id,role,active)
      VALUES($1,$2,'CASHIER',false)`,[syntheticShop,cashierId]);
    await control.query(`INSERT INTO identity_tokens(token_hash,user_id,shop_id,purpose,expires_at)
      VALUES($1,$2,$3,'STAFF_INVITE',now()+interval '1 day')`,
      [hash(invite),cashierId,syntheticShop]);
    const invitation=await server.inject({method:'POST',url:'/api/auth/invitation/accept',
      headers:{'x-ozzyl-client':'1'},
      payload:{token:invite,password:'QaCashier!Token064'}});
    assert.equal(invitation.statusCode,200,'staff invite: '+invitation.body.slice(0,160));
    const staffCookie=invitation.cookies.find(x=>x.name==='ozzyl_session')?.value;
    assert.ok(staffCookie);
    const cashierActor=await membershipCheck({cookies:{[cookieKey]:staffCookie}},syntheticShop);
    assert.equal(cashierActor?.role,'CASHIER');
    const repeatedInvite=await server.inject({method:'POST',url:'/api/auth/invitation/accept',
      headers:{'x-ozzyl-client':'1'},
      payload:{token:invite,password:'QaCashier!Token064'}});
    assert.equal(repeatedInvite.statusCode,422,'staff invite replay');

    const otherOwner=randomUUID(),otherShop=randomUUID();
    await control.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
      VALUES($1,$2,'Other Owner','!GOOGLE_ONLY!',now())`,
      [otherOwner,'other-'+tag+'@example.invalid']);
    await control.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until)
      VALUES($1,$2,'Other Tenant',$3,now()+interval '30 days')`,
      [otherShop,'second-'+tag,otherOwner]);
    await control.query(`INSERT INTO memberships(shop_id,user_id,role)
      VALUES($1,$2,'OWNER')`,[otherShop,otherOwner]);
    assert.equal(await membershipCheck({cookies:{[cookieKey]:staffCookie}},otherShop),null);
    // Raw tenant RLS is an additional shop GUC fence, not proof of identity.
    await owner.query("INSERT INTO audit_events(shop_id,user_id,action) VALUES($1,$2,'AGENT12_RLS_QA')",
      [syntheticShop,syntheticUser]);
    await owner.query("INSERT INTO audit_events(shop_id,user_id,action) VALUES($1,$2,'AGENT12_RLS_QA')",
      [otherShop,otherOwner]);
    for(const shopId of [syntheticShop,otherShop]){
      await app.query('BEGIN');
      try{
        await app.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
        const records=await app.query(
          "SELECT shop_id FROM audit_events WHERE action='AGENT12_RLS_QA'");
        assert.equal(records.rowCount,1,'shop-scoped FORCE RLS');
        assert.equal(records.rows[0].shop_id,shopId);
      }finally{await app.query('ROLLBACK');}
    }
    // The GUC is SQL-caller controlled: raw database credential compromise can
    // switch tenant context. This is a separate residual DB-role threat, NOT
    // evidence that HTTP cashier role authorizes a different shop.
    Object.assign(report,{twoTenantForcedRlsScopedReads:true,
      rawSqlTenantGucIsCallerControlled:true,
      databaseRoleCredentialTheftCrossTenantRisk:'HOLD'});

    const emailPending=randomUUID();
    const pendingPassword='QaPendingEmail!064';
    const pendingHash=await passwordHash(pendingPassword);
    await control.query(
      "INSERT INTO users(id,email,display_name,password_hash) VALUES($1,$2,'Pending Email',$3)",
      [emailPending,'pending-'+tag+'@example.invalid',pendingHash]);
    const pendingLogin=await server.inject({method:'POST',url:'/api/auth/login',
      headers:{'x-ozzyl-client':'1'},
      payload:{email:'pending-'+tag+'@example.invalid',password:pendingPassword}});
    assert.equal(pendingLogin.statusCode,401,'unverified email may not login');
    Object.assign(report,{unverifiedEmailDenied:true});
    const forgedMe=await server.inject({method:'GET',url:'/api/me',
      headers:{cookie:'ozzyl_session='+badCookie}});
    assert.equal(forgedMe.statusCode,401);

    const expiredCookie=randomBytes(32).toString('base64url');
    await writer.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
      VALUES($1,$2,now()-interval '1 minute')`,
      [hash(expiredCookie),syntheticUser]);
    assert.equal(await actorCheck({cookies:{[cookieKey]:expiredCookie}}),null);

    const reset=randomBytes(32).toString('base64url');
    await control.query(`INSERT INTO identity_tokens(token_hash,user_id,purpose,expires_at)
      VALUES($1,$2,'PASSWORD_RESET',now()+interval '30 minutes')`,
      [hash(reset),syntheticUser]);
    const resetOk=await server.inject({method:'POST',url:'/api/auth/password-reset/confirm',
      headers:{'x-ozzyl-client':'1'},
      payload:{token:reset,password:'QaOwnerPasswordReset!064'}});
    assert.equal(resetOk.statusCode,200,'reset: '+resetOk.body.slice(0,140));
    const resetReplay=await server.inject({method:'POST',url:'/api/auth/password-reset/confirm',
      headers:{'x-ozzyl-client':'1'},
      payload:{token:reset,password:'QaOwnerPasswordReset!064'}});
    assert.equal(resetReplay.statusCode,422);
    const revoked=await server.inject({method:'GET',url:'/api/me',
      headers:{cookie:'ozzyl_session='+sessionCookie.value}});
    assert.equal(revoked.statusCode,401,'old session survives reset');
    const newLogin=await server.inject({method:'POST',url:'/api/auth/login',
      headers:{'x-ozzyl-client':'1'},
      payload:{email:'control-'+tag+'@example.invalid',
        password:'QaOwnerPasswordReset!064'}});
    assert.equal(newLogin.statusCode,200);
    const freshCookie=newLogin.cookies.find(x=>x.name==='ozzyl_session')?.value;
    assert.ok(freshCookie);
    const out=await server.inject({method:'POST',url:'/api/auth/logout',
      headers:{'x-ozzyl-client':'1',cookie:'ozzyl_session='+freshCookie}});
    assert.equal(out.statusCode,200);
    const afterLogout=await server.inject({method:'GET',url:'/api/me',
      headers:{cookie:'ozzyl_session='+freshCookie}});
    assert.equal(afterLogout.statusCode,401);
    Object.assign(report,{signupGatePreserved:true,forgedCookieDenied:true,
      staffInviteAccepted:true,staffInviteReplayDenied:true,
      cashierCrossTenantDenied:true,expiredSessionDenied:true,
      resetOnceAndRevokesSessions:true,logoutRevokesSession:true});

    Object.assign(report,{passwordLoginHttpPass:true,googleLinkedLoginHttpPass:true,
      googleVerifierMode:'SYNTHETIC_STUB_NOT_REAL_GOOGLE_ID_TOKEN'});
  }finally{await server.close();}



  stage='FORGED_SESSION_DENIAL';
  const user=randomUUID(),forged=randomBytes(32).toString('hex');
  await owner.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
    VALUES($1,$2,'Synthetic Owner','synthetic',now())`,
    [user,'auth062-'+tag+'@example.invalid']);
  let sqlState='';
  try{
    await app.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
      VALUES($1,$2,now()+interval '7 days')`,[forged,user]);
  }catch(error){sqlState=error.code??'';}
  assert.equal(sqlState,'42501');

  stage='POST_064_ADVERSARIAL_SQL';
  const moreDenied=[
    ['session-expiry-tamper',"UPDATE sessions SET expires_at=now() WHERE token_hash=$1",['missing']],
    ['owner-role-tamper',"UPDATE memberships SET role='OWNER' WHERE shop_id=$1",[syntheticShop]],
    ['membership-reactivate',"UPDATE memberships SET active=true WHERE shop_id=$1",[syntheticShop]],
    ['membership-unrevoke',"UPDATE memberships SET invite_revoked_at=NULL WHERE shop_id=$1",[syntheticShop]],
    ['verified-email-forge',"UPDATE users SET email_verified_at=now() WHERE id=$1",[syntheticUser]],
    ['platform-admin-forge',"INSERT INTO platform_admins(user_id) VALUES($1)",[syntheticUser]]
  ];
  for(const [label,sql,args] of moreDenied){
    let code='';
    try{await app.query(sql,args);}catch(e){code=e.code??'';}
    assert.equal(code,'42501',label);
  }
  for(const role of ['ozzyl_auth_session_writer','ozzyl_auth_control_writer',
    'ozzyl_consent_writer','ozzyl_dealer_platform']){
    const check=await owner.query('SELECT pg_has_role($1,$2,$3) AS member',
      ['ozzyl_app',role,'MEMBER']);
    assert.equal(check.rows[0].member,false,'generic app membership '+role);
    let code='';
    try{await app.query('SET ROLE '+role);}catch(e){code=e.code??'';}
    assert.equal(code,'42501','SET ROLE '+role);
  }
  const fnAcl=await owner.query(`SELECT
    has_function_privilege('ozzyl_app',
      'public.dealer_lock_verified_user(uuid)','EXECUTE') AS dealer,
    has_function_privilege('ozzyl_app',
      'public.marketing_consent_lock_authority(uuid,uuid,uuid)','EXECUTE') AS consent`);
  assert.deepEqual(fnAcl.rows[0],{dealer:false,consent:false});
  Object.assign(report,{post064AdditionalPrivilegeDenials:moreDenied.length,
    restrictedSetRoleDenials:4,privateFunctionExecutionDenied:true});
  stage='AUTHORIZED_SESSION_PERSISTENCE';
  process.env.DATABASE_URL=appUrl;
  process.env.DATABASE_OWNER_URL=ownerUrl;
  process.env.AUTH_SESSION_DATABASE_URL=writerUrl;
  process.env.AUTH_CONTROL_DATABASE_URL=controlUrl;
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
  const residual=Object.values(extra).some(Boolean);
  report.status=residual?'AGENT12_IDENTITY064_PG18_FAIL':'AGENT12_IDENTITY064_PG18_PASS';
  Object.assign(report,{migrationCount:60,replayedChecksums:60,
    genericSessionInsertDenied:true,authorizedSessionPersisted:true,
    authenticatedCookieRoundTrip:true,
    writerSessionReadDenied:true,genericSessionRevokeStillAllowed:true,
    consentWriteStillFailClosed:true,
    residualCredentialUpdateGrant:extra.p,
    residualOwnerMembershipInsertGrant:extra.m,
    residualGoogleBindingInsertGrant:extra.g});
}catch(e){
  report.status='AGENT12_IDENTITY064_PG18_FAIL';
  report.failedStage=stage;
  report.error=String(e?.message??e).slice(0,180);
  process.exitCode=1;
}finally{
  if(closeControlPool){
    try{await closeControlPool();}
    catch{report.authControlCleanupHold=true;process.exitCode=1;}
  }
  if(closeAuthPool){
    try{await closeAuthPool();}
    catch{report.authPoolCleanupHold=true;process.exitCode=1;}
  }
  if(closeGenericPool){
    try{await closeGenericPool();}
    catch{report.genericPoolCleanupHold=true;process.exitCode=1;}
  }
  await control?.end().catch(()=>undefined);
  await writer?.end().catch(()=>undefined);
  await app?.end().catch(()=>undefined);
  await owner?.end().catch(()=>undefined);
  if(containerStarted){
    try{
      assert.equal(must('docker',['inspect','--format',
        '{{index .Config.Labels "ozzyl.qa"}}',docker]),'auth062');
      must('docker',['rm','-f',docker]);removed=true;
    }catch{report.cleanupHold=true;process.exitCode=1;}
  }
}
report.disposableDockerRemoved=removed;
console.log(JSON.stringify(report));
