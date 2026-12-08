import assert from'node:assert/strict';
import{createHash,randomBytes}from'node:crypto';
import{execFileSync}from'node:child_process';
import{setTimeout as sleep}from'node:timers/promises';
import pg from'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_TEST_ONLY');
for(const k of['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_DATABASE_FORBIDDEN_'+k);
const tag='g15-optin-'+randomBytes(5).toString('hex'),db='g15shopqa';
const password=randomBytes(24).toString('hex'),appPassword=randomBytes(24).toString('hex'),
 controlPassword=randomBytes(24).toString('hex');
const d=args=>execFileSync('docker',args,{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']}).trim();
const owner='11111111-1111-4111-8111-111111111111',
 cashier='22222222-2222-4222-8222-222222222222',
 outsider='33333333-3333-4333-8333-333333333333',
 shop='44444444-4444-4444-8444-444444444444',
 otherShop='55555555-5555-4555-8555-555555555555';
const ownCookie='g15_owner_cookie_v1',cashCookie='g15_cash_cookie_v1',otherCookie='g15_other_cookie_v1';
const hash=s=>createHash('sha256').update(s).digest('hex');
let started=false,client;
try{
 d(['run','--rm','-d','--pull=never','--name',tag,'--publish','127.0.0.1::5432',
  '-e','POSTGRES_DB='+db,'-e','POSTGRES_PASSWORD='+password,'postgres:18']);started=true;
 const port=/^127\.0\.0\.1:(\d+)$/.exec(d(['port',tag,'5432/tcp']))?.[1];assert.ok(port);
 const ownerUrl='postgres://postgres:'+password+'@127.0.0.1:'+port+'/'+db;
 for(let i=0;i<90;i++){
  const c=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1000});
  try{await c.connect();client=c;break;}catch{await c.end().catch(()=>{});await sleep(200);}
 }
 assert.ok(client);
 assert.equal((await client.query("SELECT to_regclass('public.schema_migrations') AS found")).rows[0].found,null);
 await client.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{
  NODE_ENV:'test',
  DATABASE_OWNER_URL:ownerUrl,
  DATABASE_URL:'postgres://ozzyl_app:'+appPassword+'@127.0.0.1:'+port+'/'+db,
  DATABASE_APP_PASSWORD:appPassword,
  AUTH_CONTROL_DATABASE_URL:'postgres://g15_qa_control_login:'+controlPassword+'@127.0.0.1:'+port+'/'+db,
  OZZYL_G12_HOLD_ENABLED:'true',OZZYL_G15_OFFLINE_ENABLED:'true'
 });
 const {migrate}=await import('../src/migrate.ts'),{MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 assert.equal(MIGRATION_FILES.at(-1),'285_g15_shop_offline_draft_optin.sql');
 await migrate();
 const receipts=(await client.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 assert.equal(receipts.length,271);
 await migrate();
 assert.deepEqual((await client.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,receipts);
 console.log('OFF01_G15_271_CANONICAL_PG18_MIGRATE_REPLAY_PASS');
 for(const[id,email,name]of[[owner,'g15-owner@example.invalid','Owner'],
 [cashier,'g15-cashier@example.invalid','Cashier'],[outsider,'g15-other@example.invalid','Other Owner']])
  await client.query('INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,$4,now())',[id,email,name,'qa']);
 for(const[cookie,id]of[[ownCookie,owner],[cashCookie,cashier],[otherCookie,outsider]])
  await client.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[hash(cookie),id]);
 await client.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,'g15-shop-owner','G15 QA',$3,now()+interval '30 days'),($2,'g15-other','Other G15 QA',$4,now()+interval '30 days')",
 [shop,otherShop,owner,outsider]);
 await client.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true),($4,$5,'OWNER',true)",[shop,owner,cashier,otherShop,outsider]);
 const privileges=(await client.query("SELECT has_table_privilege('ozzyl_app','public.shop_g15_draft_preferences','SELECT,INSERT,UPDATE,DELETE') app,has_table_privilege('ozzyl_auth_control_writer','public.shop_g15_draft_preferences','SELECT,INSERT,UPDATE,DELETE') control,has_function_privilege('ozzyl_auth_control_writer','public.g15_publish_shop_offline_draft_preference(uuid,text,uuid,text,bigint,boolean)','EXECUTE') execute")).rows[0];
 assert.deepEqual(privileges,{app:false,control:false,execute:true});
 await client.query('SET ROLE ozzyl_auth_control_writer');
 try{
  const {readG15Setting,writeG15Setting}=await import('../src/g15-shop-setting-repository.ts');
  const auth={shopId:shop,actorId:owner,tokenHash:hash(ownCookie)};
  const cashierAuth={shopId:shop,actorId:cashier,tokenHash:hash(cashCookie)};
  const outsiderAuth={shopId:shop,actorId:outsider,tokenHash:hash(otherCookie)};
  assert.equal((await readG15Setting(client,auth)).version,0);
  assert.equal((await readG15Setting(client,cashierAuth)).enabled,false);
  const request={requestKey:'g15_toggle_owner_001',expectedVersion:0,enabled:true};
  const result=await writeG15Setting(client,auth,request);
  assert.deepEqual(result,{enabled:true,version:1,deploymentReady:true,draftOnly:true,offlineFinancialPosting:false,automaticSync:false});
  assert.deepEqual(await writeG15Setting(client,auth,request),result);
  assert.equal((await readG15Setting(client,cashierAuth)).enabled,true);
  await assert.rejects(writeG15Setting(client,auth,{...request,enabled:false}),/G15_PREFERENCE_REQUEST_CONFLICT/);
  await assert.rejects(writeG15Setting(client,auth,{...request,requestKey:'g15_toggle_stale_0002',enabled:false}),/G15_PREFERENCE_VERSION_CONFLICT/);
  await assert.rejects(writeG15Setting(client,cashierAuth,{...request,requestKey:'g15_toggle_cashier_03'}),/G15_SHOP_OWNER_REQUIRED/);
  await assert.rejects(readG15Setting(client,outsiderAuth),/G15_SHOP_ACCESS_DENIED/);
  await assert.rejects(writeG15Setting(client,{...auth,tokenHash:hash('fake-cookie')},{...request,requestKey:'g15_wrong_session_004'}),/G15_SHOP_OWNER_REQUIRED/);
  const off=await writeG15Setting(client,auth,{enabled:false,expectedVersion:1,requestKey:'g15_toggle_off_0005'});
  assert.equal(off.version,2);assert.equal(off.enabled,false);
 }finally{await client.query('RESET ROLE');}
 await assert.rejects(client.query('UPDATE shop_g15_draft_preference_events SET new_enabled=true'),/G15_PREFERENCE_EVENT_IMMUTABLE/);
 await assert.rejects(client.query('DELETE FROM shop_g15_draft_preference_events'),/G15_PREFERENCE_EVENT_IMMUTABLE/);
 assert.equal((await client.query('SELECT count(*)::int n FROM shop_g15_draft_preference_events')).rows[0].n,2);
 console.log('OFF01_G15_PG18_RLS_OWNER_CASHIER_CAS_REPLAY_IMMUTABILITY_PASS');
 await client.query("CREATE ROLE g15_qa_control_login LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '"+controlPassword+"'");
 await client.query('GRANT ozzyl_auth_control_writer TO g15_qa_control_login WITH INHERIT TRUE');
 delete process.env.DATABASE_OWNER_URL;
 const {buildApp}=await import('../src/app.ts'),{pool}=await import('../src/db.ts');
 const app=await buildApp();
 const path='/api/shops/'+shop+'/g15-offline-draft-setting';
 const ownHeaders={cookie:'ozzyl_session='+ownCookie,'x-ozzyl-client':'1'},
 cashHeaders={cookie:'ozzyl_session='+cashCookie,'x-ozzyl-client':'1'};
 try{
  assert.equal((await app.inject({method:'GET',url:path})).statusCode,401);
  const own=await app.inject({method:'GET',url:path,headers:ownHeaders});
  assert.equal(own.statusCode,200,own.body);assert.equal(own.json().enabled,false);
  const cash=await app.inject({method:'GET',url:path,headers:cashHeaders});
  assert.equal(cash.statusCode,200,cash.body);
  assert.equal((await app.inject({method:'POST',url:path,headers:cashHeaders,
    payload:{requestKey:'g15_http_cashier_0001',enabled:true,expectedVersion:2}})).statusCode,403);
  const reconnect='/api/shops/'+shop+'/held-carts/reconnect-products?ids=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const disabled=await app.inject({method:'GET',url:reconnect,headers:ownHeaders});
  assert.equal(disabled.statusCode,403,disabled.body);
  const input={requestKey:'g15_http_owner_00002',enabled:true,expectedVersion:2};
  const post=await app.inject({method:'POST',url:path,headers:ownHeaders,payload:input});
  assert.equal(post.statusCode,200,post.body);
  assert.equal(post.json().enabled,true);
  const enabledCatalog=await app.inject({method:'GET',url:reconnect,headers:ownHeaders});
  assert.equal(enabledCatalog.statusCode,200,enabledCatalog.body);
  assert.equal(enabledCatalog.json().postingAllowed,false);
  assert.equal(enabledCatalog.json().requiresFreshCheckoutQuote,true);
  assert.deepEqual(enabledCatalog.json().products,[]);
  const holdUrl='/api/shops/'+shop+'/held-carts';
  const hold={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',editor:{
    rows:[{id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      productId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      description:'Synthetic nonfinancial offline Hold',quantity:'1',price:'10.00'}],
    customer:{name:'',phone:'',address:''},discountMode:'NONE',discountValue:'',method:'CASH'}};
  const held=await app.inject({method:'POST',url:holdUrl,headers:ownHeaders,payload:hold});
  assert.equal(held.statusCode,201,held.body);
  assert.equal(held.json().draft.financialState,'DRAFT_ONLY');
  assert.equal(held.json().draft.postingAllowed,false);
  const heldRetry=await app.inject({method:'POST',url:holdUrl,headers:ownHeaders,payload:hold});
  assert.equal(heldRetry.statusCode,200,heldRetry.body);
  assert.equal(heldRetry.json().draft.id,held.json().draft.id);
  assert.equal((await client.query('SELECT count(*)::int n FROM commerce_held_carts')).rows[0].n,1);
  const retry=await app.inject({method:'POST',url:path,headers:ownHeaders,payload:input});
  assert.equal(retry.statusCode,200,retry.body);
  assert.equal(retry.json().version,post.json().version);
  const stale=await app.inject({method:'POST',url:path,headers:ownHeaders,
    payload:{...input,requestKey:'g15_http_stale_0003',enabled:false}});
  assert.equal(stale.statusCode,409,stale.body);
  const malformed=await app.inject({method:'POST',url:path,headers:ownHeaders,
    payload:{...input,requestKey:'g15_http_invalid_0004',invoiceAmountMinor:1}});
  assert.equal(malformed.statusCode,422,malformed.body);
  await client.query('DELETE FROM sessions WHERE token_hash=$1',[hash(ownCookie)]);
  assert.equal((await app.inject({method:'GET',url:path,headers:ownHeaders})).statusCode,401);
  console.log('OFF01_G15_FASTIFY_AUTH_OWNER_SETTINGS_HTTP_PASS');
 }finally{await app.close();await pool.end();}
 assert.equal((await client.query('SELECT count(*)::int n FROM invoice_payments')).rows[0].n,0);
 assert.equal((await client.query('SELECT count(*)::int n FROM invoices')).rows[0].n,0);
}finally{await client?.end().catch(()=>{});if(started)d(['rm','-f',tag]);}
