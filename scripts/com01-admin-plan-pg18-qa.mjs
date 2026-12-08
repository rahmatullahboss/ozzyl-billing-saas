import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_PG18_ONLY');
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[key])throw Error('EXTERNAL_DATABASE_TARGET_DENIED_'+key);
const name='com01-plan-choice-'+randomBytes(5).toString('hex'),database='merchantplanqa';
const password=randomBytes(24).toString('hex'),appPassword=randomBytes(24).toString('hex'),writerPassword=randomBytes(24).toString('hex');
const docker=args=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000}).trim();
const owner='11111111-1111-4111-8111-111111111111',cashier='22222222-2222-4222-8222-222222222222',
 foreign='33333333-3333-4333-8333-333333333333',shop='44444444-4444-4444-8444-444444444444',otherShop='55555555-5555-4555-8555-555555555555';
const cookie='merchant-plan-owner-cookie',cashierCookie='merchant-plan-cashier-cookie',
 foreignCookie='merchant-plan-foreign-cookie';
const hash=c=>createHash('sha256').update(c).digest('hex');
let started=false,client;
try{
 docker(['run','--rm','-d','--pull=never','--name',name,'--label','ozzyl.qa=com01-plan-selection','--publish','127.0.0.1::5432',
  '-e','POSTGRES_DB='+database,'-e','POSTGRES_PASSWORD='+password,'postgres:18']);started=true;
 const port=/^127\.0\.0\.1:(\d+)$/.exec(docker(['port',name,'5432/tcp']))?.[1];assert.ok(port);
 const ownerUrl='postgres://postgres:'+password+'@127.0.0.1:'+port+'/'+database;
 for(let i=0;i<90;i++){
  const c=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1000});
  try{await c.connect();client=c;break;}catch(e){
    if(i%20===19)console.error('PG_QA_CONNECT_RETRY',i,(e?.code??e?.message??'UNKNOWN').toString().slice(0,80));
    await c.end().catch(()=>{});await sleep(250);
  }
 }
 assert.ok(client);
 const v=(await client.query("SELECT current_database() db,current_setting('server_version_num')::int ver,to_regclass('public.schema_migrations') existing")).rows[0];
 assert.equal(v.db,database);assert.equal(Math.floor(v.ver/10000),18);assert.equal(v.existing,null);
 await client.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{NODE_ENV:'test',
  DATABASE_OWNER_URL:ownerUrl,
  DATABASE_URL:'postgres://ozzyl_app:'+appPassword+'@127.0.0.1:'+port+'/'+database,
  DATABASE_APP_PASSWORD:appPassword,
  AUTH_CONTROL_DATABASE_URL:'postgres://com01_choice_login:'+writerPassword+'@127.0.0.1:'+port+'/'+database
 });
 const {migrate}=await import('../src/migrate.ts');
 const {MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 assert.equal(MIGRATION_FILES.at(-1),'283_platform_unpaid_subscription_requests_reader.sql');
 await migrate();
 const snapshot=(await client.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 assert.equal(snapshot.length,MIGRATION_FILES.length);
 await migrate();
 assert.deepEqual((await client.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,snapshot);
 console.log('COM01_SHOP_PLAN_PG18_APPLY_REPLAY_PASS',snapshot.length);
 for(const [id,email,display] of [
   [owner,'owner@example.invalid','Shop owner'],
   [cashier,'cashier@example.invalid','Cashier'],
   [foreign,'foreign@example.invalid','Other owner']
 ])await client.query(
   'INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,$4,now())',
   [id,email,display,'qa']);
 for(const [c,id] of [[cookie,owner],[cashierCookie,cashier],[foreignCookie,foreign]])
  await client.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[hash(c),id]);
 await client.query(
  "INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,'com01-choice-shop','QA Shop',$3,now()+interval '15 days'),($2,'com01-choice-other','Foreign QA Shop',$4,now()+interval '15 days')",
  [shop,otherShop,owner,foreign]);
 await client.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true),($4,$5,'OWNER',true)",
  [shop,owner,cashier,otherShop,foreign]);
 const pricePlans=[
  {planId:'starter',name:'Starter',enabled:true,prices:[{months:1,amountMinor:'19900'},{months:12,amountMinor:'210000'}]},
  {planId:'business',name:'Business',enabled:true,prices:[{months:1,amountMinor:'39900'}]},
  {planId:'unavailable',name:'Unavailable',enabled:false,prices:[{months:1,amountMinor:'149900'}]}
 ];
 const beforeActive=(await client.query('SELECT active_until FROM shops WHERE id=$1',[shop])).rows[0].active_until.toISOString();
 await client.query("INSERT INTO platform_subscription_plan_sets(version,effective_from_ms,actor_id,request_key,reason,plans) VALUES(1,$1,$2,'com01_merchant_plan_policy_001','Synthetic available price policy',$3::jsonb)",
  [Date.now()-60000,owner,JSON.stringify(pricePlans)]);
 const acl=(await client.query("SELECT has_table_privilege('ozzyl_app','public.platform_subscription_plan_requests','INSERT,SELECT,UPDATE,DELETE') app,has_table_privilege('ozzyl_auth_control_writer','public.platform_subscription_plan_requests','INSERT,SELECT,UPDATE,DELETE') writer,has_function_privilege('ozzyl_auth_control_writer','public.platform_submit_subscription_plan_request(uuid,text,uuid,text,bigint,text,integer)','EXECUTE') exec")).rows[0];
 assert.deepEqual(acl,{app:false,writer:false,exec:true});
 await client.query('SET ROLE ozzyl_auth_control_writer');
 try{
  const {submitMerchantPlanRequest,listMerchantPlanRequests}=await import('../src/merchant-subscription-plan-repository.ts');
  const who={actorId:owner,shopId:shop,tokenHash:hash(cookie)};
  const data={requestKey:'com01_sample_request_0001',expectedVersion:1,planId:'starter',billingMonths:12};
  const submitted=await submitMerchantPlanRequest(client,who,data);
  assert.equal(submitted.request.amountMinor,'210000');
  assert.equal(submitted.request.status,'REQUESTED_UNPAID');
  assert.equal(submitted.paymentVerified,false);
  assert.equal(submitted.subscriptionChanged,false);
  assert.equal(submitted.commissionAccrued,false);
  assert.deepEqual(await submitMerchantPlanRequest(client,who,data),submitted);
  const hist=await listMerchantPlanRequests(client,who);
  assert.equal(hist.requests.length,1);
  assert.equal(hist.requests[0].requestId,submitted.request.requestId);
  await assert.rejects(submitMerchantPlanRequest(client,who,{...data,planId:'business'}),/SUBSCRIPTION_PLAN_REQUEST_KEY_CONFLICT/);
  await assert.rejects(submitMerchantPlanRequest(client,who,{...data,requestKey:'com01_bad_version_0002',expectedVersion:2}),/SUBSCRIPTION_PLAN_VERSION_CHANGED/);
  await assert.rejects(submitMerchantPlanRequest(client,who,{...data,requestKey:'com01_disabled_plan_0003',planId:'unavailable'}),/SUBSCRIPTION_PLAN_DISABLED_OR_UNKNOWN/);
  await assert.rejects(submitMerchantPlanRequest(client,who,{...data,requestKey:'com01_bad_cycle_00004',billingMonths:11}),/SUBSCRIPTION_PLAN_PERIOD_UNAVAILABLE/);
  await assert.rejects(listMerchantPlanRequests(client,{...who,actorId:cashier,tokenHash:hash(cashierCookie)}),/SUBSCRIPTION_PLAN_SHOP_OWNER_REQUIRED/);
  await assert.rejects(listMerchantPlanRequests(client,{...who,actorId:foreign,tokenHash:hash(foreignCookie)}),/SUBSCRIPTION_PLAN_SHOP_OWNER_REQUIRED/);
  await assert.rejects(submitMerchantPlanRequest(client,{...who,tokenHash:hash('unauthorized')},{...data,requestKey:'com01_revoked_cookie_005'}),/SUBSCRIPTION_PLAN_SHOP_OWNER_REQUIRED/);
 }finally{await client.query('RESET ROLE');}
 await assert.rejects(client.query('UPDATE platform_subscription_plan_requests SET amount_minor=1'),/IMMUTABLE_UNPAID_PLAN_REQUEST/);
 await assert.rejects(client.query('DELETE FROM platform_subscription_plan_requests'),/IMMUTABLE_UNPAID_PLAN_REQUEST/);
 assert.equal((await client.query('SELECT count(*)::integer n FROM platform_subscription_plan_requests')).rows[0].n,1);
 assert.equal((await client.query('SELECT active_until FROM shops WHERE id=$1',[shop])).rows[0].active_until.toISOString(),beforeActive);
 console.log('COM01_SHOP_PLAN_SQL_IDEMPOTENCY_ROLE_IMMUTABLE_PASS');
 await client.query("CREATE ROLE com01_choice_login LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '"+writerPassword+"'");
 await client.query('GRANT ozzyl_auth_control_writer TO com01_choice_login WITH INHERIT TRUE');
 delete process.env.DATABASE_OWNER_URL;
 const {buildApp}=await import('../src/app.ts'),{pool}=await import('../src/db.ts');
 const app=await buildApp(),url='/api/shops/'+shop+'/subscription-plan-requests';
 const headers={cookie:'ozzyl_session='+cookie,'x-ozzyl-client':'1'};
 try{
  assert.equal((await app.inject({method:'GET',url})).statusCode,401);
  assert.equal((await app.inject({method:'GET',url,headers:{cookie:'ozzyl_session='+cashierCookie}})).statusCode,403);
  assert.equal((await app.inject({method:'GET',url,headers:{cookie:'ozzyl_session='+foreignCookie}})).statusCode,403);
  const saved=await app.inject({method:'GET',url,headers});
  assert.equal(saved.statusCode,200,saved.body);assert.equal(saved.json().requests.length,1);
  const fresh={requestKey:'com01_real_http_request_02',expectedVersion:1,planId:'business',billingMonths:1};
  const posted=await app.inject({method:'POST',url,headers,payload:fresh});
  assert.equal(posted.statusCode,201,posted.body);assert.equal(posted.json().request.amountMinor,'39900');
  const replay=await app.inject({method:'POST',url,headers,payload:fresh});
  assert.equal(replay.statusCode,201,replay.body);
  assert.equal(replay.json().request.requestId,posted.json().request.requestId);
  const wrong=await app.inject({method:'POST',url,headers,payload:{...fresh,planId:'starter'}});
  assert.equal(wrong.statusCode,409,wrong.body);
  const unavailable=await app.inject({method:'POST',url,headers,payload:{...fresh,requestKey:'com01_invalid_plan_003',planId:'unavailable'}});
  assert.equal(unavailable.statusCode,422,unavailable.body);
  const counterfeit=await app.inject({method:'POST',url,headers,payload:{...fresh,requestKey:'com01_price_spoof_004',amountMinor:'1'}});
  assert.equal(counterfeit.statusCode,422,counterfeit.body);
  const auditUrl='/api/platform/subscription-plan-requests';
  const adminHeaders={cookie:'ozzyl_session='+foreignCookie,'x-ozzyl-client':'1'};
  await client.query('INSERT INTO platform_admins(user_id,enabled) VALUES($1,true)',[foreign]);
  assert.equal((await app.inject({method:'GET',url:auditUrl})).statusCode,401);
  assert.equal((await app.inject({method:'GET',url:auditUrl,headers:{cookie:'ozzyl_session='+cashierCookie}})).statusCode,403);
  assert.equal((await app.inject({method:'GET',url:auditUrl,headers})).statusCode,403);
  const pageOne=await app.inject({method:'GET',url:auditUrl+'?limit=1',headers:adminHeaders});
  assert.equal(pageOne.statusCode,200,pageOne.body);
  assert.equal(pageOne.json().items.length,1);
  assert.equal(pageOne.json().hasNext,true);
  assert.equal(pageOne.json().items[0].status,'REQUESTED_UNPAID');
  assert.equal(pageOne.json().paymentVerified,false);
  assert.equal(pageOne.json().subscriptionChanged,false);
  assert.equal(pageOne.json().commissionAccrued,false);
  assert.equal(pageOne.json().items[0].shopId,shop);
  const cursor=new URLSearchParams({...pageOne.json().nextCursor,limit:'1'});
  const pageTwo=await app.inject({method:'GET',url:auditUrl+'?'+cursor,headers:adminHeaders});
  assert.equal(pageTwo.statusCode,200,pageTwo.body);
  assert.equal(pageTwo.json().items.length,1);
  assert.notEqual(pageTwo.json().items[0].requestId,pageOne.json().items[0].requestId);
  assert.equal(pageTwo.json().hasNext,false);
  assert.equal((await app.inject({method:'GET',url:auditUrl+'?limit=0',headers:adminHeaders})).statusCode,422);
  assert.equal((await app.inject({method:'GET',url:auditUrl+'?beforeAt=2026-01-01T00:00:00.000Z',headers:adminHeaders})).statusCode,422);
  await client.query('UPDATE platform_admins SET enabled=false WHERE user_id=$1',[foreign]);
  assert.equal((await app.inject({method:'GET',url:auditUrl,headers:adminHeaders})).statusCode,403);
  console.log('COM01_ADMIN_PLAN_QUEUE_HTTP_PAGINATION_AUTH_PASS');
  await client.query('DELETE FROM sessions WHERE token_hash=$1',[hash(cookie)]);
  assert.equal((await app.inject({method:'GET',url,headers})).statusCode,401);
  console.log('COM01_SHOP_PLAN_REAL_FASTIFY_HTTP_PASS');
 }finally{await app.close();await pool.end();}
 assert.equal((await client.query('SELECT count(*)::integer n FROM saas_manual_collection_receipts')).rows[0].n,0);
 assert.equal((await client.query('SELECT count(*)::integer n FROM saas_subscription_entitlement_activations')).rows[0].n,0);
 assert.equal((await client.query('SELECT count(*)::integer n FROM dealer_commission_eligibility_previews')).rows[0].n,0);
}finally{await client?.end().catch(()=>{});if(started)docker(['rm','-f',name]);}
