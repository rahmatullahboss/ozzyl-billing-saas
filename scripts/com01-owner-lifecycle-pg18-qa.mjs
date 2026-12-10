import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import{execFileSync}from'node:child_process';
import{setTimeout as pause}from'node:timers/promises';
import pg from'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)
 throw Error('ISOLATED_PG18_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_DB_TARGET_FORBIDDEN_'+k);
const name='com01-lifecycle-'+randomBytes(5).toString('hex');
const passwd=randomBytes(24).toString('hex'),
 appPass=randomBytes(24).toString('hex'),authPass=randomBytes(24).toString('hex');
const docker=args=>execFileSync('docker',args,{encoding:'utf8',
 stdio:['ignore','pipe','pipe'],timeout:30000}).trim();
const owner='11111111-1111-4111-8111-111111111111';
const cashier='22222222-2222-4222-8222-222222222222';
const foreign='33333333-3333-4333-8333-333333333333';
const shop='44444444-4444-4444-8444-444444444444';
const otherShop='55555555-5555-4555-8555-555555555555';
const cookies={owner:'com01_lifecycle_owner_cookie',cashier:'com01_lifecycle_cashier_cookie',
 foreign:'com01_lifecycle_foreign_cookie'};
const hash=s=>createHash('sha256').update(s).digest('hex');
let started=false,client;
try{
 docker(['run','--rm','-d','--pull=never','--name',name,'--publish','127.0.0.1::5432',
  '-e','POSTGRES_DB=lifecycleqa','-e','POSTGRES_PASSWORD='+passwd,'postgres:18']);
 started=true;
 const port=/^127\.0\.0\.1:(\d+)$/.exec(docker(['port',name,'5432/tcp']))?.[1];assert.ok(port);
 const ownerUrl='postgres://postgres:'+passwd+'@127.0.0.1:'+port+'/lifecycleqa';
 for(let i=0;i<100;i++){
  const c=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1000});
  try{await c.connect();client=c;break;}catch{await c.end().catch(()=>{});await pause(200);}
 }
 assert.ok(client);
 assert.equal((await client.query("SELECT to_regclass('public.schema_migrations') AS existing")).rows[0].existing,null);
 await client.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,
  DATABASE_URL:'postgres://ozzyl_app:'+appPass+'@127.0.0.1:'+port+'/lifecycleqa',
  DATABASE_APP_PASSWORD:appPass,
  AUTH_CONTROL_DATABASE_URL:'postgres://com01_lifecycle_role:'+authPass+'@127.0.0.1:'+port+'/lifecycleqa'});
 const {migrate}=await import('../src/migrate.ts');
 const{MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 assert.equal(MIGRATION_FILES.at(-1),'298_owner_subscription_latest_activation_evidence_readonly.sql');
 await migrate();
 const history=(await client.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 assert.equal(history.length,MIGRATION_FILES.length);
 await migrate();
 assert.deepEqual((await client.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,history);
 console.log('COM01_LIFECYCLE_PG18_CANONICAL_MIGRATION_REPLAY_PASS',history.length);
 for(const[id,email]of[[owner,'owner@example.invalid'],[cashier,'cash@example.invalid'],[foreign,'foreign@example.invalid']])
  await client.query('INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,$4,now())',
   [id,email,'Synthetic Owner','qa']);
 for(const[key,id]of[[cookies.owner,owner],[cookies.cashier,cashier],[cookies.foreign,foreign]])
  await client.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
   [hash(key),id]);
 await client.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until,trial_days_granted,subscription_kind,subscription_mode) VALUES($1,'lifecycle-shop','Synthetic Shop',$3,now()+interval '7 days',15,'TRIAL','FIXED'),($2,'lifecycle-other','Other Shop',$4,now()+interval '7 days',15,'TRIAL','FIXED')",
 [shop,otherShop,owner,foreign]);
 await client.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true),($4,$5,'OWNER',true)",
 [shop,owner,cashier,otherShop,foreign]);
 const signature='public.platform_owner_subscription_lifecycle(uuid,text,uuid)';
 const evidenceFunction='public.platform_owner_subscription_package_evidence(uuid,text,uuid)';
 const rights=(await client.query('SELECT has_function_privilege(\'ozzyl_app\',$1,\'EXECUTE\') app,'+
  'has_function_privilege(\'ozzyl_auth_control_writer\',$1,\'EXECUTE\') control',[evidenceFunction])).rows[0];
 assert.deepEqual(rights,{app:false,control:true});
 const permissions=(await client.query('SELECT has_function_privilege(\'ozzyl_app\',$1,\'EXECUTE\') app,has_function_privilege(\'ozzyl_auth_control_writer\',$1,\'EXECUTE\') control',[signature])).rows[0];
 assert.deepEqual(permissions,{app:false,control:true});
 const {readOwnerSubscriptionLifecycle,parseOwnerLifecycle}=await import('../src/owner-subscription-lifecycle-repository.ts');
 await client.query('SET ROLE ozzyl_auth_control_writer');
 try{
  const auth={shopId:shop,actorId:owner,tokenHash:hash(cookies.owner)};
  const read=await readOwnerSubscriptionLifecycle(client,auth);
  assert.equal(read.status,'TRIAL_ACTIVE');
  assert.equal(read.trialDaysGranted,15);
  assert.equal(read.autoRenewalEnabled,false);
  assert.equal(read.providerPaymentVerified,false);
  assert.equal(read.latestApprovedActivation,null);
  assert.equal(read.packageEvidence.state,'LEGACY_UNCHANGED');
  assert.equal(read.packageEvidence.featureAccessApplied,false);
  assert.ok(read.remainingDays>=6&&read.remainingDays<=7);
  await assert.rejects(readOwnerSubscriptionLifecycle(client,{...auth,actorId:cashier,tokenHash:hash(cookies.cashier)}),
   /SUBSCRIPTION_LIFECYCLE_OWNER_REQUIRED/);
  await assert.rejects(readOwnerSubscriptionLifecycle(client,{...auth,actorId:foreign,tokenHash:hash(cookies.foreign)}),
   /SUBSCRIPTION_LIFECYCLE_OWNER_REQUIRED/);
  await assert.rejects(readOwnerSubscriptionLifecycle(client,{...auth,tokenHash:hash('wrong')}),
   /SUBSCRIPTION_LIFECYCLE_OWNER_REQUIRED/);
  assert.throws(()=>parseOwnerLifecycle(shop,{subscription_mode:'FIXED',subscription_kind:'TRIAL',
   trial_days_granted:15,subscription_disabled:false,active_until:'bad',as_of:new Date()}));
 }finally{await client.query('RESET ROLE');}
 // A future priced quote alone must never become a grant.
 await client.query(`INSERT INTO public.platform_subscription_plan_sets(version,effective_from_ms,actor_id,request_key,reason,plans)
 VALUES(1,0,$1,'com01_test_future_policy_001','Synthetic only future package policy',
 '[{"planId":"starter","name":"Starter","enabled":true,"prices":[{"months":1,"amountMinor":"19900"}],"featureKeys":["WARRANTY"]}]'::jsonb)`,[owner]);
 await client.query(`INSERT INTO public.platform_subscription_plan_requests
 (shop_id,requested_by,request_key,plan_version,plan_id,billing_months,amount_minor)
 VALUES($1,$2,'com01_unpaid_request_001',1,'starter',1,19900)`,[shop,owner]);
 await client.query('SET ROLE ozzyl_auth_control_writer');
 try{
  const value=await readOwnerSubscriptionLifecycle(client,{shopId:shop,actorId:owner,tokenHash:hash(cookies.owner)});
  assert.equal(value.packageEvidence.state,'UNPAID_REQUEST_ONLY');
  assert.equal(value.packageEvidence.featureKeys,null);
  assert.equal(value.packageEvidence.providerAuthenticated,false);
  assert.equal(value.packageEvidence.featureAccessApplied,false);
 }finally{await client.query('RESET ROLE');}
 // Synthetic projection-only fixture: FK and CP70 posting trigger are bypassed
 // solely inside this isolated disposable PG18 engine, NEVER live authority.
 // The source is intentionally not a genuine paid receipt or activation.
 const requestId=(await client.query('SELECT id FROM public.platform_subscription_plan_requests WHERE shop_id=$1',[shop])).rows[0].id;
 const receipt1='77777777-7777-4777-8777-777777777777';
 const receipt2='88888888-8888-4888-8888-888888888888';
 const cert1='99999999-9999-4999-8999-999999999999';
 const cert2='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 const activation1='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 const activation2='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 const expectedExpiry=(await client.query('SELECT active_until FROM public.shops WHERE id=$1',[shop])).rows[0].active_until;
 await client.query('SET session_replication_role=replica');
 try{
  await client.query(`INSERT INTO public.platform_subscription_manual_receipt_links
    (request_id,receipt_id,price_certificate_id,shop_id,plan_version,plan_id,
     billing_months,matched_amount_minor,linked_by,request_key,reason)
    VALUES($1,$2,$3,$4,1,'starter',1,19900,$5,'synthetic_projection_link_001',
      'Projection only; no authentic finance source')`,[requestId,receipt1,cert1,shop,owner]);
  await client.query(`INSERT INTO public.saas_subscription_entitlement_activations
    (id,receipt_id,price_certificate_id,shop_id,subscription_from,subscription_to,
     approved_price_minor,old_until,new_until,activated_by,reason,created_at)
    VALUES($1,$2,$3,$4,current_date,current_date+31,19900,
      now()-interval '1 day',$5,$6,'Projection-only first fake activation',
      now()-interval '1 hour')`,[activation1,receipt1,cert1,shop,expectedExpiry,owner]);
 }finally{await client.query('RESET session_replication_role');}
 await client.query('SET ROLE ozzyl_auth_control_writer');
 try{
  const first=await readOwnerSubscriptionLifecycle(client,{shopId:shop,actorId:owner,tokenHash:hash(cookies.owner)});
  await client.query('RESET ROLE');
  const dbg=(await client.query(`SELECT s.active_until,a.new_until,s.subscription_mode,s.subscription_disabled_at,clock_timestamp() AS now FROM public.shops s JOIN public.saas_subscription_entitlement_activations a ON a.shop_id=s.id WHERE a.id=$1`,[activation1])).rows[0];
  console.log('PROJECTION_DEBUG',JSON.stringify({state:first.packageEvidence.state,now:dbg.now,activeUntil:dbg.active_until,newUntil:dbg.new_until,mode:dbg.subscription_mode,disabled:dbg.subscription_disabled_at}));
  const check=(await client.query(`SELECT s.subscription_disabled_at IS NOT NULL AS disabled,
  s.subscription_mode<>'FIXED' AS not_fixed,s.active_until IS DISTINCT FROM a.new_until AS mismatch,
  s.active_until<=clock_timestamp() AS expired,a.new_until<=clock_timestamp() AS activation_expired
  FROM public.shops s JOIN public.saas_subscription_entitlement_activations a ON a.shop_id=s.id
  WHERE a.id=$1`,[activation1])).rows[0];
  console.log('PROJECTION_PREDICATES',JSON.stringify(check));
  await client.query('SET ROLE ozzyl_auth_control_writer');
  assert.equal(first.packageEvidence.state,'LINKED_ACTIVATION_REVIEW_ONLY');
  assert.equal(first.packageEvidence.activationId,activation1);
  assert.deepEqual(first.packageEvidence.featureKeys,['WARRANTY']);
  assert.equal(first.packageEvidence.featureAccessApplied,false);
 }finally{await client.query('RESET ROLE');}
 await client.query('SET session_replication_role=replica');
 try{
  await client.query(`INSERT INTO public.saas_subscription_entitlement_activations
    (id,receipt_id,price_certificate_id,shop_id,subscription_from,subscription_to,
     approved_price_minor,old_until,new_until,activated_by,reason,created_at)
    VALUES($1,$2,$3,$4,current_date,current_date+32,19900,
      now()-interval '1 day',$5,$6,'Projection-only newer UNLINKED activation',
      now())`,[activation2,receipt2,cert2,shop,expectedExpiry,owner]);
 }finally{await client.query('RESET session_replication_role');}
 await client.query('SET ROLE ozzyl_auth_control_writer');
 try{
  const latest=await readOwnerSubscriptionLifecycle(client,{shopId:shop,actorId:owner,tokenHash:hash(cookies.owner)});
  assert.equal(latest.latestApprovedActivation?.id,activation2);
  assert.equal(latest.packageEvidence.state,'UNLINKED_LATEST_ACTIVATION');
  assert.equal(latest.packageEvidence.activationId,activation2);
  assert.equal(latest.packageEvidence.planId,null);
  assert.equal(latest.packageEvidence.featureKeys,null);
  assert.equal(latest.packageEvidence.ownerReviewedSource,false);
  assert.equal(latest.packageEvidence.featureAccessApplied,false);
  await assert.rejects(readOwnerSubscriptionLifecycle(client,{shopId:otherShop,actorId:owner,tokenHash:hash(cookies.owner)}),
    /SUBSCRIPTION_LIFECYCLE_OWNER_REQUIRED/);
 }finally{await client.query('RESET ROLE');}
 // Remove synthetic fixture with superuser QA-only triggers bypassed. The
 // real production immutable links/activations are never deleted.
 await client.query('SET session_replication_role=replica');
 try{
  await client.query('DELETE FROM public.saas_subscription_entitlement_activations WHERE id IN($1,$2)',[activation1,activation2]);
  await client.query('DELETE FROM public.platform_subscription_manual_receipt_links WHERE receipt_id=$1',[receipt1]);
 }finally{await client.query('RESET session_replication_role');}
 // Updating synthetic control source does not trigger entitlement/payment,
 // and the read-only lifecycle must classify changes without mutating them.
 await client.query("UPDATE shops SET active_until=now()-interval '2 days' WHERE id=$1",[shop]);
 await client.query('SET ROLE ozzyl_auth_control_writer');
 try{
  const value=await readOwnerSubscriptionLifecycle(client,{shopId:shop,actorId:owner,tokenHash:hash(cookies.owner)});
  assert.equal(value.status,'TRIAL_EXPIRED');assert.equal(value.remainingDays,0);
 }finally{await client.query('RESET ROLE');}
 await client.query("UPDATE shops SET subscription_mode='ONGOING',subscription_kind='MANAGED' WHERE id=$1",[shop]);
 await client.query('SET ROLE ozzyl_auth_control_writer');
 try{assert.equal((await readOwnerSubscriptionLifecycle(client,{shopId:shop,actorId:owner,tokenHash:hash(cookies.owner)})).status,'ONGOING');}
 finally{await client.query('RESET ROLE');}
 await client.query("UPDATE shops SET subscription_disabled_at=now() WHERE id=$1",[shop]);
 await client.query('SET ROLE ozzyl_auth_control_writer');
 try{assert.equal((await readOwnerSubscriptionLifecycle(client,{shopId:shop,actorId:owner,tokenHash:hash(cookies.owner)})).status,'DISABLED');}
 finally{await client.query('RESET ROLE');}
 await client.query("CREATE ROLE com01_lifecycle_role LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB PASSWORD '"+authPass+"'");
 await client.query('GRANT ozzyl_auth_control_writer TO com01_lifecycle_role WITH INHERIT TRUE');
 delete process.env.DATABASE_OWNER_URL;
 const {buildApp}=await import('../src/app.ts'),{pool}=await import('../src/db.ts');
 const app=await buildApp();
 const url='/api/shops/'+shop+'/subscription-lifecycle';
 const headers={cookie:'ozzyl_session='+cookies.owner,'x-ozzyl-client':'1'};
 try{
  assert.equal((await app.inject({method:'GET',url})).statusCode,401);
  assert.equal((await app.inject({method:'GET',url,headers:{cookie:'ozzyl_session='+cookies.cashier}})).statusCode,403);
  assert.equal((await app.inject({method:'GET',url,headers:{cookie:'ozzyl_session='+cookies.foreign}})).statusCode,403);
  const ok=await app.inject({method:'GET',url,headers});
  assert.equal(ok.statusCode,200,ok.body);
  assert.equal(ok.json().status,'DISABLED');
  assert.equal(ok.json().providerPaymentVerified,false);
  assert.equal(ok.json().accessOrExpiryChanged,false);
  assert.equal(ok.json().packageEvidence.state,'UNPAID_REQUEST_ONLY');
  assert.equal(ok.json().packageEvidence.featureAccessApplied,false);
  assert.equal(ok.headers['cache-control'],'no-store');
  await client.query('DELETE FROM sessions WHERE token_hash=$1',[hash(cookies.owner)]);
  assert.equal((await app.inject({method:'GET',url,headers})).statusCode,401);
  console.log('COM01_LIFECYCLE_FASTIFY_AUTHORIZATION_STATES_PASS');
 }finally{await app.close();await pool.end();}
 assert.equal((await client.query('SELECT count(*)::integer n FROM saas_manual_collection_receipts')).rows[0].n,0);
 assert.equal((await client.query('SELECT count(*)::integer n FROM saas_subscription_entitlement_activations')).rows[0].n,0);
 assert.equal((await client.query('SELECT count(*)::integer n FROM platform_subscription_plan_requests')).rows[0].n,1);
}finally{await client?.end().catch(()=>{});if(started)docker(['rm','-f',name]);}
