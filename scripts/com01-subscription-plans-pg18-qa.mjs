import {execFileSync} from 'node:child_process';
import {randomBytes,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_PG18_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_TARGET_DENIED_'+k);
const name='com01-prices-'+randomBytes(5).toString('hex'),db='com01qa';
const pwd=randomBytes(24).toString('hex'),appPwd=randomBytes(24).toString('hex'),controlPwd=randomBytes(24).toString('hex');
const docker=(args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000}).trim();
let started=false,client;
const actor='11111111-1111-4111-8111-111111111111';
const token='a'.repeat(64),identity={actorId:actor,tokenHash:token};
const plans=[{planId:'starter',name:'Starter',enabled:true,prices:[{months:1,amountMinor:'19900'},{months:12,amountMinor:'210000'}]},
 {planId:'business',name:'Business',enabled:true,prices:[{months:1,amountMinor:'39900'}],featureKeys:['PURCHASE_SUPPLIERS','SERIAL_TRACKING']}];
try{
 docker(['run','--rm','-d','--pull=never','--name',name,'--label','ozzyl.qa=com01-plan','--publish','127.0.0.1::5432','-e','POSTGRES_DB='+db,'-e','POSTGRES_PASSWORD='+pwd,'postgres:18']);started=true;
 const port=/^127\.0\.0\.1:(\d+)$/.exec(docker(['port',name,'5432/tcp']))?.[1];assert.ok(port);
 const ownerUrl='postgres://postgres:'+pwd+'@127.0.0.1:'+port+'/'+db;
 for(let i=0;i<90;i++){
  const c=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1000});
  try{await c.connect();client=c;break;}catch{await c.end().catch(()=>{});await sleep(200);}
 }
 assert.ok(client);
 const v=(await client.query("SELECT current_database() AS name,current_setting('server_version_num')::int AS ver,to_regclass('public.schema_migrations') AS present")).rows[0];
 assert.equal(v.name,db);assert.equal(Math.floor(v.ver/10000),18);assert.equal(v.present,null);
 await client.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,DATABASE_URL:'postgres://ozzyl_app:'+appPwd+'@127.0.0.1:'+port+'/'+db,DATABASE_APP_PASSWORD:appPwd,AUTH_CONTROL_DATABASE_URL:'postgres://com01_control_login:'+controlPwd+'@127.0.0.1:'+port+'/'+db});
 const {migrate}=await import('../src/migrate.ts');
 const {MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 assert.equal(MIGRATION_FILES.at(-1),'296_platform_subscription_package_feature_policy.sql');
 await migrate();
 const before=(await client.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 assert.equal(before.length,MIGRATION_FILES.length);
 await migrate();
 assert.deepEqual((await client.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,before);
 console.log('COM01_CANONICAL_PG18_APPLY_REPLAY_PASS',before.length);
 await client.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,'com01@example.invalid','QA Admin','qa',now())",[actor]);
 await client.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[token,actor]);
 await client.query("INSERT INTO platform_admins(user_id,enabled) VALUES($1,true)",[actor]);
 const perms=(await client.query("SELECT has_function_privilege('ozzyl_app','public.platform_publish_subscription_plan_set(uuid,text,bigint,bigint,text,text,jsonb)','EXECUTE') app,has_table_privilege('ozzyl_auth_control_writer','public.platform_subscription_plan_sets','SELECT,INSERT,UPDATE,DELETE') writer,has_function_privilege('ozzyl_auth_control_writer','public.platform_publish_subscription_plan_set(uuid,text,bigint,bigint,text,text,jsonb)','EXECUTE') publish")).rows[0];
 assert.deepEqual(perms,{app:false,writer:false,publish:true});
 await client.query('SET ROLE ozzyl_auth_control_writer');
 try{
  const repo=await import('../src/subscription-plan-settings-repository.ts');
  const t=Date.now()+300000,input={expectedVersion:0,effectiveFromMs:t,requestKey:'com01_subscription_plan_request_1',reason:'Synthetic price catalog test',plans};
  assert.equal((await repo.publishSubscriptionPlanSettings(client,identity,input)).version,1);
  assert.equal((await repo.publishSubscriptionPlanSettings(client,identity,input)).version,1);
  let read=await repo.readSubscriptionPlanSettings(client,identity,Date.now());
  assert.equal(read.active,null);assert.equal(read.head.version,1);assert.equal(read.head.plans[0].prices[1].amountMinor,'210000');
  assert.equal(read.head.plans[0].featureKeys,undefined);assert.deepEqual(read.head.plans[1].featureKeys,['PURCHASE_SUPPLIERS','SERIAL_TRACKING']);
  assert.equal(read.paymentVerified,false);assert.equal(read.renewalApplied,false);assert.equal(read.entitlementsChanged,false);
  await assert.rejects(repo.publishSubscriptionPlanSettings(client,identity,{...input,requestKey:'com01_stale_version_123'}),/PLAN_VERSION_CONFLICT/);
  await assert.rejects(repo.publishSubscriptionPlanSettings(client,identity,{...input,plans:[{...plans[0],prices:[{months:1,amountMinor:'9999999'}]}]}),/PLAN_REQUEST_CONFLICT/);
  await assert.rejects(repo.publishSubscriptionPlanSettings(client,identity,{...input,requestKey:'com01_invalid_duplicate',expectedVersion:1,effectiveFromMs:t+60000,plans:[...plans,plans[0]]}),/INVALID_PLAN_ID_OR_PRICES/);
  await assert.rejects(repo.publishSubscriptionPlanSettings(client,identity,{...input,requestKey:'com01_invalid_cycle_100',expectedVersion:1,effectiveFromMs:t+60000,plans:[{...plans[0],prices:[{months:37,amountMinor:'0'}]}]}),/INVALID_PLAN_CYCLE/);
  for(const [i,featureKeys] of [[0,['UNKNOWN']],[1,['WARRANTY','WARRANTY']],[2,null],[3,[42]],[4,'WARRANTY']]){
   await assert.rejects(repo.publishSubscriptionPlanSettings(client,identity,{...input,expectedVersion:1,effectiveFromMs:t+60000,requestKey:'com01_invalid_feature_'+i,plans:[{...plans[0],featureKeys}]}),/INVALID_PLAN_FEATURE_POLICY/);
  }
  await assert.rejects(repo.readSubscriptionPlanSettings(client,{...identity,tokenHash:'b'.repeat(64)},t),/SUBSCRIPTION_PLAN_ADMIN_REQUIRED/);
  await client.query('RESET ROLE');
  await client.query('UPDATE platform_admins SET enabled=false WHERE user_id=$1',[actor]);
  await client.query('SET ROLE ozzyl_auth_control_writer');
  await assert.rejects(repo.readSubscriptionPlanSettings(client,identity,t),/SUBSCRIPTION_PLAN_ADMIN_REQUIRED/);
  await client.query('RESET ROLE');
 }finally{await client.query('RESET ROLE');}
 assert.equal((await client.query('SELECT count(*)::int AS n FROM platform_subscription_plan_sets')).rows[0].n,1);
 await assert.rejects(client.query('UPDATE platform_subscription_plan_sets SET reason=reason'),/IMMUTABLE_SUBSCRIPTION_PLAN_HISTORY/);
 await assert.rejects(client.query('DELETE FROM platform_subscription_plan_sets'),/IMMUTABLE_SUBSCRIPTION_PLAN_HISTORY/);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM platform_subscription_audit')).rows[0].n,0);
 console.log('COM01_VERSIONED_PRICE_IDEMPOTENCY_SECURITY_PASS');
 // Full Fastify ownerless app uses a distinct restricted Auth Control LOGIN.
 const writer='com01_control_login',cookie='com01-published-admin',ordinary='22222222-2222-4222-8222-222222222222';
 await client.query("CREATE ROLE "+writer+" LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '"+controlPwd+"'");
 await client.query('GRANT ozzyl_auth_control_writer TO '+writer+' WITH INHERIT TRUE');
 await client.query('UPDATE platform_admins SET enabled=true WHERE user_id=$1',[actor]);
 await client.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[createHash('sha256').update(cookie).digest('hex'),actor]);
 await client.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,'ordinary-com01@example.invalid','Other QA','qa',now())",[ordinary]);
 const otherCookie='com01-ordinary-user';
 await client.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[createHash('sha256').update(otherCookie).digest('hex'),ordinary]);
 Object.assign(process.env,{AUTH_CONTROL_DATABASE_URL:'postgres://'+writer+':'+controlPwd+'@127.0.0.1:'+port+'/'+db});
 const {buildApp}=await import('../src/app.ts');
 const {pool}=await import('../src/db.ts');
 const app=await buildApp();
 const api='/api/platform/subscription-plan-settings';
 const headers={cookie:'ozzyl_session='+cookie,'x-ozzyl-client':'1'};
 try{
  assert.equal((await app.inject({method:'GET',url:api})).statusCode,401);
  assert.equal((await app.inject({method:'GET',url:api,headers:{cookie:'ozzyl_session='+otherCookie}})).statusCode,403);
  const get=await app.inject({method:'GET',url:api,headers});
  assert.equal(get.statusCode,200,get.body);
  assert.equal(get.json().head.version,1);
  assert.equal(get.json().renewalApplied,false);
  const effective=Date.now()+600000;
  const input={expectedVersion:1,effectiveFromMs:effective,requestKey:'com01_http_publish_00002',reason:'Another synthetic price version',plans:[{planId:'starter',name:'স্টার্টার',enabled:true,prices:[{months:1,amountMinor:'29900'},{months:3,amountMinor:'75000'}],featureKeys:[]}]};
  const publish=await app.inject({method:'POST',url:api,headers,payload:input});
  assert.equal(publish.statusCode,200,publish.body);assert.equal(publish.json().version,2);
  assert.equal((await app.inject({method:'POST',url:api,headers,payload:input})).json().version,2);
  assert.equal((await app.inject({method:'POST',url:api,headers,payload:{...input,requestKey:'com01_http_stale_00003'}})).statusCode,409);
  assert.equal((await app.inject({method:'POST',url:api,headers,payload:{...input,expectedVersion:2,requestKey:'com01_http_bad_plan_004',plans:[{planId:'x',name:'Too short',enabled:true,prices:[{months:12,amountMinor:'-1'}]}]}})).statusCode,422);
  const anonymous=await app.inject({method:'GET',url:'/api/public/subscription-plans'});
  assert.equal(anonymous.statusCode,200,anonymous.body);
  assert.deepEqual(anonymous.json(),{status:'UNCONFIGURED',version:null,plans:[],paymentVerified:false,autoRenewalEnabled:false});
  // QA-only: manually inject a past effective policy after testing future
  // versions. This cannot be published retroactively through the real API.
  await client.query("INSERT INTO platform_subscription_plan_sets(version,effective_from_ms,actor_id,request_key,reason,plans) VALUES(3,$1,$2,'com01_past_synthetic_003','QA-only published catalog',$3::jsonb)",
    [Date.now()-60000,actor,JSON.stringify([
      {planId:'starter',name:'Starter',enabled:true,prices:[{months:1,amountMinor:'19900'}],featureKeys:['WARRANTY']},
      {planId:'disabled',name:'Not Available',enabled:false,prices:[{months:1,amountMinor:'999900'}]}
    ])]);
  const published=await app.inject({method:'GET',url:'/api/public/subscription-plans'});
  assert.equal(published.statusCode,200,published.body);
  assert.equal(published.json().status,'PUBLISHED');
  assert.equal(published.json().version,3);
  assert.equal(published.json().plans.length,1);
  assert.equal(published.json().plans[0].prices[0].amountMinor,'19900');
  assert.equal(published.json().plans[0].featureKeys,undefined);
  assert.equal(published.json().paymentVerified,false);
  assert.equal(published.json().autoRenewalEnabled,false);
  assert.equal(JSON.stringify(published.json()).includes(actor),false);
  await client.query('SET ROLE ozzyl_app');
  try{
    assert.equal((await client.query("SELECT count(*)::int AS n FROM public.platform_public_active_subscription_plans()")).rows[0].n,1);
    assert.equal((await client.query("SELECT has_table_privilege('ozzyl_app','public.platform_subscription_plan_sets','SELECT')")).rows[0].has_table_privilege,false);
  }finally{await client.query('RESET ROLE');}
  console.log('COM01_PUBLIC_EFFECTIVE_PRICING_ONLY_HTTP_PASS');

  await client.query('UPDATE platform_admins SET enabled=false WHERE user_id=$1',[actor]);
  assert.equal((await app.inject({method:'GET',url:api,headers})).statusCode,403);
  console.log('COM01_REAL_FASTIFY_AUTH_CONTROL_HTTP_PASS');
 }finally{await app.close();await pool.end();}

}finally{await client?.end().catch(()=>{});if(started)docker(['rm','-f',name]);}
