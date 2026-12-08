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
 throw Error('GL05AV_ISOLATED_LOCAL_QA_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT',
 'PGDATABASE','DEALER_DATABASE_URL','DEALER_PUBLIC_INTAKE_DATABASE_URL']){
 if(process.env[k])throw Error('GL05AV_EXTERNAL_DATABASE_TARGET_FORBIDDEN_'+k);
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
 assert.equal(MIGRATION_FILES.at(-1),'284_dealer_public_inquiry_restricted_ingress.sql');
 await migrate();
 const first=await admin.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename');
 assert.equal(first.rows.length,MIGRATION_FILES.length);
 await migrate();
 const again=await admin.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename');
 assert.deepEqual(again.rows,first.rows);
 assert.equal(await admin.query("SELECT count(*)::integer n FROM schema_migrations").then(x=>x.rows[0].n),270);
 console.log('GL05AV_FULL_CANONICAL_MIGRATIONS_270_APPLY_REPLAY_PASS');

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
  await admin.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'GL05AV QA shop',$3,now()+interval '100 days')",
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
 const get=(shop,key)=>server.inject({
  method:'GET',url:'/api/shops/'+shop+'/accounting/inventory-asset-parity',
  remoteAddress:'127.0.0.'+(ipSuffix++),
  headers:tokens[key]?{cookie:cookieName+'='+tokens[key]}:{}
 });
 const anonymous=await get(shopA,'anonymous');
 assert.equal(anonymous.statusCode,401,'anonymous must be denied');
 assert.equal((await get(shopA,'cashierA')).statusCode,403,'cashier must be denied');
 assert.equal((await get(shopB,'ownerA')).statusCode,403,'cross-shop must be denied');
 const ownerResult=await get(shopA,'ownerA');
 assert.equal(ownerResult.statusCode,200,ownerResult.body.slice(0,600));
 const data=ownerResult.json();
 assert.equal(data.mode,'INVENTORY_ASSET_NUMERIC_PARITY_READONLY');
 assert.equal(data.canPostJournal,false);
 assert.equal(data.supplierSettlementSourceReview?.mode,'SUPPLIER_AP_SETTLEMENT_SOURCE_READONLY');
 assert.equal(data.supplierSettlementSourceReview?.status,'NO_RECORDED_SUPPLIER_AP');
 assert.equal(data.supplierSettlementSourceReview?.recordedDueMinor,'0');
 assert.equal(data.supplierSettlementSourceReview?.supplierApJournalCovered,false);
 assert.equal(data.supplierSettlementSourceReview?.cashOrBankDisbursementVerified,false);
 assert.match(ownerResult.headers['cache-control']??'',/no-store/);
 const ownB=await get(shopB,'ownerB');
 assert.equal(ownB.statusCode,200,ownB.body.slice(0,600));
 assert.equal(ownB.json().supplierSettlementSourceReview?.payableCount,'0');
 await admin.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',
  [shopA,ownerA]);
 assert.equal((await get(shopA,'ownerA')).statusCode,403,'revoked Owner rejected');
 console.log('GL05AV_CANONICAL_OWNER_FASTIFY_401_403_200_TENANT_REVOKE_PASS');
 const role=await admin.query("SELECT rolbypassrls,rolsuper FROM pg_roles WHERE rolname='ozzyl_app'");
 assert.deepEqual(role.rows[0],{rolbypassrls:false,rolsuper:false});
 console.log('GL05AV_FULL_PG18_AUTHENTICATED_OWNER_HTTP_PASS',MIGRATION_FILES.length);
}finally{
 await server?.close().catch(()=>{});
 await database?.pool.end().catch(()=>{});
 await admin?.end().catch(()=>{});
 if(started)run(['rm','-f',container]);
}
