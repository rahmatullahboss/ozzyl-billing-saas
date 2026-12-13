/** Local-only canonical PostgreSQL 18 shop business-type / workspace acceptance. */
import './require-local-qa-host.mjs';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import pg from 'pg';
if(process.env.NODE_ENV!=='test')throw Error('ISOLATED_LOCAL_QA_ONLY');
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','DEALER_DATABASE_URL'])if(process.env[key])throw Error('EXTERNAL_DB_TARGET_FORBIDDEN_'+key);
const name='business-workspace-qa-'+randomUUID().slice(0,12);
const secret=()=>randomBytes(24).toString('hex');
const rootPass=secret(),appPass=secret(),controlPass=secret();
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000}).trim();
let started=false,db,app,passed=0;
const pass=s=>{passed++;console.log('PASS '+s)};
try{
 docker('run','-d','--pull=never','--name',name,'-e','POSTGRES_PASSWORD='+rootPass,'-e','POSTGRES_DB=business_focus_qa','-p','127.0.0.1::5432','postgres:18');started=true;
 const port=Number(docker('port',name,'5432/tcp').match(/^127\.0\.0\.1:(\d+)$/)?.[1]);assert.ok(port);
 const url=(user,pw)=>'postgres://'+user+':'+pw+'@127.0.0.1:'+port+'/business_focus_qa';
 for(let i=0;i<120;i++){
  const c=new pg.Client({connectionString:url('postgres',rootPass),connectionTimeoutMillis:1000});
  try{await c.connect();db=c;break}catch{await c.end().catch(()=>{});await new Promise(r=>setTimeout(r,400))}
 }
 assert.ok(db);assert.match((await db.query('SHOW server_version_num')).rows[0].server_version_num,/^18/);
 await db.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{DATABASE_OWNER_URL:url('postgres',rootPass),DATABASE_URL:url('ozzyl_app',appPass),DATABASE_APP_PASSWORD:appPass,AUTH_CONTROL_DATABASE_URL:url('business_focus_control_qa',controlPass),AUTH062_LOCAL_ONLY:'YES'});
 const {migrate}=await import('../src/migrate.ts');
 const {MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 assert.equal(MIGRATION_FILES.at(-1),'322_shop_restaurant_business_focus.sql');
 await migrate();const before=(await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 await migrate();assert.equal(before.length,MIGRATION_FILES.length);assert.deepEqual((await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,before);
 pass('canonical migration and replay '+before.length+'/'+before.length);
 await db.query("CREATE ROLE business_focus_control_qa LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '"+controlPass+"'");
 await db.query('GRANT ozzyl_auth_control_writer TO business_focus_control_qa');
 const {buildApp}=await import('../src/app.ts');app=await buildApp();await app.ready();
 const [owner,other,cashier]=[randomUUID(),randomUUID(),randomUUID()];
 const credentials=new Map();
 for(const id of [owner,other,cashier]){
  const token=randomUUID()+randomUUID();
  credentials.set(id,'ozzyl_session='+token);
  await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Business QA','test-only',now())",[id,id+'@example.invalid']);
  await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),id]);
 }
 const [shopA,shopB]=[randomUUID(),randomUUID()];
 for(const [id,user]of [[shopA,owner],[shopB,other]]){
  await db.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Business QA',$3,now()+interval '7 days')",[id,'business-'+id.slice(0,12),user]);
  await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[id,user]);
 }
 await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shopA,cashier]);
 const endpoint=(id,which='workspace')=>'/api/shops/'+id+'/onboarding/'+(which==='workspace'?'workspace':'business-focus');
 const get=(user,id,which='workspace')=>app.inject({method:'GET',url:endpoint(id,which),headers:{...(user?{cookie:credentials.get(user)}:{}),'x-ozzyl-client':'1'}});
 const put=(user,id,focus,expectedVersion)=>app.inject({method:'PUT',url:endpoint(id,'business-focus'),payload:{focus,expectedVersion},headers:{cookie:credentials.get(user),'x-ozzyl-client':'1'}});
 const initial=await get(owner,shopA);assert.equal(initial.statusCode,200,initial.body);assert.deepEqual(initial.json(),{focus:'GENERAL',version:0,presentationOnly:true});
 assert.deepEqual((await get(cashier,shopA)).json(),initial.json());
 assert.equal((await get(owner,shopB)).statusCode,403);assert.equal((await get(null,shopA)).statusCode,401);
 assert.equal((await get(cashier,shopA,'business-focus')).statusCode,403);
 assert.equal((await get(owner,'invalid-uuid')).statusCode,422);
 pass('owner and cashier same-shop presentation; anonymous/cross-shop/owner-settings restrictions');
 const old=await db.query('SELECT count(*)::int AS n FROM invoices');
 assert.equal((await put(cashier,shopA,'RESTAURANT',0)).statusCode,403);
 assert.equal((await put(owner,shopB,'RESTAURANT',0)).statusCode,403);
 assert.equal((await put(owner,shopA,'NONEXISTENT',0)).statusCode,422);
 const restaurant=await put(owner,shopA,'RESTAURANT',0);assert.equal(restaurant.statusCode,200,restaurant.body);
 assert.deepEqual(restaurant.json(),{focus:'RESTAURANT',version:1,changed:true,advisoryOnly:true});
 assert.deepEqual((await get(cashier,shopA)).json(),{focus:'RESTAURANT',version:1,presentationOnly:true});
 assert.equal((await put(owner,shopA,'FASHION',0)).statusCode,409);
 const fashion=await put(owner,shopA,'FASHION',1);assert.equal(fashion.statusCode,200,fashion.body);
 assert.equal((await get(cashier,shopA)).json().focus,'FASHION');
 assert.equal((await get(other,shopB)).json().focus,'GENERAL');
 pass('restaurant/fashion focus persisted with CAS, cashier sync and tenant isolation');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM invoices')).rows[0].n,old.rows[0].n);
 const rows=await db.query("SELECT action,detail FROM audit_events WHERE shop_id=$1 AND action='SHOP_BUSINESS_FOCUS_CHANGED' ORDER BY created_at,id",[shopA]);
 assert.equal(rows.rowCount,2);assert.deepEqual(rows.rows.map(r=>r.detail.focus),['RESTAURANT','FASHION']);
 assert.equal((await db.query("SELECT count(*)::int AS n FROM shop_restaurant_preferences WHERE shop_id=$1",[shopA])).rows[0].n,0);
 pass('no billing or restaurant feature activation; only audited profile changes');
 await db.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[shopA,cashier]);
 assert.equal((await get(cashier,shopA)).statusCode,403);
 assert.equal((await put(cashier,shopA,'GENERAL',2)).statusCode,403);
 pass('revoked membership cannot fetch profile or change settings');
 console.log('BUSINESS_WORKSPACE_PG18_QA '+passed+'/'+passed+' PASS');
}finally{await app?.close().catch(()=>{});await db?.end().catch(()=>{});if(started)docker('rm','-f','-v',name)}
