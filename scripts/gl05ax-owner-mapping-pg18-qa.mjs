/** GL05AV: current canonical manifest plus authenticated Owner Fastify AP readback.
 * Never touches live PostgreSQL: disposable docker PG18 with random loopback port.
 */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {setTimeout as pause} from 'node:timers/promises';
import pg from 'pg';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';

if(process.env.NODE_ENV==='production'||process.env.CI||
 process.env.GITHUB_ACTIONS||process.env.CODESPACES)
 throw Error('GL05AX_ISOLATED_LOCAL_QA_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT',
 'PGDATABASE','DEALER_DATABASE_URL','DEALER_PUBLIC_INTAKE_DATABASE_URL']){
 if(process.env[k])throw Error('GL05AX_EXTERNAL_DATABASE_TARGET_FORBIDDEN_'+k);
}
const container='gl05av-owner-'+randomBytes(5).toString('hex');
const dbName='gl05avqa',rootPassword=randomBytes(24).toString('hex');
const appPassword=randomBytes(24).toString('hex');
const run=(args,timeout=30000)=>execFileSync('docker',args,{
 encoding:'utf8',stdio:['ignore','pipe','pipe'],
 timeout,maxBuffer:2e6}).trim();
let started=false,admin,server,database;
try{
 run(['run','--rm','-d','--pull=never','--name',container,
  '--publish','127.0.0.1::5432',
  '-e','POSTGRES_DB='+dbName,'-e','POSTGRES_PASSWORD='+rootPassword,
  'postgres:18']);started=true;
 const hostPort=/^127\.0\.0\.1:(\d+)$/.exec(run(['port',container,'5432/tcp']))?.[1];
 assert.ok(hostPort,'ISOLATED_PG_PORT_MISSING');
 const root='postgres://postgres:'+rootPassword+'@127.0.0.1:'+hostPort+'/'+dbName;
 for(let i=0;i<80;i++){
  const c=new pg.Client({connectionString:root,connectionTimeoutMillis:900});
  try{await c.connect();admin=c;break;}
  catch{await c.end().catch(()=>{});await pause(200);}
 }
 assert.ok(admin,'ISOLATED_PG18_NOT_READY');
 assert.match((await admin.query('SHOW server_version_num')).rows[0].server_version_num,/^18/);
 assert.equal((await admin.query("SELECT to_regclass('public.schema_migrations') AS prior")).rows[0].prior,null);
 await admin.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{
  NODE_ENV:'test',DATABASE_OWNER_URL:root,
  DATABASE_URL:'postgres://ozzyl_app:'+appPassword+'@127.0.0.1:'+hostPort+'/'+dbName,
  DATABASE_APP_PASSWORD:appPassword
 });
 const [{migrate},{MIGRATION_FILES},{config}]=await Promise.all([
  import('../src/migrate.ts'),import('../src/migration-manifest.ts'),import('../src/config.ts')
 ]);
 assert.equal(MIGRATION_FILES.at(-1),'286_gl_supplier_ap_liability_mapping_config_only.sql');
 await migrate();
 const first=await admin.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename');
 assert.equal(first.rows.length,MIGRATION_FILES.length);
 await migrate();
 const again=await admin.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename');
 assert.deepEqual(again.rows,first.rows);
 assert.equal(await admin.query("SELECT count(*)::integer n FROM schema_migrations").then(x=>x.rows[0].n),272);
 console.log('GL05AX_FULL_CANONICAL_MIGRATIONS_272_APPLY_REPLAY_PASS');

 const shopA=randomUUID(),shopB=randomUUID(),ownerA=randomUUID(),
  ownerB=randomUUID(),cashierA=randomUUID();
 const tag=randomBytes(5).toString('hex');
 const tokens={};
 for(const [id,key] of [[ownerA,'ownerA'],[ownerB,'ownerB'],[cashierA,'cashierA']]){
  const token=randomBytes(32).toString('hex');tokens[key]=token;
  await admin.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'qa-only',now())",
   [id,'gl05av-'+key+'-'+tag+'@example.invalid',key]);
  await admin.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
   [createHash('sha256').update(token).digest('hex'),id]);
 }
 for(const [id,ownerId,label] of [[shopA,ownerA,'a'],[shopB,ownerB,'b']]){
  await admin.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'GL05AU QA shop',$3,now()+interval '100 days')",
   [id,'gl05av-'+label+'-'+tag,ownerId]);
  await admin.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER')",
   [id,ownerId]);
 }
 await admin.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'CASHIER')",[shopA,cashierA]);
 database=await import('../src/db.ts');
 const {registerGlChartRoutes}=await import('../src/retail/gl-chart-routes.ts');
 const {cookieName}=await import('../src/auth.ts');
 server=Fastify({logger:false});
 await server.register(cookie);
 await server.register(rateLimit,{global:false});
 registerGlChartRoutes(server);
 await server.ready();
 let ipSuffix=10;

 const liabilityId=randomUUID(),assetId=randomUUID();
 await admin.query("INSERT INTO gl_chart_accounts(shop_id,id,code,name,kind,active,created_by) VALUES($1,$2,'AP-SUP','Supplier AP Liability','LIABILITY',true,$4),($1,$3,'ASSET-QA','GL05AX asset','ASSET',true,$4)",
  [shopA,liabilityId,assetId,ownerA]);
 const map=(shop,key,method='GET',data,route='all-account-mapping')=>server.inject({
   method,url:'/api/shops/'+shop+'/accounting/'+route,
   remoteAddress:'127.0.1.'+(ipSuffix++),
   headers:{...(tokens[key]?{cookie:cookieName+'='+tokens[key]}:{}),
    ...(method==='PUT'?{'x-ozzyl-client':'1'}:{})},payload:data
 });
 const initial=await map(shopA,'ownerA');
 assert.equal(initial.statusCode,200,initial.body);
 assert.equal(initial.json().mapping,null);
 assert.equal((await map(shopA,'anonymous')).statusCode,401);
 assert.equal((await map(shopA,'cashierA')).statusCode,403);
 assert.equal((await map(shopB,'ownerA')).statusCode,403);
 const slot={SUPPLIER_AP_PAYABLE:{accountId:liabilityId,accountRevision:'1'}};
 const wrongType=await map(shopA,'ownerA','PUT',{requestId:randomUUID(),expectedRevision:0,
  slots:{SUPPLIER_AP_PAYABLE:{accountId:assetId,accountRevision:'1'}}});
 assert.notEqual(wrongType.statusCode,200,'ASSET cannot be Supplier AP Liability');
 assert.equal((await admin.query("SELECT count(*)::int n FROM gl_payment_mapping_revisions WHERE shop_id=$1",[shopA])).rows[0].n,0);
 const req1=randomUUID(),one={requestId:req1,expectedRevision:0,slots:slot};
 const created=await map(shopA,'ownerA','PUT',one);
 assert.equal(created.statusCode,200,created.body);
 assert.equal(created.json().mapping.revision,'1');
 assert.deepEqual(created.json().mapping.slots,slot);
 assert.equal(created.json().canPostJournal,false);
 const idem=await map(shopA,'ownerA','PUT',one);
 assert.equal(idem.statusCode,200,idem.body);
 assert.equal(idem.json().mapping.revision,'1');
 const stale=await map(shopA,'ownerA','PUT',{requestId:randomUUID(),expectedRevision:0,slots:{}});
 assert.notEqual(stale.statusCode,200);
 assert.equal((await map(shopA,'ownerA','GET',undefined,'account-mapping')).json().mapping.slots.SUPPLIER_AP_PAYABLE,undefined);
 assert.equal((await map(shopA,'ownerA','GET',undefined,'payment-mapping')).json().mapping.slots.SUPPLIER_AP_PAYABLE,undefined);
 const four=await map(shopA,'ownerA','PUT',{requestId:randomUUID(),expectedRevision:1,slots:{}},'payment-mapping');
 assert.equal(four.statusCode,200,four.body);
 assert.equal(four.json().mapping.revision,'2');
 assert.equal((await map(shopA,'ownerA')).json().mapping.slots.SUPPLIER_AP_PAYABLE.accountId,liabilityId);
 const six=await map(shopA,'ownerA','PUT',{requestId:randomUUID(),expectedRevision:2,slots:{}},'account-mapping');
 assert.equal(six.statusCode,200,six.body);
 assert.equal(six.json().mapping.revision,'3');
 assert.equal((await map(shopA,'ownerA')).json().mapping.slots.SUPPLIER_AP_PAYABLE.accountId,liabilityId);

 // Simulate a rolled-back eight-slot HTTP client: it omits AP entirely.
 // DB must preserve the recorded liability rather than silently dropping it.
 const eight=await map(shopA,'ownerA','PUT',
  {requestId:randomUUID(),expectedRevision:3,slots:{}});
 assert.equal(eight.statusCode,200,eight.body);
 assert.equal(eight.json().mapping.revision,'4');
 assert.equal((await map(shopA,'ownerA')).json().mapping.slots.SUPPLIER_AP_PAYABLE.accountId,liabilityId);
 // New nine-slot client removes AP only with an explicit null sentinel.
 const clearReq={requestId:randomUUID(),expectedRevision:4,
  slots:{SUPPLIER_AP_PAYABLE:null}};
 const cleared=await map(shopA,'ownerA','PUT',clearReq);
 assert.equal(cleared.statusCode,200,cleared.body);
 assert.equal(cleared.json().mapping.revision,'5');
 assert.equal(cleared.json().mapping.slots.SUPPLIER_AP_PAYABLE,undefined);
 assert.equal((await map(shopA,'ownerA','PUT',clearReq)).statusCode,200,
  'clear request replay remains idempotent');
 const restored=await map(shopA,'ownerA','PUT',
  {requestId:randomUUID(),expectedRevision:5,slots:slot});
 assert.equal(restored.statusCode,200,restored.body);
 assert.equal(restored.json().mapping.revision,'6');
 const alias=await map(shopA,'ownerA','PUT',{requestId:randomUUID(),expectedRevision:6,
  slots:{...slot,SALES_TAX_PAYABLE:{accountId:liabilityId,accountRevision:'1'}}});
 assert.notEqual(alias.statusCode,200,'same account cannot occupy two slots');
 await admin.query("UPDATE gl_chart_accounts SET revision=2 WHERE shop_id=$1 AND id=$2",[shopA,liabilityId]);
 const old=await map(shopA,'ownerA');
 assert.equal(old.statusCode,200);
 assert.ok(old.json().staleSlots.includes('SUPPLIER_AP_PAYABLE'));
 assert.equal((await admin.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1",[shopA])).rows[0].n,0);
 assert.equal((await admin.query("SELECT has_table_privilege('ozzyl_app','gl_journal_entries','INSERT') AS allowed")).rows[0].allowed,false);
 await admin.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[shopA,ownerA]);
 assert.equal((await map(shopA,'ownerA')).statusCode,403);
 console.log('GL05AX_PG18_OWNER_NINE_SLOT_CAS_LEGACY_PRESERVATION_NO_POSTING_PASS');
}finally{
 await server?.close().catch(()=>{});
 await database?.pool.end().catch(()=>{});
 await admin?.end().catch(()=>{});
 if(started)run(['rm','-f',container]);
}
