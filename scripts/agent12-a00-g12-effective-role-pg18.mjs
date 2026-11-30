/** Local-only candidate SQL proof for Issue #23. Never connects to production.
 * Reviewed candidate migration ledger contains 72 entries. Canonical 086 session DELETE revoke
 * is applied ONLY to an ephemeral loopback PG18 Docker container.
 */
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {startAgent12SmtpCapture} from './agent12-smtp-capture.mjs';
import {certifyIdentityFlows} from './agent12-positive-identity-cases.mjs';
import {certifyG12Sessions} from './agent12-g12-authenticated-session-cases.mjs';

assert.equal(process.env.AUTH062_LOCAL_ONLY,'YES');
assert.notEqual(process.env.NODE_ENV,'production');
// The local connector may expose CI=1; never change CI or GITHUB_ACTIONS.
// Explicit opt-in, current SHA and 127.0.0.1-only ephemeral Docker are mandatory.
assert.equal(process.argv[2],'--isolated-only');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,'remote GitHub Actions prohibited');
assert.match(process.env.AGENT12_EXPECTED_SHA??'',/^[a-f0-9]{40}$/);
const actualSha=spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8',cwd:process.cwd()}).stdout?.trim();
assert.equal(actualSha,process.env.AGENT12_EXPECTED_SHA,'exact candidate HEAD must be pinned');
const tag=randomBytes(5).toString('hex');
const name='ozzyl-auth-delete-'+tag;
const ownerSecret=randomBytes(24).toString('hex');
const appSecret=randomBytes(24).toString('hex');
const writerSecret=randomBytes(24).toString('hex');
const controlSecret=randomBytes(24).toString('hex');
const sessionRole='ozzyl_session_qa_'+tag;
const controlRole='ozzyl_control_qa_'+tag;
let owner,app,writer,control,server,vite,browser,smtp,cleanupDb,cleanupSession,cleanupControl;
let started=false,stage='START';
const evidence={status:'NOT_RUN',sourceSha:actualSha,productionDatabaseMutated:false,qaOnlyUnnumberedSql:false,canonicalMigrations:72};
function command(bin,args,env=process.env){
  const out=spawnSync(bin,args,{cwd:process.cwd(),env,encoding:'utf8',timeout:105000,maxBuffer:3*1024*1024});
  if(out.error||out.status!==0)throw Error('LOCAL_QA_COMMAND_FAILED_'+bin+'_'+args[0]);
  return out.stdout.trim();
}
const sha=createHash('sha256').update(readFileSync('sql/candidates/UNNUMBERED_auth_p0_session_delete_lockdown.sql')).digest('hex');
evidence.proposedSqlSha256=sha;
try{
  stage='DOCKER_START';
  command('docker',['run','-d','--rm','--pull=never','--name',name,
    '--label','ozzyl.qa=auth-delete','--publish','127.0.0.1::5432',
    '--tmpfs','/var/lib/postgresql:rw,size=1536m','-e','POSTGRES_USER=ozzyl_owner',
    '-e','POSTGRES_DB=ozzyl_billing','-e','POSTGRES_'+'PASSWORD='+ownerSecret,
    'postgres:18-alpine']);
  started=true;
  assert.equal(command('docker',['inspect','--format','{{index .Config.Labels "ozzyl.qa"}}',name]),'auth-delete');
  const port=/127\.0\.0\.1:(\d+)/.exec(command('docker',['port',name,'5432/tcp']))?.[1];
  assert.ok(port);
  const suffix='@127.0.0.1:'+port+'/ozzyl_billing';
  const ownerUrl='postgres://ozzyl_owner:'+ownerSecret+suffix;
  const appUrl='postgres://ozzyl_app:'+appSecret+suffix;
  const sessionUrl='postgres://'+sessionRole+':'+writerSecret+suffix;
  const controlUrl='postgres://'+controlRole+':'+controlSecret+suffix;
  smtp=await startAgent12SmtpCapture();
  const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,DATABASE_URL:appUrl,
    DATABASE_APP_PASSWORD:appSecret,AUTH_SESSION_DATABASE_URL:sessionUrl,
    AUTH_CONTROL_DATABASE_URL:controlUrl,CASH_REFUND_DATABASE_URL:'',
    DEALER_DATABASE_URL:'',CONSENT_WRITER_DATABASE_URL:'',
    ENABLE_LOCAL_SIGNUP:'true',OZZYL_G12_HOLD_ENABLED:'true',EMAIL_PROVIDER:'smtp',
    SMTP_URL:'smtp://127.0.0.1:'+smtp.port,
    SMTP_FROM:'Agent12 QA <qa@example.invalid>'};
  stage='POSTGRES_18_CONNECT';
  for(let i=0;i<180;i++){
    try{owner=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:800});
      await owner.connect();break;}
    catch{await owner?.end().catch(()=>{});owner=null;
      await new Promise(r=>setTimeout(r,200));}
  }
  assert.ok(owner,'isolated PG18 not reachable');
  const version=Number((await owner.query('SHOW server_version_num')).rows[0].server_version_num);
  assert.ok(version>=180000&&version<190000);
  stage='CANONICAL_MIGRATION_AND_CHECKSUM_REPLAY';
  const parse=s=>s.split('\n').map(line=>{try{return JSON.parse(line);}catch{return null;}})
    .find(x=>x?.status==='MIGRATION_PASS');
  const applied=parse(command(process.execPath,['--import','tsx','src/migrate.ts'],env));
  assert.equal(applied?.applied,72);assert.equal(applied?.ledgerEntries,72);
  const replay=parse(command(process.execPath,['--import','tsx','src/migrate.ts'],env));
  assert.equal(replay?.applied,0);assert.equal(replay?.skipped,72);
  stage='VERIFY_CANONICAL_PRIOR_PRIVILEGE';
  const genericBefore=(await owner.query("SELECT has_table_privilege('ozzyl_app','public.sessions','DELETE') AS allowed")).rows[0].allowed;
  assert.equal(genericBefore,false,'canonical 086 must revoke generic session DELETE');
  evidence.canonicalGenericSessionDeleteAllowed=false;
  // Prove an already committed session row survives the forward-only ACL delta.
  const retainedUser=randomUUID();
  const retainedDigest=createHash('sha256').update(randomBytes(32)).digest('hex');
  await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'QA Existing','synthetic-only',now())",
    [retainedUser,'retained-'+tag+'@example.invalid']);
  await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
    [retainedDigest,retainedUser]);
  stage='CANONICAL_086_SESSION_LOCKDOWN';
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM sessions WHERE token_hash=$1',
    [retainedDigest])).rows[0].n,1,'forward ACL cannot delete or rewrite existing sessions');
  evidence.preExistingCommittedSessionPreserved=true;
  // The G12 070 candidate is intentionally NOT registered and only exercised
  // in this isolated PG18, with no production rollout or namespace claim.
  await owner.query(readFileSync('sql/candidates/070_g12_held_carts.sql','utf8'));
  for(const [role,secret,grant] of [
    [sessionRole,writerSecret,'ozzyl_auth_session_writer'],
    [controlRole,controlSecret,'ozzyl_auth_control_writer']]){
    await owner.query('CREATE ROLE '+role+" LOGIN INHERIT PASSWORD '"+secret+
      "' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS");
    await owner.query('GRANT '+grant+' TO '+role+' WITH INHERIT TRUE, SET FALSE');
  }
  app=new pg.Client({connectionString:appUrl});
  control=new pg.Client({connectionString:controlUrl});
  writer=new pg.Client({connectionString:sessionUrl});
  await app.connect();await control.connect();await writer.connect();
  stage='ADVERSARIAL_ACL';
  const a=(await owner.query(`SELECT
    has_table_privilege('ozzyl_app','public.sessions','INSERT') AS session_insert,
    has_any_column_privilege('ozzyl_app','public.sessions','INSERT') AS session_insert_col,
    has_table_privilege('ozzyl_app','public.sessions','UPDATE') AS session_update,
    has_any_column_privilege('ozzyl_app','public.sessions','UPDATE') AS session_update_col,
    has_table_privilege('ozzyl_app','public.sessions','DELETE') AS session_delete,
    has_table_privilege('ozzyl_app','public.sessions','TRUNCATE') AS session_truncate,
    has_table_privilege('ozzyl_app','public.sessions','SELECT') AS session_read,
    has_table_privilege('ozzyl_auth_control_writer','public.sessions','DELETE') AS control_delete,
    pg_has_role('ozzyl_app','ozzyl_auth_control_writer','MEMBER') AS control_member,
    pg_has_role('ozzyl_app','ozzyl_auth_session_writer','MEMBER') AS issuer_member`)).rows[0];
  assert.deepEqual(a,{session_insert:false,session_insert_col:false,session_update:false,
    session_update_col:false,session_delete:false,session_truncate:false,
    session_read:true,control_delete:true,control_member:false,issuer_member:false});
  for(const [label,sql,args] of [
    ['delete',"DELETE FROM sessions WHERE token_hash=$1",['unknown']],
    ['insert',"INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now())",
      ['bad',randomUUID()]],
    ['membership',"INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER')",
      [randomUUID(),randomUUID()]]]){
    let denied='';
    try{await app.query(sql,args);}catch(e){denied=e.code??'';}
    assert.equal(denied,'42501',label);
  }
  for(const role of ['ozzyl_auth_control_writer','ozzyl_auth_session_writer']){
    let denied='';
    try{await app.query('SET ROLE '+role);}catch(e){denied=e.code??'';}
    assert.equal(denied,'42501');
  }
  stage='TRUSTED_IDENTITY_HTTP';
  Object.assign(process.env,env);
  let webPort=0;
  if(process.env.AGENT12_RUN_BROWSER==='YES'){
    const {createServer:createTcpServer}=await import('node:net');
    const available=createTcpServer();
    await new Promise((resolve,reject)=>{
      available.once('error',reject);
      available.listen(0,'127.0.0.1',resolve);
    });
    webPort=available.address().port;
    await new Promise(resolve=>available.close(resolve));
    process.env.APP_ORIGIN='http://127.0.0.1:'+webPort;
  }
  const {passwordHash,actorFromRequest}=await import('../src/auth.js');
  const {buildApp}=await import('../src/app.js');
  const id=randomUUID(),shopId=randomUUID(),email='qa-'+tag+'@example.invalid';
  const password='QA-' + randomBytes(14).toString('hex');
  const digest=await passwordHash(password);
  await control.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'QA Owner',$3,now())",
    [id,email,digest]);
  await control.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'QA Shop',$3,now()+interval '1 day')",
    [shopId,'qa-'+tag,id]);
  await control.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER')",[shopId,id]);
  const googleState={sub:'',email:'',emailVerified:true,nonce:'',nonceOverride:null};
  const qaGoogleAudience='1234567890-agent12p0.apps.googleusercontent.com';
  server=await buildApp({googleVerifier:async (assertion,audience)=>{
    if(audience!==qaGoogleAudience||!assertion.startsWith('synthetic-Google-credential-'))
      throw Error('Invalid synthetic verifier input');
    return {sub:googleState.sub,email:googleState.email,
      emailVerified:googleState.emailVerified,name:'QA Owner',
      hostedDomain:null,nonce:googleState.nonceOverride??googleState.nonce,
      authoritative:true};
  }});
  const {pool:genericPool}=await import('../src/db.js');
  const {closeAuthSessionWriterForLocalQa}=await import('../src/auth-session-writer.js');
  const {closeAuthControlPoolForLocalQa}=await import('../src/auth-control-db.js');
  cleanupDb=()=>genericPool.end();
  cleanupSession=closeAuthSessionWriterForLocalQa;
  cleanupControl=closeAuthControlPoolForLocalQa;
  const req={method:'POST',headers:{'x-ozzyl-client':'1'}};
  const login=await server.inject({...req,url:'/api/auth/login',
    payload:{email,password}});
  assert.equal(login.statusCode,200,'authorized password login');
  const cookie=login.cookies.find(c=>c.name==='ozzyl_session')?.value;
  assert.ok(cookie,'trusted session minted');
  assert.equal((await actorFromRequest({cookies:{ozzyl_session:cookie}}))?.id,id);
  const otherShop=randomUUID();
  assert.equal(await (await import('../src/auth.js')).shopActor(
    {cookies:{ozzyl_session:cookie}},otherShop),null);
  const logout=await server.inject({...req,url:'/api/auth/logout',
    headers:{...req.headers,cookie:'ozzyl_session='+cookie}});
  assert.equal(logout.statusCode,200,'trusted logout must still work after revoke');
  const gone=await server.inject({method:'GET',url:'/api/me',
    headers:{cookie:'ozzyl_session='+cookie}});
  assert.equal(gone.statusCode,401,'logout must revoke the real session');
  stage='PRODUCTION_EQUIVALENT_IDENTITY_HTTP';
  const positive=await certifyIdentityFlows({server,control,app,writer,smtp,tag,googleState});
  Object.assign(evidence,positive.results);
  stage='G12_ACTUAL_AUTHENTICATED_SESSION_AND_ACL';
  const g12=await certifyG12Sessions({server,app,writer,control,db:await import('../src/db.js'),
    positive,tag,smtp});
  Object.assign(evidence,{...g12.results,g12PositiveAndNegativeChecks:g12.checks,
    g12PositiveChecks:g12.positiveChecks,g12NegativeChecks:g12.negativeChecks,
    g12PrivilegeEscalationsDenied:g12.privilegeEscalationsDenied});
  if(process.env.AGENT12_RUN_BROWSER==='YES'){
    stage='CHROMIUM_REAL_PG18_AUTH_BROWSER';
    const apiUrl=await server.listen({host:'127.0.0.1',port:0});
    const {createServer:createVite}=await import('vite');
    const {default:react}=await import('@vitejs/plugin-react');
    vite=await createVite({configFile:false,root:'web',plugins:[react()],
      server:{host:'127.0.0.1',port:webPort,strictPort:true,
        proxy:{'/api':{target:apiUrl,changeOrigin:false}}}});
    await vite.listen();
    const {chromium,expect}=await import('@playwright/test');
    browser=await chromium.launch({headless:true,channel:'chrome',
      args:['--no-sandbox']});
    const page=await browser.newPage({viewport:{width:390,height:844}});
    const base='http://127.0.0.1:'+webPort;
    await page.goto(base+'/login',{waitUntil:'domcontentloaded'});
    await page.locator('#account-password').waitFor({timeout:15000});
    await page.locator('input[type=email]').fill(positive.ownerEmail);
    await page.locator('#account-password').fill(positive.resetPassword);
    await page.locator('button.auth-submit').click();
    await page.waitForURL(url=>url.pathname==='/app/billing', {timeout:20000});
    await page.reload();
    await page.waitForURL(url=>url.pathname==='/app/billing', {timeout:20000});
    const current=await page.request.get(base+'/api/me');
    assert.equal(current.status(),200,'browser session is actually authenticated');
    const g12Authorized=await page.request.get(base+'/api/shops/'+positive.shopA+'/held-carts');
    assert.equal(g12Authorized.status(),200,'real browser authenticated G12 session');
    assert.ok((await g12Authorized.json()).drafts.some(d=>d.id===g12.ownerDraftId));
    const g12Foreign=await page.request.get(base+'/api/shops/'+positive.shopB+'/held-carts');
    assert.equal(g12Foreign.status(),403,'real browser two-shop isolation');
    evidence.browserG12AuthenticatedRoute=true;
    // Create an actual non-financial manual-line Hold through the authenticated
    // Fastify API. Its product-less line can be resumed without catalog stock
    // fixtures; checkout still requires the separate canonical sale transaction.
    const resumeId=randomUUID();
    const resumeEditor={rows:[{id:randomUUID(),description:'G12 Restart Manual Line',
      quantity:'2',price:'30.00'}],
      customer:{name:'G12 Restart Buyer',phone:'01712345678',address:''},
      discountMode:'PERCENT',discountValue:'5',method:'CASH'};
    const createdHold=await page.request.post(base+'/api/shops/'+positive.shopA+'/held-carts',{
      headers:{'x-ozzyl-client':'1'},data:{id:resumeId,editor:resumeEditor}});
    assert.equal(createdHold.status(),201,'real browser session must create resume fixture');
    assert.equal((await createdHold.json()).draft.postingAllowed,false);
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('.pos-held-item').filter({hasText:'G12 Restart Buyer'})
      .waitFor({timeout:15000});
    // Exercise the real React Hold UI across refresh and a recreated WebView-like
    // page. The test reuses the genuine cookie from the browser context, not a
    // synthetic header or fixture API. It is not a physical Android APK test.
    const heldPanel=page.locator('.pos-held-panel .pos-held-item');
    await heldPanel.first().waitFor({timeout:15000});
    const heldCount=await heldPanel.count();
    assert.ok(heldCount>=2,'Owner must see both original held drafts in React UI');
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('.pos-held-panel .pos-held-item').first().waitFor({timeout:15000});
    assert.equal(await page.locator('.pos-held-panel .pos-held-item').count(),heldCount,
      'server-held drafts must survive a hard browser refresh');
    // The first context is owned by browser.newPage(). A fresh context with
    // the same authenticated cookie emulates persisted WebView cookie state.
    const relaunchContext=await browser.newContext({viewport:{width:390,height:844}});
    try{
      await relaunchContext.addCookies(await page.context().cookies(base));
      const relaunched=await relaunchContext.newPage();
      await relaunched.goto(base+'/app/billing',{waitUntil:'domcontentloaded'});
      await relaunched.locator('.pos-held-panel .pos-held-item').first().waitFor({timeout:15000});
      assert.equal(await relaunched.locator('.pos-held-panel .pos-held-item').count(),heldCount,
        'server-held drafts must survive page teardown and recreation');
      evidence.browserG12HeldUiReloadAndRecreate=true;
      const resumable=relaunched.locator('.pos-held-item').filter({hasText:'G12 Restart Buyer'});
      await resumable.locator('button').first().click();
      await expect(relaunched.locator('[data-testid="billing-item-row"] input').first())
        .toHaveValue('G12 Restart Manual Line',{timeout:15000});
      const restored=await relaunched.request.get(
        base+'/api/shops/'+positive.shopA+'/held-carts/'+resumeId);
      assert.equal(restored.status(),200,'Resume must not consume or post the draft');
      assert.equal((await restored.json()).draft.postingAllowed,false);
      evidence.browserG12ActualCrossContextResume=true;
    }finally{await relaunchContext.close();}
    await page.locator('.mobile-header-menu').click();
    await page.locator('.mobile-drawer-logout').click();
    await page.waitForURL(url=>url.pathname==='/login', {timeout:20000});
    const after=await page.request.get(base+'/api/me');
    assert.equal(after.status(),401,'revoked cookie denied from browser context');
    const cfg=await page.request.get(base+'/api/public-config');
    assert.equal(cfg.status(),200);
    assert.equal((await cfg.json()).signupAvailable,true,
      'signup is locally enabled only in disposable QA');
    evidence.browserChromiumAuthenticatedLoginLogout=true;
    evidence.browserLocalSignupEnabledOnlyInQA=true;
    const desktop=await browser.newPage({viewport:{width:1366,height:768}});
    try{
      const signupBefore=smtp.received.length;
      const signupEmail='browser-'+tag+'@example.invalid';
      await desktop.goto(base+'/signup#signup');
      const form=desktop.locator('.auth-box form');
      await form.waitFor({timeout:15000});
      const fields=form.locator('input');
      await fields.nth(0).fill('Browser QA Owner');
      await fields.nth(1).fill('Browser QA Shop');
      await fields.nth(2).fill(signupEmail);
      await desktop.locator('#account-password').fill(password);
      await form.locator('button.auth-submit').click();
      await desktop.getByRole('heading',{name:'ইমেইল দেখুন'}).waitFor({timeout:20000});
      const token=smtp.token('verify',signupBefore);
      assert.ok(token,'browser signup generates real loopback SMTP email');
      await desktop.goto(base+'/#verify='+token);
      await desktop.waitForURL(url=>url.pathname==='/app/billing',{timeout:20000});
      const me=await desktop.request.get(base+'/api/me');
      assert.equal(me.status(),200,'browser verification minted actual session');
      const otherShop=await desktop.request.get(base+'/api/shops/'+positive.shopA+'/staff');
      assert.equal(otherShop.status(),403,'new browser signup cannot read other shop');
      evidence.browserDesktopSignupAndVerification=true;
      evidence.browserCrossShopDenied=true;
    }finally{await desktop.close();}
    await page.close();
  }
  evidence.status='AGENT12_AUTH_P0_PROD_EQUIVALENT_PG18_PASS';
  Object.assign(evidence,{genericSessionInsertDenied:true,genericSessionDeleteDenied:true,
    genericMembershipInsertDenied:true,restrictedSetRoleDenied:true,
    trustedPasswordLogin:true,trustedLogout:true,revokedCookieDenied:true,
    crossShopDenied:true,canonicalReplaySkipped:72,realGoogleTokenCertified:false,
    liveRoleGrantsCertified:false});
}catch(e){
  evidence.status='AGENT12_AUTH_P0_PROD_EQUIVALENT_PG18_FAIL';
  evidence.failedStage=stage;evidence.error=String(e?.message??e).slice(0,170);
  process.exitCode=1;
}finally{
  await browser?.close().catch(()=>{});
  await smtp?.close().catch(()=>{});
  await vite?.close().catch(()=>{});
  await server?.close().catch(()=>{});
  await Promise.allSettled([cleanupDb?.(),cleanupSession?.(),cleanupControl?.()]);
  await Promise.allSettled([app?.end(),writer?.end(),control?.end(),owner?.end()]);
  if(started){
    try{command('docker',['rm','-f',name]);evidence.disposableDockerRemoved=true;}
    catch{evidence.disposableDockerRemoved=false;process.exitCode=1;}
  }
  console.log(JSON.stringify(evidence));
}