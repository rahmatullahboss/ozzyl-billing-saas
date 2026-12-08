import assert from 'node:assert/strict';
import{createHash,randomBytes}from'node:crypto';
import{execFileSync}from'node:child_process';
import{setTimeout as sleep}from'node:timers/promises';
import pg from'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)
 throw Error('DISPOSABLE_QA_ONLY');
for(const k of['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','DEALER_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_DB_FORBIDDEN_'+k);
const name='com01-renewal-'+randomBytes(5).toString('hex');
const pass=randomBytes(24).toString('hex'),appPass=randomBytes(24).toString('hex'),
 controlPass=randomBytes(24).toString('hex');
const run=a=>execFileSync('docker',a,{encoding:'utf8',
 stdio:['ignore','pipe','pipe'],timeout:30000,maxBuffer:2e6}).trim();
const adminId='11111111-1111-4111-8111-111111111111',
 grantor='22222222-2222-4222-8222-222222222222',
 shop='33333333-3333-4333-8333-333333333333',
 quoteId='44444444-4444-4444-8444-444444444444',
 cookie='renewal_finance_qa_session';
const sha=s=>createHash('sha256').update(s).digest('hex');
let started=false,db;
try{
 run(['run','--rm','-d','--pull=never','--name',name,'--publish','127.0.0.1::5432',
  '-e','POSTGRES_DB=renewalqa','-e','POSTGRES_PASSWORD='+pass,'postgres:18']);started=true;
 const port=/^127\.0\.0\.1:(\d+)$/.exec(run(['port',name,'5432/tcp']))?.[1];assert.ok(port);
 const ownerUrl='postgres://postgres:'+pass+'@127.0.0.1:'+port+'/renewalqa';
 for(let i=0;i<90;i++){
  const c=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:800});
  try{await c.connect();db=c;break}catch{await c.end().catch(()=>{});await sleep(180)}
 }
 assert.ok(db);
 assert.equal((await db.query("SELECT to_regclass('public.schema_migrations') AS found")).rows[0].found,null);
 await db.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,
  DATABASE_URL:'postgres://ozzyl_app:'+appPass+'@127.0.0.1:'+port+'/renewalqa',
  DATABASE_APP_PASSWORD:appPass,
  AUTH_CONTROL_DATABASE_URL:'postgres://renewal_qa_login:'+controlPass+'@127.0.0.1:'+port+'/renewalqa'});
 const{migrate}=await import('../src/migrate.ts');
 const{MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 assert.equal(MIGRATION_FILES.at(-1),'290_platform_plan_renewal_evidence_readonly.sql');
 await migrate();
 const ledger=(await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 assert.equal(ledger.length,MIGRATION_FILES.length);
 await migrate();
 assert.deepEqual((await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,ledger);
 console.log('COM01_RENEWAL_EVIDENCE_PG18_CANONICAL_APPLY_REPLAY_PASS',ledger.length);
 const signature='public.platform_admin_subscription_renewal_evidence(uuid,text,timestamp with time zone,uuid,integer)';
 const acl=(await db.query("SELECT has_function_privilege('ozzyl_app',$1,'EXECUTE') app,has_function_privilege('ozzyl_auth_control_writer',$1,'EXECUTE') control,has_function_privilege('ozzyl_dealer_platform',$1,'EXECUTE') dealer",[signature])).rows[0];
 assert.deepEqual(acl,{app:false,control:true,dealer:false});
 for(const[id,email]of[[adminId,'renewal-admin@example.invalid'],[grantor,'renewal-grantor@example.invalid']])
  await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Synthetic QA','qa',now())",[id,email]);
 await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
 [sha(cookie),adminId]);
 await db.query('INSERT INTO platform_admins(user_id,enabled) VALUES($1,true)',[adminId]);
 await db.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,'com01-renewal-shop','Synthetic Renewal Shop',$2,now()+interval '30 days')",[shop,adminId]);
 await db.query("INSERT INTO platform_subscription_plan_sets(version,effective_from_ms,actor_id,request_key,reason,plans) VALUES(1,0,$1,'com01_renewal_policy_0001','Synthetic isolated price QA','[]'::jsonb)",[adminId]);
 await db.query("INSERT INTO platform_subscription_plan_requests(id,shop_id,requested_by,request_key,plan_version,plan_id,billing_months,amount_minor) VALUES($1,$2,$3,'com01_renewal_plan_request_0001',1,'starter',1,19900)",[quoteId,shop,adminId]);
 const {readRenewalEvidence}=await import('../src/renewal-evidence-repository.ts');
 const identity={actorId:adminId,tokenHash:sha(cookie)};
 await db.query('SET ROLE ozzyl_auth_control_writer');
 try{
  await assert.rejects(readRenewalEvidence(db,identity,{},20),/RENEWAL_FINANCE_REQUIRED/);
 }finally{await db.query('RESET ROLE');}
 await db.query("INSERT INTO manual_saas_finance_approvers(user_id,enabled,authorized_by,authorization_reference) VALUES($1,true,$2,'isolated_qa_not_live')",[adminId,grantor]);
 await db.query('SET ROLE ozzyl_auth_control_writer');
 try{
  const page=await readRenewalEvidence(db,identity,{},20);
  assert.equal(page.items.length,1);assert.equal(page.items[0].requestId,quoteId);
  assert.equal(page.items[0].amountMinor,'19900');
  assert.equal(page.items[0].matchingInternalReceiptCount,0);
  assert.equal(page.items[0].matchingActivationCount,0);
  assert.equal(page.items[0].disposition,'UNPAID_REQUEST_NOT_LINKED');
  assert.equal(page.providerVerified,false);assert.equal(page.renewalApplied,false);
  assert.equal(page.linkedPaymentCount,0);assert.equal(page.commissionAccrued,false);
  assert.deepEqual((await readRenewalEvidence(db,identity,{
   beforeAt:page.items[0].createdAt,beforeId:quoteId},20)).items,[]);
  await assert.rejects(readRenewalEvidence(db,{...identity,tokenHash:sha('wrong')},{},20),/RENEWAL_ADMIN_REQUIRED/);
 }finally{await db.query('RESET ROLE');}
 await db.query("CREATE ROLE renewal_qa_login LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '"+controlPass+"'");
 await db.query('GRANT ozzyl_auth_control_writer TO renewal_qa_login WITH INHERIT TRUE');
 delete process.env.DATABASE_OWNER_URL;
 const{buildApp}=await import('../src/app.ts'),{pool}=await import('../src/db.ts');
 const app=await buildApp();
 const url='/api/platform/subscription-renewal-evidence?limit=20';
 const headers={cookie:'ozzyl_session='+cookie,'x-ozzyl-client':'1'};
 try{
  assert.equal((await app.inject({method:'GET',url})).statusCode,401);
  const allowed=await app.inject({method:'GET',url,headers});
  assert.equal(allowed.statusCode,200,allowed.body);
  assert.equal(allowed.json().items[0].requestId,quoteId);
  assert.equal(allowed.headers['cache-control'],'no-store');
  assert.equal((await app.inject({method:'GET',url:url.replace('20','21'),headers})).statusCode,422);
  await db.query('UPDATE manual_saas_finance_approvers SET enabled=false WHERE user_id=$1',[adminId]);
  assert.equal((await app.inject({method:'GET',url,headers})).statusCode,403);
  await db.query('DELETE FROM sessions WHERE token_hash=$1',[sha(cookie)]);
  assert.equal((await app.inject({method:'GET',url,headers})).statusCode,401);
  console.log('COM01_RENEWAL_EVIDENCE_FASTIFY_FINANCE_ADMIN_REVOKE_PASS');
 }finally{await app.close();await pool.end()}
 for(const table of['saas_manual_collection_receipts','saas_subscription_entitlement_activations','dealer_commission_eligibility_previews']){
  assert.equal((await db.query('SELECT count(*)::integer n FROM '+table)).rows[0].n,0);
 }
}finally{await db?.end().catch(()=>{});if(started)run(['rm','-f',name]);}
