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
 throw Error('GL05AY_ISOLATED_LOCAL_QA_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT',
 'PGDATABASE','DEALER_DATABASE_URL','DEALER_PUBLIC_INTAKE_DATABASE_URL']){
 if(process.env[k])throw Error('GL05AY_EXTERNAL_DATABASE_TARGET_FORBIDDEN_'+k);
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
 for(let i=0;i<200;i++){
  const c=new pg.Client({connectionString:root,connectionTimeoutMillis:900});
  try{await c.connect();admin=c;break;}
  catch{await c.end().catch(()=>{});await pause(360);}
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
 assert.equal(MIGRATION_FILES.at(-1),'295_gl_grn_ap_supplier_return_carrying_cost_readonly.sql');
 await migrate();
 const first=await admin.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename');
 assert.equal(first.rows.length,MIGRATION_FILES.length);
 await migrate();
 const again=await admin.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename');
 assert.deepEqual(again.rows,first.rows);
 assert.equal(await admin.query("SELECT count(*)::integer n FROM schema_migrations").then(x=>x.rows[0].n),281);
 console.log('GL05AY_FULL_CANONICAL_MIGRATIONS_281_APPLY_REPLAY_PASS');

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

 // Synthetic historic GRN under the exact 281-migration schema. No item/stock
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
 console.log('GL05AY_CANONICAL_PHYSICAL_GRN_AP_LINKED_JOURNAL_UNCERTIFIED_PASS');
 const supplierInForeign=await get(shopB,'ownerB');
 assert.equal(supplierInForeign.statusCode,200);
 assert.equal(supplierInForeign.json().purchaseReceiptApSourceScope?.receiptCount,'0');
 console.log('GL05AY_CANONICAL_GRN_MISSING_AP_MATCHED_AP_PHYSICAL_CONFLICT_PASS');

 const journalRead=(scope,key,id)=>server.inject({
  method:'GET',url:'/api/shops/'+scope+'/accounting/grn-ap-journal/'+id,
  remoteAddress:'127.0.2.'+(ipSuffix++),
  headers:tokens[key]?{cookie:cookieName+'='+tokens[key]}:{}
 });
 const readAbsent=await journalRead(shopA,'ownerA',randomUUID());
 assert.equal(readAbsent.statusCode,200,readAbsent.body);
 assert.equal(readAbsent.json().status,'RECEIPT_NOT_FOUND');
 assert.equal((await journalRead(shopA,'anonymous',receiptId)).statusCode,401);
 assert.equal((await journalRead(shopA,'cashierA',receiptId)).statusCode,403);
 assert.equal((await journalRead(shopA,'ownerB',receiptId)).statusCode,403);
 assert.equal((await journalRead(shopB,'ownerA',receiptId)).statusCode,403);
 const beforePost=await journalRead(shopA,'ownerA',receiptId);
 assert.equal(beforePost.statusCode,200,beforePost.body);
 assert.equal(beforePost.json().status,'RECORDED_AP_JOURNAL_NOT_POSTED');
 assert.equal(beforePost.json().canPostJournal,false);
 assert.equal(beforePost.json().adjustmentSource.status,'NO_RECORDED_ADJUSTMENTS');
 assert.equal(beforePost.json().adjustmentSource.recordedDueMinor,'1000');
 assert.equal(beforePost.json().supplierReturnCost.status,'NO_RECORDED_RETURNS');
 assert.equal(beforePost.json().supplierReturnCost.verifiedCarryingCostMinor,'0');
 assert.match(beforePost.headers['cache-control']??'',/no-store/);
 console.log('GL05AZ_OWNER_READBACK_HTTP_401_403_200_UNPOSTED_PASS');
 const recompute=async(scope,who,id)=>{
   const client=new pg.Client({connectionString:root});await client.connect();
   try{
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SELECT set_config('app.shop_id',$1,true),set_config('app.g17_bearer_token',$2,true)",
     [scope,tokens[who]??'']);
    const r=await client.query("SELECT * FROM public.g17_recompute_grn_ap_source_digest($1::uuid,$2::uuid)",[scope,id]);
    await client.query('COMMIT');
    assert.equal(r.rows.length,1);
    return r.rows[0];
   }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e}
   finally{await client.end()}
  };
 const receiptProof=async(scope,who,id)=>{
  const client=new pg.Client({connectionString:root});await client.connect();
  try{
   await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
   await client.query("SELECT set_config('app.shop_id',$1,true),set_config('app.g17_bearer_token',$2,true)",
    [scope,tokens[who]??'']);
   const result=await client.query(
    'SELECT * FROM public.g17_recompute_grn_ap_journal_receipt($1::uuid,$2::uuid)',
    [scope,id]);
   await client.query('COMMIT');
   assert.equal(result.rows.length,1);
   return result.rows[0];
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e}
  finally{await client.end()}
 };
 const receiptFn='public.g17_recompute_grn_ap_journal_receipt(uuid,uuid)';
 const receiptPerm=(await admin.query(
  "SELECT has_function_privilege('ozzyl_app',$1,'EXECUTE') AS read_ok,has_function_privilege('ozzyl_app','public.g17_post_verified_purchase_ap_engine(uuid,uuid)','EXECUTE') AS writer_no",
  [receiptFn])).rows[0];
 assert.equal(receiptPerm.read_ok,true);
 assert.equal(receiptPerm.writer_no,false);
 await assert.rejects(receiptProof(shopA,'cashierA',receiptId),/G17_OWNER_AUTH_REQUIRED/);
 await assert.rejects(receiptProof(shopA,'ownerB',receiptId),/G17_OWNER_AUTH_REQUIRED/);
 await assert.rejects(receiptProof(shopB,'ownerA',receiptId),/G17_OWNER_AUTH_REQUIRED/);
 await assert.rejects(receiptProof(shopA,'anonymous',receiptId),/G17_OWNER_AUTH_REQUIRED/);
 const noJournalProof=await receiptProof(shopA,'ownerA',receiptId);
 assert.equal(noJournalProof.journal_found,false);
 assert.equal(noJournalProof.reason,'ORIGINAL_AP_JOURNAL_NOT_POSTED');
 assert.equal(noJournalProof.receipt_digest_matches,false);
 console.log('GL05BB_OWNER_ONLY_JOURNAL_RECEIPT_PROOF_UNPOSTED_AND_DENIAL_PASS');

 const adjustmentProof=async(scope,who,id)=>{
  const c=new pg.Client({connectionString:root});await c.connect();
  try{
   await c.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
   await c.query("SELECT set_config('app.shop_id',$1,true),set_config('app.g17_bearer_token',$2,true)",
    [scope,tokens[who]??'']);
   const p=await c.query(
    'SELECT * FROM public.g17_grn_ap_adjustment_source_readback($1::uuid,$2::uuid)',
    [scope,id]);
   await c.query('COMMIT');
   assert.equal(p.rows.length,1);return p.rows[0];
  }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}
  finally{await c.end()}
 };
 const grant=(await admin.query("SELECT has_function_privilege('ozzyl_app','public.g17_grn_ap_adjustment_source_readback(uuid,uuid)','EXECUTE') AS reader,has_function_privilege('ozzyl_app','public.g17_post_verified_purchase_ap_engine(uuid,uuid)','EXECUTE') AS writer")).rows[0];
 assert.equal(grant.reader,true);assert.equal(grant.writer,false);
 await assert.rejects(adjustmentProof(shopA,'cashierA',receiptId),/G17_OWNER_AUTH_REQUIRED/);
 await assert.rejects(adjustmentProof(shopA,'ownerB',receiptId),/G17_OWNER_AUTH_REQUIRED/);
 await assert.rejects(adjustmentProof(shopB,'ownerA',receiptId),/G17_OWNER_AUTH_REQUIRED/);
 await assert.rejects(adjustmentProof(shopA,'anonymous',receiptId),/G17_OWNER_AUTH_REQUIRED/);
 const noReceipt=await adjustmentProof(shopA,'ownerA',randomUUID());
 assert.equal(noReceipt.receipt_found,false);
 assert.equal(noReceipt.payable_found,false);
 assert.equal(noReceipt.source_consistent,false);
 const initialAdjustment=await adjustmentProof(shopA,'ownerA',receiptId);
 assert.equal(initialAdjustment.source_consistent,true);
 assert.equal(initialAdjustment.reason,'NO_RECORDED_ADJUSTMENTS');
 assert.equal(initialAdjustment.recorded_due_minor,'1000');
 assert.equal(initialAdjustment.payment_count,'0');
 console.log('GL05BC_OWNER_SOURCE_ACCESS_AND_NO_ADJUSTMENTS_PASS');

 const carryingProof=async(scope,who,id)=>{
  const c=new pg.Client({connectionString:root});await c.connect();
  try{
   await c.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
   await c.query("SELECT set_config('app.shop_id',$1,true),set_config('app.g17_bearer_token',$2,true)",
    [scope,tokens[who]??'']);
   const x=await c.query('SELECT * FROM public.g17_grn_ap_supplier_return_cost_readback($1::uuid,$2::uuid)',
    [scope,id]);await c.query('COMMIT');
   assert.equal(x.rows.length,1);return x.rows[0];
  }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}
  finally{await c.end()}
 };
 assert.equal((await admin.query("SELECT has_function_privilege('ozzyl_app','public.g17_grn_ap_supplier_return_cost_readback(uuid,uuid)','EXECUTE') AS r")).rows[0].r,true);
 for(const [scope,who] of [[shopA,'cashierA'],[shopA,'ownerB'],
   [shopB,'ownerA'],[shopA,'anonymous']])
  await assert.rejects(carryingProof(scope,who,receiptId),/G17_OWNER_AUTH_REQUIRED/);
 const missing=await carryingProof(shopA,'ownerA',randomUUID());
 assert.equal(missing.receipt_found,false);
 const emptyCarrying=await carryingProof(shopA,'ownerA',receiptId);
 assert.equal(emptyCarrying.source_consistent,true);
 assert.equal(emptyCarrying.reason,'NO_RECORDED_RETURNS');
 assert.equal(emptyCarrying.verified_carrying_cost_minor,'0');
 console.log('GL05BD_RETURN_CARRYING_COST_OWNER_NO_RETURNS_PASS');

 const fnRead='public.g17_recompute_grn_ap_source_digest(uuid,uuid)';
 const readGrant=await admin.query("SELECT has_function_privilege('ozzyl_app',$1,'EXECUTE') AS read_ok,has_function_privilege('ozzyl_app','public.g17_post_verified_purchase_ap_engine(uuid,uuid)','EXECUTE') AS writer_no", [fnRead]);
 assert.equal(readGrant.rows[0].read_ok,true);
 assert.equal(readGrant.rows[0].writer_no,false);
 await assert.rejects(recompute(shopA,'cashierA',receiptId),/G17_OWNER_AUTH_REQUIRED/);
 await assert.rejects(recompute(shopA,'ownerB',receiptId),/G17_OWNER_AUTH_REQUIRED/);
 await assert.rejects(recompute(shopB,'ownerA',receiptId),/G17_OWNER_AUTH_REQUIRED/);
 await assert.rejects(recompute(shopA,'anonymous',receiptId),/G17_OWNER_AUTH_REQUIRED/);
 const absent=await recompute(shopA,'ownerA',randomUUID());
 assert.equal(absent.source_verified,false);
 assert.equal(absent.reason,'RECEIPT_MISSING_OR_INVALID');
 console.log('GL05BA_SOURCE_DIGEST_OWNER_AUTH_AND_READ_ONLY_GRANT_PASS');
 const functionName='public.g17_post_verified_purchase_ap_engine(uuid,uuid)';
 const rights=await admin.query("SELECT has_function_privilege('ozzyl_app',$1,'EXECUTE') AS app,has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT') AS table_write",[functionName]);
 assert.equal(rights.rows[0].app,false,'generic app must not execute restricted AP journal');
 assert.equal(rights.rows[0].table_write,false,'generic app must not insert journals');
 async function post(scope,who,sourceId){
  const c=new pg.Client({connectionString:root});
  await c.connect();
  try{
   await c.query('BEGIN');
   await c.query("SELECT set_config('app.shop_id',$1,true),set_config('app.g17_bearer_token',$2,true)",
    [scope,tokens[who]??'']);
   const value=await c.query("SELECT * FROM public.g17_post_verified_purchase_ap_engine($1::uuid,$2::uuid)",
    [scope,sourceId]);
   await c.query('COMMIT');
   return value.rows[0];
  }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}
  finally{await c.end();}
 }
 const rejected=async(p,pattern)=>assert.rejects(p,e=>pattern.test(String(e.message)),String(pattern));
 await rejected(post(shopA,'cashierA',receiptId),/G17_OWNER_AUTH_REQUIRED/);
 await rejected(post(shopA,'ownerB',receiptId),/G17_OWNER_AUTH_REQUIRED/);
 await rejected(post(shopB,'ownerA',receiptId),/G17_OWNER_AUTH_REQUIRED/);
 await rejected(post(shopA,'anonymous',receiptId),/G17_OWNER_AUTH_REQUIRED/);
 const inventoryAccount=randomUUID(),apAccount=randomUUID();
 await admin.query("INSERT INTO gl_chart_accounts(shop_id,id,code,name,kind,active,created_by) VALUES($1,$2,'INV-GRN','Verified Purchase Inventory','ASSET',true,$4),($1,$3,'AP-SET','Supplier AP Liability','LIABILITY',true,$4)",
  [shopA,inventoryAccount,apAccount,ownerA]);
 await admin.query("INSERT INTO gl_fiscal_policies(shop_id,fiscal_year_start_month,configured_by) VALUES($1,1,$2)",[shopA,ownerA]);
 await admin.query("INSERT INTO gl_payment_mapping_revisions(shop_id,revision,request_id,slots,configured_by) VALUES($1,1,$2,$3,$4)",
  [shopA,randomUUID(),JSON.stringify({
   INVENTORY_ASSET:{accountId:inventoryAccount,accountRevision:'1'},
   SUPPLIER_AP_PAYABLE:{accountId:apAccount,accountRevision:'1'}
  }),ownerA]);
 await rejected(post(shopA,'ownerA',receiptId),/G17_ACCOUNTING_PERIOD_NOT_OPEN/);
 assert.equal((await admin.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1",[shopA])).rows[0].n,0);
 await admin.query("INSERT INTO gl_accounting_periods(shop_id,period_start,status,revision,last_request_id,changed_by) VALUES($1,DATE '2020-05-01','OPEN',1,$2,$3)",
  [shopA,randomUUID(),ownerA]);
 const unpostedDigest=await recompute(shopA,'ownerA',receiptId);
 assert.equal(unpostedDigest.source_verified,true);
 assert.equal(unpostedDigest.stored_digest,null);
 assert.equal(unpostedDigest.digest_matches,false);
 assert.equal(unpostedDigest.reason,'JOURNAL_NOT_POSTED');
 assert.equal(unpostedDigest.source_event_count,'1');
 const created=await post(shopA,'ownerA',receiptId);
 assert.equal(created.exact_replay,false);
 const sourceDigest=await recompute(shopA,'ownerA',receiptId);
 assert.equal(sourceDigest.source_verified,true);
 assert.equal(sourceDigest.digest_matches,true);
 assert.equal(sourceDigest.reason,null);
 assert.equal(sourceDigest.source_amount_minor,'1000');
 assert.equal(sourceDigest.source_event_count,'1');
 assert.equal(sourceDigest.recomputed_digest,sourceDigest.stored_digest);
 assert.match(sourceDigest.recomputed_digest,/^[0-9a-f]{64}$/);
 const journalReceipt=await receiptProof(shopA,'ownerA',receiptId);
 assert.equal(journalReceipt.journal_found,true);
 assert.equal(journalReceipt.receipt_digest_matches,true);
 assert.equal(journalReceipt.journal_lines_valid,true);
 assert.equal(journalReceipt.audit_matches,true);
 assert.equal(journalReceipt.audit_count,'1');
 assert.equal(journalReceipt.recomputed_receipt_digest,journalReceipt.stored_receipt_digest);
 assert.equal(journalReceipt.stored_receipt_digest,created.receipt_digest);
 assert.equal(journalReceipt.booked_amount_minor,'1000');
 assert.equal(journalReceipt.reason,null);

 // Negative cases are explicitly confined to this disposable PostgreSQL 18.
 // Alter the protected journal only inside an uncommitted transaction after
 // temporarily disabling its immutable trigger, then ROLLBACK all DDL and DML.
 await admin.query('BEGIN');
 try{
  await admin.query("SELECT set_config('app.shop_id',$1,true),set_config('app.g17_bearer_token',$2,true)",[shopA,tokens.ownerA]);
  await admin.query('ALTER TABLE public.gl_journal_entries DISABLE TRIGGER gl_journal_immutable');
  await admin.query("UPDATE public.gl_journal_entries SET receipt_digest=repeat('0',64) WHERE shop_id=$1 AND id=$2",[shopA,created.journal_id]);
  const forged=await admin.query("SELECT * FROM public.g17_recompute_grn_ap_journal_receipt($1::uuid,$2::uuid)",[shopA,receiptId]);
  assert.equal(forged.rows.length,1);
  assert.equal(forged.rows[0].receipt_digest_matches,false);
  assert.equal(forged.rows[0].reason,'JOURNAL_RECEIPT_SHA256_MISMATCH');
 }finally{await admin.query('ROLLBACK')}
 assert.equal((await receiptProof(shopA,'ownerA',receiptId)).receipt_digest_matches,true);
 console.log('GL05BB_MUTATED_RECEIPT_SHA256_FAILS_CLOSED_ROLLBACK_PASS');
 await admin.query('BEGIN');
 try{
  await admin.query("SELECT set_config('app.shop_id',$1,true),set_config('app.g17_bearer_token',$2,true)",[shopA,tokens.ownerA]);
  await admin.query('ALTER TABLE public.gl_journal_entries DISABLE TRIGGER gl_journal_immutable');
  await admin.query("UPDATE public.gl_journal_entries SET lines=jsonb_set(lines,'{0,amountMinor}','\"999\"'::jsonb) WHERE shop_id=$1 AND id=$2",[shopA,created.journal_id]);
  const changed=await admin.query("SELECT * FROM public.g17_recompute_grn_ap_journal_receipt($1::uuid,$2::uuid)",[shopA,receiptId]);
  assert.equal(changed.rows.length,1);
  assert.equal(changed.rows[0].journal_lines_valid,false);
  assert.equal(changed.rows[0].receipt_digest_matches,false);
  assert.equal(changed.rows[0].reason,'JOURNAL_LINE_SNAPSHOT_INVALID');
 }finally{await admin.query('ROLLBACK')}
 assert.equal((await receiptProof(shopA,'ownerA',receiptId)).journal_lines_valid,true);
 console.log('GL05BB_MUTATED_JOURNAL_LINE_SNAPSHOT_FAILS_CLOSED_ROLLBACK_PASS');
 console.log('GL05BB_INDEPENDENT_JOURNAL_RECEIPT_SHA256_AUDIT_LINES_MATCH_PASS');
 console.log('GL05BA_INDEPENDENT_CANONICAL_DIGEST_MATCHES_SQL287_WRITER_PASS');
 assert.match(created.receipt_digest,/^[0-9a-f]{64}$/);
 const booked=await admin.query("SELECT j.*,a.source_digest AS audited FROM gl_journal_entries j JOIN gl_journal_source_audit a ON a.shop_id=j.shop_id AND a.journal_id=j.id WHERE j.shop_id=$1 AND j.id=$2",[shopA,created.journal_id]);
 assert.equal(booked.rowCount,1);
 const j=booked.rows[0];
 assert.equal(j.source_kind,'PURCHASE_GRN_AP_VERIFIED');
 assert.equal(j.source_id,receiptId);
 assert.equal(j.debit_minor,'1000');
 assert.equal(j.credit_minor,'1000');
 assert.equal(j.source_digest,j.audited);
 assert.equal(j.lines.length,2);
 const journalLines=Object.fromEntries(j.lines.map(l=>[l.lineId,l]));
 assert.equal(journalLines['inventory-grn-debit'].accountKind,'ASSET');
 assert.equal(journalLines['inventory-grn-debit'].side,'DEBIT');
 assert.equal(journalLines['inventory-grn-debit'].amountMinor,'1000');
 assert.equal(journalLines['supplier-ap-credit'].accountKind,'LIABILITY');
 assert.equal(journalLines['supplier-ap-credit'].side,'CREDIT');
 assert.equal(journalLines['supplier-ap-credit'].amountMinor,'1000');
 const replay=await post(shopA,'ownerA',receiptId);
 assert.equal(replay.exact_replay,true);
 assert.equal(replay.journal_id,created.journal_id);
 assert.equal(replay.receipt_digest,created.receipt_digest);
 const [parallel1,parallel2]=await Promise.all([
  post(shopA,'ownerA',receiptId),post(shopA,'ownerA',receiptId)]);
 assert.equal(parallel1.journal_id,created.journal_id);
 assert.equal(parallel2.journal_id,created.journal_id);
 assert.equal(parallel1.exact_replay,true);
 assert.equal(parallel2.exact_replay,true);
 assert.equal((await admin.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1",[shopA])).rows[0].n,1);
 const postedRead=await journalRead(shopA,'ownerA',receiptId);
 assert.equal(postedRead.statusCode,200,postedRead.body);
 assert.equal(postedRead.json().status,'POSTED_GRN_SOURCE_AND_JOURNAL_RECEIPTS_MATCHED');
 assert.equal(postedRead.json().journalReceiptIndependentlyRecomputed,true);
 assert.equal(postedRead.json().journalReceiptMatches,true);
 assert.equal(postedRead.json().journalReceiptAuditMatches,true);
 assert.equal(postedRead.json().bookedAmountAndStoredAuditMatch,true);
 assert.equal(postedRead.json().journal.journalId,created.journal_id);
 assert.equal(postedRead.json().journal.debitMinor,'1000');
 assert.equal(postedRead.json().journal.creditMinor,'1000');
 assert.equal(postedRead.json().currentSourceDigestRecomputed,true);
 assert.equal(postedRead.json().currentSourceDigestMatches,true);
 assert.equal(postedRead.json().currentSourceEventCount,'1');
 assert.equal(postedRead.json().supplierBankDisbursementVerified,false);
 assert.equal(postedRead.json().canPostJournal,false);
 // The physical cost evidence and immutable booked journal are not recreated
 // by this test; a changed purchase-line record must not be mis-certified.
 // Original receipt rows are immutable (separately covered by SQL triggers).
 // A subsequently altered mutable product catalog must fail current-source proof.
 await assert.rejects(
  admin.query("UPDATE purchase_receipt_lines SET received_cost_minor=900 WHERE shop_id=$1 AND receipt_id=$2",
   [shopA,receiptId]),/PHARMACY_GRN_COST_SCOPE_REQUIRED/);
 await admin.query("UPDATE catalog_products SET track_stock=false WHERE shop_id=$1 AND id=$2",
  [shopA,productId]);
 const alteredPhysical=await recompute(shopA,'ownerA',receiptId);
 assert.equal(alteredPhysical.source_verified,false);
 assert.equal(alteredPhysical.reason,'ORIGINAL_RECEIPT_LINE_INVALID');
 const alteredView=await journalRead(shopA,'ownerA',receiptId);
 assert.equal(alteredView.statusCode,200,alteredView.body);
 assert.equal(alteredView.json().status,'POSTED_GRN_SOURCE_EVIDENCE_UNVERIFIED');
 assert.equal(alteredView.json().currentSourceDigestMatches,false);
 await admin.query("UPDATE catalog_products SET track_stock=true WHERE shop_id=$1 AND id=$2",
  [shopA,productId]);
 assert.equal((await recompute(shopA,'ownerA',receiptId)).digest_matches,true);
 console.log('GL05BA_MUTATED_ORIGINAL_GRN_COST_NO_FALSE_DIGEST_VERIFICATION_PASS');
 console.log('GL05BA_OWNER_POSTED_JOURNAL_SOURCE_DIGEST_MATCH_PASS');
 console.log('GL05AY_RESTRICTED_VERIFIED_GRN_AP_POSTING_AND_CONCURRENT_REPLAY_PASS');
 const payableRow=await admin.query("SELECT id FROM purchase_payables WHERE shop_id=$1 AND receipt_id=$2",[shopA,receiptId]);
 assert.equal(payableRow.rowCount,1);
 const payableId=payableRow.rows[0].id;
 await admin.query("UPDATE purchase_payables SET original_amount_minor=1001 WHERE shop_id=$1 AND id=$2",[shopA,payableId]);
 const modified=await journalRead(shopA,'ownerA',receiptId);
 assert.equal(modified.statusCode,200,modified.body);
 assert.equal(modified.json().status,'STORED_JOURNAL_AUDIT_CONFLICT');
 assert.equal(modified.json().bookedAmountAndStoredAuditMatch,false);
 const changedDigest=await recompute(shopA,'ownerA',receiptId);
 assert.equal(changedDigest.source_verified,false);
 assert.equal(changedDigest.reason,'ORIGINAL_AP_AMOUNT_OR_SOURCE_CONFLICT');
 assert.equal(changedDigest.digest_matches,false);
 await rejected(post(shopA,'ownerA',receiptId),/G17_GRN_AP_SOURCE_MISMATCH/);
 await admin.query("UPDATE purchase_payables SET original_amount_minor=1000 WHERE shop_id=$1 AND id=$2",[shopA,payableId]);
 assert.equal((await post(shopA,'ownerA',receiptId)).exact_replay,true);
 await admin.query("INSERT INTO purchase_supplier_payments(shop_id,payable_id,recorded_by,amount_minor,method) VALUES($1,$2,$3,100,'CASH')",
  [shopA,payableId,ownerA]);
 const adjusted=await journalRead(shopA,'ownerA',receiptId);
 assert.equal(adjusted.statusCode,200,adjusted.body);
 assert.equal(adjusted.json().status,'STORED_JOURNAL_ADJUSTMENTS_UNRECONCILED');
 assert.equal(adjusted.json().recordedPaymentCount,'1');
 assert.equal(adjusted.json().adjustmentSource.mode,'GRN_AP_RECORDED_ADJUSTMENT_EVIDENCE_ONLY');
 assert.equal(adjusted.json().adjustmentSource.status,'RECORDED_ADJUSTMENTS_NOT_GL_VERIFIED');
 assert.equal(adjusted.json().adjustmentSource.recordedPaymentMinor,'100');
 assert.equal(adjusted.json().adjustmentSource.recordedDueMinor,'900');
 assert.equal(adjusted.json().adjustmentSource.compensatingJournalVerified,false);
 assert.equal(adjusted.json().adjustmentSource.bankOrCashDisbursementVerified,false);
 const paidProof=await adjustmentProof(shopA,'ownerA',receiptId);
 assert.equal(paidProof.source_consistent,true);
 assert.equal(paidProof.recorded_payment_minor,'100');
 assert.equal(paidProof.recorded_due_minor,'900');

 assert.equal(adjusted.json().supplierBankDisbursementVerified,false);
 const adjustmentDigest=await recompute(shopA,'ownerA',receiptId);
 assert.equal(adjustmentDigest.source_verified,false);
 assert.equal(adjustmentDigest.reason,'AP_ADJUSTMENTS_REQUIRE_SEPARATE_JOURNALS');
 assert.equal(adjustmentDigest.digest_matches,false);
 await rejected(post(shopA,'ownerA',receiptId),/G17_GRN_AP_ADJUSTMENT_UNSUPPORTED/);
 assert.equal((await admin.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1",[shopA])).rows[0].n,1);

 // Disposable QA only: physical supplier return, AP offset and refund claim.
 // Recorded evidence is not a cash/bank receipt and creates no GL journal.
 const supplierReturnId=randomUUID(),returnMoveId=randomUUID(),allocationId=randomUUID(),
  receivableId=randomUUID();
 await admin.query('BEGIN');
 await admin.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
 await admin.query("INSERT INTO purchase_supplier_returns(id,shop_id,payable_id,receipt_id,purchase_receipt_line_id,product_id,returned_base_units,credit_minor,stock_before,stock_after,reason,recorded_by) VALUES($1,$2,$3,$4,$5,$6,1,1000,1,0,'QA defective original goods',$7)",
  [supplierReturnId,shopA,payableId,receiptId,receiptLine,productId,ownerA]);
 await admin.query("INSERT INTO stock_movements(id,shop_id,product_id,actor_user_id,kind,before_pieces,after_pieces,delta_pieces,reason,purchase_supplier_return_id) VALUES($1,$2,$3,$4,'SUPPLIER_RETURN',1,0,-1,'QA return movement',$5)",
  [returnMoveId,shopA,productId,ownerA,supplierReturnId]);
 await admin.query("INSERT INTO purchase_supplier_return_allocations(id,shop_id,return_id,payable_id,ap_offset_minor,receivable_minor,created_by) VALUES($1,$2,$3,$4,900,100,$5)",
  [allocationId,shopA,supplierReturnId,payableId,ownerA]);
 await admin.query("INSERT INTO purchase_supplier_refund_receivables(id,shop_id,return_allocation_id,payable_id,supplier_id,amount_minor,created_by) VALUES($1,$2,$3,$4,$5,100,$6)",
  [receivableId,shopA,allocationId,payableId,supplierRow.rows[0].id,ownerA]);
 await admin.query("INSERT INTO purchase_supplier_refund_receipts(shop_id,receivable_id,amount_minor,method,reference,received_at,recorded_by) VALUES($1,$2,50,'CASH','QA MANUAL RECORDED ONLY',now(),$3)",
  [shopA,receivableId,ownerA]);
 await admin.query('COMMIT');
 const returnEvidence=await adjustmentProof(shopA,'ownerA',receiptId);
 assert.equal(returnEvidence.source_consistent,true);
 assert.equal(returnEvidence.payment_count,'1');
 assert.equal(returnEvidence.return_count,'1');
 assert.equal(returnEvidence.refund_receipt_count,'1');
 assert.equal(returnEvidence.recorded_payment_minor,'100');
 assert.equal(returnEvidence.return_credit_minor,'1000');
 assert.equal(returnEvidence.ap_offset_minor,'900');
 assert.equal(returnEvidence.refund_receivable_minor,'100');
 assert.equal(returnEvidence.recorded_refund_receipt_minor,'50');
 assert.equal(returnEvidence.recorded_due_minor,'0');
 const adjustedReturn=await journalRead(shopA,'ownerA',receiptId);
 assert.equal(adjustedReturn.statusCode,200,adjustedReturn.body);
 assert.equal(adjustedReturn.json().status,'STORED_JOURNAL_ADJUSTMENTS_UNRECONCILED');
 assert.equal(adjustedReturn.json().adjustmentSource.status,'RECORDED_ADJUSTMENTS_NOT_GL_VERIFIED');
 assert.equal(adjustedReturn.json().adjustmentSource.refundReceivableMinor,'100');
 assert.equal(adjustedReturn.json().adjustmentSource.recordedRefundReceiptMinor,'50');
 assert.equal(adjustedReturn.json().adjustmentSource.recordedDueMinor,'0');
 assert.equal(adjustedReturn.json().adjustmentSource.supplierRefundReceiptBankVerified,false);
 assert.equal(adjustedReturn.json().adjustmentSource.compensatingJournalVerified,false);
 assert.equal(adjustedReturn.json().supplierReturnCost.status,'SOURCE_UNVERIFIED');
 assert.equal(adjustedReturn.json().supplierReturnCost.verifiedCarryingCostMinor,null);
 assert.equal(adjustedReturn.json().supplierReturnCost.supplierCreditIsNotInventoryCost,true);
 assert.equal(adjustedReturn.json().supplierReturnCost.supplierReturnCompensatingJournalVerified,false);
 assert.equal((await admin.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1",[shopA])).rows[0].n,1);

 // Evidence tampering is simulated only in a rollback-only isolated PG18
 // transaction. Live supplier records and immutable triggers stay untouched.
 await admin.query('BEGIN');
 try{
  await admin.query("SELECT set_config('app.shop_id',$1,true),set_config('app.g17_bearer_token',$2,true)",
   [shopA,tokens.ownerA]);
  await admin.query('ALTER TABLE public.purchase_supplier_return_allocations DISABLE TRIGGER supplier_allocation_immutable');
  await admin.query("UPDATE public.purchase_supplier_return_allocations SET ap_offset_minor=899 WHERE shop_id=$1 AND id=$2",
   [shopA,allocationId]);
  const altered=await admin.query("SELECT * FROM public.g17_grn_ap_adjustment_source_readback($1::uuid,$2::uuid)",
   [shopA,receiptId]);
  assert.equal(altered.rows[0].source_consistent,false);
  assert.equal(altered.rows[0].reason,'RETURN_ALLOCATION_CONFLICT');
  assert.equal(altered.rows[0].recorded_due_minor,null);
 }finally{await admin.query('ROLLBACK')}
 assert.equal((await adjustmentProof(shopA,'ownerA',receiptId)).source_consistent,true);
 await admin.query('BEGIN');
 try{
  await admin.query("SELECT set_config('app.shop_id',$1,true),set_config('app.g17_bearer_token',$2,true)",
   [shopA,tokens.ownerA]);
  await admin.query('ALTER TABLE public.purchase_supplier_refund_receipts DISABLE TRIGGER supplier_refund_receipt_immutable');
  await admin.query("UPDATE public.purchase_supplier_refund_receipts SET amount_minor=150 WHERE shop_id=$1 AND receivable_id=$2",
   [shopA,receivableId]);
  const forgedRefund=await admin.query("SELECT * FROM public.g17_grn_ap_adjustment_source_readback($1::uuid,$2::uuid)",
   [shopA,receiptId]);
  assert.equal(forgedRefund.rows[0].source_consistent,false);
  assert.equal(forgedRefund.rows[0].reason,'ADJUSTMENT_TOTAL_UNRECONCILED');
  assert.equal(forgedRefund.rows[0].recorded_refund_receipt_minor,null);
 }finally{await admin.query('ROLLBACK')}
 assert.equal((await adjustmentProof(shopA,'ownerA',receiptId)).recorded_refund_receipt_minor,'50');
 console.log('GL05BC_ALLOCATION_AND_REFUND_TAMPER_FAIL_CLOSED_ROLLBACK_PASS');
 const costHistory=(await admin.query("SELECT m.kind,m.delta_pieces,e.kind AS cost_kind,e.cost_minor,e.unknown_reason,e.source_evidence,e.asset_before,e.asset_after,e.unknown_before,e.unknown_after,e.valuation_version FROM stock_movements m LEFT JOIN cogs_stock_events e ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id WHERE m.shop_id=$1 AND m.id=$2",[shopA,returnMoveId])).rows[0];
 console.log('GL05BD_COST_SOURCE_DIAGNOSTIC',JSON.stringify(costHistory));
 const costEvidence=await carryingProof(shopA,'ownerA',receiptId);
 console.log('GL05BD_COST_FIXTURE_CHECK',JSON.stringify(costEvidence));
 assert.equal(costEvidence.return_count,'1');
 assert.equal(costEvidence.verified_return_count,'0');
 assert.equal(costEvidence.source_consistent,false);
 assert.equal(costEvidence.return_credit_minor,null);
 assert.equal(costEvidence.verified_carrying_cost_minor,null);
 assert.equal(costEvidence.carrying_cost_minus_credit_minor,null);
 assert.equal(costEvidence.reason,'RETURN_CARRYING_COST_UNVERIFIED');
 console.log('GL05BD_SYNTHETIC_DIRECT_RETURN_COST_UNKNOWN_FAILS_CLOSED_PASS');
 console.log('GL05BC_PHYSICAL_RETURN_AP_OFFSET_RECEIVABLE_RECORDED_REFUND_NO_GL_PASS');
 console.log('GL05AY_MUTATED_SOURCE_AND_RECORDED_PAYMENT_NO_FAKE_LEDGER_CLAIM_PASS');

 const currentMonth=(await admin.query("SELECT date_trunc('month',(clock_timestamp() AT TIME ZONE 'Asia/Dhaka'))::date AS d")).rows[0].d;
 await admin.query("INSERT INTO gl_accounting_periods(shop_id,period_start,status,revision,last_request_id,changed_by) VALUES($1,$2,'OPEN',1,$3,$4)",
  [shopA,currentMonth,randomUUID(),ownerA]);
 // Negative source fixtures use only the disposable PG18 database.
 // Every receipt has an independent order/product/line to avoid aliasing.
 async function fixture({physical=true,payable=true}={}){
  const oid=randomUUID(),rid=randomUUID(),pid=randomUUID(),
   olid=randomUUID(),rlid=randomUUID(),mid=randomUUID();
  await admin.query("INSERT INTO purchase_orders(id,shop_id,supplier_id,total_minor,created_by) VALUES($1,$2,$3,1000,$4)",
   [oid,shopA,supplierRow.rows[0].id,ownerA]);
  await admin.query("INSERT INTO catalog_products(id,shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,unit_code) VALUES($1,$2,$3,$4,1000,true,true,0,'PCS')",
   [pid,shopA,'GL05AY stock '+pid.slice(0,8),'gl05ay-n-'+randomUUID()]);
  await admin.query("INSERT INTO purchase_order_lines(id,shop_id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,'GL05AY test stock','PCS','One unit',1,1,1,1000,1000)",
   [olid,shopA,oid,pid]);
  await admin.query("INSERT INTO purchase_receipts(id,shop_id,order_id,received_by,total_minor) VALUES($1,$2,$3,$4,1000)",
   [rid,shopA,oid,ownerA]);
  await admin.query("INSERT INTO purchase_receipt_lines(id,shop_id,receipt_id,order_id,purchase_order_line_id,product_id,received_pack_quantity,received_base_units,received_cost_minor,stock_before,stock_after) VALUES($1,$2,$3,$4,$5,$6,1,1,1000,0,1)",
   [rlid,shopA,rid,oid,olid,pid]);
  if(physical)await admin.query("INSERT INTO stock_movements(id,shop_id,product_id,actor_user_id,kind,before_pieces,after_pieces,delta_pieces,reason,purchase_receipt_line_id) VALUES($1,$2,$3,$4,'PURCHASE',0,1,1,'GL05AY fixture stock',$5)",
   [mid,shopA,pid,ownerA,rlid]);
  if(payable)await admin.query("INSERT INTO purchase_payables(shop_id,receipt_id,order_id,supplier_id,original_amount_minor) VALUES($1,$2,$3,$4,1000)",
   [shopA,rid,oid,supplierRow.rows[0].id]);
  return rid;
 }
 const noApId=await fixture({payable:false});
 assert.equal((await recompute(shopA,'ownerA',noApId)).reason,
   'ORIGINAL_AP_AMOUNT_OR_SOURCE_CONFLICT');
 assert.equal((await journalRead(shopA,'ownerA',noApId)).json().status,'RECEIPT_AP_MISSING');
 await rejected(post(shopA,'ownerA',noApId),/G17_GRN_AP_SOURCE_MISMATCH/);
 const noStockId=await fixture({physical:false});
 assert.equal((await recompute(shopA,'ownerA',noStockId)).reason,
  'PHYSICAL_MOVEMENT_CARDINALITY_CONFLICT');
 await rejected(post(shopA,'ownerA',noStockId),/G17_GRN_AP_PHYSICAL_COST_UNVERIFIED/);
 const candidateId=await fixture();
 await admin.query("INSERT INTO gl_payment_mapping_revisions(shop_id,revision,request_id,slots,configured_by) VALUES($1,2,$2,'{}'::jsonb,$3)",
  [shopA,randomUUID(),ownerA]);
 await rejected(post(shopA,'ownerA',candidateId),/G17_GRN_AP_REQUIRED_MAPPING_MISSING/);
 await admin.query("INSERT INTO gl_payment_mapping_revisions(shop_id,revision,request_id,slots,configured_by) SELECT shop_id,3,$2,slots,configured_by FROM gl_payment_mapping_revisions WHERE shop_id=$1 AND revision=1",
  [shopA,randomUUID()]);
 await admin.query("UPDATE gl_chart_accounts SET revision=2 WHERE shop_id=$1 AND id=$2",
  [shopA,apAccount]);
 await rejected(post(shopA,'ownerA',candidateId),/G17_GRN_AP_ACCOUNT_STALE/);
 await admin.query("UPDATE gl_chart_accounts SET revision=1 WHERE shop_id=$1 AND id=$2",
  [shopA,apAccount]);
 await admin.query("UPDATE gl_accounting_periods SET status='CLOSED' WHERE shop_id=$1 AND period_start=$2",
  [shopA,currentMonth]);
 await rejected(post(shopA,'ownerA',candidateId),/G17_ACCOUNTING_PERIOD_NOT_OPEN/);
 await admin.query("UPDATE gl_accounting_periods SET status='OPEN' WHERE shop_id=$1 AND period_start=$2",
  [shopA,currentMonth]);
 const parallelFirst=await Promise.all([
  post(shopA,'ownerA',candidateId),post(shopA,'ownerA',candidateId)]);
 assert.equal(parallelFirst[0].journal_id,parallelFirst[1].journal_id);
 assert.deepEqual(parallelFirst.map(x=>x.exact_replay).sort(),[false,true]);
 const bookedSecond=parallelFirst.find(x=>x.exact_replay===false);
 assert.ok(bookedSecond);
 assert.equal((await admin.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1",[shopA])).rows[0].n,2);
 console.log('GL05AY_MISSING_AP_PHYSICAL_MAPPING_STALE_CHART_CLOSED_PERIOD_DENIAL_PASS');
 await admin.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',
  [shopA,ownerA]);
 assert.equal((await get(shopA,'ownerA')).statusCode,403,'revoked Owner rejected');
 console.log('GL05AY_CANONICAL_OWNER_FASTIFY_401_403_200_TENANT_REVOKE_PASS');
 const role=await admin.query("SELECT rolbypassrls,rolsuper FROM pg_roles WHERE rolname='ozzyl_app'");
 assert.deepEqual(role.rows[0],{rolbypassrls:false,rolsuper:false});
 console.log('GL05AY_FULL_PG18_AUTHENTICATED_OWNER_HTTP_PASS',MIGRATION_FILES.length);
}finally{
 await server?.close().catch(()=>{});
 await database?.pool.end().catch(()=>{});
 await admin?.end().catch(()=>{});
 if(started)run(['rm','-f',container]);
}
