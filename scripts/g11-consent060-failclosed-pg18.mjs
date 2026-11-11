/**
 * G11/Issue17 candidate 060 containment verification, disposable PG18 ONLY.
 * The next real server-side session-bound writer is OUT OF SCOPE.
 *
 * G11_CONSENT060_LOCAL_ONLY=YES G11_EXPECTED_SHA=<exact source sha>
 * node --import tsx scripts/g11-consent060-failclosed-pg18.mjs
 */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

assert.equal(process.env.G11_CONSENT060_LOCAL_ONLY,'YES');
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.CI&&!process.env.GITHUB_ACTIONS);
const expected=process.env.G11_EXPECTED_SHA;
assert.match(expected??'',/^[0-9a-f]{40}$/);
function run(cmd,args,env=process.env,timeout=110000){
  const r=spawnSync(cmd,args,{cwd:process.cwd(),env,timeout,encoding:'utf8',
    maxBuffer:3*1024*1024});
  return {exit:r.status,err:r.error?.code,stdout:r.stdout??'',stderr:r.stderr??''};
}
assert.equal(run('git',['rev-parse','HEAD']).stdout.trim(),expected);
assert.equal(MIGRATION_FILES.length,56,'exact 056-file candidate source required');
assert.deepEqual(MIGRATION_FILES.slice(-4),[
  '057_dealer_platform_dedicated_role.sql',
  '058_dealer_verified_identity_lock.sql',
  '059_marketing_consent_authority_row_locks.sql',
  '060_marketing_consent_generic_writer_lockdown.sql'
]);
const tag=randomBytes(8).toString('hex');
const container='ozzyl-g11-consent060-'+tag,db='ozzyl_billing';
const ownerPass=randomBytes(24).toString('hex');
const appPass=randomBytes(24).toString('hex');
let started=false,owner,app,removed=false,stage='START';
const report={status:'G11_CONSENT060_QA_NOT_RUN',sourceSha:expected,
  productionDatabaseMutated:false};
function must(cmd,args,env=process.env){
  const r=run(cmd,args,env,45000);
  if(r.exit!==0||r.err)throw Error('QA_COMMAND_FAILED_'+cmd+'_'+args[0]+'_'+String(r.err??r.exit));
  return r.stdout.trim();
}
const mkShop=async()=>{
  const u=randomUUID(),s=randomUUID(),c=randomUUID();
  await owner.query(
    `INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
     VALUES($1,$2,'QA Consent Owner','synthetic',now())`,
    [u,'g11-consent-'+randomBytes(5).toString('hex')+'@example.invalid']);
  await owner.query(
    `INSERT INTO shops(id,slug,name,owner_user_id,active_until)
     VALUES($1,$2,'G11 Consent QA',$3,now()+interval '60 days')`,
    [s,'g11-consent-'+randomBytes(6).toString('hex'),u]);
  await owner.query(
    "INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",
    [s,u]);
  await owner.query(
    "INSERT INTO customers(id,shop_id,name,phone,active) VALUES($1,$2,'QA Buyer','+8801712345678',true)",
    [c,s]);
  return {user:u,shop:s,customer:c};
};
async function forbiddenInsert(scope,tagLabel){
  await app.query('BEGIN');
  try{
    await app.query("SELECT set_config('app.shop_id',$1,true)",[scope.shop]);
    const args=[scope.shop,scope.customer,'SMS','PROMOTIONAL_OFFERS',
      '1',randomUUID(),'a'.repeat(64),'OPT_IN','SHOP_OWNER',scope.user,
      'OWNER_RECORDED_AFFIRMATION','2026-11-01-v1',
      'Synthetic affirmative marketing consent for security review'];
    let got='';
    try{
      await app.query(`INSERT INTO public.marketing_consent_events
        (shop_id,customer_id,channel,purpose,revision,command_id,
         request_fingerprint,decision,actor_kind,actor_id,source,
         notice_version,notice_text)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,args);
    }catch(e){got=e.code??'';}
    assert.equal(got,'42501',tagLabel+' must reject direct SQL INSERT');
  }finally{await app.query('ROLLBACK');}
}
try{
  stage='START_POSTGRES_DOCKER';
  must('docker',['run','-d','--rm','--pull=never','--name',container,
    '--label','ozzyl.qa=g11-consent060',
    '--publish','127.0.0.1::5432',
    '--tmpfs','/var/lib/postgresql:rw,size=1536m',
    '-e','POSTGRES_USER=ozzyl_owner','-e','POSTGRES_DB='+db,
    '-e','POSTGRES_PASSWORD='+ownerPass,'postgres:18-alpine']);
  started=true;
  assert.equal(must('docker',['inspect','--format',
    '{{index .Config.Labels "ozzyl.qa"}}',container]),'g11-consent060');
  const portLine=must('docker',['port',container,'5432/tcp']);
  const match=/127\.0\.0\.1:(\d+)/.exec(portLine);
  assert.ok(match,'loopback-only published port required');
  const port=Number(match[1]);
  const ownerUrl='postgres://ozzyl_owner:'+ownerPass+'@127.0.0.1:'+port+'/'+db;
  const appUrl='postgres://ozzyl_app:'+appPass+'@127.0.0.1:'+port+'/'+db;
  const env={...process.env,NODE_ENV:'test',
    DATABASE_OWNER_URL:ownerUrl,DATABASE_URL:appUrl,DATABASE_APP_PASSWORD:appPass,
    DEALER_PLATFORM_ENABLED:'false',DEALER_DATABASE_URL:'',CASH_REFUND_DATABASE_URL:'',
    SMTP_URL:'smtp://127.0.0.1:55494',SMTP_FROM:'QA <qa@example.invalid>'};
  stage='WAIT_FOR_ISOLATED_PG';
  for(let n=0;n<60;n++){
    try{
      owner=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1200});
      await owner.connect();break;
    }catch{
      await owner?.end().catch(()=>undefined);owner=null;
      await new Promise(resolve=>setTimeout(resolve,130));
    }
  }
  assert.ok(owner);
  const ver=await owner.query("SELECT current_setting('server_version_num')::int AS v");
  assert.ok(ver.rows[0].v>=180000&&ver.rows[0].v<190000);
  stage='APPLY_AND_REPLAY_56';
  const applied=run(process.execPath,['--import','tsx','src/migrate.ts'],env);
  assert.equal(applied.exit,0,'56 migration apply failed');
  const parse=text=>text.trim().split('\n').map(x=>{try{return JSON.parse(x);}catch{return null;}})
    .find(x=>x?.status==='MIGRATION_PASS');
  assert.deepEqual(
    [parse(applied.stdout)?.applied,parse(applied.stdout)?.skipped,
      parse(applied.stdout)?.ledgerEntries],
    [56,0,56]);
  const replay=run(process.execPath,['--import','tsx','src/migrate.ts'],env);
  assert.equal(replay.exit,0,'56 migration checksum replay failed');
  assert.deepEqual(
    [parse(replay.stdout)?.applied,parse(replay.stdout)?.skipped],[0,56]);
  stage='PRIVILEGE_MATRIX';
  const priv=await owner.query(`SELECT
    has_table_privilege('ozzyl_app','public.marketing_consent_events','SELECT') AS can_read,
    has_table_privilege('ozzyl_app','public.marketing_consent_events','INSERT') AS can_write,
    has_any_column_privilege('ozzyl_app','public.marketing_consent_events','INSERT') AS col_write,
    has_function_privilege('ozzyl_app',
      'public.marketing_consent_lock_authority(uuid,uuid,uuid)','EXECUTE') AS lock_exec,
    has_table_privilege('ozzyl_app','public.invoices','SELECT') AS invoice_read,
    has_table_privilege('ozzyl_app','public.sessions','INSERT') AS session_insert,
    (SELECT relforcerowsecurity FROM pg_class WHERE oid=
      'public.marketing_consent_events'::regclass) AS forced_rls`);
  const acl=priv.rows[0];
  assert.equal(acl.can_read,true);
  assert.equal(acl.can_write,false);
  assert.equal(acl.col_write,false);
  assert.equal(acl.lock_exec,false);
  assert.equal(acl.invoice_read,true);
  assert.equal(acl.forced_rls,true);
  // Separate auth-credential issue: ordinary ozzyl_app can still INSERT
  // sessions in legacy 001; 060 contains consent writes, not auth bootstrap.
  stage='SQL_DIRECT_DENIALS';
  app=new pg.Client({connectionString:appUrl});await app.connect();
  const shopA=await mkShop(),shopB=await mkShop();
  await forbiddenInsert(shopA,'same-shop');
  await forbiddenInsert(shopB,'cross-shop');
  await app.query('BEGIN');
  try{
    await app.query("SELECT set_config('app.shop_id',$1,true)",[shopB.shop]);
    let denied='';
    try{
      await app.query('SELECT public.marketing_consent_lock_authority($1,$2,$3)',
        [shopB.shop,shopB.customer,shopB.user]);
    }catch(e){denied=e.code??'';}
    assert.equal(denied,'42501');
  }finally{await app.query('ROLLBACK');}
  stage='READ_ONLY_HISTORY';
  await app.query('BEGIN READ ONLY');
  try{
    await app.query("SELECT set_config('app.shop_id',$1,true)",[shopB.shop]);
    const read=await app.query('SELECT id FROM public.marketing_consent_events WHERE shop_id=$1',
      [shopB.shop]);
    assert.equal(read.rowCount,0,'history read must still work');
  }finally{await app.query('ROLLBACK');}
  stage='APP_FAIL_CLOSED';
  process.env.DATABASE_URL=appUrl;
  process.env.DATABASE_OWNER_URL=ownerUrl;
  process.env.DATABASE_APP_PASSWORD=appPass;
  const {createPgMarketingConsentRepository}=await import(
    '../src/marketing-consent-pg-repository.js');
  const repo=createPgMarketingConsentRepository();
  await assert.rejects(repo.withScopeTransaction({
    shopId:shopA.shop,customerId:shopA.customer,channel:'SMS',
    purpose:'PROMOTIONAL_OFFERS'
  },{kind:'SHOP_OWNER',id:shopA.user},'SERIALIZED_WRITE',async()=>null),
    error=>error?.code==='CONSENT_WRITER_NOT_READY'&&error?.statusCode===503);
  // A distinct issue beyond consent 054/059: legacy 001 grants session
  // INSERT to the shared SQL role. When explicitly enabled, reproduce whether
  // that role can synthesize a logged-in Owner, using ONLY a disposable user.
  // The generated token is never printed or persisted outside this PG Docker.
  if(process.env.G11_AUTH_SESSION_NEGATIVE_CONTROL==='YES'){
    stage='LEGACY_SESSION_MINT_NEGATIVE_CONTROL';
    const forgedToken=randomBytes(32).toString('base64url');
    const digest=createHash('sha256').update(forgedToken).digest('hex');
    await app.query(
      "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
      [digest,shopA.user]);
    const {actorFromRequest,shopActor,cookieName}=await import('../src/auth.js');
    const request={cookies:{[cookieName]:forgedToken}};
    const impersonated=await actorFromRequest(request);
    const shopAccess=await shopActor(request,shopA.shop);
    const syntheticOwnerAuthenticated=
      impersonated?.id===shopA.user&&shopAccess?.role==='OWNER';
    assert.equal(syntheticOwnerAuthenticated,true,
      'expected legacy session spoofing evidence has changed');
    report.status='G11_LEGACY_APP_ROLE_OWNER_SESSION_FORGERY_HOLD';
    report.legacyOwnerSessionForgeryReproduced=true;
    report.productionDatabaseMutated=false;
    process.exitCode=2;
    const db=await import('../src/db.js');
    await db.pool.end();
  }else{
    report.status='G11_CONSENT060_FAIL_CLOSED_QA_PASS';
  }
  Object.assign(report,{migrationCount:56,replayedChecksums:56,
    genericAppConsentInsert:false,genericAppColumnInsert:false,
    genericAppAuthorityHelper:false,
    sameShopForgedInsertDenied:true,crossShopForgedInsertDenied:true,
    genericAppBillingReadPreserved:true,consentReadOnly:true,
    applicationConsentWrite503:true,legacySessionInsertUnchanged:acl.session_insert,
    marketingOutboundActivated:false});
}catch(e){
  report.status='G11_CONSENT060_FAIL_CLOSED_QA_HOLD';
  report.failedStage=stage;
  report.reason=String(e?.message??e).slice(0,220);
  process.exitCode=1;
}finally{
  if(app)await app.end().catch(()=>undefined);
  if(owner)await owner.end().catch(()=>undefined);
  if(started){
    try{
      assert.equal(must('docker',['inspect','--format',
        '{{index .Config.Labels "ozzyl.qa"}}',container]),'g11-consent060');
      must('docker',['rm','-f',container]);removed=true;
    }catch{report.cleanupHold=true;process.exitCode=1;}
  }
}
report.disposableDockerRemoved=removed;
console.log(JSON.stringify(report));
