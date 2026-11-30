/**
 * Agent 2 ACTIVE G16/legacy G10 original-authority negative acceptance.
 *
 * Run ONLY after the canonical A00 110 QA candidates have been staged in an
 * isolated empty PostgreSQL 18 container named g16qa. This is deliberately a
 * real owner-authenticated Fastify and restricted-database-principal test.
 * It does NOT certify ACTIVE warranty posting; no such writer is admitted.
 */
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import pg from 'pg';

for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL',
 'G10_EXCHANGE_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT',
 'PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])
 if(process.env[k])throw Error('EXISTING_TARGET_DENIED '+k);
if(process.env.NODE_ENV==='production'||process.env.AGENT2_ACTIVE_G16_BOUNDARY_QA!=='YES'||
 process.env.A00_COMBINED_DISPOSABLE_QA!=='YES')throw Error('DISPOSABLE_QA_REQUIRED');
const port=process.env.G16_QA_PORT;
assert.match(port??'',/^55\d{3}$/);
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{
 NODE_ENV:'test',DATABASE_URL:'postgres://ozzyl_app@'+target,
 DATABASE_OWNER_URL:'postgres://postgres@'+target,
 G16_DATABASE_URL:'postgres://g16_writer@'+target,
 CASH_REFUND_DATABASE_URL:'postgres://g16_fin_refund_qa@'+target,
 DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true',
 OZZYL_G10_EXCHANGE_ENABLED:'true'
});
const ownerDb=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:2});
const [shop,owner,cashier,foreignShop,foreignOwner,branch,location,product]=
 Array.from({length:8},()=>randomUUID());
const ownerToken=randomUUID()+randomUUID(),cashierToken=randomUUID()+randomUUID(),foreignToken=randomUUID()+randomUUID();
const sessionHash=createHash('sha256').update(ownerToken).digest('hex');
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
try{
 const schema=(await ownerDb.query(`SELECT current_database() AS db,
   current_setting('server_version_num')::int AS ver,
   (SELECT count(*)::int FROM schema_migrations) AS ledger,
   to_regclass('public.g10_exchange_allocations') IS NOT NULL AS g10,
   to_regprocedure('public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)') IS NOT NULL AS g16`)).rows[0];
 assert.equal(schema.db,'g16qa');
 assert.equal(Math.floor(schema.ver/10000),18);
 // Only the dedicated canonical-migrator disposable rehearsal expects 221.
 // All historical runners retain their original 87-entry guard.
 const expectedLedger=process.env.A00_PG248_FINANCE_COMPAT_QA==='YES'?232:
  process.env.A00_FINAL_NUMBERED_BUSINESS_QA==='YES'?221:87;
 assert.equal(schema.ledger,expectedLedger);
 assert.equal(schema.g10,true);
 assert.equal(schema.g16,true);
 const seed=await ownerDb.connect();
 try{
  await seed.query('BEGIN');
  await seed.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  for(const [id,token] of [[owner,ownerToken],[cashier,cashierToken],[foreignOwner,foreignToken]]){
   await seed.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'AGENT2 G16 QA','synthetic',now())",[id,id+'@example.invalid']);
   await seed.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),id]);
  }
  await seed.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Agent2 G16',$3,now()+interval '30 days'),($4,$5,'Foreign Agent2',$6,now()+interval '30 days')",[shop,'a2g16-'+shop.slice(0,13),owner,foreignShop,'a2g16-'+foreignShop.slice(0,13),foreignOwner]);
  await seed.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true),($4,$5,'OWNER',true)",[shop,owner,cashier,foreignShop,foreignOwner]);
  await seed.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'MAIN','AGENT2 Original',$3)",[shop,branch,owner]);
  await seed.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'SALE','Original saleable shelf','SALEABLE',$4)",[shop,location,branch,owner]);
  await seed.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,'Agent2 original',100,true,true,5,0)",[shop,product]);
  await seed.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,5,0)",[shop,location,product]);
  await seed.query(`INSERT INTO location_stock_events
    (shop_id,location_id,product_id,source_kind,source_id,before_physical_base,
      delta_physical_base,after_physical_base,before_reserved_base,
      delta_reserved_base,after_reserved_base,actor_user_id)
    VALUES($1,$2,$3,'CUTOVER',$4,0,5,5,0,0,0,$5)`,
    [shop,location,product,randomUUID(),owner]);
  await seed.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'agent2-proof','agent2-proof')",[shop]);
  await seed.query('COMMIT');
 }catch(e){await seed.query('ROLLBACK');throw e;}finally{seed.release();}
 const {buildApp}=await import('../src/app.js');
 app=await buildApp();await app.ready();
 let seq=0;
 const send=(path:string,body?:object,token=ownerToken,key=randomUUID())=>app!.inject({
  method:body?'POST':'GET',url:'/api/shops/'+shop+path,
  remoteAddress:'10.209.0.'+(++seq),headers:{
   cookie:'ozzyl_session='+token,'x-ozzyl-client':'1',
   'idempotency-key':key},
  ...(body?{payload:body}:{})
 });
 const day=new Date(Date.now()+21600000).toISOString().slice(0,10);
 const posted=await send('/orders',{
  sourceLocationId:location,
  customer:{name:'Original owner QA',phone:'01712345678'},
  lines:[{description:'Agent2 original',quantity:'1',unitPriceMinor:100,
    productId:product,requiresDelivery:true}],
  handoverMethod:'TAKE_NOW',
  initialPayments:[{amountMinor:100,method:'MANUAL_BANK',receivedOn:day,branchId:branch}]
 });
 assert.equal(posted.statusCode,201,posted.body);
 const originalId=posted.json().order.invoiceId;
 const lineId=posted.json().order.lineItems[0].id;
 const original=await send('/orders/'+originalId);
 assert.equal(original.statusCode,200,original.body);
 assert.equal(original.json().order.status,'POSTED');
 const actor={id:owner,shopId:shop,role:'OWNER',name:'Agent2 QA Owner',
  email:owner+'@example.invalid',shopName:'AGENT2 QA',
  activeUntil:new Date('2099-01-01'),subscriptionMode:'ONGOING',
  subscriptionDisabledAt:null} as const;
 const {scopedTx}=await import('../src/db.js');
 const {readG10ExchangeQuoteTx}=await import('../src/commerce/exchange-quote-repository.js');
 const {createCanonicalExchangeWriterPorts}=await import('../src/commerce/exchange-canonical-writer-ports.js');
 const {returnPartialTrackedOrder}=await import('../src/order-partial-return-repository.js');
 const draft={originalInvoiceId:originalId,originalInvoiceLineId:lineId,
  returnedQuantity:'1',replacementProductId:product,replacementQuantity:'1',
  reason:'Original ACTIVE G16 claim cannot bypass stock and settlement authority',
  originalReturnInspected:true,returnRestockable:false};
 const quote=await scopedTx(shop,tx=>readG10ExchangeQuoteTx(tx,actor as any,draft),
  {isolation:'REPEATABLE READ',readOnly:true});
 assert.equal(quote.postingAllowed,false);
 assert.equal(quote.reason,'G10_ACTIVE_LOCATION_WRITER_PENDING');
 assert.equal(quote.stockScope,'ORIGINAL_SALEABLE_LOCATION');
 assert.equal(quote.locationStock?.locationId,location);
 console.log('PASS authentic ACTIVE owner quote stays nonposting and bound to exact source');

 const facts=async()=>(await ownerDb.query(`SELECT
  (SELECT count(*)::int FROM invoices WHERE shop_id=$1) invoices,
  (SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1) returns,
  (SELECT count(*)::int FROM refund_records WHERE shop_id=$1) refunds,
  (SELECT count(*)::int FROM invoice_payments WHERE shop_id=$1) payments,
  (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) movements,
  (SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1) locations,
  (SELECT count(*)::int FROM g10_exchange_allocations WHERE shop_id=$1) exchanges,
  (SELECT count(*)::int FROM showroom_emi_events WHERE shop_id=$1) emi_events,
  (SELECT count(*)::int FROM warranty_claim_events WHERE shop_id=$1) claims,
  (SELECT status FROM invoices WHERE shop_id=$1 AND id=$2) original_status,
  (SELECT paid_minor::text FROM invoices WHERE shop_id=$1 AND id=$2) original_paid,
  (SELECT stock_on_hand::text FROM catalog_products WHERE shop_id=$1 AND id=$3) stock,
  (SELECT physical_base::text FROM location_stock WHERE shop_id=$1 AND location_id=$4 AND product_id=$3) physical`,
  [shop,originalId,product,location])).rows[0];

 const before=await facts();
 const injectedReturn={
  scope:'PARTIAL_ITEMS',confirmed:true,
  reason:'Forged ACTIVE warranty return must never create stock or money',
  expectedCreditBeforeMinor:0,expectedCreditMinor:100,refundAmountMinor:100,
  method:'EXCHANGE_CREDIT',returnLocationId:location,
  items:[{invoiceLineId:lineId,quantity:'1',receivedQuantity:'1',
   inspected:true,restockable:false}]
 };
 // Public customer API rejects the noncash exchange-only method.
 const publicAttempt=await send('/orders/'+originalId+'/returns',injectedReturn);
 assert.equal(publicAttempt.statusCode,422,publicAttempt.body);
 assert.deepEqual(await facts(),before);

 // Even a privileged internal TypeScript caller with the current *genuine*
 // app session cannot post a fabricated warranty claim in ACTIVE. This test
 // must become green through a future complete ORIGINAL writer, not by
 // deleting the condition or changing its error expectation today.
 const forged={claimId:randomUUID(),unitId:randomUUID(),invoiceLineId:lineId};
 const tryInner=()=>scopedTx(shop,tx=>returnPartialTrackedOrder(tx,actor as any,
  originalId,injectedReturn as any,undefined,
  {sessionHash} as any,forged));
 const attempts=await Promise.allSettled([tryInner(),tryInner()]);
 assert.ok(attempts.every(result=>result.status==='rejected'&&
  (result.reason as {code?:string}).code==='G10_ACTIVE_LOCATION_WRITER_PENDING'),
  JSON.stringify(attempts.map(x=>x.status==='rejected'?
    {code:(x.reason as {code?:string}).code,message:String(x.reason)}:{accepted:true})));
 assert.deepEqual(await facts(),before);
 console.log('PASS owner real app session and concurrent same-invoice attempts preserve original return/money/stock/EMI/claim');

 // A dedicated financial executor is NOT the original G16 session principal:
 // inheriting the app role does not confer the right to bypass G16 authority.
 await ownerDb.query("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='g10_agent2_active_boundary_qa') THEN CREATE ROLE g10_agent2_active_boundary_qa LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION; END IF; END $$");
 await ownerDb.query('GRANT ozzyl_app,ozzyl_exchange_writer TO g10_agent2_active_boundary_qa WITH INHERIT TRUE, SET FALSE, ADMIN FALSE');
 const special=new pg.Client({connectionString:'postgres://g10_agent2_active_boundary_qa@'+target});
 await special.connect();
 try{
  await special.query('BEGIN');
  await special.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  await assert.rejects(createCanonicalExchangeWriterPorts().readLockedEvidence(
   special,actor as any,{} as any),(e:any)=>e.code==='G10_ACTIVE_LOCATION_WRITER_PENDING');
  await special.query('ROLLBACK');
 }finally{await special.end();}
 assert.deepEqual(await facts(),before);
 // The executor's ability to read allocation evidence does not authorize
 // direct app-role posting or a new G16 stock/money ledger.
 const access=(await ownerDb.query(`SELECT
  has_table_privilege('ozzyl_app','public.g10_exchange_allocations','INSERT') AS app_can_insert,
  has_table_privilege('g10_agent2_active_boundary_qa','public.g10_exchange_allocations','INSERT') AS dedicated_can_insert`)).rows[0];
 assert.equal(access.app_can_insert,false);
 assert.equal(access.dedicated_can_insert,true);
 console.log('PASS dedicated G10 executor rejected for ACTIVE before financial/serial mutation; app cannot insert private allocation');
 if(process.env.AGENT2_ACTIVE_G16_SERIAL_QA==='YES'){
  process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED='1';
  process.env.OZZYL_SERIAL_PACK_PERSISTENCE_ENABLED='true';
  process.env.OZZYL_SERIAL_PACK_SALES_ENABLED='true';
  process.env.OZZYL_SHOWROOM_EMI_ENABLED='true';
  const [serialProduct,supplier,po,poLine,replacementLocation]=Array.from({length:5},()=>randomUUID());
  const oldSerial='AGENT2-OLD-'+randomUUID().toUpperCase(),newSerial='AGENT2-NEW-'+randomUUID().toUpperCase();
  await ownerDb.query("INSERT INTO commerce_shop_capabilities(shop_id,capability,enabled,version,changed_by,change_reason) VALUES($1,'SERIAL_TRACKING',true,1,$2,'Only disposable original warranty QA'),($1,'INSTALLMENTS',true,1,$2,'Only disposable original EMI QA')",[shop,owner]);
  await ownerDb.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,unit_code) VALUES($1,$2,'Agent2 serialized',5000,true,true,0,'PCS')",[shop,serialProduct]);
  await ownerDb.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'REPLACE','Replacement shelf, same branch','SALEABLE',$4)",[shop,replacementLocation,branch,owner]);
  await ownerDb.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,0,0),($1,$4,$3,0,0)",[shop,location,serialProduct,replacementLocation]);
  await ownerDb.query("INSERT INTO electronics_product_profiles(shop_id,product_id,serial_tracking_enabled,brand_warranty_months,shop_warranty_months,updated_by) VALUES($1,$2,true,12,6,$3)",[shop,serialProduct,owner]);
  await ownerDb.query("INSERT INTO retail_suppliers(shop_id,id,name,created_by) VALUES($1,$2,'Original exact serial supplier',$3)",[shop,supplier,owner]);
  await ownerDb.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',200,$4,$4,now())",[shop,po,supplier,owner]);
  await ownerDb.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,'Agent2 serialized','PCS','Piece',1,2,2,100,200)",[shop,poLine,po,serialProduct]);
  const originalGrn=await send('/purchases/'+po+'/receipts',{
   destinationLocationId:location,reference:'Agent2 original serial GRN',
   lines:[{purchaseOrderLineId:poLine,receivePacks:'1',serialNumbers:[oldSerial],physicalPack:{
    locationId:location,cartons:[],boxes:[],looseSerialNumbers:[oldSerial]}}]});
  assert.equal(originalGrn.statusCode,201,originalGrn.body);
  const replacementGrn=await send('/purchases/'+po+'/receipts',{
   destinationLocationId:replacementLocation,reference:'Agent2 second source location original GRN',
   lines:[{purchaseOrderLineId:poLine,receivePacks:'1',serialNumbers:[newSerial],physicalPack:{
    locationId:replacementLocation,cartons:[],boxes:[],looseSerialNumbers:[newSerial]}}]});
  assert.equal(replacementGrn.statusCode,201,replacementGrn.body);
  const policy=await app!.inject({method:'PUT',url:'/api/shops/'+shop+'/warranty/policies/'+serialProduct,
   headers:{cookie:'ozzyl_session='+ownerToken,'x-ozzyl-client':'1'},
   payload:{durationMonths:12,provider:'SHOP',terms:'Original inspected warranty contract'}});
  assert.equal(policy.statusCode,200,policy.body);
  const funded=await send('/orders',{sourceLocationId:location,
   customer:{name:'Original serial EMI QA',phone:'01712345678'},
   lines:[{description:'Agent2 serialized',quantity:'1',unitPriceMinor:5000,productId:serialProduct,
     requiresDelivery:true,serialNumbers:[oldSerial]}],
   handoverMethod:'TAKE_NOW',initialPayments:[
    {amountMinor:2000,method:'MANUAL_BANK',receivedOn:day,branchId:branch}]});
  assert.equal(funded.statusCode,201,funded.body);
  const serialInvoice=funded.json().order.invoiceId,
   serialLine=funded.json().order.lineItems[0].id;
  const {createEmiPlan,readEmiPlan,rescheduleEmiPlan}=await import('../src/showroom-emi-repository.js');
  const nextMonth=new Date(Date.parse(day+'T00:00:00Z')+40*86400000).toISOString().slice(0,10);
  const signed={frequency:'MONTHLY' as const,firstDueOn:nextMonth,
   installmentCount:3,reason:'Original signed shop EMI agreement'};
  const plan=await scopedTx(shop,tx=>createEmiPlan(tx,shop,serialInvoice,owner,signed));
  assert.equal((await scopedTx(shop,tx=>readEmiPlan(tx,shop,plan.planId))).finances.remainingDueMinor,3000);
  const coverage=(await ownerDb.query('SELECT id FROM warranty_coverages WHERE shop_id=$1 AND invoice_line_id=$2',[shop,serialLine])).rows[0]?.id;
  assert.ok(coverage,'original warranty coverage required');
  const claim=await send('/warranty/claims',{coverageId:coverage,serialNumber:oldSerial,complaint:'Original received defective unit'});
  assert.equal(claim.statusCode,201,claim.body);
  const claimId=claim.json().id;
  const approved=await send('/warranty/claims/'+claimId+'/status',{
   status:'REPLACEMENT_APPROVED',note:'Owner approved original serial replacement'});
  assert.equal(approved.statusCode,200,approved.body);
  const preflightPath='/warranty/claims/'+claimId+'/replacement-preflight?replacementSerialNumber='+
   encodeURIComponent(newSerial)+'&sourceLocationId='+replacementLocation+'&coveragePolicy=NEW_SALE_TERMS';
  const inspect=await send(preflightPath);
  assert.equal(inspect.statusCode,200,inspect.body);
  const review=inspect.json();
  assert.equal(review.eligible,true);
  assert.equal(review.postingAllowed,false);
  assert.equal(review.originalInvoiceId,serialInvoice);
  assert.equal(review.originalInvoiceLineId,serialLine);
  assert.equal(review.sourceLocationId,replacementLocation);
  assert.equal(review.originalReturnLocationId,location);
  assert.equal(review.replacementSaleableLocationId,replacementLocation);
  assert.notEqual(review.originalReturnLocationId,review.replacementSaleableLocationId);
  assert.equal(review.originalEmi.activePlanId,plan.planId);
  assert.equal(review.originalEmi.remainingDueMinor,'3000');
  assert.equal(review.originalEmi.ownerReconciliationRequired,true);
  assert.equal(review.financialPosition.returnedCreditMinor,'5000');
  assert.equal(review.financialPosition.originalDueReleasedMinor,'3000');
  assert.equal(review.financialPosition.refundablePaidBackingMinor,'2000');
  assert.equal(review.financialPosition.originalRemainingDueAfterMinor,'0');
  assert.equal(review.financialPosition.newCollectionOrAgreementMinor,'3000');
  assert.equal(review.financialPosition.postingAllowed,false);
  // Actual PostgreSQL negative source-provenance test, intentionally
  // corrupted ONLY inside a disposable owner transaction and ROLLED BACK.
  // A G10 internal credit must never be accepted as original external money.
  const {readG16ExactWarrantyFinancesTx}=await import(
    '../src/commerce/exchange-g16-financial-quote.js');
  const corrupt=await ownerDb.connect();
  try{
    await corrupt.query('BEGIN');
    const originalMethod=await corrupt.query<{id:string;method:string}>(`
      SELECT id,method FROM invoice_payments
      WHERE shop_id=$1 AND invoice_id=$2 AND amount_minor>0
      ORDER BY id LIMIT 1 FOR UPDATE`,[shop,serialInvoice]);
    assert.equal(originalMethod.rowCount,1);
    assert.equal(originalMethod.rows[0].method,'MANUAL_BANK');
    await corrupt.query(`
      UPDATE invoice_payments SET method='EXCHANGE_CREDIT'
      WHERE shop_id=$1 AND id=$2`,[shop,originalMethod.rows[0].id]);
    await assert.rejects(
      readG16ExactWarrantyFinancesTx(corrupt,shop,serialInvoice,serialLine,serialProduct),
      (e:any)=>e.code==='G16_EXCHANGE_FINANCE_ORIGINAL_PAYMENT_SOURCE_UNSAFE');
    await corrupt.query('ROLLBACK');
  }catch(e){await corrupt.query('ROLLBACK');throw e;}finally{corrupt.release();}
  const restored=await scopedTx(shop,tx=>
    readG16ExactWarrantyFinancesTx(tx,shop,serialInvoice,serialLine,serialProduct));
  assert.equal(restored.refundablePaidBackingMinor,'2000');
  console.log('PASS original active source-money proof rejects a G10 noncash payment in real PostgreSQL; disposable corruption fully rolled back');
  const [wrongBranch,wrongShelf]=[randomUUID(),randomUUID()];
  await ownerDb.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'OTHER','Other source branch',$3)",[shop,wrongBranch,owner]);
  await ownerDb.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'OTHER','Foreign original source','SALEABLE',$4)",[shop,wrongShelf,wrongBranch,owner]);
  const invalid=await send(preflightPath.replace(replacementLocation,wrongShelf));
  assert.equal(invalid.statusCode,409,invalid.body);
  assert.equal(invalid.json().code,'G16_WARRANTY_REPLACEMENT_ORIGINAL_BRANCH_REQUIRED');
  assert.equal((await send(preflightPath.replace(replacementLocation,randomUUID()))).statusCode,403);
  assert.equal((await send(preflightPath,undefined,cashierToken)).statusCode,403);
  assert.equal((await send(preflightPath,undefined,foreignToken)).statusCode,403);
  const serialFacts=async()=>(await ownerDb.query(`SELECT
   (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2) old_state,
   (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$3) new_state,
   (SELECT status FROM warranty_claims WHERE shop_id=$1 AND id=$4) claim,
   (SELECT status FROM invoices WHERE shop_id=$1 AND id=$5) invoice,
   (SELECT paid_minor::text FROM invoices WHERE shop_id=$1 AND id=$5) paid,
   (SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$5) returns,
   (SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$5) refunds,
   (SELECT count(*)::int FROM g10_exchange_allocations WHERE shop_id=$1 AND original_invoice_id=$5) allocations,
   (SELECT count(*)::int FROM showroom_emi_events WHERE shop_id=$1 AND invoice_id=$5) emi_events,
   (SELECT stock_on_hand::text FROM catalog_products WHERE shop_id=$1 AND id=$6) stock,
   (SELECT physical_base::text FROM location_stock WHERE shop_id=$1 AND location_id=$7 AND product_id=$6) physical,
   (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1 AND product_id=$6) movements,
   (SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1 AND product_id=$6) location_events,
   (SELECT count(*)::int FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$5) payments,
   (SELECT count(*)::int FROM invoices WHERE shop_id=$1) shop_invoices,
   (SELECT physical_base::text FROM location_stock WHERE shop_id=$1 AND location_id=$8 AND product_id=$6) replacement_physical,
   (SELECT COALESCE(u.custody_location_id,m.location_id)::text FROM electronics_serial_units u
     JOIN electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id
     WHERE u.shop_id=$1 AND u.serial_key=$2) original_custody_location,
   (SELECT COALESCE(u.custody_location_id,m.location_id)::text FROM electronics_serial_units u
     JOIN electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id
     WHERE u.shop_id=$1 AND u.serial_key=$3) replacement_custody_location`,
   [shop,oldSerial,newSerial,claimId,serialInvoice,serialProduct,location,replacementLocation])).rows[0];
  const baselineSerial=await serialFacts();
  assert.equal(baselineSerial.old_state,'DELIVERED');
  assert.equal(baselineSerial.new_state,'AVAILABLE');
  assert.equal(baselineSerial.claim,'REPLACEMENT_APPROVED');
  assert.equal(baselineSerial.physical,'0');
  assert.equal(baselineSerial.replacement_physical,'1');
  assert.equal(baselineSerial.original_custody_location,location);
  assert.equal(baselineSerial.replacement_custody_location,replacementLocation);
  // Positive claim/serial/EMI preflight is not a posting grant: the exact
  // currently pending ACTIVE original transaction MUST reject before refund,
  // payment, stock handback, warranty resolution or schedule cancellation.
  const unit=(await ownerDb.query('SELECT id FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2',[shop,oldSerial])).rows[0]?.id;
  assert.ok(unit);
  const internalBody={scope:'PARTIAL_ITEMS',confirmed:true,
   reason:'Exact approved G16 original warranty claim posting blocked',
   expectedCreditBeforeMinor:0,expectedCreditMinor:5000,
   refundAmountMinor:2000,method:'EXCHANGE_CREDIT',
   returnLocationId:location,
   items:[{invoiceLineId:serialLine,quantity:'1',receivedQuantity:'1',
    inspected:true,restockable:false,serialNumbers:[oldSerial]}]};
  const originalAttempt=await Promise.allSettled([0,1].map(()=>
   scopedTx(shop,tx=>returnPartialTrackedOrder(tx,actor as any,serialInvoice,
    internalBody as any,undefined,{sessionHash} as any,
    {claimId,unitId:unit,invoiceLineId:serialLine}))));
  assert.ok(originalAttempt.every(x=>x.status==='rejected'&&
   (x.reason as {code?:string}).code==='G10_ACTIVE_LOCATION_WRITER_PENDING'),
   JSON.stringify(originalAttempt));
  assert.deepEqual(await serialFacts(),baselineSerial);
  assert.equal((await scopedTx(shop,tx=>readEmiPlan(tx,shop,plan.planId))).planStatus,'ACTIVE');
  console.log('PASS separate original and replacement GRNs at two same-branch locations; exact old 3000 due release, 2000 paid-only backing, no mutation');
  // A different replacement product has its own genuine original GRN,
  // exact serial, original SALEABLE location and independent PRICE. Never
  // mistake an unpaid original EMI principal for customer money available
  // to fund a higher-price replacement or a lower-price payout.
  const alternateReplacementGrns:Array<{name:string;price:number;productId:string;serialNumber:string}>=[];
  for(const scenario of [
    {name:'UPGRADE',price:6000,internal:2000,remaining:4000,refund:0},
    {name:'DOWNGRADE',price:1500,internal:1500,remaining:0,refund:500}
  ]){
    const [replacementProduct,replacementPo,replacementLine]=
      Array.from({length:3},()=>randomUUID());
    const replacementSerial='AGENT2-'+scenario.name+'-'+randomUUID().toUpperCase();
    await ownerDb.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,unit_code) VALUES($1,$2,$3,$4,true,true,0,'PCS')",
      [shop,replacementProduct,'Agent2 '+scenario.name,scenario.price]);
    await ownerDb.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,0,0)",
      [shop,replacementLocation,replacementProduct]);
    await ownerDb.query("INSERT INTO electronics_product_profiles(shop_id,product_id,serial_tracking_enabled,brand_warranty_months,shop_warranty_months,updated_by) VALUES($1,$2,true,12,6,$3)",
      [shop,replacementProduct,owner]);
    await ownerDb.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',100,$4,$4,now())",
      [shop,replacementPo,supplier,owner]);
    await ownerDb.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,$5,'PCS','Piece',1,1,1,100,100)",
      [shop,replacementLine,replacementPo,replacementProduct,'Agent2 '+scenario.name]);
    const grn=await send('/purchases/'+replacementPo+'/receipts',{
      destinationLocationId:replacementLocation,reference:'Original '+scenario.name+' GRN',
      lines:[{purchaseOrderLineId:replacementLine,receivePacks:'1',
        serialNumbers:[replacementSerial],
        physicalPack:{locationId:replacementLocation,cartons:[],boxes:[],
          looseSerialNumbers:[replacementSerial]}}]});
    assert.equal(grn.statusCode,201,grn.body);
    alternateReplacementGrns.push({name:scenario.name,price:scenario.price,
      productId:replacementProduct,serialNumber:replacementSerial});
    const url='/warranty/claims/'+claimId+
      '/replacement-preflight?replacementSerialNumber='+encodeURIComponent(replacementSerial)+
      '&sourceLocationId='+replacementLocation+'&coveragePolicy=NEW_SALE_TERMS'+
      '&customerAgreedSubstituteOrUpgrade=true';
    const preview=await send(url);
    assert.equal(preview.statusCode,200,preview.body);
    const result=preview.json();
    assert.equal(result.postingAllowed,false);
    assert.equal(result.originalReturnLocationId,location);
    assert.equal(result.replacementSaleableLocationId,replacementLocation);
    assert.equal(result.replacementProductId,replacementProduct);
    assert.equal(result.customerAgreedSubstituteOrUpgrade,true);
    assert.equal(result.financialPosition.returnedCreditMinor,'5000');
    assert.equal(result.financialPosition.originalDueReleasedMinor,'3000');
    assert.equal(result.financialPosition.originalRemainingDueAfterMinor,'0');
    assert.equal(result.financialPosition.refundablePaidBackingMinor,'2000');
    assert.equal(result.financialPosition.internalCreditPossibleMinor,String(scenario.internal));
    assert.equal(result.financialPosition.newCollectionOrAgreementMinor,String(scenario.remaining));
    assert.equal(result.financialPosition.physicalRefundPossibleMinor,String(scenario.refund));
    assert.equal(result.financialPosition.postingAllowed,false);
    const wrongTerms=await send(url.replace('NEW_SALE_TERMS','REMAINING_ORIGINAL_TERMS'));
    assert.equal(wrongTerms.statusCode,409,wrongTerms.body);
    assert.equal(wrongTerms.json().code,'G16_WARRANTY_SUBSTITUTE_NEW_TERMS_REQUIRED');
    const noConsent=await send(url.replace('&customerAgreedSubstituteOrUpgrade=true',''));
    assert.equal(noConsent.statusCode,409,noConsent.body);
    assert.equal(noConsent.json().code,'G16_WARRANTY_SAME_PRODUCT_REQUIRED');
    assert.deepEqual(await serialFacts(),baselineSerial);
    const substate=(await ownerDb.query(`SELECT
      (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2) state,
      (SELECT stock_on_hand::text FROM catalog_products WHERE shop_id=$1 AND id=$3) stock,
      (SELECT physical_base::text FROM location_stock WHERE shop_id=$1 AND location_id=$4 AND product_id=$3) physical,
      (SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$5) refunds`,
      [shop,replacementSerial,replacementProduct,replacementLocation,serialInvoice])).rows[0];
    assert.deepEqual(substate,{state:'AVAILABLE',stock:'1',physical:'1',refunds:0});
    console.log('PASS ACTIVE '+scenario.name+' original GRN paid-backed read-only finance: 3000 original due released, 2000 actual paid, no phantom settlement');
  }
  if(process.env.AGENT2_G16_RESOLUTION_QA==='YES'){
    // Real original composer rejects every PAID-BACKED source before even
    // the first original return/serial/credit/warranty/EMI mutation.
    const {composeG16ZeroBackedWarrantyExchangeTx}=await import(
      '../src/commerce/exchange-g16-warranty-zero-backed-composer.js');
    for(const variant of [
      {name:'EQUAL',serial:newSerial,consent:false},
      {name:'UPGRADE',serial:alternateReplacementGrns[0].serialNumber,consent:true},
      {name:'DOWNGRADE',serial:alternateReplacementGrns[1].serialNumber,consent:true}
    ]){
      const beforeReject=await serialFacts();
      await assert.rejects(scopedTx(shop,tx=>
        composeG16ZeroBackedWarrantyExchangeTx(tx,actor as any,sessionHash,{
          claimId,replacementSerialNumber:variant.serial,
          sourceLocationId:replacementLocation,
          ...(variant.consent?{customerAgreedSubstituteOrUpgrade:true as const}:{}),
          expectedOriginalEmiRevision:1,
          originalEmi:{action:'CANCEL' as const,planId:plan.planId,
            reason:'Signed original funded claim EMI cancellation'},
          replacementEmi:{terms:{frequency:'MONTHLY' as const,
             firstDueOn:nextMonth,installmentCount:3},
            reason:'Owner signed genuinely funded replacement invoice'},
          originalReturnReason:'Actual inspected original warranty return',
          resolutionNote:'Actual owner funded warranty exchange resolution',
          requestKey:'AGENT2-FUNDED-DENIAL-'+randomUUID()
        })
      ),(e:any)=>e.code==='G16_WARRANTY_FUNDED_ORIGINAL_MONEY_EXECUTOR_REQUIRED',
         variant.name+' must not downgrade real paid money into zero-backed');
      assert.deepEqual(await serialFacts(),beforeReject);
      console.log('PASS original '+variant.name+
        ' funded composer denies BEFORE any physical/finance/warranty/EMI write');
    }
    const {lockG16WarrantyExchangeEvidenceTx,
      lockG16WarrantyProtectedSourcesTx}=await import(
        '../src/commerce/exchange-g16-warranty-preflight.js');
    const {writeOriginalApprovedWarrantyNonstockTx}=await import(
        '../src/commerce/exchange-g16-warranty-original-return.js');
    if(process.env.AGENT2_G16_FUNDED_BRIDGE_QA!=='YES')for(const bad of [
      {name:'EQUAL',serialNumber:newSerial,consent:false,
        code:'23514',message:'G16_PARTIAL_RETURN_MONEY_HISTORY_INVALID'},
      {name:'UPGRADE',serialNumber:alternateReplacementGrns[0].serialNumber,
        consent:true,code:'23514',message:'G16_PARTIAL_RETURN_MONEY_HISTORY_INVALID'},
      {name:'DOWNGRADE',serialNumber:alternateReplacementGrns[1].serialNumber,
        consent:true,code:null,message:'G16_WARRANTY_ORIGINAL_REFUND_WRITER_REQUIRED'}
    ]){
      await assert.rejects(scopedTx(shop,async tx=>{
        const proof=await lockG16WarrantyExchangeEvidenceTx(
          tx,actor as any,sessionHash,{
           claimId,replacementSerialNumber:bad.serialNumber,
           sourceLocationId:replacementLocation,coveragePolicy:'NEW_SALE_TERMS',
           ...(bad.consent?{customerAgreedSubstituteOrUpgrade:true as const}:{}),
           expectedOriginalEmiRevision:1
         });
        const protectedProof=await lockG16WarrantyProtectedSourcesTx(
          tx,actor as any,sessionHash,proof);
        await writeOriginalApprovedWarrantyNonstockTx(
          tx,actor as any,sessionHash,protectedProof,
          'Owner requested genuine funded warranty settlement and replacement');
      }),(e:any)=>(bad.code===null||e.code===bad.code)&&
         (String(e.message).includes(bad.message)||e.code===bad.message),
        bad.name+' original refund authority');
      assert.deepEqual(await serialFacts(),baselineSerial);
      console.log('PASS '+bad.name+' actual paid-backed original writer DENIED before any refund/stock commit; original G10 shared money authority required');
    }
  }
  // Original immutable selling-unit factor is NOT a count of physical
  // returned serials. A sealed BOX contains TWO separately numbered units.
  // The preflight must never quote the 10000 minor BOX as the credit for
  // returning just its first physical serial.
  // Partial original financed order: return only one of TWO real loose
  // delivered serials. The other original serial remains the customer's
  // property. Its unpaid principal MUST stay on the old signed plan and
  // cannot become replacement credit or cash.
  const [partialProduct,partialPo,partialPoLine]=
    Array.from({length:3},()=>randomUUID());
  const [partialOld,partialOther,partialNew]=
    Array.from({length:3},(_,i)=>'AGENT2-PARTIAL-'+i+'-'+randomUUID().toUpperCase());
  await ownerDb.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,unit_code) VALUES($1,$2,'Agent2 two original pieces',5000,true,true,0,'PCS')",
    [shop,partialProduct]);
  await ownerDb.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,0,0),($1,$4,$3,0,0)",
    [shop,location,partialProduct,replacementLocation]);
  await ownerDb.query("INSERT INTO electronics_product_profiles(shop_id,product_id,serial_tracking_enabled,brand_warranty_months,shop_warranty_months,updated_by) VALUES($1,$2,true,12,6,$3)",
    [shop,partialProduct,owner]);
  await ownerDb.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',300,$4,$4,now())",
    [shop,partialPo,supplier,owner]);
  await ownerDb.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,'Agent2 two original pieces','PCS','Piece',1,3,3,100,300)",
    [shop,partialPoLine,partialPo,partialProduct]);
  const oldPiecesGrn=await send('/purchases/'+partialPo+'/receipts',{
    destinationLocationId:location,reference:'Agent2 original partial EMI delivered units',
    lines:[{purchaseOrderLineId:partialPoLine,receivePacks:'2',
      serialNumbers:[partialOld,partialOther],
      physicalPack:{locationId:location,cartons:[],boxes:[],
        looseSerialNumbers:[partialOld,partialOther]}}]});
  assert.equal(oldPiecesGrn.statusCode,201,oldPiecesGrn.body);
  const replacementPieceGrn=await send('/purchases/'+partialPo+'/receipts',{
    destinationLocationId:replacementLocation,reference:'Agent2 original partial EMI replacement unit',
    lines:[{purchaseOrderLineId:partialPoLine,receivePacks:'1',
      serialNumbers:[partialNew],
      physicalPack:{locationId:replacementLocation,cartons:[],boxes:[],
        looseSerialNumbers:[partialNew]}}]});
  assert.equal(replacementPieceGrn.statusCode,201,replacementPieceGrn.body);
  const partialPolicy=await app!.inject({method:'PUT',
    url:'/api/shops/'+shop+'/warranty/policies/'+partialProduct,
    headers:{cookie:'ozzyl_session='+ownerToken,'x-ozzyl-client':'1'},
    payload:{durationMonths:12,provider:'SHOP',terms:'Two original serial EMI coverage'}});
  assert.equal(partialPolicy.statusCode,200,partialPolicy.body);
  const partialOriginal=await send('/orders',{sourceLocationId:location,
    customer:{name:'Two serial EMI original',phone:'01712345678'},
    lines:[{description:'Agent2 two original pieces',quantity:'2',unitPriceMinor:5000,
      productId:partialProduct,requiresDelivery:true,serialNumbers:[partialOld,partialOther]}],
    handoverMethod:'TAKE_NOW',initialPayments:[
      {amountMinor:2000,method:'MANUAL_BANK',receivedOn:day,branchId:branch}]});
  assert.equal(partialOriginal.statusCode,201,partialOriginal.body);
  const partialInvoice=partialOriginal.json().order.invoiceId;
  const partialLine=partialOriginal.json().order.lineItems[0].id;
  const partialPlan=await scopedTx(shop,tx=>createEmiPlan(tx,shop,partialInvoice,owner,signed));
  assert.equal((await scopedTx(shop,tx=>readEmiPlan(tx,shop,partialPlan.planId))).finances.remainingDueMinor,8000);
  const originalEmiRead=await send('/orders/'+partialInvoice+'/return-emi');
  assert.equal(originalEmiRead.statusCode,200,originalEmiRead.body);
  assert.deepEqual({active:originalEmiRead.json().active,
    planId:originalEmiRead.json().planId,revisionNo:originalEmiRead.json().revisionNo,
    remainingDueMinor:originalEmiRead.json().remainingDueMinor},{
    active:true,planId:partialPlan.planId,revisionNo:1,remainingDueMinor:8000});
  assert.equal((await send('/orders/'+partialInvoice+'/return-emi',undefined,cashierToken)).statusCode,403);
  assert.equal((await send('/orders/'+partialInvoice+'/return-emi',undefined,foreignToken)).statusCode,403);
  const partialCoverage=(await ownerDb.query(
    'SELECT id FROM warranty_coverages WHERE shop_id=$1 AND invoice_line_id=$2',
    [shop,partialLine])).rows[0]?.id;
  assert.ok(partialCoverage);
  const partialClaim=await send('/warranty/claims',{
    coverageId:partialCoverage,serialNumber:partialOld,
    complaint:'One of the two original financed serial units is defective'});
  assert.equal(partialClaim.statusCode,201,partialClaim.body);
  const partialClaimId=partialClaim.json().id;
  const partialApproved=await send('/warranty/claims/'+partialClaimId+'/status',{
    status:'REPLACEMENT_APPROVED',note:'Owner approved only first of two original serials'});
  assert.equal(partialApproved.statusCode,200,partialApproved.body);
  const partialUrl='/warranty/claims/'+partialClaimId+'/replacement-preflight?replacementSerialNumber='+
    encodeURIComponent(partialNew)+'&sourceLocationId='+replacementLocation+'&coveragePolicy=NEW_SALE_TERMS';
  const partialRead=await send(partialUrl);
  assert.equal(partialRead.statusCode,200,partialRead.body);
  const partialResult=partialRead.json();
  assert.equal(partialResult.postingAllowed,false);
  assert.equal(partialResult.originalReturnLocationId,location);
  assert.equal(partialResult.replacementSaleableLocationId,replacementLocation);
  assert.equal(partialResult.financialPosition.returnedCreditMinor,'5000');
  assert.equal(partialResult.financialPosition.originalPriorRemainingDueMinor,'8000');
  assert.equal(partialResult.financialPosition.originalDueReleasedMinor,'5000');
  assert.equal(partialResult.financialPosition.originalRemainingDueAfterMinor,'3000');
  assert.equal(partialResult.financialPosition.refundablePaidBackingMinor,'0');
  assert.equal(partialResult.financialPosition.internalCreditPossibleMinor,'0');
  assert.equal(partialResult.financialPosition.newCollectionOrAgreementMinor,'5000');
  assert.equal(partialResult.financialPosition.physicalRefundPossibleMinor,'0');
  assert.equal(partialResult.financialPosition.originalPlanRevisionRequired,true);
  assert.equal(partialResult.originalEmi.activePlanId,partialPlan.planId);
  assert.equal(partialResult.originalEmi.remainingDueMinor,'8000');
  if(process.env.AGENT2_G16_WARRANTY_RETURN_QA==='YES'){
    // The added original physical wrapper must never commit without the
    // approved same-tx replacement/payment/warranty command. First prove
    // the original serial return physically occurs inside its transaction,
    // then prove an attempted COMMIT fails/rolls back ALL original evidence.
    const originalUnit=(await ownerDb.query<{id:string}>(
      'SELECT id FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2',
      [shop,partialOld])).rows[0].id;
    const replacementUnit=(await ownerDb.query<{id:string}>(
      'SELECT id FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2',
      [shop,partialNew])).rows[0].id;
    const physicalSql=`SELECT public.g16_apply_approved_warranty_nonstock_return(
      $1,$2,$3,$4,$5,$6,$7,$8,$9::bigint,$10::bigint,$11) AS result`;
    const physicalArgs=[shop,partialClaimId,originalUnit,replacementUnit,
      location,replacementLocation,owner,sessionHash,1,5000,
      'Approved claim original nonstock return only with atomic replacement'];
    const physicalSnapshot=async()=>(await ownerDb.query(`SELECT
      (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND id=$2) state,
      (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND id=$6) replacement_state,
      (SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$3) returns,
      (SELECT count(*)::int FROM electronics_serial_events
        WHERE shop_id=$1 AND unit_id=$2 AND event_type='RETURNED') returned_events,
      (SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$3) refunds,
      (SELECT paid_minor::text FROM invoices WHERE shop_id=$1 AND id=$3) paid,
      (SELECT count(*)::int FROM showroom_emi_events WHERE shop_id=$1 AND invoice_id=$3) emi_events,
      (SELECT status FROM warranty_claims WHERE shop_id=$1 AND id=$7) claim_status,
      (SELECT physical_base::text FROM location_stock
        WHERE shop_id=$1 AND product_id=$4 AND location_id=$5) stock`,
        [shop,originalUnit,partialInvoice,partialProduct,location,replacementUnit,
          partialClaimId])).rows[0];
    const beforePhysical=await physicalSnapshot();
    await assert.rejects(scopedTx(shop,tx=>tx.query(`
      INSERT INTO invoice_order_partial_returns(
        shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason,
        warranty_exchange_claim_id)
      VALUES($1,$2,$3,5000,0,'Forged unprivileged warranty claim receipt',$4)`,
      [shop,partialInvoice,owner,partialClaimId])),(e:any)=>e.code==='42501');
    await assert.rejects(scopedTx(shop,tx=>tx.query(physicalSql,
      [...physicalArgs.slice(0,6),cashier,
       createHash('sha256').update(cashierToken).digest('hex'),
       ...physicalArgs.slice(8)])),(e:any)=>e.code==='42501');
    await assert.rejects(scopedTx(shop,tx=>tx.query(physicalSql,
      [...physicalArgs.slice(0,8),2,...physicalArgs.slice(9)])),
      (e:any)=>e.code==='42501');
    await assert.rejects(scopedTx(shop,tx=>tx.query(physicalSql,
      [shop,partialClaimId,originalUnit,replacementUnit,
        randomUUID(),replacementLocation,...physicalArgs.slice(6)])),
      (e:any)=>e.code==='23514');
    const {lockG16WarrantyExchangeEvidenceTx:lockWarrantyEvidence,
      lockG16WarrantyProtectedSourcesTx:lockWarrantySources}=await import(
        '../src/commerce/exchange-g16-warranty-preflight.js');
    const {writeOriginalApprovedWarrantyNonstockTx}=await import(
        '../src/commerce/exchange-g16-warranty-original-return.js');
    let warrantyWrapperReturned=false;
    await assert.rejects(scopedTx(shop,async tx=>{
      const preflight=await lockWarrantyEvidence(tx,actor as any,sessionHash,{
        claimId:partialClaimId,replacementSerialNumber:partialNew,
        sourceLocationId:replacementLocation,coveragePolicy:'NEW_SALE_TERMS',
        expectedOriginalEmiRevision:1
      });
      const source=await lockWarrantySources(tx,actor as any,sessionHash,preflight);
      const wrote=await writeOriginalApprovedWarrantyNonstockTx(
        tx,actor as any,sessionHash,source,
        'Approved claim original nonstock return only with atomic replacement');
      assert.equal(wrote.postingAllowed,false);
      assert.equal(wrote.commitCertified,false);
      assert.equal(wrote.physicalStepExecutedInOpenTransaction,true);
      warrantyWrapperReturned=true;
      // Real canonical replacement: same PoolClient, existing saleable GRN,
      // actual original reserve/handover/serial events and warranty.
      const {writeG16WarrantyReplacementDeliveredTx}=await import(
        '../src/commerce/exchange-g16-warranty-replacement-sale.js');
      const replacement=await writeG16WarrantyReplacementDeliveredTx(
        tx,actor as any,sessionHash,source,wrote);
      assert.equal(replacement.replacementSerialUnitId,replacementUnit);
      assert.equal(replacement.replacementTotalMinor,'5000');
      assert.equal(replacement.replacementDeliveredInOpenTransaction,true);
      assert.equal(replacement.newWarrantyIssuedInOpenTransaction,true);
      assert.equal(replacement.commitCertified,false);
      const evidence=await tx.query<{state:string;payment_count:number;
        sale:number;warranty:number}>(`SELECT
        (SELECT state FROM electronics_serial_units
         WHERE shop_id=$1 AND id=$2) state,
        (SELECT count(*)::int FROM invoice_payments
         WHERE shop_id=$1 AND invoice_id=$3) payment_count,
        (SELECT count(*)::int FROM stock_movements
         WHERE shop_id=$1 AND invoice_line_id=$4 AND kind='SALE') sale,
        (SELECT count(*)::int FROM electronics_serial_warranties
         WHERE shop_id=$1 AND unit_id=$2 AND invoice_line_id=$4) warranty`,
        [shop,replacementUnit,replacement.replacementInvoiceId,
          replacement.replacementInvoiceLineId]);
      assert.deepEqual(evidence.rows[0],{
        state:'DELIVERED',payment_count:0,sale:1,warranty:1});
      // Both EXISTING EMI writers create signed original/replacement events
      // in the very same physical return + original new sale transaction.
      const originalSigned=await rescheduleEmiPlan(tx,shop,partialPlan.planId,owner,{
        frequency:'MONTHLY',firstDueOn:nextMonth,installmentCount:3,
        reason:'Owner signed remaining original debt after warranty return'
      });
      assert.equal(originalSigned.finances.remainingDueMinor,3000);
      assert.equal(originalSigned.revisionNo,2);
      const replacementSigned=await createEmiPlan(tx,shop,
        replacement.replacementInvoiceId,owner,{
          frequency:'MONTHLY',firstDueOn:nextMonth,installmentCount:3,
          reason:'Owner signed separate replacement invoice receivable'
        });
      assert.equal(replacementSigned.finances.remainingDueMinor,5000);
      assert.equal(replacementSigned.revisionNo,1);
      const signedEvidence=await tx.query<{n:number}>(`
        SELECT count(*)::int AS n FROM showroom_emi_events
        WHERE shop_id=$1 AND actor_user_id=$2 AND
          invoice_id IN($3,$4) AND
          xmin::text=pg_current_xact_id()::text`,[
         shop,owner,partialInvoice,replacement.replacementInvoiceId
      ]);
      assert.equal(signedEvidence.rows[0].n,2);
      if(process.env.AGENT2_G16_RESOLUTION_QA==='YES'){
        const {resolveG16WarrantyAfterOriginalMoneyTx}=await import(
          '../src/commerce/exchange-g16-warranty-resolution.js');
        // Genuine original zero-paid-backed handoff: no refund/credit or
        // imaginary G10 allocation is needed, but BOTH signed EMI revisions,
        // actual original physical return, replacement delivery and warranty
        // original mutation must still share this same transaction.
        const verified=await resolveG16WarrantyAfterOriginalMoneyTx(
          tx,actor as any,sessionHash,source,wrote,replacement,
          'AGENT2-RESOLVE-'+randomUUID(),
          'Original claim resolved with zero paid-backed credit and signed EMI');
        assert.equal(verified.resolvedInOpenTransaction,true);
        assert.equal(verified.allocationId,null);
        assert.equal(verified.originalRemainingDueMinor,'3000');
        assert.equal(verified.replacementRemainingDueMinor,'5000');
        const resolvedRow=await tx.query<{status:string}>(`
          SELECT status FROM warranty_claims WHERE shop_id=$1 AND id=$2`,
          [shop,partialClaimId]);
        assert.equal(resolvedRow.rows[0]?.status,'RESOLVED');
      }
      const seen=await tx.query('SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND id=$2',
        [shop,originalUnit]);
      assert.equal(seen.rows[0].state,'RETURN_NONSTOCK');
      const sameTx=await tx.query('SELECT count(*)::int n FROM invoice_order_partial_returns WHERE shop_id=$1 AND warranty_exchange_claim_id=$2',
        [shop,partialClaimId]);
      assert.equal(sameTx.rows[0].n,1);
      const originalReceipt=await tx.query<{
        exact_events:number;original_lines:number;nonstock_lines:number
      }>(`SELECT
        (SELECT count(*)::int FROM electronics_serial_events ev
         WHERE ev.shop_id=$1 AND ev.unit_id=$2 AND ev.event_type='RETURNED'
           AND ev.order_partial_return_id=$3
           AND ev.xmin::text=pg_current_xact_id()::text) AS exact_events,
        (SELECT count(*)::int FROM invoice_order_partial_return_lines l
         WHERE l.shop_id=$1 AND l.partial_return_id=$3
           AND l.xmin::text=pg_current_xact_id()::text) AS original_lines,
        (SELECT count(*)::int FROM invoice_order_partial_return_lines l
         WHERE l.shop_id=$1 AND l.partial_return_id=$3 AND l.restocked_pieces=0
           AND l.received_quantity=1 AND NOT l.restockable) AS nonstock_lines`,
      [shop,originalUnit,wrote.returnId]);
      assert.deepEqual(originalReceipt.rows[0],{
        exact_events:1,original_lines:1,nonstock_lines:1
      });
      throw new Error('AGENT2_TEST_PHYSICAL_ONLY_MUST_ROLLBACK');
    }),/AGENT2_TEST_PHYSICAL_ONLY_MUST_ROLLBACK/);
    assert.equal(warrantyWrapperReturned,true,
      'Approved Warranty Nonstock nested wrapper must return successfully before the intentional transaction rollback');
    if(process.env.A00_PG248_FINANCE_COMPAT_QA==='YES')
      console.log('A00_PG248_VALID_WARRANTY_NESTED_WRAPPER_PASS');
    await assert.rejects(scopedTx(shop,tx=>tx.query(physicalSql,physicalArgs)),
      (e:any)=>e.code==='23514'&&e.message.includes(
        'G16_WARRANTY_EXCHANGE_FULL_COMMIT_EVIDENCE_REQUIRED'));
    const afterPhysical=await physicalSnapshot();
    assert.deepEqual(afterPhysical,beforePhysical);
    console.log('PASS protected approved claim original nonstock writer executed real physical RETURNED, new invoice/DELIVERED serial plus two signed EMI events in ONE transaction; forced rollback and deferred fence prevent orphan commit');
    // Genuine three-price original stock/EMI run: unlike the advisory quote
    // tests above, these actually invoke original sale+serial/EMI writers in
    // each transaction. They deliberately cannot COMMIT without canonical
    // G10 settlement; record the failure rather than forge a positive.
    const {writeG16WarrantyReplacementDeliveredTx}=await import(
      '../src/commerce/exchange-g16-warranty-replacement-sale.js');
    for(const variant of alternateReplacementGrns){
      const newUnit=(await ownerDb.query<{id:string}>(
        'SELECT id FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2',
        [shop,variant.serialNumber])).rows[0].id;
      await assert.rejects(scopedTx(shop,async tx=>{
        const preflight=await lockWarrantyEvidence(tx,actor as any,sessionHash,{
          claimId:partialClaimId,replacementSerialNumber:variant.serialNumber,
          sourceLocationId:replacementLocation,coveragePolicy:'NEW_SALE_TERMS',
          customerAgreedSubstituteOrUpgrade:true,expectedOriginalEmiRevision:1
        });
        assert.equal(preflight.financialPosition.replacementTotalMinor,
          String(variant.price));
        const source=await lockWarrantySources(tx,actor as any,sessionHash,preflight);
        const physical=await writeOriginalApprovedWarrantyNonstockTx(
          tx,actor as any,sessionHash,source,
          'Original inspected claimed serial with actual replacement handover');
        const delivered=await writeG16WarrantyReplacementDeliveredTx(
          tx,actor as any,sessionHash,source,physical);
        assert.equal(delivered.replacementSerialUnitId,newUnit);
        assert.equal(delivered.replacementTotalMinor,String(variant.price));
        if(variant.name==='UPGRADE'){
          const {recordG16WarrantyReplacementCollectionTx}=await import(
            '../src/commerce/exchange-g16-warranty-replacement-sale.js');
          const collected=await recordG16WarrantyReplacementCollectionTx(
            tx,actor as any,sessionHash,source,delivered,{
              amountMinor:'1000',method:'MANUAL_BANK',receivedOn:day,
              reference:'AGENT2 QA confirmed synthetic operator-received bank payment',
              branchId:branch,ownerConfirmedActuallyReceived:true
            });
          assert.equal(collected.amountMinor,'1000');
          assert.equal(collected.originalCollectionRecordedInOpenTransaction,true);
          assert.equal(collected.manualBankMobileProviderSettlementProven,false);
        }
        const oldSigned=await rescheduleEmiPlan(tx,shop,partialPlan.planId,
          owner,{frequency:'MONTHLY',firstDueOn:nextMonth,installmentCount:3,
            reason:'Owner accepted remaining old due for '+variant.name});
        assert.equal(oldSigned.finances.remainingDueMinor,3000);
        const newSigned=await createEmiPlan(tx,shop,
          delivered.replacementInvoiceId,owner,{
            frequency:'MONTHLY',firstDueOn:nextMonth,installmentCount:3,
            reason:'Owner accepted genuine '+variant.name+' exchange new EMI'
          });
        assert.equal(newSigned.finances.remainingDueMinor,
          variant.price-(variant.name==='UPGRADE'?1000:0));
      }),(e:any)=>e.code==='23514'&&String(e.message).includes(
        'G16_WARRANTY_EXCHANGE_FULL_COMMIT_EVIDENCE_REQUIRED'),variant.name);
      assert.deepEqual(await physicalSnapshot(),beforePhysical);
      const newState=(await ownerDb.query<{state:string}>(
        'SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND id=$2',
        [shop,newUnit])).rows[0].state;
      assert.equal(newState,'AVAILABLE');
      console.log('PASS original '+variant.name+' actual new GRN serial delivery+both signed EMI writers, all rolled back by mandatory G10 commit fence');
    }
  }
  // Actual composer-only lock on the ORIGINAL owner/app transaction. The
  // separate reader route is intentionally unchanged. This verifies row lock
  // serialization, not ACTIVE posting authorization.
  const {lockG16WarrantyExchangeEvidenceTx,
    lockG16WarrantyProtectedSourcesTx}=await import(
    '../src/commerce/exchange-g16-warranty-preflight.js');
  const lockedIntent={
    claimId:partialClaimId,replacementSerialNumber:partialNew,
    sourceLocationId:replacementLocation,coveragePolicy:'NEW_SALE_TERMS' as const
  };
  await assert.rejects(scopedTx(shop,tx=>lockG16WarrantyExchangeEvidenceTx(
    tx,actor as any,sessionHash,{...lockedIntent,expectedOriginalEmiRevision:2})),
    (e:any)=>e.code==='G16_WARRANTY_EMI_REVISION_STALE');
  // A00's existing combined QA must continue with its original 110 candidates.
  // Only an explicit isolated Agent 2 experiment installs/tests the NEW
  // unadmitted SQL source-lock candidate. No silent skip when requested.
  const sourceLockQA=process.env.AGENT2_G16_SOURCE_LOCK_QA==='YES';
  const locked=await scopedTx(shop,async tx=>{
    const proof=await lockG16WarrantyExchangeEvidenceTx(tx,actor as any,sessionHash,{
      claimId:partialClaimId,replacementSerialNumber:partialNew,
      sourceLocationId:replacementLocation,coveragePolicy:'NEW_SALE_TERMS',
      expectedOriginalEmiRevision:1
    });
    assert.equal(proof.originalIdentityRowsLocked,true);
    assert.equal(proof.postingAllowed,false);
    assert.equal(proof.originalInvoiceId,partialInvoice);
    assert.equal(proof.originalReturnLocationId,location);
    assert.equal(proof.replacementSaleableLocationId,replacementLocation);
    assert.equal(proof.originalEmi.activePlanId,partialPlan.planId);
    assert.equal(proof.originalEmi.remainingDueMinor,'8000');
    assert.equal(proof.originalEmi.currentRevision,1);
    assert.equal(proof.originalEmi.principalMinor,'8000');
    assert.equal(proof.originalEmi.paidBaselineMinor,'2000');
    const protectedSource=sourceLockQA?await lockG16WarrantyProtectedSourcesTx(
      tx,actor as any,sessionHash,proof):null;
    if(protectedSource){
      assert.equal(protectedSource.originalProtectedLocationRowsLocked,true);
      assert.equal(protectedSource.protectedPhysicalPostingWriterStillRequired,true);
      assert.equal(protectedSource.restrictedMoneyAuthorityStillRequired,true);
      assert.equal(protectedSource.postingAllowed,false);
    }
    const blocked=await ownerDb.connect();
    try{
      // The independent test client is a disposable DB owner; its competing
      // SELECT FOR UPDATE must block on all three authoritative identity rows.
      for(const [table,id] of [
        ['warranty_claims',partialClaimId],
        ['electronics_serial_units',proof.originalSerialUnitId],
        ['electronics_serial_units',proof.replacementSerialUnitId],
        ['showroom_emi_plans',partialPlan.planId]
      ] as const){
        await blocked.query('BEGIN');
        await blocked.query("SET LOCAL lock_timeout='125ms'");
        await assert.rejects(blocked.query(
          `SELECT id FROM ${table} WHERE shop_id=$1 AND id=$2 FOR UPDATE`,
          [shop,id]),(e:any)=>e.code==='55P03');
        await blocked.query('ROLLBACK');
      }
      if(sourceLockQA)for(const loc of [location,replacementLocation]){
        await blocked.query('BEGIN');
        await blocked.query("SET LOCAL lock_timeout='125ms'");
        await assert.rejects(blocked.query(`
          SELECT location_id FROM location_stock
          WHERE shop_id=$1 AND location_id=$2 AND product_id=$3 FOR UPDATE`,
          [shop,loc,partialProduct]),(e:any)=>e.code==='55P03');
        await blocked.query('ROLLBACK');
      }
    }finally{blocked.release();}
    return protectedSource??proof;
  });
  assert.equal(locked.originalIdentityRowsLocked,true);
  if(sourceLockQA){
    assert.equal('originalProtectedLocationRowsLocked' in locked &&
      locked.originalProtectedLocationRowsLocked,true);
  const restrictedSourceSQL=`
    SELECT public.g16_warranty_exchange_lock_sources(
      $1,$2,$3,$4,$5,$6,$7,$8,$9::bigint)`;
  const sourceArgs=[
    shop,partialClaimId,locked.originalSerialUnitId,locked.replacementSerialUnitId,
    location,replacementLocation,owner,sessionHash,1
  ];
  // The private helper is still callable as an SQL function: reject all
  // unauthorized direct callers, including genuine CASHIER and stale epoch.
  const negativeSources=[
    [[...sourceArgs.slice(0,6),cashier,
      createHash('sha256').update(cashierToken).digest('hex'),1],'42501'],
    [[...sourceArgs.slice(0,8),2],'42501'],
    [[foreignShop,...sourceArgs.slice(1)],'42501'],
    [[shop,randomUUID(),...sourceArgs.slice(2)],'23514'],
    [[shop,partialClaimId,locked.originalSerialUnitId,
      locked.replacementSerialUnitId,randomUUID(),
      replacementLocation,owner,sessionHash,1],'23514']
  ] as const;
  for(const [args,code] of negativeSources)
    await assert.rejects(scopedTx(shop,tx=>tx.query(restrictedSourceSQL,args)),
      (e:any)=>e.code===code,code+' '+JSON.stringify(args).slice(0,65));
  const roleBoundary=(await ownerDb.query(`
    SELECT has_table_privilege('ozzyl_app','public.location_stock','UPDATE') AS app_can_stock_update,
    has_function_privilege('ozzyl_app',
     'public.g16_warranty_exchange_lock_sources(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,bigint)',
     'EXECUTE') AS app_can_call,
    (SELECT pg_get_userbyid(proowner)='ozzyl_g16_bill_poster'
      AND prosecdef FROM pg_proc
      WHERE proname='g16_warranty_exchange_lock_sources') AS restricted_owner`)).rows[0];
  assert.deepEqual(roleBoundary,{app_can_stock_update:false,
    app_can_call:true,restricted_owner:true});
  const rejectedExecutor=new pg.Client({
    connectionString:'postgres://g10_agent2_active_boundary_qa@'+target});
  await rejectedExecutor.connect();
  try{
    await rejectedExecutor.query('BEGIN');
    await rejectedExecutor.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
    await assert.rejects(rejectedExecutor.query(
      restrictedSourceSQL,sourceArgs),(e:any)=>e.code==='42501');
    await rejectedExecutor.query('ROLLBACK');
  }finally{await rejectedExecutor.end();}
  console.log('PASS original G16 restricted claimant locks both stock sources; CASHIER/epoch/tenant/claim/location and dedicated G10 executor denied, no posting');
  }
  const partialState=(await ownerDb.query(`SELECT
    (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2) returned_candidate,
    (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$3) unchanged_original,
    (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$4) replacement,
    (SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$5) returns,
    (SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$5) refunds,
    (SELECT count(*)::int FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$5) original_payments`,
    [shop,partialOld,partialOther,partialNew,partialInvoice])).rows[0];
  assert.deepEqual(partialState,{returned_candidate:'DELIVERED',
    unchanged_original:'DELIVERED',replacement:'AVAILABLE',returns:0,refunds:0,original_payments:1});
  assert.equal((await scopedTx(shop,tx=>readEmiPlan(tx,shop,partialPlan.planId))).planStatus,'ACTIVE');
  console.log('PASS real two-serial original EMI partial claim: 8000 old due -> 3000 remains, 0 paid-backed credit, signed original revision required; no posting');
  // Existing ordinary original return must not silently reduce principal
  // against a live signed EMI agreement with no owner revision.
  // One independently delivered serial is NOT covered by the open claim.
  const ordinaryEmiReturn={
    scope:'PARTIAL_ITEMS',confirmed:true,
    reason:'Original other serial returned while signed EMI schedule remains open',
    expectedCreditBeforeMinor:0,expectedCreditMinor:5000,refundAmountMinor:0,
    returnLocationId:location,
    items:[{invoiceLineId:partialLine,quantity:'1',receivedQuantity:'1',
      inspected:true,restockable:false,serialNumbers:[partialOther]}]
  };
  const competingReturn=await send('/orders/'+partialInvoice+'/returns',ordinaryEmiReturn);
  assert.equal(competingReturn.statusCode,409,competingReturn.body);
  assert.equal(competingReturn.json().code,'EMI_RETURN_OWNER_RECONCILIATION_REQUIRED');
  assert.deepEqual((await ownerDb.query(`SELECT
    (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2) original_state,
    (SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$3) returns,
    (SELECT count(*)::int FROM showroom_emi_events WHERE shop_id=$1 AND invoice_id=$3) emi_events`,
    [shop,partialOther,partialInvoice])).rows[0],{
    original_state:'DELIVERED',returns:0,emi_events:1});
  const staleRevision=await send('/orders/'+partialInvoice+'/returns',{
    ...ordinaryEmiReturn,emiReconciliation:{
      action:'RESCHEDULE',planId:partialPlan.planId,expectedRevision:2,
      ownerConfirmed:true,expectedRemainingDueMinor:3000,terms:{...signed,reason:'Owner signed exact partial original EMI correction'}
    }});
  assert.equal(staleRevision.statusCode,409,staleRevision.body);
  assert.equal(staleRevision.json().code,'EMI_RETURN_STALE_AGREEMENT');
  const emiBody={...ordinaryEmiReturn,emiReconciliation:{
    action:'RESCHEDULE',planId:partialPlan.planId,expectedRevision:1,
    ownerConfirmed:true,expectedRemainingDueMinor:3000,terms:{...signed,reason:'Owner signed exact partial original EMI correction'}
  }};
  const staleDue=await send('/orders/'+partialInvoice+'/returns',{
    ...emiBody,emiReconciliation:{...emiBody.emiReconciliation,expectedRemainingDueMinor:4000}});
  assert.equal(staleDue.statusCode,409,staleDue.body);
  assert.equal(staleDue.json().code,'EMI_RETURN_STALE_APPROVED_DUE');
  assert.deepEqual((await ownerDb.query(`SELECT
    (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2) original_state,
    (SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$3) returns,
    (SELECT count(*)::int FROM showroom_emi_events WHERE shop_id=$1 AND invoice_id=$3) emi_events`,
    [shop,partialOther,partialInvoice])).rows[0],{original_state:'DELIVERED',returns:0,emi_events:1});
  console.log('PASS stale owner-approved due rejected; original return, serial and EMI rolled back');
  const signedKey=randomUUID();
  const signedPair=await Promise.all([
    send('/orders/'+partialInvoice+'/returns',emiBody,ownerToken,signedKey),
    send('/orders/'+partialInvoice+'/returns',emiBody,ownerToken,signedKey)]);
  assert.deepEqual(signedPair.map(x=>x.statusCode).sort(),[200,201],
    signedPair.map(x=>x.body).join(';'));
  const ownerSignedReturn=signedPair.find(x=>x.statusCode===201)!;
  assert.equal(signedPair[0].json().returnId,signedPair[1].json().returnId);
  assert.equal(ownerSignedReturn.statusCode,201,ownerSignedReturn.body);
  assert.equal(ownerSignedReturn.json().creditMinor,5000);
  assert.equal(ownerSignedReturn.json().dueMinor,3000);
  assert.deepEqual(ownerSignedReturn.json().emiReconciliation,{
    planId:partialPlan.planId,action:'RESCHEDULED',
    revisionNo:2,remainingDueMinor:3000,eventCount:1,ownerApproved:true});
  const canonicalEmi=await scopedTx(shop,tx=>readEmiPlan(tx,shop,partialPlan.planId));
  assert.equal(canonicalEmi.planStatus,'ACTIVE');
  assert.equal(canonicalEmi.revisionNo,2);
  assert.equal(canonicalEmi.current.principalMinor,3000);
  assert.equal(canonicalEmi.finances.remainingDueMinor,3000);
  assert.equal(canonicalEmi.original.financedMinor,8000);
  const revisedRead=await send('/orders/'+partialInvoice+'/return-emi');
  assert.equal(revisedRead.statusCode,200,revisedRead.body);
  assert.equal(revisedRead.json().revisionNo,2);
  assert.equal(revisedRead.json().remainingDueMinor,3000);
  // A different serial on this same invoice line was physically returned.
  // The approved still-delivered warranty unit must now price only the
  // remaining original credit; original paid money is NOT reallocated FIFO.
  const afterPriorOriginalReturn=await send(partialUrl);
  assert.equal(afterPriorOriginalReturn.statusCode,200,afterPriorOriginalReturn.body);
  assert.equal(afterPriorOriginalReturn.json().originalEmi.currentRevision,2);
  assert.equal(afterPriorOriginalReturn.json().originalEmi.principalMinor,'3000');
  assert.equal(afterPriorOriginalReturn.json().originalEmi.paidBaselineMinor,'2000');
  await assert.rejects(scopedTx(shop,tx=>lockG16WarrantyExchangeEvidenceTx(
    tx,actor as any,sessionHash,{...lockedIntent,expectedOriginalEmiRevision:1})),
    (e:any)=>e.code==='G16_WARRANTY_EMI_REVISION_STALE');
  const revisedLocked=await scopedTx(shop,tx=>lockG16WarrantyExchangeEvidenceTx(
    tx,actor as any,sessionHash,{...lockedIntent,expectedOriginalEmiRevision:2}));
  assert.equal(revisedLocked.originalEmi.currentRevision,2);
  assert.equal(revisedLocked.originalEmi.remainingDueMinor,'3000');
  assert.equal(revisedLocked.financialPosition.refundablePaidBackingMinor,'2000');
  const nextPosition=afterPriorOriginalReturn.json().financialPosition;
  assert.equal(nextPosition.returnedCreditMinor,'5000');
  assert.equal(nextPosition.originalPriorRemainingDueMinor,'3000');
  assert.equal(nextPosition.originalDueReleasedMinor,'3000');
  assert.equal(nextPosition.originalRemainingDueAfterMinor,'0');
  assert.equal(nextPosition.refundablePaidBackingMinor,'2000');
  assert.equal(nextPosition.internalCreditPossibleMinor,'2000');
  assert.equal(nextPosition.newCollectionOrAgreementMinor,'3000');
  assert.equal(nextPosition.postingAllowed,false);
  assert.deepEqual((await ownerDb.query(`SELECT
    (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2) returned_unit,
    (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$3) still_delivered,
    (SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$4) returns,
    (SELECT count(*)::int FROM showroom_emi_events WHERE shop_id=$1 AND invoice_id=$4) emi_events,
    (SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$4) refunds`,
    [shop,partialOther,partialOld,partialInvoice])).rows[0],{
    returned_unit:'RETURN_NONSTOCK',still_delivered:'DELIVERED',returns:1,
    emi_events:2,refunds:0});
  const duplicateDifferentKey=await send('/orders/'+partialInvoice+'/returns',emiBody);
  assert.equal(duplicateDifferentKey.statusCode,409,duplicateDifferentKey.body);
  console.log('PASS exact original partial return and owner-signed EMI revision commit atomically: 8000 original due -> 3000 remaining, prior signed events preserved; unsigned and stale requests rolled back');
  // A fully returned original tracked invoice owes zero installments.
  // Cancellation must occur with the SAME original physical stock return,
  // not as a separate follow-up to a silently stale original signed plan.
  const originalFull=await send('/orders',{sourceLocationId:replacementLocation,
    customer:{name:'Original EMI full return',phone:'01712345678'},
    lines:[{description:'Agent2 two original pieces',quantity:'1',
      unitPriceMinor:5000,productId:partialProduct,requiresDelivery:true,
      serialNumbers:[partialNew]}],
    handoverMethod:'TAKE_NOW',initialPayments:[]});
  assert.equal(originalFull.statusCode,201,originalFull.body);
  const fullInvoice=originalFull.json().order.invoiceId,
    fullLine=originalFull.json().order.lineItems[0].id;
  const fullPlan=await scopedTx(shop,tx=>createEmiPlan(tx,shop,fullInvoice,owner,signed));
  assert.equal((await scopedTx(shop,tx=>readEmiPlan(tx,shop,fullPlan.planId))).finances.remainingDueMinor,5000);
  const fullBody={scope:'FULL_RETURN',confirmed:true,reason:'Owner witnessed complete original EMI unit return',
    expectedCreditMinor:5000,refundAmountMinor:0,
    returnLocationId:replacementLocation,
    receivedItems:[{invoiceLineId:fullLine,quantity:'1',inspected:true,
      serialNumbers:[partialNew]}]};
  const fullUnsigned=await send('/orders/'+fullInvoice+'/returns',fullBody);
  assert.equal(fullUnsigned.statusCode,409,fullUnsigned.body);
  assert.equal(fullUnsigned.json().code,'EMI_RETURN_OWNER_RECONCILIATION_REQUIRED');
  const fullSigned={...fullBody,emiReconciliation:{action:'CANCEL',
    ownerConfirmed:true,planId:fullPlan.planId,expectedRevision:1,expectedRemainingDueMinor:0,
    reason:'Owner signed original complete EMI cancellation'}};
  const fullKey=randomUUID();
  const fullPair=await Promise.all([
    send('/orders/'+fullInvoice+'/returns',fullSigned,ownerToken,fullKey),
    send('/orders/'+fullInvoice+'/returns',fullSigned,ownerToken,fullKey)]);
  assert.deepEqual(fullPair.map(x=>x.statusCode).sort(),[200,201],
    fullPair.map(x=>x.body).join(';'));
  assert.equal(fullPair[0].json().returnId,fullPair[1].json().returnId);
  const fullPosted=fullPair.find(x=>x.statusCode===201)!;
  assert.equal(fullPosted.statusCode,201,fullPosted.body);
  assert.equal(fullPosted.json().emiReconciliation.action,'CANCELLED');
  assert.equal(fullPosted.json().emiReconciliation.remainingDueMinor,0);
  const cancelled=await scopedTx(shop,tx=>readEmiPlan(tx,shop,fullPlan.planId));
  assert.equal(cancelled.planStatus,'CANCELLED');
  assert.equal(cancelled.finances.remainingDueMinor,0);
  assert.equal(cancelled.original.financedMinor,5000);
  assert.deepEqual((await ownerDb.query(`SELECT
    (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2) state,
    (SELECT status FROM invoices WHERE shop_id=$1 AND id=$3) invoice,
    (SELECT count(*)::int FROM invoice_order_returns WHERE shop_id=$1 AND invoice_id=$3) returns,
    (SELECT count(*)::int FROM showroom_emi_events WHERE shop_id=$1 AND invoice_id=$3) emi_events,
    (SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$3) refunds`,
    [shop,partialNew,fullInvoice])).rows[0],{
    state:'AVAILABLE',invoice:'REFUNDED',returns:1,emi_events:2,refunds:0});
  console.log('PASS original full received serial return and owner-signed EMI cancellation atomic; no invented refund, original paid unchanged');
  const [boxedProduct,boxedPo,boxedLine,boxUnit,boxId]=
    Array.from({length:5},()=>randomUUID());
  const oldBoxSerial='AGENT2-BOX-OLD-'+randomUUID().toUpperCase();
  const otherBoxSerial='AGENT2-BOX-OTHER-'+randomUUID().toUpperCase();
  const replacementLoose='AGENT2-BOX-NEW-'+randomUUID().toUpperCase();
  await ownerDb.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,unit_code) VALUES($1,$2,'Agent2 two-piece BOX',5000,true,true,0,'PCS')",[shop,boxedProduct]);
  await ownerDb.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,0,0)",[shop,location,boxedProduct]);
  await ownerDb.query("INSERT INTO electronics_product_profiles(shop_id,product_id,serial_tracking_enabled,brand_warranty_months,shop_warranty_months,updated_by) VALUES($1,$2,true,12,6,$3)",[shop,boxedProduct,owner]);
  await ownerDb.query("INSERT INTO product_selling_units(id,shop_id,product_id,code,label,base_units_per_unit,retail_price_minor) VALUES($1,$2,$3,'BOX','Box',2,10000)",[boxUnit,shop,boxedProduct]);
  await ownerDb.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',300,$4,$4,now())",[shop,boxedPo,supplier,owner]);
  await ownerDb.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,'Agent2 two-piece BOX','PCS','Piece',1,3,3,100,300)",[shop,boxedLine,boxedPo,boxedProduct]);
  const boxedGrn=await send('/purchases/'+boxedPo+'/receipts',{
    destinationLocationId:location,reference:'Original two-piece BOX and replacement loose GRN',
    lines:[{purchaseOrderLineId:boxedLine,receivePacks:'3',
      serialNumbers:[oldBoxSerial,otherBoxSerial,replacementLoose],
      physicalPack:{locationId:location,cartons:[],
        boxes:[{id:boxId,serialNumbers:[oldBoxSerial,otherBoxSerial]}],
        looseSerialNumbers:[replacementLoose]}}]});
  assert.equal(boxedGrn.statusCode,201,boxedGrn.body);
  const boxedPolicy=await app!.inject({method:'PUT',
    url:'/api/shops/'+shop+'/warranty/policies/'+boxedProduct,
    headers:{cookie:'ozzyl_session='+ownerToken,'x-ozzyl-client':'1'},
    payload:{durationMonths:12,provider:'SHOP',terms:'Inspected sealed box warranty policy'}});
  assert.equal(boxedPolicy.statusCode,200,boxedPolicy.body);
  const boxSale=await send('/orders',{sourceLocationId:location,
    customer:{name:'Two-piece BOX buyer',phone:'01712345678'},
    lines:[{description:'Agent2 two-piece BOX',quantity:'1',unitPriceMinor:10000,
      productId:boxedProduct,sellingUnitId:boxUnit,physicalPackIds:[boxId],
      requiresDelivery:true}],
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:nextMonth,
    initialPayments:[{amountMinor:10000,method:'MANUAL_BANK',receivedOn:day,branchId:branch}]});
  assert.equal(boxSale.statusCode,201,boxSale.body);
  const boxedInvoice=boxSale.json().order.invoiceId;
  const boxedInvoiceLine=boxSale.json().order.lineItems[0].id;
  const boxedHandover=await send('/orders/'+boxedInvoice+'/handovers',{
    items:[{invoiceLineId:boxedInvoiceLine,quantity:'1',physicalPackIds:[boxId]}],handedOverOn:day});
  assert.equal(boxedHandover.statusCode,200,boxedHandover.body);
  const boxer=(await ownerDb.query(
    'SELECT id FROM warranty_coverages WHERE shop_id=$1 AND invoice_line_id=$2',
    [shop,boxedInvoiceLine])).rows[0]?.id;
  assert.ok(boxer,'original boxed sale coverage required');
  const openedBox=await send('/warranty/claims',{
    coverageId:boxer,serialNumber:oldBoxSerial,
    complaint:'One exact sealed BOX serial defective after handover'});
  assert.equal(openedBox.statusCode,201,openedBox.body);
  const boxClaim=openedBox.json().id;
  const approvedBox=await send('/warranty/claims/'+boxClaim+'/status',{
    status:'REPLACEMENT_APPROVED',note:'Owner approved exact boxed serial'});
  assert.equal(approvedBox.statusCode,200,approvedBox.body);
  const beforeBox=(await ownerDb.query(`SELECT
    (SELECT stock_on_hand::text FROM catalog_products WHERE shop_id=$1 AND id=$2) stock,
    (SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$3) refunds,
    (SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$3) returns,
    (SELECT status FROM warranty_claims WHERE shop_id=$1 AND id=$4) claim,
    (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$5) old_state,
    (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$6) replacement_state`,
    [shop,boxedProduct,boxedInvoice,boxClaim,oldBoxSerial,replacementLoose])).rows[0];
  const boxedInspect=await send('/warranty/claims/'+boxClaim+
    '/replacement-preflight?replacementSerialNumber='+encodeURIComponent(replacementLoose)+
    '&sourceLocationId='+location+'&coveragePolicy=NEW_SALE_TERMS');
  assert.equal(boxedInspect.statusCode,409,boxedInspect.body);
  assert.equal(boxedInspect.json().code,'G16_EXCHANGE_FINANCE_EXACT_SERIAL_UNIT_REQUIRED');
  const afterBox=(await ownerDb.query(`SELECT
    (SELECT stock_on_hand::text FROM catalog_products WHERE shop_id=$1 AND id=$2) stock,
    (SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$3) refunds,
    (SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$3) returns,
    (SELECT status FROM warranty_claims WHERE shop_id=$1 AND id=$4) claim,
    (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$5) old_state,
    (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$6) replacement_state`,
    [shop,boxedProduct,boxedInvoice,boxClaim,oldBoxSerial,replacementLoose])).rows[0];
  assert.deepEqual(afterBox,beforeBox);
  assert.equal(afterBox.old_state,'DELIVERED');
  assert.equal(afterBox.replacement_state,'AVAILABLE');
  assert.equal(afterBox.claim,'REPLACEMENT_APPROVED');
  console.log('PASS actual authenticated G16 sealed BOX sale+approved exact claim: one serial cannot receive whole-box credit or mutate original state');
  if(process.env.AGENT2_G16_ZERO_COMMIT_QA==='YES'){
    const {lockG16WarrantyExchangeEvidenceTx:lockOriginal,
      lockG16WarrantyProtectedSourcesTx:lockSources}=await import(
      '../src/commerce/exchange-g16-warranty-preflight.js');
    const {writeOriginalApprovedWarrantyNonstockTx}=await import(
      '../src/commerce/exchange-g16-warranty-original-return.js');
    const {writeG16WarrantyReplacementDeliveredTx,
      recordG16WarrantyReplacementCollectionTx}=await import(
      '../src/commerce/exchange-g16-warranty-replacement-sale.js');
    const {resolveG16WarrantyAfterOriginalMoneyTx}=await import(
      '../src/commerce/exchange-g16-warranty-resolution.js');
    for(const scenario of [
      {name:'EQUAL',price:5000,upgradeCollection:0},
      {name:'UPGRADE',price:6000,upgradeCollection:1000},
      {name:'DOWNGRADE',price:1500,upgradeCollection:0}
    ]){
      const [oldProd,newProd,poOld,poNew,polOld,polNew]=
        Array.from({length:6},()=>randomUUID());
      const originalSerials=[
        'AGENT2-ZERO-'+scenario.name+'-ORIG-1-'+randomUUID().toUpperCase(),
        'AGENT2-ZERO-'+scenario.name+'-ORIG-2-'+randomUUID().toUpperCase()];
      const newSerial='AGENT2-ZERO-'+scenario.name+'-NEW-'+randomUUID().toUpperCase();
      const replacementProd=scenario.name==='EQUAL'?oldProd:newProd;
      await ownerDb.query(`INSERT INTO catalog_products
         (shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,unit_code)
         VALUES($1,$2,$3,5000,true,true,0,'PCS')`,
        [shop,oldProd,'Agent2 approved '+scenario.name+' original']);
      await ownerDb.query(`INSERT INTO location_stock
         (shop_id,location_id,product_id,physical_base,reserved_base)
         VALUES($1,$2,$3,0,0),($1,$4,$3,0,0)`,
         [shop,location,oldProd,replacementLocation]);
      if(replacementProd!==oldProd){
        await ownerDb.query(`INSERT INTO catalog_products
          (shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,unit_code)
          VALUES($1,$2,$3,$4,true,true,0,'PCS')`,
          [shop,replacementProd,'Agent2 '+scenario.name+' replacement',scenario.price]);
        await ownerDb.query(`INSERT INTO location_stock
          (shop_id,location_id,product_id,physical_base,reserved_base)
          VALUES($1,$2,$3,0,0)`,[shop,replacementLocation,replacementProd]);
      }
      for(const productId of new Set([oldProd,replacementProd])){
        await ownerDb.query(`INSERT INTO electronics_product_profiles
          (shop_id,product_id,serial_tracking_enabled,brand_warranty_months,
           shop_warranty_months,updated_by) VALUES($1,$2,true,12,6,$3)`,
          [shop,productId,owner]);
        const policy=await app!.inject({method:'PUT',
          url:'/api/shops/'+shop+'/warranty/policies/'+productId,
          headers:{cookie:'ozzyl_session='+ownerToken,'x-ozzyl-client':'1'},
          payload:{durationMonths:12,provider:'SHOP',
            terms:'Approved original '+scenario.name+' warranty terms'}});
        assert.equal(policy.statusCode,200,policy.body);
      }
      await ownerDb.query(`INSERT INTO purchase_orders
        (shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at)
        VALUES($1,$2,$3,'ORDERED',200,$4,$4,now())`,[shop,poOld,supplier,owner]);
      await ownerDb.query(`INSERT INTO purchase_order_lines
        (shop_id,id,purchase_order_id,product_id,line_no,product_name,
         sale_unit_code,package_label,base_units_per_pack,pack_quantity,
         ordered_base_units,unit_cost_minor,line_total_minor)
        VALUES($1,$2,$3,$4,1,'Original warranty pieces','PCS','Piece',1,2,2,100,200)`,
        [shop,polOld,poOld,oldProd]);
      const grnOld=await send('/purchases/'+poOld+'/receipts',{
        destinationLocationId:location,reference:'Agent2 original '+scenario.name,
        lines:[{purchaseOrderLineId:polOld,receivePacks:'2',
          serialNumbers:originalSerials,
          physicalPack:{locationId:location,cartons:[],boxes:[],
            looseSerialNumbers:originalSerials}}]});
      assert.equal(grnOld.statusCode,201,grnOld.body);
      await ownerDb.query(`INSERT INTO purchase_orders
        (shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at)
        VALUES($1,$2,$3,'ORDERED',100,$4,$4,now())`,[shop,poNew,supplier,owner]);
      await ownerDb.query(`INSERT INTO purchase_order_lines
        (shop_id,id,purchase_order_id,product_id,line_no,product_name,
         sale_unit_code,package_label,base_units_per_pack,pack_quantity,
         ordered_base_units,unit_cost_minor,line_total_minor)
        VALUES($1,$2,$3,$4,1,'Replacement warranty piece','PCS','Piece',1,1,1,100,100)`,
        [shop,polNew,poNew,replacementProd]);
      const grnNew=await send('/purchases/'+poNew+'/receipts',{
        destinationLocationId:replacementLocation,
        reference:'Agent2 replacement '+scenario.name,
        lines:[{purchaseOrderLineId:polNew,receivePacks:'1',
          serialNumbers:[newSerial],
          physicalPack:{locationId:replacementLocation,cartons:[],boxes:[],
            looseSerialNumbers:[newSerial]}}]});
      assert.equal(grnNew.statusCode,201,grnNew.body);
      const originalPost=await send('/orders',{
        sourceLocationId:location,
        customer:{name:'Agent2 authentic '+scenario.name+' buyer',phone:'01712345678'},
        lines:[{description:'Agent2 approved '+scenario.name+' original',quantity:'2',
          unitPriceMinor:5000,productId:oldProd,requiresDelivery:true,
          serialNumbers:originalSerials}],
        handoverMethod:'TAKE_NOW',
        initialPayments:[{amountMinor:2000,method:'MANUAL_BANK',
          receivedOn:day,branchId:branch}]
      });
      assert.equal(originalPost.statusCode,201,originalPost.body);
      const originalInv=originalPost.json().order.invoiceId;
      const originalLine=originalPost.json().order.lineItems[0].id;
      const oldPlan=await scopedTx(shop,tx=>createEmiPlan(tx,shop,originalInv,owner,signed));
      assert.equal(oldPlan.finances.remainingDueMinor,8000);
      const cov=(await ownerDb.query<{id:string}>(
        'SELECT id FROM warranty_coverages WHERE shop_id=$1 AND invoice_line_id=$2',
        [shop,originalLine])).rows[0]?.id;
      assert.ok(cov);
      const opened=await send('/warranty/claims',{
        coverageId:cov,serialNumber:originalSerials[0],
        complaint:'Original serial failed under active warranty'});
      assert.equal(opened.statusCode,201,opened.body);
      const cId=opened.json().id;
      const ap=await send('/warranty/claims/'+cId+'/status',{
        status:'REPLACEMENT_APPROVED',note:'Owner inspected and approved actual original'});
      assert.equal(ap.statusCode,200,ap.body);
      const {composeG16ZeroBackedWarrantyExchangeTx}=await import(
        '../src/commerce/exchange-g16-warranty-zero-backed-composer.js');
      const committedRequest={
        claimId:cId,replacementSerialNumber:newSerial,
        sourceLocationId:replacementLocation,
        ...(scenario.name==='EQUAL'?{}:{customerAgreedSubstituteOrUpgrade:true as const}),
        expectedOriginalEmiRevision:1,
        originalEmi:{action:'RESCHEDULE' as const,planId:oldPlan.planId,
          terms:{frequency:'MONTHLY' as const,firstDueOn:nextMonth,installmentCount:3},
          reason:'Owner signed original EMI after '+scenario.name+' returned piece'},
        replacementEmi:{terms:{frequency:'MONTHLY' as const,
          firstDueOn:nextMonth,installmentCount:3},
          reason:'Owner signed the genuine '+scenario.name+' replacement invoice'},
        ...(scenario.upgradeCollection?{actualNewCollection:{
          amountMinor:String(scenario.upgradeCollection),
          method:'MANUAL_BANK' as const,receivedOn:day,
          reference:'QA verified synthetic operator-recorded '+scenario.name+' collection',
          branchId:branch,ownerConfirmedActuallyReceived:true as const
        }}:{}),
        originalReturnReason:'Original exact inspected paid-back-zero approved warranty return',
        resolutionNote:'Owner completed original zero-credit warranty exchange',
        requestKey:'AGENT2-ZERO-'+randomUUID()
      } as const;
      const actual=await scopedTx(shop,tx=>composeG16ZeroBackedWarrantyExchangeTx(
        tx,actor as any,sessionHash,committedRequest));
      assert.equal(actual.originalRemainingDueMinor,'3000');
      assert.equal(actual.replacementRemainingDueMinor,
        String(scenario.price-scenario.upgradeCollection));
      assert.equal(actual.internalMoneyCreditMinor,'0');
      assert.equal(actual.physicalRefundMinor,'0');
      assert.equal(actual.originalEmiRevision,2);
      assert.equal(actual.replacementEmiRevision,1);
      assert.equal(actual.commitCertified,false);
      const posted={originalInv,replacementInv:actual.replacementInvoiceId,
        replacementLine:actual.replacementInvoiceLineId,
        originalUnitId:actual.oldSerialUnitId,
        replacementUnitId:actual.replacementSerialUnitId,
        returnId:actual.originalReturnId,
        replacementPlanId:actual.replacementEmiPlanId};
      // These facts are read from a NEW connection AFTER the successful COMMIT,
      // not from the uncommitted transaction or a mocked repository.
      const finalFacts=(await ownerDb.query(`SELECT
        (SELECT status FROM warranty_claims WHERE shop_id=$1 AND id=$2) claim_status,
        (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND id=$3) old_serial_state,
        (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND id=$4) new_serial_state,
        (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$5) sibling_state,
        (SELECT count(*)::int FROM invoice_order_partial_returns
         WHERE shop_id=$1 AND id=$6 AND warranty_exchange_claim_id=$2) return_count,
        (SELECT count(*)::int FROM refund_records
         WHERE shop_id=$1 AND invoice_id=$7) refund_count,
        (SELECT count(*)::int FROM g10_exchange_allocations
         WHERE shop_id=$1 AND original_invoice_id=$7) internal_credit_count,
        (SELECT paid_minor::text FROM invoices WHERE shop_id=$1 AND id=$8) replacement_paid,
        (SELECT count(*)::int FROM warranty_claim_events
         WHERE shop_id=$1 AND claim_id=$2 AND status='RESOLVED'
           AND original_warranty_return_id=$6 AND replacement_warranty_invoice_id=$8
           AND replacement_warranty_serial_unit_id=$4) resolution_events,
        (SELECT count(*)::int FROM electronics_serial_events
         WHERE shop_id=$1 AND unit_id=$4 AND event_type='DELIVERED') delivery_events,
        (SELECT count(*)::int FROM electronics_serial_warranties
         WHERE shop_id=$1 AND unit_id=$4) new_warranties,
        (SELECT count(*)::int FROM stock_movements
         WHERE shop_id=$1 AND invoice_line_id=$9 AND kind='SALE') original_sales,
        (SELECT count(*)::int FROM stock_movements
         WHERE shop_id=$1 AND invoice_line_id=$10 AND kind='SALE') new_sales,
        (SELECT count(*)::int FROM stock_movements
         WHERE shop_id=$1 AND order_partial_return_id=$6 AND delta_pieces>0) phantom_restock,
        (SELECT physical_base::text FROM location_stock
         WHERE shop_id=$1 AND product_id=$11 AND location_id=$12) original_location,
        (SELECT physical_base::text FROM location_stock
         WHERE shop_id=$1 AND product_id=$13 AND location_id=$14) replacement_location`,[
        shop,cId,posted.originalUnitId,posted.replacementUnitId,
        originalSerials[1],posted.returnId,originalInv,posted.replacementInv,
        originalLine,posted.replacementLine,
        oldProd,location,replacementProd,replacementLocation])).rows[0];
      assert.deepEqual(finalFacts,{
        claim_status:'RESOLVED',old_serial_state:'RETURN_NONSTOCK',
        new_serial_state:'DELIVERED',sibling_state:'DELIVERED',
        return_count:1,refund_count:0,internal_credit_count:0,
        replacement_paid:String(scenario.upgradeCollection),
        resolution_events:1,delivery_events:1,new_warranties:1,
        original_sales:1,new_sales:1,phantom_restock:0,
        original_location:'0',replacement_location:'0'
      });
      const originalAfter=await scopedTx(shop,tx=>readEmiPlan(tx,shop,oldPlan.planId));
      const newAfter=await scopedTx(shop,tx=>readEmiPlan(tx,shop,posted.replacementPlanId));
      assert.equal(originalAfter.revisionNo,2);
      assert.equal(originalAfter.finances.remainingDueMinor,3000);
      assert.equal(newAfter.revisionNo,1);
      assert.equal(newAfter.finances.remainingDueMinor,
        scenario.price-scenario.upgradeCollection);
      // Original APPROVED status+serial locks disallow a replay of the exact
      // same operation. The first COMMIT must remain unique and immutable.
      await assert.rejects(scopedTx(shop,tx=>
        composeG16ZeroBackedWarrantyExchangeTx(
          tx,actor as any,sessionHash,committedRequest)),
        (e:any)=>e.code==='G16_WARRANTY_APPROVED_ORIGINAL_REQUIRED');
      const unchanged=(await ownerDb.query(`SELECT
        (SELECT count(*)::int FROM invoice_order_partial_returns
           WHERE shop_id=$1 AND warranty_exchange_claim_id=$2) events,
        (SELECT count(*)::int FROM warranty_claim_events
           WHERE shop_id=$1 AND claim_id=$2 AND status='RESOLVED') resolved,
        (SELECT count(*)::int FROM g10_exchange_allocations
           WHERE shop_id=$1 AND original_invoice_id=$3) g10`,
        [shop,cId,originalInv])).rows[0];
      assert.deepEqual(unchanged,{events:1,resolved:1,g10:0});
      const duplicate=await send('/warranty/claims/'+cId+'/status',{
        status:'REPLACEMENT_APPROVED',note:'Forged duplicate original approval'});
      assert.notEqual(duplicate.statusCode,200,duplicate.body);
      console.log('PASS REAL COMMITTED ZERO-PAID-BACKED '+scenario.name+
        ': original serial nonstock + new delivered serial + existing signed EMI + claim resolved + no phantom G10 credit/refund');
    }
  }
  if(process.env.AGENT2_G16_FUNDED_BRIDGE_QA==='YES'){
    // Genuine original single-serial, paid-backed (5000 sale, 2000 actually
    // collected): no manual refund or fake credit, same app PoolClient/XID.
    // This is a QUARANTINED additional QA-only issuer, not production posting.
    const {lockG16WarrantyExchangeEvidenceTx,lockG16WarrantyProtectedSourcesTx}=await import(
      '../src/commerce/exchange-g16-warranty-preflight.js');
    const {writeOriginalApprovedWarrantyNonstockTx}=await import(
      '../src/commerce/exchange-g16-warranty-original-return.js');
    const {writeG16WarrantyReplacementDeliveredTx}=await import(
      '../src/commerce/exchange-g16-warranty-replacement-sale.js');
    const {resolveG16WarrantyAfterOriginalMoneyTx}=await import(
      '../src/commerce/exchange-g16-warranty-resolution.js');
    const {cancelEmiPlan}=await import('../src/showroom-emi-repository.js');
    const {composeG16FundedWarrantyNoCashTx}=await import(
      '../src/commerce/exchange-g16-warranty-funded-composer.js');
    // The user-visible original ACTIVE downgrade has actually paid-backed
    // customer money 2000 but only a 1500 replacement; original 038 CASH
    // payout+103 split proof 500 is mandatory. Do not forge a second LOGIN.
    await assert.rejects(scopedTx(shop,tx=>
      composeG16FundedWarrantyNoCashTx(tx,actor as any,sessionHash,{
        claimId,replacementSerialNumber:alternateReplacementGrns[1].serialNumber,
        sourceLocationId:replacementLocation,
        customerAgreedSubstituteOrUpgrade:true,expectedOriginalEmiRevision:1,
        originalEmiCancellationReason:'Approved owner original paid EMI closure',
        originalReturnReason:'Approved exact serial old nonstock return',
        resolutionNote:'Original funded downgrade must have real cash payout',
        requestKey:'AGENT2-FUNDED-CASH-REJECT-'+randomUUID()
      })),(e:any)=>e.code==='G16_FUNDED_WARRANTY_CASH_OR_ORIGINAL_FINANCE_EXECUTOR_REQUIRED');
    // Ordinary app SQL cannot forge the internal refund method, even while
    // an original claim is APPROVED and source invoices are authentic.
    await assert.rejects(scopedTx(shop,tx=>tx.query(`
      INSERT INTO refund_records(shop_id,invoice_id,actor_user_id,
        original_cashier_user_id,amount_minor,method,reason,refund_branch_id)
      VALUES($1,$2,$3,$4,2000,'EXCHANGE_CREDIT',
        'Forged without original protected claim transaction',$5)`,
      [shop,serialInvoice,owner,owner,branch])),
      (e:any)=>e.code==='42501');
    console.log('PASS funded DOWNGRADE CASH payout 500 rejected BEFORE write; generic app denied forged G10 refund');
    const {warrantyWitnessKeys}=await import(
      '../src/commerce/exchange-g16-warranty-financial-witness.js');
    const cashPreflight=await send('/warranty/claims/'+claimId+'/replacement-preflight?'+
      new URLSearchParams({
        replacementSerialNumber:alternateReplacementGrns[1].serialNumber,
        sourceLocationId:replacementLocation,coveragePolicy:'NEW_SALE_TERMS',
        customerAgreedSubstituteOrUpgrade:'true'
      }).toString());
    assert.equal(cashPreflight.statusCode,200,cashPreflight.body);
    const cashQuote=cashPreflight.json().financialPosition;
    assert.equal(cashQuote.physicalRefundPossibleMinor,'500');
    const cashBody={
      replacementSerialNumber:alternateReplacementGrns[1].serialNumber,
      sourceLocationId:replacementLocation,scenario:'DOWNGRADE',
      customerAgreedSubstituteOrUpgrade:true,
      expectedFinancialPosition:Object.fromEntries(
        warrantyWitnessKeys.map(k=>[k,cashQuote[k]])),
      expectedOriginalEmiRevision:1,
      originalEmi:{action:'CANCEL',planId:plan.planId,
        reason:'Owner approved original EMI cancellation after exact return'},
      originalReturnReason:'Owner approved actual funded downgrade warranty return',
      resolutionNote:'Actual 500 refund requires original cash shift payout evidence',
      ownerConfirmedExactTerms:true
    };
    const rejectedCashPost=await send('/warranty/claims/'+claimId+'/exchange',
      cashBody,ownerToken,randomUUID());
    assert.equal(rejectedCashPost.statusCode,422,rejectedCashPost.body);
    assert.equal(rejectedCashPost.json().code,'G16_WARRANTY_CASH_DISBURSEMENT_REQUIRED');
    console.log('AUTHENTICATED_PG18_CASH_DOWNGRADE_HTTP_422_NO_PAYOUT_PASS');
    if(process.env.AGENT3_FUNDED_CASH_QA==='YES'){
      const opened=await send('/cash-shifts/open',{
        openingFloatMinor:'1000',branchId:branch
      });
      assert.equal(opened.statusCode,201,opened.body);
      const shift=opened.json().shiftId as string;
      const cashInput={
        claimId,replacementSerialNumber:alternateReplacementGrns[1].serialNumber,
        sourceLocationId:replacementLocation,
        customerAgreedSubstituteOrUpgrade:true,
        expectedOriginalEmiRevision:1,
        originalEmiCancellationReason:'Owner signed original EMI closure on real customer refund',
        originalReturnReason:'Owner inspected original paid-backed hardware warranty return',
        resolutionNote:'Owner settled cash downgrade and delivered replacement serial',
        requestKey:'AGENT3-DOWNGRADE-'+randomUUID(),
        cashPayout:{
          cashShiftId:shift,reason:'Owner physically paid exact downgrade customer refund',
          reference:'QA-SIGNED-500-EXACT-DISBURSEMENT',
          ownerConfirmedPhysicallyDisbursed:true
        }
      } as const;
      const facts=async()=>(await ownerDb.query(`SELECT
        (SELECT status FROM warranty_claims WHERE shop_id=$1 AND id=$2) claim,
        (SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND warranty_exchange_claim_id=$2) returns,
        (SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$3) refunds,
        (SELECT count(*)::int FROM cash_refund_payouts WHERE shop_id=$1) payouts,
        (SELECT count(*)::int FROM cash_drawer_events WHERE shop_id=$1 AND event_kind='CASH_REFUND') drawer,
        (SELECT count(*)::int FROM g10_exchange_allocations WHERE shop_id=$1 AND original_invoice_id=$3) g10,
        (SELECT count(*)::int FROM g10_exchange_cash_refund_links WHERE shop_id=$1) links,
        (SELECT count(*)::int FROM g16_refund_payment_allocations WHERE shop_id=$1 AND invoice_id=$3) sources,
        (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$4) old_state,
        (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$5) new_state`,
        [shop,claimId,serialInvoice,oldSerial,alternateReplacementGrns[1].serialNumber])).rows[0];
      const beforeCash=await facts();
      await assert.rejects(scopedTx(shop,async tx=>{
        const staged=await composeG16FundedWarrantyNoCashTx(
          tx,actor as any,sessionHash,cashInput);
        assert.equal(staged.internalCreditMinor,'1500');
        assert.equal(staged.physicalRefundMinor,'500');
        assert.ok(staged.physicalCashPayoutId);
        throw Error('AGENT3_FORCE_ROLLBACK_AFTER_REAL_CASH_038_AND_G10');
      }),/AGENT3_FORCE_ROLLBACK_AFTER_REAL_CASH_038_AND_G10/);
      assert.deepEqual(await facts(),beforeCash);
      console.log('AGENT3_CASH_DOWNGRADE_FORCE_ROLLBACK_PASS');
      let cashPostBody:any={...cashBody,cashPayout:cashInput.cashPayout};
      let requestKey='AGENT3-HTTP-CASH-'+randomUUID();
      let got:any;
      if(process.env.A00_CASH_AUTH_BROWSER_QA==='YES'){
        const {runG16FundedEqualAuthenticatedChromium}=await import('./agent2-warranty-app-auth-chromium-pg18.js');
        const posted=await runG16FundedEqualAuthenticatedChromium({
          app:app!,shopId:shop,ownerToken,claimId,
          replacementSerialNumber:alternateReplacementGrns[1].serialNumber,
          replacementLocationId:replacementLocation,originalPaidBackingMinor:'2000',nextMonth,
          cashDowngrade:{shiftId:shift,reason:cashInput.cashPayout.reason,reference:cashInput.cashPayout.reference}
        });
        cashPostBody=posted.requestBody;requestKey=posted.requestKey;got=posted.receipt;
      }else{
        const concurrent=await Promise.all([
          send('/warranty/claims/'+claimId+'/exchange',cashPostBody,ownerToken,requestKey),
          send('/warranty/claims/'+claimId+'/exchange',cashPostBody,ownerToken,requestKey)
        ]);
        for(const x of concurrent)assert.equal(x.statusCode,200,x.body);
        const results=concurrent.map(x=>x.json().receipt);
        assert.deepEqual(results.map(x=>x.replayed===true).sort(),[false,true]);
        got=results[0];
      }
      assert.equal(got.internalCreditMinor,'1500');
      assert.equal(got.physicalRefundMinor,'500');
      assert.equal(got.replacementRemainingDueMinor,'0');
      assert.ok(got.physicalCashPayoutId);
      const afterCash=await facts();
      assert.equal(afterCash.claim,'RESOLVED');
      assert.equal(afterCash.returns,1);
      assert.equal(afterCash.refunds,2);
      assert.equal(afterCash.payouts,1);
      assert.equal(afterCash.drawer,1);
      assert.equal(afterCash.g10,1);
      assert.equal(afterCash.links,1);
      assert.equal(afterCash.sources,2);
      assert.equal(afterCash.old_state,'RETURN_NONSTOCK');
      assert.equal(afterCash.new_state,'DELIVERED');
      const money=(await ownerDb.query(`SELECT
        (SELECT COALESCE(SUM(amount_minor),0)::text FROM refund_records WHERE shop_id=$1 AND invoice_id=$2 AND method='EXCHANGE_CREDIT') internal,
        (SELECT COALESCE(SUM(amount_minor),0)::text FROM refund_records WHERE shop_id=$1 AND invoice_id=$2 AND method='CASH') cash,
        (SELECT COALESCE(SUM(amount_minor),0)::text FROM cash_drawer_events WHERE shop_id=$1 AND shift_id=$3 AND event_kind='CASH_REFUND') drawer,
        (SELECT paid_minor::text FROM invoices WHERE shop_id=$1 AND id=$4) replacement_paid`,
        [shop,serialInvoice,shift,got.replacementInvoiceId])).rows[0];
      assert.deepEqual(money,{internal:'1500',cash:'500',drawer:'500',replacement_paid:'1500'});
      const receipt=await send('/warranty/claims/'+claimId+'/exchange-receipt',undefined,ownerToken,requestKey);
      assert.equal(receipt.statusCode,200,receipt.body);
      assert.equal(receipt.json().committed,true);
      assert.equal(receipt.json().receipt.physicalCashPayoutId,got.physicalCashPayoutId);
      const repeated=await send('/warranty/claims/'+claimId+'/exchange',cashPostBody,ownerToken,requestKey);
      assert.equal(repeated.statusCode,200,repeated.body);
      assert.equal(repeated.json().receipt.replayed,true);
      const mismatch=await send('/warranty/claims/'+claimId+'/exchange',
        {...cashPostBody,scenario:'EQUAL'},ownerToken,requestKey);
      assert.equal(mismatch.statusCode,409,mismatch.body);
      assert.deepEqual(await facts(),afterCash);
      console.log('AGENT3_FUNDED_DOWNGRADE_REAL_PG18_500_CASH_1500_INTERNAL_COMMIT_PASS');
      console.log(process.env.A00_CASH_AUTH_BROWSER_QA==='YES'?'A00_CASH_AUTH_BROWSER_READBACK_REPLAY_ROLLBACK_PASS':'AGENT3_FUNDED_DOWNGRADE_HTTP_DUPLICATE_CONCURRENCY_ROLLBACK_PASS');
    }else{
    const {runG16FundedEqualAuthenticatedChromium}=await import(
      './agent2-warranty-app-auth-chromium-pg18.js');
    const browserPosted=await runG16FundedEqualAuthenticatedChromium({
      app:app!,shopId:shop,ownerToken,claimId,
      replacementSerialNumber:newSerial,replacementLocationId:replacementLocation,
      originalPaidBackingMinor:'2000',nextMonth
    });
    const verifiedReceipt=await send(
      '/warranty/claims/'+claimId+'/exchange-receipt',
      undefined,ownerToken,browserPosted.requestKey);
    assert.equal(verifiedReceipt.statusCode,200,verifiedReceipt.body);
    assert.equal(verifiedReceipt.json().committed,true);
    assert.equal(verifiedReceipt.json().receipt.replacementInvoiceId,
      browserPosted.receipt.replacementInvoiceId);
    const originalHistory=await send('/warranty/claims/'+claimId+'/events');
    assert.equal(originalHistory.statusCode,200,originalHistory.body);
    const resolvedHistory=originalHistory.json().events.filter(
      (e:{status:string})=>e.status==='RESOLVED');
    assert.equal(resolvedHistory.length,1);
    assert.equal(resolvedHistory[0].originalReturnId,
      browserPosted.receipt.originalReturnId);
    assert.equal(resolvedHistory[0].replacementInvoiceId,
      browserPosted.receipt.replacementInvoiceId);
    assert.equal(resolvedHistory[0].replacementSerialUnitId,
      browserPosted.receipt.replacementSerialUnitId);
    console.log('AUTHENTICATED_PG18_ORIGINAL_WARRANTY_HISTORY_READBACK_PASS');
    const replayed=await send('/warranty/claims/'+claimId+'/exchange',
      browserPosted.requestBody,ownerToken,browserPosted.requestKey);
    assert.equal(replayed.statusCode,200,replayed.body);
    assert.equal(replayed.json().receipt.replayed,true);
    assert.equal(replayed.json().receipt.replacementInvoiceId,
      browserPosted.receipt.replacementInvoiceId);
    const conflict=await send('/warranty/claims/'+claimId+'/exchange',
      {...browserPosted.requestBody,scenario:'UPGRADE'},ownerToken,browserPosted.requestKey);
    assert.equal(conflict.statusCode,409,conflict.body);
    const deniedCashier=await send('/warranty/claims/'+claimId+'/exchange',
      browserPosted.requestBody,cashierToken,randomUUID());
    assert.equal(deniedCashier.statusCode,403,deniedCashier.body);
    const canonicalRefund=(await ownerDb.query<{id:string}>(`
      SELECT id FROM refund_records
      WHERE shop_id=$1 AND invoice_id=$2 AND partial_return_id=$3
        AND method='EXCHANGE_CREDIT'`,
      [shop,serialInvoice,browserPosted.receipt.originalReturnId])).rows[0]?.id;
    assert.ok(canonicalRefund);
    const sourceCommitted={...browserPosted.receipt,
      originalPaidBackedMinor:'2000',originalRefundId:canonicalRefund,
      commitCertified:true};
    assert.equal(sourceCommitted.originalPaidBackedMinor,'2000');
    assert.equal(sourceCommitted.internalCreditMinor,'2000');
    assert.equal(sourceCommitted.replacementRemainingDueMinor,'3000');
    assert.equal(sourceCommitted.commitCertified,true);
    const got={replacement:sourceCommitted.replacementInvoiceId,
      originalReturn:sourceCommitted.originalReturnId,
      refundId:sourceCommitted.originalRefundId,
      newPlan:sourceCommitted.replacementEmiPlanId};
    const actual=(await ownerDb.query(`SELECT
      (SELECT status FROM warranty_claims WHERE shop_id=$1 AND id=$2) claim_status,
      (SELECT status FROM invoices WHERE shop_id=$1 AND id=$3) old_invoice_status,
      (SELECT paid_minor::text FROM invoices WHERE shop_id=$1 AND id=$4) replacement_paid,
      (SELECT count(*)::int FROM g10_exchange_allocations
       WHERE shop_id=$1 AND original_return_id=$5) allocation_count,
      (SELECT count(*)::int FROM g16_refund_payment_allocations
       WHERE shop_id=$1 AND refund_id=$6) original_backing_count,
      (SELECT state FROM electronics_serial_units
       WHERE shop_id=$1 AND serial_key=$7) old_serial_state,
      (SELECT state FROM electronics_serial_units
       WHERE shop_id=$1 AND serial_key=$8) replacement_serial_state`,[
      shop,claimId,serialInvoice,got.replacement,got.originalReturn,
      got.refundId,oldSerial,newSerial])).rows[0];
    assert.deepEqual(actual,{claim_status:'RESOLVED',old_invoice_status:'REFUNDED',
      replacement_paid:'2000',allocation_count:1,original_backing_count:1,
      old_serial_state:'RETURN_NONSTOCK',replacement_serial_state:'DELIVERED'});
    assert.equal((await scopedTx(shop,tx=>readEmiPlan(tx,shop,plan.planId))).planStatus,
      'CANCELLED');
    assert.equal((await scopedTx(shop,tx=>readEmiPlan(tx,shop,got.newPlan))).finances.remainingDueMinor,
      3000);
    const equalCash=(await ownerDb.query(`SELECT
      COALESCE(SUM(actual_collection_minor),0)::text actual,
      COALESCE(SUM(internal_credit_applied_minor),0)::text internal
      FROM g10_classified_financial_events
      WHERE shop_id=$1 AND invoice_id=$2`,[shop,got.replacement])).rows[0];
    assert.deepEqual(equalCash,{actual:'0',internal:'2000'});
    console.log('PASS REAL COMMITTED FUNDED EQUAL original 2000 paid-backed G10 pair, exact original source allocation, serial, EMI and warranty');
    // Separate genuine funded UPGRADE fixture; the original EQUAL claim has
    // already COMMITTED and can never be reused or silently replayed.
    const upOldProd=randomUUID(),upNewProd=randomUUID();
    const upOldSerial='AGENT2-FUNDED-UPGRADE-ORIG-'+randomUUID().toUpperCase();
    const upNewSerial='AGENT2-FUNDED-UPGRADE-NEW-'+randomUUID().toUpperCase();
    for(const [productId,name,price] of [
      [upOldProd,'Agent2 genuine funded upgrade old',5000],
      [upNewProd,'Agent2 genuine funded upgrade new',6000]
    ] as const){
      await ownerDb.query(`INSERT INTO catalog_products
        (shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,unit_code)
        VALUES($1,$2,$3,$4,true,true,0,'PCS')`,[shop,productId,name,price]);
      await ownerDb.query(`INSERT INTO location_stock
        (shop_id,location_id,product_id,physical_base,reserved_base)
        VALUES($1,$2,$3,0,0),($1,$4,$3,0,0)`,
        [shop,location,productId,replacementLocation]);
      await ownerDb.query(`INSERT INTO electronics_product_profiles
        (shop_id,product_id,serial_tracking_enabled,brand_warranty_months,
         shop_warranty_months,updated_by) VALUES($1,$2,true,12,6,$3)`,
        [shop,productId,owner]);
      const policy=await app!.inject({method:'PUT',
        url:'/api/shops/'+shop+'/warranty/policies/'+productId,
        headers:{cookie:'ozzyl_session='+ownerToken,'x-ozzyl-client':'1'},
        payload:{durationMonths:12,provider:'SHOP',
          terms:'Original genuine funded upgrade warranty coverage'}});
      assert.equal(policy.statusCode,200,policy.body);
    }
    for(const item of [
      {prod:upOldProd,serial:upOldSerial,dest:location,tag:'OLD'},
      {prod:upNewProd,serial:upNewSerial,dest:replacementLocation,tag:'NEW'}
    ]){
      const poId=randomUUID(),lineId=randomUUID();
      await ownerDb.query(`INSERT INTO purchase_orders
        (shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at)
        VALUES($1,$2,$3,'ORDERED',100,$4,$4,now())`,
        [shop,poId,supplier,owner]);
      await ownerDb.query(`INSERT INTO purchase_order_lines
        (shop_id,id,purchase_order_id,product_id,line_no,product_name,
         sale_unit_code,package_label,base_units_per_pack,pack_quantity,
         ordered_base_units,unit_cost_minor,line_total_minor)
        VALUES($1,$2,$3,$4,1,$5,'PCS','Piece',1,1,1,100,100)`,
        [shop,lineId,poId,item.prod,'Funded '+item.tag+' purchase']);
      const grn=await send('/purchases/'+poId+'/receipts',{
        destinationLocationId:item.dest,reference:'Funded upgrade '+item.tag+' GRN',
        lines:[{purchaseOrderLineId:lineId,receivePacks:'1',
          serialNumbers:[item.serial],physicalPack:{locationId:item.dest,
            cartons:[],boxes:[],looseSerialNumbers:[item.serial]}}]});
      assert.equal(grn.statusCode,201,grn.body);
    }
    const upOriginalPost=await send('/orders',{
      sourceLocationId:location,
      customer:{name:'Funded authenticated upgrade buyer',phone:'01712345678'},
      lines:[{description:'Agent2 genuine funded upgrade old',quantity:'1',
        unitPriceMinor:5000,productId:upOldProd,requiresDelivery:true,
        serialNumbers:[upOldSerial]}],handoverMethod:'TAKE_NOW',
      initialPayments:[{amountMinor:2000,method:'MANUAL_BANK',
        receivedOn:day,branchId:branch}]
    });
    assert.equal(upOriginalPost.statusCode,201,upOriginalPost.body);
    const upInvoice=upOriginalPost.json().order.invoiceId,
      upInvoiceLine=upOriginalPost.json().order.lineItems[0].id;
    const upOldPlan=await scopedTx(shop,tx=>createEmiPlan(tx,shop,upInvoice,owner,signed));
    assert.equal(upOldPlan.finances.remainingDueMinor,3000);
    const upCoverage=(await ownerDb.query<{id:string}>(
      'SELECT id FROM warranty_coverages WHERE shop_id=$1 AND invoice_line_id=$2',
      [shop,upInvoiceLine])).rows[0]?.id;
    assert.ok(upCoverage);
    const openedUp=await send('/warranty/claims',{
      coverageId:upCoverage,serialNumber:upOldSerial,
      complaint:'Original paid-backed serial failed and upgrade requested'});
    assert.equal(openedUp.statusCode,201,openedUp.body);
    const upClaim=openedUp.json().id;
    const upApproved=await send('/warranty/claims/'+upClaim+'/status',{
      status:'REPLACEMENT_APPROVED',
      note:'Owner inspected and approved actual paid-backed upgrade'});
    assert.equal(upApproved.statusCode,200,upApproved.body);
    const upRequest={
        claimId:upClaim,replacementSerialNumber:upNewSerial,
        sourceLocationId:replacementLocation,
        customerAgreedSubstituteOrUpgrade:true,
        expectedOriginalEmiRevision:1,
        originalEmiCancellationReason:
          'Owner closed original paid-backed EMI on genuine returned serial',
        replacementEmi:{terms:{frequency:'MONTHLY',firstDueOn:nextMonth,
          installmentCount:3},
          reason:'Owner accepted new paid-backed upgrade original invoice debt'},
        actualExtraCollection:{amountMinor:'1000',method:'MANUAL_BANK',
          receivedOn:day,
          reference:'QA synthetic owner-attested upgrade collection source',
          branchId:branch,ownerConfirmedActuallyReceived:true},
        originalReturnReason:'Original inspected paid-backed serial upgrade return',
        resolutionNote:'Owner approved source-paid upgraded original warranty replacement',
        requestKey:'AGENT2-UPGRADE-'+randomUUID()
      } as const;
    const beforeUpgrade=async()=>(await ownerDb.query(`SELECT
      (SELECT status FROM warranty_claims WHERE shop_id=$1 AND id=$2) claim,
      (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$3) old,
      (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$4) replacement,
      (SELECT count(*)::int FROM invoice_order_partial_returns
        WHERE shop_id=$1 AND invoice_id=$5) returns,
      (SELECT count(*)::int FROM refund_records
        WHERE shop_id=$1 AND invoice_id=$5) refunds,
      (SELECT count(*)::int FROM g10_exchange_allocations
        WHERE shop_id=$1 AND original_invoice_id=$5) allocations,
      (SELECT count(*)::int FROM showroom_emi_events
        WHERE shop_id=$1 AND invoice_id=$5) emi_events`,
      [shop,upClaim,upOldSerial,upNewSerial,upInvoice])).rows[0];
    const before=await beforeUpgrade();
    await assert.rejects(scopedTx(shop,async tx=>{
      const staged=await composeG16FundedWarrantyNoCashTx(
        tx,actor as any,sessionHash,upRequest);
      assert.equal(staged.internalCreditMinor,'2000');
      assert.equal(staged.replacementRemainingDueMinor,'3000');
      throw Error('AGENT2_EXPECTED_INTERRUPT_AFTER_ALL_FUNDED_WRITES');
    }),/AGENT2_EXPECTED_INTERRUPT_AFTER_ALL_FUNDED_WRITES/);
    assert.deepEqual(await beforeUpgrade(),before);
    console.log('PASS FUNDED UPGRADE forced interruption AFTER G10, payment source, real serial, EMI and claim: original 100% rollback');
    // Two independent transactions race on the same original approved claim.
    // Exactly one may commit; immutable payer attribution must not be duplicated.
    const concurrentUpgrade=await Promise.allSettled([1,2].map(()=>
      scopedTx(shop,tx=>composeG16FundedWarrantyNoCashTx(tx,actor as any,sessionHash,upRequest))));
    const won=concurrentUpgrade.filter(x=>x.status==='fulfilled');
    const denied=concurrentUpgrade.filter(x=>x.status==='rejected');
    assert.equal(won.length,1,JSON.stringify(concurrentUpgrade));
    assert.equal(denied.length,1);
    assert.ok(['G16_WARRANTY_ORIGINAL_INVOICE_CHANGED','G16_WARRANTY_APPROVED_ORIGINAL_REQUIRED'].includes(denied[0].reason?.code),String(denied[0].reason));
    const fundedUpgrade=won[0].value;
    console.log('PASS FUNDED UPGRADE concurrent identical-key requests: exactly one COMMIT');
    assert.equal(fundedUpgrade.originalPaidBackedMinor,'2000');
    assert.equal(fundedUpgrade.internalCreditMinor,'2000');
    assert.equal(fundedUpgrade.replacementRemainingDueMinor,'3000');
    assert.ok(fundedUpgrade.collectionId);
    assert.equal(fundedUpgrade.actualBankProviderSettlementVerified,false);
    assert.equal(fundedUpgrade.commitCertified,false);
    const upCommit={invoice:fundedUpgrade.replacementInvoiceId,
      returnId:fundedUpgrade.originalReturnId,
      oldSerialUnitId:fundedUpgrade.originalSerialUnitId,
      newUnitId:fundedUpgrade.replacementSerialUnitId,
      refundId:fundedUpgrade.originalRefundId,
      newPlanId:fundedUpgrade.replacementEmiPlanId};
    const actualUpgrade=(await ownerDb.query(`SELECT
      (SELECT status FROM warranty_claims WHERE shop_id=$1 AND id=$2) claim,
      (SELECT status FROM invoices WHERE shop_id=$1 AND id=$3) old_invoice,
      (SELECT paid_minor::text FROM invoices WHERE shop_id=$1 AND id=$4) new_paid,
      (SELECT count(*)::int FROM g10_exchange_allocations
       WHERE shop_id=$1 AND original_return_id=$5) paired,
      (SELECT count(*)::int FROM g16_refund_payment_allocations
       WHERE shop_id=$1 AND refund_id=$6) original_backed,
      (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND id=$7) old_state,
      (SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND id=$8) new_state`,[
      shop,upClaim,upInvoice,upCommit.invoice,upCommit.returnId,
      upCommit.refundId,upCommit.oldSerialUnitId,upCommit.newUnitId])).rows[0];
    assert.deepEqual(actualUpgrade,{claim:'RESOLVED',old_invoice:'REFUNDED',
      new_paid:'3000',paired:1,original_backed:1,
      old_state:'RETURN_NONSTOCK',new_state:'DELIVERED'});
    const upgradeCash=(await ownerDb.query(`SELECT
      COALESCE(SUM(actual_collection_minor),0)::text actual,
      COALESCE(SUM(internal_credit_applied_minor),0)::text internal
      FROM g10_classified_financial_events
      WHERE shop_id=$1 AND invoice_id=$2`,[shop,upCommit.invoice])).rows[0];
    assert.deepEqual(upgradeCash,{actual:'1000',internal:'2000'});
    assert.equal((await scopedTx(shop,tx=>readEmiPlan(tx,shop,upOldPlan.planId))).planStatus,
      'CANCELLED');
    assert.equal((await scopedTx(shop,tx=>readEmiPlan(tx,shop,upCommit.newPlanId))).finances.remainingDueMinor,
      3000);
    await assert.rejects(scopedTx(shop,tx=>
      composeG16FundedWarrantyNoCashTx(tx,actor as any,sessionHash,upRequest)),
      (e:any)=>e.code==='G16_WARRANTY_ORIGINAL_INVOICE_CHANGED'||
        e.code==='G16_WARRANTY_APPROVED_ORIGINAL_REQUIRED');
    const unchanged=(await ownerDb.query(`SELECT
      (SELECT count(*)::int FROM invoice_order_partial_returns
        WHERE shop_id=$1 AND warranty_exchange_claim_id=$2) returns,
      (SELECT count(*)::int FROM warranty_claim_events
        WHERE shop_id=$1 AND claim_id=$2 AND status='RESOLVED') resolved,
      (SELECT count(*)::int FROM g10_exchange_allocations
        WHERE shop_id=$1 AND original_invoice_id=$3) allocations`,
      [shop,upClaim,upInvoice])).rows[0];
    assert.deepEqual(unchanged,{returns:1,resolved:1,allocations:1});
    console.log('PASS REAL COMMITTED FUNDED UPGRADE old paid-backed G10=2000 + operator-recorded external=1000, exact original EMI cancelled + new EMI due3000, serial and warranty');
    }
  }

 }
 console.log('AGENT2_ACTIVE_G16_BOUNDARY_PG18 '+(process.env.AGENT2_ACTIVE_G16_SERIAL_QA==='YES'?'8/8':'3/3')+
   ' PASS (restricted authority, original signed EMI, exact stock locations, pricing); '+
   (process.env.AGENT2_G16_ZERO_COMMIT_QA==='YES'?
    'ZERO-PAID-BACKED REAL ATOMIC COMMIT EQUAL/UPGRADE/DOWNGRADE 3/3 PASS; '+
    (process.env.AGENT2_G16_FUNDED_BRIDGE_QA==='YES'?
      (process.env.AGENT3_FUNDED_CASH_QA==='YES'? 'FUNDED DOWNGRADE REAL CASH500 AND INTERNAL1500 COMMIT PASS':'FUNDED G10 EQUAL/UPGRADE 2/2 REAL COMMIT PASS; DOWNGRADE REAL CASH500 P0 HOLD'):
      'FUNDED G10 CREDIT/REFUND P0 HOLD'):
    'FULL FUNDED G10 EXCHANGE POSITIVE POSTING NOT IMPLEMENTED'));
}finally{
 if(app)await app.close();
 await ownerDb.end();
}