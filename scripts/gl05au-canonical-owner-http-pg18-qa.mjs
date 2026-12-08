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
 throw Error('GL05AU_ISOLATED_LOCAL_QA_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT',
 'PGDATABASE','DEALER_DATABASE_URL','DEALER_PUBLIC_INTAKE_DATABASE_URL']){
 if(process.env[k])throw Error('GL05AU_EXTERNAL_DATABASE_TARGET_FORBIDDEN_'+k);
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
 assert.equal(MIGRATION_FILES.at(-1),'285_g15_shop_offline_draft_optin.sql');
 await migrate();
 const first=await admin.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename');
 assert.equal(first.rows.length,MIGRATION_FILES.length);
 await migrate();
 const again=await admin.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename');
 assert.deepEqual(again.rows,first.rows);
 assert.equal(await admin.query("SELECT count(*)::integer n FROM schema_migrations").then(x=>x.rows[0].n),271);
 console.log('GL05AU_FULL_CANONICAL_MIGRATIONS_271_APPLY_REPLAY_PASS');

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

 assert.equal(data.purchaseReceiptApSourceScope?.mode,'PURCHASE_RECEIPT_AP_SOURCE_SCOPE_READONLY');
 assert.equal(data.purchaseReceiptApSourceScope?.status,'NO_RECORDED_PURCHASE_RECEIPTS');
 assert.equal(data.purchaseReceiptApSourceScope?.receiptCount,'0');
 assert.equal(data.purchaseReceiptApSourceScope?.purchaseInventoryJournalsCovered,false);
 assert.equal(data.purchaseReceiptApSourceScope?.supplierApJournalsCovered,false);
 assert.equal(data.purchaseReceiptApSourceScope?.canPostJournal,false);
 assert.match(ownerResult.headers['cache-control']??'',/no-store/);
 const ownB=await get(shopB,'ownerB');
 assert.equal(ownB.statusCode,200,ownB.body.slice(0,600));
 assert.equal(ownB.json().supplierSettlementSourceReview?.payableCount,'0');

 // Synthetic historic GRN under the exact 271-migration schema. No item/stock
 // lines: it MUST report a physical-source conflict, never a certified AP.
 const supplierId=randomUUID(),orderId=randomUUID(),receiptId=randomUUID();
 await admin.query("INSERT INTO retail_suppliers(shop_id,name,created_by) VALUES($1,'GL05AU synthetic supplier',$2)",
  [shopA,ownerA]);
 const supplierRow=await admin.query("SELECT id FROM retail_suppliers WHERE shop_id=$1",[shopA]);
 assert.equal(supplierRow.rowCount,1);
 await admin.query("INSERT INTO purchase_orders(id,shop_id,supplier_id,total_minor,created_by) VALUES($1,$2,$3,1000,$4)",
  [orderId,shopA,supplierRow.rows[0].id,ownerA]);
 await admin.query("INSERT INTO purchase_receipts(id,shop_id,order_id,received_by,total_minor,created_at) VALUES($1,$2,$3,$4,1000,'2020-05-03T04:00:00Z')",
  [receiptId,shopA,orderId,ownerA]);
 const noPhysical=await get(shopA,'ownerA');
 assert.equal(noPhysical.statusCode,200,noPhysical.body.slice(0,500));
 assert.equal(noPhysical.json().purchaseReceiptApSourceScope?.status,'PURCHASE_RECEIPT_OR_AP_SOURCE_CONFLICT');
 assert.equal(noPhysical.json().purchaseReceiptApSourceScope?.receiptCount,'1');
 assert.equal(noPhysical.json().purchaseReceiptApSourceScope?.missingPayableCount,'1');
 assert.equal(noPhysical.json().purchaseReceiptApSourceScope?.sourceConflictCount,'1');
 assert.equal(noPhysical.json().purchaseReceiptApSourceScope?.canPostJournal,false);
 await admin.query("INSERT INTO purchase_payables(shop_id,receipt_id,order_id,supplier_id,original_amount_minor,created_at) VALUES($1,$2,$3,$4,1000,'2020-05-03T04:00:01Z')",
  [shopA,receiptId,orderId,supplierRow.rows[0].id]);
 const matchedApNotPhysical=await get(shopA,'ownerA');
 assert.equal(matchedApNotPhysical.statusCode,200);
 assert.equal(matchedApNotPhysical.json().purchaseReceiptApSourceScope?.matchedPayableCount,'1');
 assert.equal(matchedApNotPhysical.json().purchaseReceiptApSourceScope?.missingPayableCount,'0');
 assert.equal(matchedApNotPhysical.json().purchaseReceiptApSourceScope?.sourceConflictCount,'1');

 // Disposable SQL fixture only: create exact canonical GRN/stock/COGS source
 // chain with a completed-day evidence timestamp. No production mutation.
 const productId=randomUUID(),orderLine=randomUUID(),receiptLine=randomUUID(),
  movementId=randomUUID();
 await admin.query("INSERT INTO catalog_products(id,shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,unit_code) VALUES($1,$2,'GL05AU QA Product',$3,1000,true,true,0,'PCS')",
  [productId,shopA,'gl05au-'+tag]);
 await admin.query("INSERT INTO purchase_order_lines(id,shop_id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,'GL05AU QA Product','PCS','One unit',1,1,1,1000,1000)",
  [orderLine,shopA,orderId,productId]);
 await admin.query("INSERT INTO purchase_receipt_lines(id,shop_id,receipt_id,order_id,purchase_order_line_id,product_id,received_pack_quantity,received_base_units,received_cost_minor,stock_before,stock_after) VALUES($1,$2,$3,$4,$5,$6,1,1,1000,0,1)",
  [receiptLine,shopA,receiptId,orderId,orderLine,productId]);
 await admin.query("INSERT INTO stock_movements(id,shop_id,product_id,actor_user_id,kind,before_pieces,after_pieces,delta_pieces,reason,created_at,purchase_receipt_line_id) VALUES($1,$2,$3,$5,'PURCHASE',0,1,1,'GL05AU QA goods receipt','2020-05-03T04:00:01Z',$4)",
  [movementId,shopA,productId,receiptLine,ownerA]);
 // The real trigger necessarily stamps synthetic insertion 'now'. A test-only
 // immutable-guard-disabled backdate makes the historic completed-day fixture
 // coherent; NEVER do this on Production or for real financial evidence.
 await admin.query('ALTER TABLE cogs_stock_events DISABLE TRIGGER cogs_stock_immutable');
 try{
  await admin.query("UPDATE cogs_stock_events SET recorded_at='2020-05-03T04:00:02Z' WHERE shop_id=$1 AND stock_movement_id=$2",
   [shopA,movementId]);
 }finally{await admin.query('ALTER TABLE cogs_stock_events ENABLE TRIGGER cogs_stock_immutable');}
 const validPhysical=await get(shopA,'ownerA');
 assert.equal(validPhysical.statusCode,200,validPhysical.body.slice(0,600));
 assert.equal(validPhysical.json().purchaseReceiptApSourceScope?.status,
  'INTERNAL_GRN_AP_LINKED_GL_UNCERTIFIED');
 assert.equal(validPhysical.json().purchaseReceiptApSourceScope?.linkedReceiptCount,'1');
 assert.equal(validPhysical.json().purchaseReceiptApSourceScope?.matchedPayableCount,'1');
 assert.equal(validPhysical.json().purchaseReceiptApSourceScope?.supplierApJournalsCovered,false);
 console.log('GL05AU_CANONICAL_PHYSICAL_GRN_AP_LINKED_JOURNAL_UNCERTIFIED_PASS');
 const supplierInForeign=await get(shopB,'ownerB');
 assert.equal(supplierInForeign.statusCode,200);
 assert.equal(supplierInForeign.json().purchaseReceiptApSourceScope?.receiptCount,'0');
 console.log('GL05AU_CANONICAL_GRN_MISSING_AP_MATCHED_AP_PHYSICAL_CONFLICT_PASS');
 await admin.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',
  [shopA,ownerA]);
 assert.equal((await get(shopA,'ownerA')).statusCode,403,'revoked Owner rejected');
 console.log('GL05AU_CANONICAL_OWNER_FASTIFY_401_403_200_TENANT_REVOKE_PASS');
 const role=await admin.query("SELECT rolbypassrls,rolsuper FROM pg_roles WHERE rolname='ozzyl_app'");
 assert.deepEqual(role.rows[0],{rolbypassrls:false,rolsuper:false});
 console.log('GL05AU_FULL_PG18_AUTHENTICATED_OWNER_HTTP_PASS',MIGRATION_FILES.length);
}finally{
 await server?.close().catch(()=>{});
 await database?.pool.end().catch(()=>{});
 await admin?.end().catch(()=>{});
 if(started)run(['rm','-f',container]);
}
