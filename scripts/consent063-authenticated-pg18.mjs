/** Provisional 061: disposable PG18 only. Never targets live data.
 * AUTH062_LOCAL_ONLY=YES CONSENT063_EXPECTED_SHA=<exact branch SHA>
 * node --import tsx scripts/auth-session061-disposable-pg18.mjs
 */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createCipheriv} from 'node:crypto';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

assert.equal(process.env.AUTH062_LOCAL_ONLY,'YES');
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.CI&&!process.env.GITHUB_ACTIONS);
assert.match(process.env.CONSENT063_EXPECTED_SHA??'',/^[a-f0-9]{40}$/);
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
assert.equal(must('git',['rev-parse','HEAD']),process.env.CONSENT063_EXPECTED_SHA);
assert.equal(MIGRATION_FILES.length,60);
assert.equal(MIGRATION_FILES.at(-1),'064_membership_row_lock_anchor.sql');

const tag=randomBytes(6).toString('hex');
const docker='ozzyl-auth062-'+tag;
const db='ozzyl_billing',ownerPassword=randomBytes(20).toString('hex');
const appPassword=randomBytes(20).toString('hex');
const writerPassword=randomBytes(20).toString('hex');
const controlPassword=randomBytes(20).toString('hex');
const consentPassword=randomBytes(20).toString('hex');
const writerRole='ozzyl_auth061_qa_'+tag;
const controlRole='ozzyl_auth062_control_qa_'+tag;
const consentRole='ozzyl_consent063_qa_'+tag;
let containerStarted=false,owner,app,writer,control,consentDb,removed=false,stage='START';
let closeAuthPool=null,closeControlPool=null,closeConsentPool=null,closeGenericPool=null;
const report={status:'CONSENT063_NOT_RUN',productionDatabaseMutated:false,
  sourceSha:process.env.CONSENT063_EXPECTED_SHA,authorizationReleaseApproved:false};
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
  const consentUrl='postgres://'+consentRole+':'+consentPassword+'@'+host;
  const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,
    DATABASE_URL:appUrl,DATABASE_APP_PASSWORD:appPassword,
    DEALER_PLATFORM_ENABLED:'false',DEALER_DATABASE_URL:'',
    CASH_REFUND_DATABASE_URL:'',AUTH_SESSION_DATABASE_URL:writerUrl,AUTH_CONTROL_DATABASE_URL:controlUrl,CONSENT_WRITER_DATABASE_URL:consentUrl,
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
  await owner.query('CREATE ROLE '+consentRole+
    " LOGIN INHERIT PASSWORD '"+consentPassword+
    "' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS");
  await owner.query('GRANT ozzyl_consent_writer TO '+
    consentRole+' WITH INHERIT TRUE, SET FALSE');
  app=new pg.Client({connectionString:appUrl});
  writer=new pg.Client({connectionString:writerUrl});
  control=new pg.Client({connectionString:controlUrl});
  consentDb=new pg.Client({connectionString:consentUrl});
  await app.connect();await writer.connect();await control.connect();await consentDb.connect();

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
  process.env.CONSENT_WRITER_DATABASE_URL=consentUrl;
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
    Object.assign(report,{passwordLoginHttpPass:true,googleLinkedLoginHttpPass:true,
      googleVerifierMode:'SYNTHETIC_STUB_NOT_REAL_GOOGLE_ID_TOKEN'});

    stage='AUTHENTICATED_OWNER_CONSENT_HTTP';
    const customerId=randomUUID();
    await owner.query(`INSERT INTO customers(id,shop_id,name,phone,active)
      VALUES($1,$2,'Synthetic Consent Buyer','+8801712345678',true)`,
      [customerId,syntheticShop]);
    const endpoint='/api/shops/'+syntheticShop+'/customers/'+customerId+
      '/marketing-consent';
    const authCookie='ozzyl_session='+sessionCookie.value;
    const consentHeaders={'x-ozzyl-client':'1',cookie:authCookie};
    const initial=await server.inject({method:'GET',
      url:endpoint+'?purpose=PROMOTIONAL_OFFERS',headers:{cookie:authCookie}});
    assert.equal(initial.statusCode,200,'initial consent: '+initial.body.slice(0,200));
    assert.equal(initial.json().consents.SMS.eligible,false);
    const optin=await server.inject({method:'POST',url:endpoint,headers:consentHeaders,
      payload:{channel:'SMS',purpose:'PROMOTIONAL_OFFERS',
        commandId:randomUUID(),decision:'OPT_IN',affirmative:true,
        expectedRevision:null,noticeVersion:'ozzyl-consent-bn-v1'}});
    assert.equal(optin.statusCode,200,'opt in: '+optin.body.slice(0,280));
    assert.equal(optin.json().consent.eligible,true);
    const revokeId=randomUUID();
    const revokeBody={channel:'SMS',purpose:'PROMOTIONAL_OFFERS',
      commandId:revokeId,decision:'REVOKE'};
    const revoke=await server.inject({method:'POST',url:endpoint,
      headers:consentHeaders,payload:revokeBody});
    assert.equal(revoke.statusCode,200,'revoke: '+revoke.body.slice(0,280));
    assert.equal(revoke.json().consent.eligible,false);
    const replay=await server.inject({method:'POST',url:endpoint,
      headers:consentHeaders,payload:revokeBody});
    assert.equal(replay.statusCode,200,'revoke replay');
    const noAuth=await server.inject({method:'POST',url:endpoint,
      headers:{'x-ozzyl-client':'1'},
      payload:{channel:'SMS',purpose:'PROMOTIONAL_OFFERS',
        commandId:randomUUID(),decision:'REVOKE'}});
    assert.equal(noAuth.statusCode,401);
    const stale=await server.inject({method:'POST',url:endpoint,headers:consentHeaders,
      payload:{channel:'SMS',purpose:'PROMOTIONAL_OFFERS',
        commandId:randomUUID(),decision:'OPT_IN',affirmative:true,
        expectedRevision:'1',noticeVersion:'ozzyl-consent-bn-v1'}});
    assert.equal(stale.statusCode,409);
    const count=await owner.query(`
      SELECT count(*)::int AS n FROM marketing_consent_events
      WHERE shop_id=$1 AND customer_id=$2 AND channel='SMS'
        AND purpose='PROMOTIONAL_OFFERS'`,[syntheticShop,customerId]);
    assert.equal(count.rows[0].n,2);
    stage='AUTH064_EXPIRED_REVOKED_AND_CROSS_SHOP_DENIAL';
    const {sessionTokenHash:hashSession}=await import('../src/auth.js');
    const {scopedAuthenticatedConsentTx}=await import('../src/consent-writer-db.js');
    const getExtraSession=async()=>{
      const response=await server.inject({method:'POST',url:'/api/auth/login',
        headers:{'x-ozzyl-client':'1'},payload:{
          email:'control-'+tag+'@example.invalid',password}});
      assert.equal(response.statusCode,200,'additional synthetic Owner login');
      const cookie=response.cookies.find(x=>x.name==='ozzyl_session');
      assert.ok(cookie?.value);
      return cookie.value;
    };
    const deniedRevokeBody=()=>({channel:'SMS',purpose:'PROMOTIONAL_OFFERS',
      commandId:randomUUID(),decision:'REVOKE'});
    const expiredToken=await getExtraSession();
    const expiredHash=hashSession(expiredToken);
    await owner.query(`UPDATE sessions SET expires_at=now()-interval '60 seconds'
      WHERE token_hash=$1`,[expiredHash]);
    const expiredHttp=await server.inject({method:'POST',url:endpoint,
      headers:{'x-ozzyl-client':'1',cookie:'ozzyl_session='+expiredToken},
      payload:deniedRevokeBody()});
    assert.equal(expiredHttp.statusCode,401,'expired Owner cookie rejected');
    await assert.rejects(
      scopedAuthenticatedConsentTx(syntheticShop,syntheticUser,expiredHash,
        async()=>true),
      e=>e?.statusCode===401&&e?.code==='CONSENT_SESSION_EXPIRED');

    const revokedToken=await getExtraSession();
    const revokedHash=hashSession(revokedToken);
    await owner.query('DELETE FROM sessions WHERE token_hash=$1',[revokedHash]);
    const revokedHttp=await server.inject({method:'POST',url:endpoint,
      headers:{'x-ozzyl-client':'1',cookie:'ozzyl_session='+revokedToken},
      payload:deniedRevokeBody()});
    assert.equal(revokedHttp.statusCode,401,'revoked Owner cookie rejected');
    await assert.rejects(
      scopedAuthenticatedConsentTx(syntheticShop,syntheticUser,revokedHash,
        async()=>true),
      e=>e?.statusCode===401&&e?.code==='CONSENT_SESSION_EXPIRED');

    const foreignUser=randomUUID(),foreignShop=randomUUID(),foreignCustomer=randomUUID();
    await owner.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
      VALUES($1,$2,'Foreign Owner','synthetic',now())`,
      [foreignUser,'foreign-'+tag+'@example.invalid']);
    await owner.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until)
      VALUES($1,$2,'Foreign synthetic shop',$3,now()+interval '60 days')`,
      [foreignShop,'foreign-'+tag,foreignUser]);
    await owner.query(`INSERT INTO memberships(shop_id,user_id,role,active)
      VALUES($1,$2,'OWNER',true)`,[foreignShop,foreignUser]);
    await owner.query(`INSERT INTO customers(id,shop_id,name,phone,active)
      VALUES($1,$2,'Foreign Customer','+8801711111111',true)`,
      [foreignCustomer,foreignShop]);
    const foreignEndpoint='/api/shops/'+foreignShop+'/customers/'+foreignCustomer+
      '/marketing-consent';
    const foreignGet=await server.inject({method:'GET',
      url:foreignEndpoint+'?purpose=PROMOTIONAL_OFFERS',
      headers:{cookie:authCookie}});
    assert.equal(foreignGet.statusCode,403,'foreign shop read denied');
    const foreignPost=await server.inject({method:'POST',url:foreignEndpoint,
      headers:consentHeaders,payload:deniedRevokeBody()});
    assert.equal(foreignPost.statusCode,403,'foreign shop consent append denied');
    const foreignCount=await owner.query(`SELECT count(*)::int AS n
      FROM marketing_consent_events WHERE shop_id=$1`,[foreignShop]);
    assert.equal(foreignCount.rows[0].n,0);

    await owner.query(`UPDATE memberships SET active=false
      WHERE shop_id=$1 AND user_id=$2`,[syntheticShop,syntheticUser]);
    const membershipDenied=await server.inject({method:'POST',url:endpoint,
      headers:consentHeaders,payload:deniedRevokeBody()});
    assert.equal(membershipDenied.statusCode,403,'disabled membership denied');
    await owner.query(`UPDATE memberships SET active=true
      WHERE shop_id=$1 AND user_id=$2`,[syntheticShop,syntheticUser]);
    await owner.query('UPDATE customers SET active=false WHERE id=$1',[customerId]);
    const archiveOptin=await server.inject({method:'POST',url:endpoint,
      headers:consentHeaders,payload:{channel:'SMS',purpose:'PROMOTIONAL_OFFERS',
        commandId:randomUUID(),decision:'OPT_IN',affirmative:true,
        expectedRevision:'2',noticeVersion:'ozzyl-consent-bn-v1'}});
    assert.equal(archiveOptin.statusCode,409,'archived customer opt-in denied');
    await owner.query('UPDATE customers SET active=true WHERE id=$1',[customerId]);
    const finalCount=await owner.query(`SELECT count(*)::int AS n
      FROM marketing_consent_events WHERE shop_id=$1 AND customer_id=$2`,
      [syntheticShop,customerId]);
    assert.equal(finalCount.rows[0].n,2,'negative probes cannot append events');

    stage='AUTH064_CUSTOMER_AND_OWNER_ROW_LOCK_SERIALIZATION';
    let signalEntered,releaseHeld;
    const entered=new Promise(resolve=>{signalEntered=resolve;});
    const held=new Promise(resolve=>{releaseHeld=resolve;});
    const guarded=scopedAuthenticatedConsentTx(syntheticShop,syntheticUser,
      hashSession(sessionCookie.value),async tx=>{
        await tx.query('SELECT active FROM customers WHERE shop_id=$1 AND id=$2 FOR UPDATE',
          [syntheticShop,customerId]);
        const auth=await tx.query(
          'SELECT public.marketing_consent_lock_authority($1::uuid,$2::uuid,$3::uuid) AS active',
          [syntheticShop,customerId,syntheticUser]);
        assert.equal(auth.rows[0]?.active,true);
        signalEntered();
        await held;
        return true;
      });
    const contender=new pg.Client({connectionString:ownerUrl});
    try{
      await entered;
      await contender.connect();
      const conflicts=async(sql,args)=>{
        await contender.query('BEGIN');
        await contender.query("SET LOCAL lock_timeout='250ms'");
        let code='';
        try{await contender.query(sql,args);}catch(e){code=e.code??'';}
        await contender.query('ROLLBACK');
        assert.equal(code,'55P03','authority lock must serialize status updates');
      };
      await conflicts('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',
        [syntheticShop,syntheticUser]);
      await conflicts('UPDATE customers SET active=false WHERE shop_id=$1 AND id=$2',
        [syntheticShop,customerId]);
    }finally{
      releaseHeld();
      await contender.end().catch(()=>undefined);
    }
    assert.equal(await guarded,true);
    Object.assign(report,{
      expiredSessionHttpAndSqlDenied:true,revokedSessionHttpAndSqlDenied:true,
      foreignShopReadWriteDenied:true,ownerMembershipRevokedDenied:true,
      archivedCustomerOptinDenied:true,ownerAndCustomerRowLocksSerialized:true,
      consentEventsAfterNegativeProbes:2
    });
    const {closeConsentWriterForLocalQa}=await import('../src/consent-writer-db.js');
    closeConsentPool=closeConsentWriterForLocalQa;
    Object.assign(report,{consentOptinHttp:true,consentRevokeHttp:true,
      consentReplayHttp:true,unauthenticatedConsentDenied:true,
      staleOptinDenied:true,consentEvents:2});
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
  if(process.env.AUTH063_FULL_REGRESSION==='YES'){
    stage='FULL_SERIAL_REGRESSION_DISPOSABLE_PG18';
    const qaEnv={...env,CI:'',AUTH062_LOCAL_ONLY:'YES',
      CONSENT063_LOCAL_ONLY:'YES',ORDER_AGENT01_QA_PORT:String(port),
      OZZYL_INTEGRATION_QA:'0',CP88_ISOLATED_PG18:'0'};
    const suite=cmd('npm',['test'],qaEnv,105000);
    const lines=(suite.stdout+'\n'+suite.stderr).split('\n');
    const summary=Object.fromEntries(
      ['tests','pass','fail','skip','cancelled'].map(key=>{
        const line=lines.findLast(line=>line.startsWith('# '+key+' '));
        return [key,line?Number(line.slice(('# '+key+' ').length)):null];
      }));
    const failures=lines.filter(line=>line.startsWith('not ok ')).slice(0,20);
    report.fullSuite={...summary,exitCode:suite.code,timeout:suite.err??null,failures};
    if(suite.code!==0||suite.err){
      const details=[];
      for(let i=0;i<lines.length;i++){
        if(lines[i].startsWith('not ok '))details.push(lines.slice(i,i+13).join(' '));
      }
      report.fullSuite.failureDetails=details.slice(0,14);
      throw Error('AUTH063_FULL_REGRESSION_GATE_FAILED');
    }
  }
  if(process.env.AUTH063_BROWSER_BATCH){
    stage='ISOLATED_CHROMIUM_AUTH_UI_QA';
    const requested=String(process.env.AUTH063_BROWSER_BATCH);
    assert.match(requested,/^[1-9][0-9]?$/);
    const browserEnv={...env,CI:'',AUTH062_LOCAL_ONLY:'YES',
      CONSENT063_LOCAL_ONLY:'YES',OZZYL_E2E_START_BATCH:requested,
      OZZYL_E2E_END_BATCH:requested};
    const browser=cmd(process.execPath,['scripts/verify-browser.mjs'],
      browserEnv,95000);
    const lines=(browser.stdout+'\n'+browser.stderr).split('\n');
    report.browserQA={batch:Number(requested),exitCode:browser.code,
      timeout:browser.err??null,
      summary:lines.filter(line=>/passed|failed|skipped|Completed/.test(line))
        .slice(-10).map(line=>line.slice(0,180))};
    if(browser.code!==0||browser.err)
      throw Error('AUTH063_BROWSER_REGRESSION_GATE_FAILED');
  }
  if(process.env.AUTH064_BACKUP_RESTORE_QA==='YES'){
    stage='POST064_ENCRYPTED_DUMP_RESTORE_CHECK';
    const dump=spawnSync('docker',['exec',docker,'pg_dump','-U','ozzyl_owner',
      '-d',db,'-Fc','--no-owner'],{encoding:'buffer',timeout:45000,maxBuffer:32*1024*1024});
    assert.equal(dump.status,0,'post-064 pg_dump failed');
    assert.ok(Buffer.isBuffer(dump.stdout)&&dump.stdout.length>700);
    const key=randomBytes(32),iv=randomBytes(12);
    const cipher=createCipheriv('aes-256-gcm',key,iv);
    const body=Buffer.concat([cipher.update(dump.stdout),cipher.final()]);
    const tmp=await mkdtemp(join(tmpdir(),'ozzyl-auth064-restore-'));
    try{
      const filename=join(tmp,'synthetic-064.pgc.gcm');
      await writeFile(filename,Buffer.concat([
        Buffer.from('OZZYLB1!'),iv,body,cipher.getAuthTag()
      ]),{mode:0o600});
      const verify=cmd(process.execPath,
        ['scripts/pilot-restore-check.mjs',filename],
        {...env,BILLING_BACKUP_KEY_B64:key.toString('base64')},90000);
      assert.equal(verify.code,0,'64-migration offsite restore checker failed: '+verify.stderr.slice(-950));
      assert.match(verify.stdout,/RESTORE PASS in fresh network-isolated PostgreSQL 18/);
      report.post064EncryptedDbRestorePass=true;
    }finally{
      key.fill(0);
      await rm(tmp,{recursive:true,force:true});
    }
  }
  const residual=Object.values(extra).some(Boolean);
  report.status=residual?'CONSENT063_QA_FAILED':'CONSENT063_AUTHENTICATED_WRITER_QA_PASS';
  Object.assign(report,{migrationCount:60,replayedChecksums:60,
    genericSessionInsertDenied:true,authorizedSessionPersisted:true,
    authenticatedCookieRoundTrip:true,
    writerSessionReadDenied:true,genericSessionRevokeStillAllowed:true,
    consentWriteStillFailClosed:true,
    residualCredentialUpdateGrant:extra.p,
    residualOwnerMembershipInsertGrant:extra.m,
    residualGoogleBindingInsertGrant:extra.g});
}catch(e){
  report.status='AUTH062_QA_FAILED';
  report.failedStage=stage;
  report.error=String(e?.message??e).slice(0,180);
  process.exitCode=1;
}finally{
  if(closeConsentPool){
    try{await closeConsentPool();}
    catch{report.consentPoolCleanupHold=true;process.exitCode=1;}
  }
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
  await consentDb?.end().catch(()=>undefined);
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
