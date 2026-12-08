import assert from'node:assert/strict';
import{createHash,randomBytes}from'node:crypto';
import{execFileSync}from'node:child_process';
import{setTimeout as sleep}from'node:timers/promises';
import pg from'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)
 throw Error('DISPOSABLE_QA_ONLY');
for(const key of['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL',
 'DEALER_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[key])throw Error('EXTERNAL_DATABASE_FORBIDDEN_'+key);
const name='com01-bind-'+randomBytes(5).toString('hex');
const pass=randomBytes(25).toString('hex'),appPass=randomBytes(25).toString('hex'),
 controlPass=randomBytes(25).toString('hex');
const docker=a=>execFileSync('docker',a,{encoding:'utf8',timeout:30000,
 stdio:['ignore','pipe','pipe'],maxBuffer:3e6}).trim();
const uuids=Array.from({length:12},(_,i)=>String(i+1).padStart(8,'0')+
 '-1111-4111-8111-111111111111');
const [finance,shopOwner,grantor,receiptPoster,priceOwner,certifier,
 shop,requestId,receiptId,priceId,receiptOther,requestOther]=uuids;
const cookie='com01_binding_qa_cookie',hash=s=>createHash('sha256').update(s).digest('hex');
let started=false,db;
try{
 docker(['run','--rm','-d','--pull=never','--name',name,'--publish','127.0.0.1::5432',
  '-e','POSTGRES_DB=com01bindqa','-e','POSTGRES_PASSWORD='+pass,'postgres:18']);started=true;
 const port=/^127\.0\.0\.1:(\d+)$/.exec(docker(['port',name,'5432/tcp']))?.[1];
 assert.ok(port);
 const ownerUrl='postgres://postgres:'+pass+'@127.0.0.1:'+port+'/com01bindqa';
 for(let i=0;i<90;i++){
  const c=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:900});
  try{await c.connect();db=c;break}catch{await c.end().catch(()=>{});await sleep(180)}
 }
 assert.ok(db);
 assert.equal((await db.query("SELECT to_regclass('public.schema_migrations') existing")).rows[0].existing,null);
 await db.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,
  DATABASE_URL:'postgres://ozzyl_app:'+appPass+'@127.0.0.1:'+port+'/com01bindqa',
  DATABASE_APP_PASSWORD:appPass,
  AUTH_CONTROL_DATABASE_URL:'postgres://com01_bind_login:'+controlPass+
    '@127.0.0.1:'+port+'/com01bindqa',
  COM01_MANUAL_SOURCE_BINDING_ENABLED:'true'});
 const{migrate}=await import('../src/migrate.ts');
 const{MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 assert.equal(MIGRATION_FILES.at(-1),'293_platform_subscription_manual_receipt_binding.sql');
 await migrate();
 const first=(await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 assert.equal(first.length,MIGRATION_FILES.length);
 await migrate();
 assert.deepEqual((await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,first);
 console.log('COM01_MANUAL_LINK_PG18_CANONICAL_APPLY_REPLAY_PASS',first.length);
 const signature='public.platform_bind_manual_receipt_to_plan(uuid,text,uuid,uuid,uuid,text,text)';
 const grants=(await db.query("SELECT has_function_privilege('ozzyl_app',$1,'EXECUTE') app,has_function_privilege('ozzyl_dealer_platform',$1,'EXECUTE') dealer,has_function_privilege('ozzyl_auth_control_writer',$1,'EXECUTE') control,has_table_privilege('ozzyl_app','public.platform_subscription_manual_receipt_links','INSERT') dml",[signature])).rows[0];
 assert.deepEqual(grants,{app:false,dealer:false,control:true,dml:false});
 for(const[id,email]of[[finance,'finance@example.invalid'],[shopOwner,'shop@example.invalid'],
  [grantor,'grantor@example.invalid'],[receiptPoster,'receipt-poster@example.invalid'],
  [priceOwner,'price-owner@example.invalid'],[certifier,'certifier@example.invalid']])
  await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Synthetic QA','qa',now())",[id,email]);
 await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[hash(cookie),finance]);
 await db.query('INSERT INTO platform_admins(user_id,enabled) VALUES($1,true)',[finance]);
 await db.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,'binding-synthetic','Synthetic Shop',$2,now()+interval '30 days')",[shop,shopOwner]);
 await db.query("INSERT INTO platform_subscription_plan_sets(version,effective_from_ms,actor_id,request_key,reason,plans) VALUES(1,0,$1,'com01_binding_test_plan_0001','QA synthetic policy only','[]'::jsonb)",[finance]);
 await db.query("INSERT INTO platform_subscription_plan_requests(id,shop_id,requested_by,request_key,plan_version,plan_id,billing_months,amount_minor) VALUES($1,$2,$3,'com01_binding_original_quote_0001',1,'starter',1,19900)",[requestId,shop,shopOwner]);
 await db.query("INSERT INTO platform_subscription_plan_requests(id,shop_id,requested_by,request_key,plan_version,plan_id,billing_months,amount_minor) VALUES($1,$2,$3,'com01_binding_other_quote_0002',1,'starter',1,19900)",[requestOther,shop,shopOwner]);
 const{bindManualReceiptToPlan,listManualReceiptPlanLinks}=await import('../src/manual-plan-receipt-binding-repository.ts');
 const actor={actorId:finance,tokenHash:hash(cookie)};
 const payload={planRequestId:requestId,receiptId,priceCertificateId:priceId,
  requestKey:'com01_binding_finance_001',reason:'Independent Finance verified source identity'};
 await db.query('SET ROLE ozzyl_auth_control_writer');
 try{await assert.rejects(bindManualReceiptToPlan(db,actor,payload),/PLAN_BINDING_FINANCE_REQUIRED/);}
 finally{await db.query('RESET ROLE');}
 await db.query("INSERT INTO manual_saas_finance_approvers(user_id,enabled,authorized_by,authorization_reference) VALUES($1,true,$2,'isolated_demo_only')",[finance,grantor]);
 await db.query('SET ROLE ozzyl_auth_control_writer');
 try{await assert.rejects(bindManualReceiptToPlan(db,actor,payload),/PLAN_BINDING_ORIGINAL_SOURCE_MISMATCH/);}
 finally{await db.query('RESET ROLE');}

 // Synthetic-only fixture bypasses upstream evidence acceptance triggers.
 // It is NOT presented as real PSP verification or owner certification.
 // SQL292 itself is exercised through exact least-privileged role.
 await db.query("SET session_replication_role='replica'");
 const from=(await db.query("SELECT (current_date+1)::date AS d,((current_date+1)::date+interval '1 month')::date AS end_date")).rows[0];
 await db.query("INSERT INTO saas_provider_settlement_certificates(id,clearing_candidate_id,receiving_account_id,payment_channel,external_reference,received_minor,provider_statement_sha256,verified_settled_at,evidence_custody_reference,certified_by,owner_approval_reference) VALUES($1,$2,$3,'BANK_TRANSFER','SYNTHETIC_001',19900,$4,clock_timestamp(),'isolated QA fixture only',$5,'synthetic QA signature only')",[receiptOther,uuids[0],uuids[1],'a'.repeat(64),certifier]);
 await db.query("INSERT INTO saas_manual_collection_receipts(id,certificate_id,clearing_candidate_id,allocation_candidate_id,shop_id,receiving_account_id,payment_channel,external_reference,received_minor,verified_settled_at,subscription_from,subscription_to,provider_statement_sha256,posted_by,reason) VALUES($1,$2,$3,$4,$5,$6,'BANK_TRANSFER','SYNTHETIC_001',19900,clock_timestamp(),$7,$8,$9,$10,'Isolated synthetic fixture')",[receiptId,receiptOther,uuids[0],uuids[1],shop,uuids[2],from.d,from.end_date,'a'.repeat(64),receiptPoster]);
 await db.query("INSERT INTO saas_entitlement_charge_certificates(id,receipt_id,shop_id,price_minor,subscription_from,subscription_to,price_policy_reference,approved_by) VALUES($1,$2,$3,19900,$4,$5,'synthetic_snapshot_v1',$6)",[priceId,receiptId,shop,from.d,from.end_date,priceOwner]);
 await db.query("SET session_replication_role='origin'");
 await db.query('SET ROLE ozzyl_auth_control_writer');
 try{
  const result=await bindManualReceiptToPlan(db,actor,payload);
  assert.equal(result.receiptId,receiptId);assert.equal(result.planRequestId,requestId);
  assert.equal(result.amountMinor,'19900');
  assert.equal(result.linkChangesSubscription,false);
  assert.equal(result.providerAuthenticated,false);
  assert.equal(result.payoutAuthorized,false);
  assert.equal(result.hasRefund,false);
  assert.equal(result.hasActivation,false);
  assert.deepEqual(await bindManualReceiptToPlan(db,actor,payload),result);
  await assert.rejects(bindManualReceiptToPlan(db,actor,{
   ...payload,planRequestId:requestOther,requestKey:'com01_binding_duplicate_receipt_002'
  }),/duplicate key value violates unique constraint/);
  await assert.rejects(bindManualReceiptToPlan(db,actor,{
   ...payload,requestKey:'com01_binding_conflict_002'}),/PLAN_BINDING_CONFLICT/);
  await assert.rejects(bindManualReceiptToPlan(db,actor,{
   ...payload,receiptId:receiptOther}),/PLAN_BINDING_CONFLICT/);
  const list=await listManualReceiptPlanLinks(db,actor,undefined,20);
  assert.equal(list.items.length,1);assert.equal(list.items[0].linkId,result.linkId);
  assert.equal(list.autoRenewalApplied,false);assert.equal(list.commissionPosted,false);
  await assert.rejects(bindManualReceiptToPlan(db,{...actor,tokenHash:hash('wrong')},{
   ...payload,requestKey:'com01_binding_bad_auth003'}),/PLAN_BINDING_ADMIN_REQUIRED/);
 }finally{await db.query('RESET ROLE');}
 await assert.rejects(db.query("UPDATE platform_subscription_manual_receipt_links SET reason='should fail'"),/IMMUTABLE_SUBSCRIPTION_MANUAL_RECEIPT_LINK/);
 await assert.rejects(db.query('DELETE FROM platform_subscription_manual_receipt_links'),/IMMUTABLE_SUBSCRIPTION_MANUAL_RECEIPT_LINK/);
 assert.equal((await db.query('SELECT count(*)::int n FROM platform_subscription_manual_receipt_links')).rows[0].n,1);
 // A later synthetic refund is detected on read without mutating this link or
 // falsely posting a reversal. Upstream original refund authority is separate.
 await db.query("SET session_replication_role='replica'");
 await db.query("INSERT INTO saas_manual_receipt_refunds(certificate_id,receipt_id,shop_id,payment_channel,refund_reference,refund_kind,refund_minor,provider_refund_statement_sha256,verified_refunded_at,posted_by,reason) VALUES($1,$2,$3,'BANK_TRANSFER','SYNTHETIC_REFUND_01','REFUND',100,$4,now(),$5,'Synthetic refund QA only')",[receiptOther,receiptId,shop,'b'.repeat(64),finance]);
 await db.query("SET session_replication_role='origin'");
 await db.query('SET ROLE ozzyl_auth_control_writer');
 try{
  const refreshed=await listManualReceiptPlanLinks(db,actor,undefined,20);
  assert.equal(refreshed.items.length,1);
  assert.equal(refreshed.items[0].hasRefund,true);
  assert.equal(refreshed.items[0].hasActivation,false);
 }finally{await db.query('RESET ROLE');}
 // No money, user subscription, earned commission or payout was created.
 assert.equal((await db.query('SELECT count(*)::int n FROM saas_subscription_entitlement_activations')).rows[0].n,0);
 assert.equal((await db.query('SELECT count(*)::int n FROM dealer_commission_eligibility_previews')).rows[0].n,0);
 await db.query("CREATE ROLE com01_bind_login LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '"+controlPass+"'");
 await db.query('GRANT ozzyl_auth_control_writer TO com01_bind_login WITH INHERIT TRUE');
 delete process.env.DATABASE_OWNER_URL;
 const{buildApp}=await import('../src/app.ts'),{pool}=await import('../src/db.ts');
 const app=await buildApp();
 const url='/api/platform/subscription-manual-receipt-links';
 const headers={cookie:'ozzyl_session='+cookie,'x-ozzyl-client':'1'};
 try{
  assert.equal((await app.inject({method:'GET',url})).statusCode,401);
  assert.equal((await app.inject({method:'POST',url,headers:{'x-ozzyl-client':'1'},payload})).statusCode,401);
  const list=await app.inject({method:'GET',url,headers});
  assert.equal(list.statusCode,200,list.body);
  assert.equal(list.json().items.length,1);
  const post=await app.inject({method:'POST',url,headers,payload});
  assert.equal(post.statusCode,200,post.body);
  assert.equal(post.json().providerAuthenticated,false);
  assert.equal((await app.inject({method:'POST',url,headers,
   payload:{...payload,receiptId:receiptOther}})).statusCode,409);
  await db.query('UPDATE manual_saas_finance_approvers SET enabled=false WHERE user_id=$1',[finance]);
  assert.equal((await app.inject({method:'GET',url,headers})).statusCode,403);
  assert.equal((await app.inject({method:'POST',url,headers,payload})).statusCode,403);
  await db.query('DELETE FROM sessions WHERE token_hash=$1',[hash(cookie)]);
  assert.equal((await app.inject({method:'GET',url,headers})).statusCode,401);
  console.log('COM01_MANUAL_BINDING_FASTIFY_AUTH_IDEMPOTENT_IMMUTABLE_PASS');
 }finally{await app.close();await pool.end()}
}finally{await db?.end().catch(()=>{});if(started)docker(['rm','-f',name]);}
