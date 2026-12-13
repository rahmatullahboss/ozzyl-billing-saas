import assert from'node:assert/strict';
import{createHash,randomBytes}from'node:crypto';
import{execFileSync}from'node:child_process';
import{setTimeout as sleep}from'node:timers/promises';
import pg from'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_TEST_ONLY');
for(const k of['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_DATABASE_FORBIDDEN_'+k);
const tag='rest01a-'+randomBytes(4).toString('hex'),db='rest01aqa';
const password=randomBytes(24).toString('hex'),appPassword=randomBytes(24).toString('hex'),controlPassword=randomBytes(24).toString('hex');
const d=args=>execFileSync('docker',args,{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']}).trim();
const owner='11111111-1111-4111-8111-111111111111';
const cashier='22222222-2222-4222-8222-222222222222';
const outsider='33333333-3333-4333-8333-333333333333';
const shop='44444444-4444-4444-8444-444444444444';
const otherShop='55555555-5555-4555-8555-555555555555';
const ownCookie='rest01a_owner_cookie_v1';
const cashCookie='rest01a_cash_cookie_v1';
const otherCookie='rest01a_other_cookie_v1';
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
  DATABASE_APP_POOL_MAX:'2',
   AUTH_CONTROL_DATABASE_URL:'postgres://rest03_control:'+controlPassword+'@127.0.0.1:'+port+'/'+db,
   OZZYL_RESTAURANT_ENABLED:'true'
 });
 const {migrate}=await import('../src/migrate.ts'),{MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 const m301='301_restaurant_feature_setting.sql',m302='302_restaurant_floor_table.sql';
 assert.ok(MIGRATION_FILES.includes(m301));
 assert.ok(MIGRATION_FILES.includes(m302));
 await migrate();
 await client.query("CREATE ROLE rest03_control LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '"+controlPassword+"'");
  await client.query('GRANT ozzyl_auth_control_writer TO rest03_control');
  const acl=(await client.query(`SELECT
    has_table_privilege('ozzyl_app','public.shop_restaurant_preferences','SELECT') AS app_select,
    has_table_privilege('rest03_control','public.shop_restaurant_preferences','SELECT') AS control_select,
    has_function_privilege('rest03_control','public.read_shop_restaurant_setting(uuid,text,uuid)','EXECUTE') AS controlled_reader`)).rows[0];
  assert.deepEqual(acl,{app_select:false,control_select:false,controlled_reader:true});
  const functionRights=(await client.query(`SELECT
    has_function_privilege('ozzyl_app','public.restaurant_scaffold_write_allowed_locked(uuid,text,uuid,boolean)','EXECUTE') AS app_exec,
    has_function_privilege('rest03_control','public.restaurant_scaffold_write_allowed_locked(uuid,text,uuid,boolean)','EXECUTE') AS control_exec`)).rows[0];
  assert.deepEqual(functionRights,{app_exec:true,control_exec:false});
  const receipts=(await client.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 assert.equal(receipts.length,MIGRATION_FILES.length);
 assert.ok(receipts.some(r=>r.filename===m301));
 assert.ok(receipts.some(r=>r.filename===m302));
 await migrate();
 assert.deepEqual((await client.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,receipts);
 console.log('REST01A_301_302_MIGRATE_REPLAY_PASS');

 // RLS / privilege checks
 const rls=(await client.query(`SELECT relname,relrowsecurity,relforcerowsecurity
  FROM pg_class WHERE relname IN('restaurant_floors','restaurant_tables') ORDER BY relname`)).rows;
 assert.deepEqual(rls,[
  {relname:'restaurant_floors',relrowsecurity:true,relforcerowsecurity:true},
  {relname:'restaurant_tables',relrowsecurity:true,relforcerowsecurity:true}
 ]);
 const priv=(await client.query(`SELECT table_name,
  has_table_privilege('ozzyl_app',table_name,'SELECT') sel,
  has_table_privilege('ozzyl_app',table_name,'INSERT') ins,
  has_table_privilege('ozzyl_app',table_name,'UPDATE') upd_any,
  has_table_privilege('ozzyl_app',table_name,'DELETE') del,
  has_table_privilege('ozzyl_app',table_name,'TRUNCATE') trunc
  FROM information_schema.tables WHERE table_schema='public' AND table_name IN('restaurant_floors','restaurant_tables')
  ORDER BY table_name`)).rows;
 // Column-scoped UPDATE grants (no blanket table UPDATE) — least privilege.
 assert.deepEqual(priv,[
  {table_name:'restaurant_floors',sel:true,ins:true,upd_any:false,del:false,trunc:false},
  {table_name:'restaurant_tables',sel:true,ins:true,upd_any:false,del:false,trunc:false}
 ]);
 const cols=(await client.query(`SELECT table_name,column_name
  FROM information_schema.column_privileges
  WHERE grantee='ozzyl_app' AND privilege_type='UPDATE'
    AND table_name IN('restaurant_floors','restaurant_tables')
  ORDER BY table_name,column_name`)).rows.map(r=>r.table_name+'.'+r.column_name);
 assert.deepEqual(cols,[
  'restaurant_floors.active','restaurant_floors.name','restaurant_floors.sort_order','restaurant_floors.updated_at','restaurant_floors.updated_by',
  'restaurant_tables.active','restaurant_tables.floor_id','restaurant_tables.name','restaurant_tables.seats','restaurant_tables.status','restaurant_tables.updated_at','restaurant_tables.updated_by','restaurant_tables.version'
 ]);
 console.log('REST01A_RLS_PRIVILEGE_PASS');

 // Seed actors / shops / sessions
 for(const[id,email,name]of[[owner,'rest-owner@example.invalid','Owner'],
 [cashier,'rest-cashier@example.invalid','Cashier'],[outsider,'rest-other@example.invalid','Other Owner']])
  await client.query('INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,$4,now())',[id,email,name,'qa']);
 for(const[cookie,id]of[[ownCookie,owner],[cashCookie,cashier],[otherCookie,outsider]])
  await client.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[hash(cookie),id]);
 await client.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,'rest-shop-owner','REST QA',$3,now()+interval '30 days'),($2,'rest-other','Other REST QA',$4,now()+interval '30 days')",
 [shop,otherShop,owner,outsider]);
 await client.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true),($4,$5,'OWNER',true)",[shop,owner,cashier,otherShop,outsider]);

 await client.query('INSERT INTO shop_restaurant_preferences(shop_id,enabled,version,updated_by) VALUES ($1,true,1,$2),($3,true,1,$4)',[shop,owner,otherShop,outsider]);
  // RLS isolation at DB layer (app role + shop scope, transaction-local setting)
 await client.query('SET ROLE ozzyl_app');
 try{
  await client.query('BEGIN');
  await client.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  await client.query("INSERT INTO restaurant_floors(shop_id,name,sort_order,created_by,updated_by) VALUES($1,'Seed Floor',1,$2,$2)",[shop,owner]);
  await client.query('COMMIT');
  await client.query('BEGIN');
  await client.query("SELECT set_config('app.shop_id',$1,true)",[otherShop]);
  const cross=await client.query('SELECT count(*)::int n FROM restaurant_floors');
  assert.equal(cross.rows[0].n,0);
  await client.query('COMMIT');
  await client.query('BEGIN');
  await client.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  const own=await client.query('SELECT count(*)::int n FROM restaurant_floors');
  assert.equal(own.rows[0].n,1);
  await client.query('COMMIT');
 }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{await client.query('RESET ROLE');}
 console.log('REST01A_DB_RLS_TENANT_ISOLATION_PASS');

 delete process.env.DATABASE_OWNER_URL;
 const {buildApp}=await import('../src/app.ts'),{pool}=await import('../src/db.ts');
 const app=await buildApp();
 const base='/api/shops/'+shop+'/restaurant/floors';
 const otherBase='/api/shops/'+otherShop+'/restaurant/floors';
 const ownHeaders={cookie:'ozzyl_session='+ownCookie,'x-ozzyl-client':'1'};
 const cashHeaders={cookie:'ozzyl_session='+cashCookie,'x-ozzyl-client':'1'};
 const otherHeaders={cookie:'ozzyl_session='+otherCookie,'x-ozzyl-client':'1'};
 try{
  // REST03: businessFocus is presentation-only. Independent server and
  // Owner setting must be available for Floor/Table GET as well as writes.
  process.env.OZZYL_RESTAURANT_ENABLED='false';
  const globalOff=await app.inject({method:'GET',url:base,headers:ownHeaders});
  assert.equal(globalOff.statusCode,503,globalOff.body);
  assert.equal(globalOff.json().code,'RESTAURANT_MODULE_DISABLED');
  const globalOffWrite=await app.inject({method:'POST',url:base,headers:ownHeaders,payload:{name:'Forbidden flag'}});
  assert.equal(globalOffWrite.statusCode,503,globalOffWrite.body);
  process.env.OZZYL_RESTAURANT_ENABLED='true';
  const disable=await app.inject({method:'POST',url:'/api/shops/'+shop+'/restaurant-setting',
   headers:ownHeaders,payload:{enabled:false,expectedVersion:1,requestKey:'rest03-floor-disable-v1'}});
  assert.equal(disable.statusCode,200,disable.body);
  const disabledRead=await app.inject({method:'GET',url:base,headers:cashHeaders});
  assert.equal(disabledRead.statusCode,409,disabledRead.body);
  const disabledWrite=await app.inject({method:'POST',url:base,headers:ownHeaders,payload:{name:'Forbidden shop'}});
  assert.equal(disabledWrite.statusCode,409,disabledWrite.body);
  assert.equal(disabledWrite.json().code,'RESTAURANT_SHOP_NOT_ENABLED');
  const enabled=await app.inject({method:'POST',url:'/api/shops/'+shop+'/restaurant-setting',
   headers:ownHeaders,payload:{enabled:true,expectedVersion:2,requestKey:'rest03-floor-enable-v2'}});
  assert.equal(enabled.statusCode,200,enabled.body);
  assert.equal(enabled.json().version,3);
  assert.equal((await client.query('SELECT count(*)::int n FROM restaurant_floors WHERE shop_id=$1',[shop])).rows[0].n,1);
  // auth: no session 401
  assert.equal((await app.inject({method:'GET',url:base})).statusCode,401);
  assert.equal((await app.inject({method:'POST',url:base,headers:{'x-ozzyl-client':'1'},payload:{name:'NoAuth'}})).statusCode,401);

  // outsider 403 (not a member of shop)
  const outsiderGet=await app.inject({method:'GET',url:base,headers:otherHeaders});
  assert.equal(outsiderGet.statusCode,403,outsiderGet.body);
  const outsiderPost=await app.inject({method:'POST',url:base,headers:otherHeaders,payload:{name:'X'}});
  assert.equal(outsiderPost.statusCode,403,outsiderPost.body);

  // cashier GET 200 / POST 403
  const cashGet=await app.inject({method:'GET',url:base,headers:cashHeaders});
  assert.equal(cashGet.statusCode,200,cashGet.body);
  assert.deepEqual(cashGet.json().tables,[]);
  assert.equal(cashGet.json().floors.length,1);
  const cashPost=await app.inject({method:'POST',url:base,headers:cashHeaders,payload:{name:'Cashier Floor'}});
  assert.equal(cashPost.statusCode,403,cashPost.body);

  // owner CRUD happy path
  const createFloor=await app.inject({method:'POST',url:base,headers:ownHeaders,payload:{name:'Main Hall',sortOrder:2}});
  assert.equal(createFloor.statusCode,200,createFloor.body);
  const floor=createFloor.json();
  assert.equal(floor.name,'Main Hall');assert.equal(floor.active,true);assert.equal(floor.sortOrder,2);

  const patchFloor=await app.inject({method:'PATCH',url:base+'/'+floor.id,headers:ownHeaders,payload:{name:'Main Hall A',sortOrder:5}});
  assert.equal(patchFloor.statusCode,200,patchFloor.body);
  assert.equal(patchFloor.json().name,'Main Hall A');assert.equal(patchFloor.json().sortOrder,5);

  const createTable=await app.inject({method:'POST',url:base+'/'+floor.id+'/tables',headers:ownHeaders,payload:{name:'T1',seats:4}});
  assert.equal(createTable.statusCode,200,createTable.body);
  const table=createTable.json();
  assert.equal(table.name,'T1');assert.equal(table.seats,4);assert.equal(table.status,'FREE');assert.equal(table.version,1);assert.equal(table.active,true);

  const patchTable=await app.inject({method:'PATCH',url:'/api/shops/'+shop+'/restaurant/tables/'+table.id,headers:ownHeaders,payload:{name:'T1-A',seats:6,status:'OCCUPIED'}});
  assert.equal(patchTable.statusCode,200,patchTable.body);
  assert.equal(patchTable.json().name,'T1-A');assert.equal(patchTable.json().seats,6);
  assert.equal(patchTable.json().status,'OCCUPIED');assert.equal(patchTable.json().version,2);

  // table version increments again
  const patchTable2=await app.inject({method:'PATCH',url:'/api/shops/'+shop+'/restaurant/tables/'+table.id,headers:ownHeaders,payload:{status:'BILL_REQUESTED'}});
  assert.equal(patchTable2.statusCode,200,patchTable2.body);
  assert.equal(patchTable2.json().version,3);
  assert.equal(patchTable2.json().status,'BILL_REQUESTED');
  const restOff=await app.inject({method:'POST',url:'/api/shops/'+shop+'/restaurant-setting',
    headers:ownHeaders,payload:{enabled:false,expectedVersion:3,requestKey:'rest03-floor-disable-active-v3'}});
  assert.equal(restOff.statusCode,200,restOff.body);
  const blockTable=await app.inject({method:'PATCH',url:'/api/shops/'+shop+'/restaurant/tables/'+table.id,
    headers:ownHeaders,payload:{status:'FREE'}});
  assert.equal(blockTable.statusCode,409,blockTable.body);
  const blockFloor=await app.inject({method:'PATCH',url:base+'/'+floor.id,
    headers:ownHeaders,payload:{name:'Forbidden'}});
  assert.equal(blockFloor.statusCode,409,blockFloor.body);
  const blockedFloorCreate=await app.inject({method:'POST',url:base,
    headers:ownHeaders,payload:{name:'Forbidden New Floor'}});
  assert.equal(blockedFloorCreate.statusCode,409,blockedFloorCreate.body);
  const blockedGet=await app.inject({method:'GET',url:base,headers:cashHeaders});
  assert.equal(blockedGet.statusCode,409,blockedGet.body);
  assert.equal(Number((await client.query('SELECT version,status FROM restaurant_tables WHERE id=$1',[table.id])).rows[0].version),3);
  const restOn=await app.inject({method:'POST',url:'/api/shops/'+shop+'/restaurant-setting',
    headers:ownHeaders,payload:{enabled:true,expectedVersion:4,requestKey:'rest03-floor-enable-active-v4'}});
  assert.equal(restOn.statusCode,200,restOn.body);

  // duplicate name conflict (floor)
  const dupFloor=await app.inject({method:'POST',url:base,headers:ownHeaders,payload:{name:'Main Hall A'}});
  assert.equal(dupFloor.statusCode,409,dupFloor.body);
  assert.equal(dupFloor.json().code,'RESTAURANT_NAME_EXISTS');

  // duplicate name conflict (table within same floor)
  const dupTable=await app.inject({method:'POST',url:base+'/'+floor.id+'/tables',headers:ownHeaders,payload:{name:'T1-A',seats:2}});
  assert.equal(dupTable.statusCode,409,dupTable.body);

  // tenant isolation: other shop owner cannot see/mutate this shop's data
  const otherList=await app.inject({method:'GET',url:base,headers:otherHeaders});
  assert.equal(otherList.statusCode,403,otherList.body);
  const otherPatch=await app.inject({method:'PATCH',url:base+'/'+floor.id,headers:otherHeaders,payload:{name:'Hack'}});
  // otherHeaders belongs to outsider (not member of shop) - should be 403
  assert.equal(otherPatch.statusCode,403,otherPatch.body);

  // other shop owner operates only their own shop (no leakage)
  const otherOwnList=await app.inject({method:'GET',url:otherBase,headers:otherHeaders});
  assert.equal(otherOwnList.statusCode,200,otherOwnList.body);
  assert.equal(otherOwnList.json().floors.length,0);
  assert.equal(otherOwnList.json().tables.length,0);

  // cross-shop mutation by real owner of other shop against target shop blocked
  const crossCreate=await app.inject({method:'POST',url:base,headers:otherHeaders,payload:{name:'Cross'}});
  assert.equal(crossCreate.statusCode,403,crossCreate.body);

  // deactivate (soft) via patch keeps row but marks inactive; list still returns it
  const deactivate=await app.inject({method:'PATCH',url:base+'/'+floor.id,headers:ownHeaders,payload:{active:false}});
  assert.equal(deactivate.statusCode,200,deactivate.body);
  assert.equal(deactivate.json().active,false);
  const after=await app.inject({method:'GET',url:base,headers:ownHeaders});
  assert.equal(after.statusCode,200);
  const listed=after.json().floors.find(f=>f.id===floor.id);
  assert.ok(listed); assert.equal(listed.active,false);

  console.log('REST01A_HTTP_AUTH_CRUD_CONFLICT_TENANT_VERSION_PASS');
 }finally{await app.close();await pool.end();}

 // no financial side effects
 assert.equal((await client.query("SELECT count(*)::int n FROM information_schema.tables WHERE table_schema='public' AND table_name='invoice_payments'")).rows[0].n >= 0, true);
 const inv=await client.query("SELECT to_regclass('public.invoices') t, to_regclass('public.invoice_payments') p, to_regclass('public.stock_movements') s");
 const invName=inv.rows[0].t, payName=inv.rows[0].p, stockName=inv.rows[0].s;
 if(invName) assert.equal((await client.query('SELECT count(*)::int n FROM invoices')).rows[0].n,0);
 if(payName) assert.equal((await client.query('SELECT count(*)::int n FROM invoice_payments')).rows[0].n,0);
 if(stockName) assert.equal((await client.query('SELECT count(*)::int n FROM stock_movements')).rows[0].n,0);
 console.log('REST01A_NO_FINANCIAL_SIDE_EFFECTS_PASS');
 console.log('REST01A_FLOOR_TABLE_PG18_QA_PASS');
}finally{await client?.end().catch(()=>{});if(started)d(['rm','-f',tag]);}
