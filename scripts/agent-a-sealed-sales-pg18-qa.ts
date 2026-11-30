/** Requires the preceding combined G16/serial candidates on a private PG18
 * g16qa DB, then the two Agent A sealed-sale overlays. Never production. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg,{type PoolClient} from 'pg';
if(process.env.NODE_ENV==='production'||process.env.DATABASE_URL||process.env.DATABASE_OWNER_URL||
   process.env.G16_DATABASE_URL||process.env.PGHOST||process.env.PGPORT||process.env.PGDATABASE||process.env.CI||process.env.CODESPACES||process.env.GITHUB_ACTIONS)
 throw Error('DISPOSABLE_ONLY');
const port=process.env.G16_QA_PORT;
if(!port||!/^55\d{3}$/.test(port))throw Error('EXPLICIT_LOOPBACK_QA_PORT_REQUIRED');
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:'postgres://postgres@'+target,
 DATABASE_URL:'postgres://ozzyl_app@'+target,G16_DATABASE_URL:'postgres://g16_writer@'+target,
 DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true',OZZYL_ELECTRONICS_SERIAL_ENABLED:'1',
 OZZYL_SERIAL_PACK_PERSISTENCE_ENABLED:'true',OZZYL_SERIAL_PACK_SALES_ENABLED:'true',
 OZZYL_MULTI_UNIT_SELLING_ENABLED:'true'});
const admin=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:3});
const app=new pg.Pool({connectionString:process.env.DATABASE_URL,max:3});
const [shop,owner,product,branch,location,supplier,order,poLine,boxUnit,cartonUnit]=Array.from({length:10},()=>randomUUID());
const token=randomUUID()+randomUUID(),hash=createHash('sha256').update(token).digest('hex'),key=()=>randomUUID().replaceAll('-','');
const name='Agent A exact sealed sales QA';
const serials=Array.from({length:13},(_,i)=>'AGENT-A-PACK-'+i+'-'+randomUUID().toUpperCase());
const carton=randomUUID(),children=[randomUUID(),randomUUID()],boxes=Array.from({length:4},()=>randomUUID());
let passed=0;
const pass=async(label:string,fn:()=>Promise<void>)=>{await fn();console.log('AGENT_A_SEALED_PASS',++passed,label);};
async function scope<T>(pool:pg.Pool,fn:(tx:PoolClient)=>Promise<T>){
 const tx=await pool.connect();try{await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
 const value=await fn(tx);await tx.query('COMMIT');return value;}
 catch(e){await tx.query('ROLLBACK').catch(()=>undefined);throw e;}finally{tx.release();}
}
async function facts(){return scope(admin,async tx=>(await tx.query(`SELECT
 (SELECT stock_on_hand::int FROM catalog_products WHERE shop_id=$1 AND id=$2) physical,
 (SELECT reserved_pieces::int FROM catalog_products WHERE shop_id=$1 AND id=$2) reserved,
 (SELECT physical_base::int FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$3) location,
 (SELECT reserved_base::int FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$3) location_reserved,
 (SELECT count(*)::int FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$2 AND state='AVAILABLE') available,
 (SELECT count(*)::int FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$2 AND state='ALLOCATED') allocated,
 (SELECT count(*)::int FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$2 AND state='DELIVERED') delivered,
 (SELECT count(*)::int FROM electronics_serial_pack_invoice_groups WHERE shop_id=$1) groups,
 (SELECT count(*)::int FROM invoices WHERE shop_id=$1) invoices,
 (SELECT count(*)::int FROM invoice_payments WHERE shop_id=$1) payments,
 (SELECT count(*)::int FROM electronics_serial_warranties WHERE shop_id=$1 AND started_at IS NOT NULL) warranty
 `,[shop,product,location])).rows[0]);}
let fastify:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
try{
 const proof=await admin.query("SELECT current_database() db,current_setting('server_version_num')::int version,(SELECT count(*)::int FROM schema_migrations) ledger");
 assert.equal(proof.rows[0].db,'g16qa');assert.equal(Math.floor(proof.rows[0].version/10000),18);assert.equal(proof.rows[0].ledger,87);
 await pass('new group metadata FORCE RLS, app no DML, definer restricted',async()=>{
 const acl=await admin.query(`SELECT relforcerowsecurity rls,
 has_table_privilege('ozzyl_app',oid,'INSERT,UPDATE,DELETE') dml,
 has_function_privilege('ozzyl_app','electronics_pack_verify_whole_transition()','EXECUTE') helper
 FROM pg_class WHERE oid='electronics_serial_pack_invoice_groups'::regclass`);
 assert.deepEqual(acl.rows[0],{rls:true,dml:false,helper:false});
 });
 await scope(admin,async tx=>{
 await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'QA','synthetic',now())",[owner,owner+'@example.invalid']);
 await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Seal QA',$3,now()+interval '30 days')",[shop,'sealqa-'+shop.slice(0,12),owner]);
 await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,owner]);
 await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[hash,owner]);
 await tx.query("INSERT INTO commerce_shop_capabilities(shop_id,capability,enabled,version,changed_by,change_reason) VALUES($1,'SERIAL_TRACKING',true,1,$2,'Disposable sealed sales fixture')",[shop,owner]);
 await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,track_stock,active,stock_on_hand,reserved_pieces,unit_code) VALUES($1,$2,$3,100,true,true,0,0,'PCS')",[shop,product,name]);
 await tx.query("INSERT INTO electronics_product_profiles(shop_id,product_id,serial_tracking_enabled,brand_warranty_months,updated_by) VALUES($1,$2,true,12,$3)",[shop,product,owner]);
 await tx.query("INSERT INTO product_selling_units(id,shop_id,product_id,code,label,base_units_per_unit,retail_price_minor) VALUES($3,$1,$2,'BOX','Box',2,200),($4,$1,$2,'CARTON','Carton',4,400)",[shop,product,boxUnit,cartonUnit]);
 await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'MAIN','QA branch',$3)",[shop,branch,owner]);
 await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'MAIN','QA location','SALEABLE',$4)",[shop,location,branch,owner]);
 await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-origin-empty','qa-origin-evidence')",[shop]);
 await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id) VALUES($1,$2,$3)",[shop,location,product]);
 await tx.query("INSERT INTO retail_suppliers(shop_id,id,name,created_by) VALUES($1,$2,'QA Supplier',$3)",[shop,supplier,owner]);
 await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',1300,$4,$4,now())",[shop,order,supplier,owner]);
 await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,$5,'PCS','Piece',1,13,13,100,1300)",[shop,poLine,order,product,name]);
 });
 const {buildApp}=await import('../src/app.js');fastify=await buildApp();await fastify.ready();
 const post=(url:string,payload:object,id=key())=>fastify!.inject({method:'POST',url:'/api/shops/'+shop+url,headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':id},payload});
 const get=(url:string)=>fastify!.inject({method:'GET',url:'/api/shops/'+shop+url,headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
 const options=(query:string)=>get('/products/'+product+'/physical-packs/sale-options?'+query);
 const certifySalvageInspection=async(nonstock:string,hold:any)=>{
   const before=await facts();
   const ledger=async()=>scope(admin,async tx=>(await tx.query("SELECT (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) stock,(SELECT count(*)::int FROM cogs_stock_events WHERE shop_id=$1) costs,(SELECT count(*)::int FROM invoice_payments WHERE shop_id=$1) payments,(SELECT count(*)::int FROM refund_records WHERE shop_id=$1) refunds",[shop])).rows[0]);
   const baseline=await ledger(),lookup=nonstock+'?serialNumber='+encodeURIComponent(hold.serialNumber);
   const request={...hold,action:'SALVAGE_INSPECT',reference:'SALVAGE-INSPECTION-QA',inspectionEvidence:'Owner independently examined functional condition for proposed salvage'};
   const notYet=await post(nonstock,{...request,action:'SALVAGE_REJECT'});assert.equal(notYet.statusCode,409,notYet.body);
   for(const bad of [{...request,originalReturnEventId:randomUUID()},{...request,serialNumber:hold.serialNumber+'-OTHER'}]){
     const denied=await post(nonstock,bad);assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);
   }
   const idem=key(),pair=await Promise.all([post(nonstock,request,idem),post(nonstock,request,idem)]);
   for(const r of pair)assert.equal(r.statusCode,200,r.body);
   assert.equal(pair[0].json().eventId,pair[1].json().eventId);assert.deepEqual(pair.map(r=>r.json().replayed).sort(),[false,true]);assert.equal(pair[0].json().globalStockChanged,false);
   const pending=await get(lookup);assert.equal(pending.statusCode,200,pending.body);assert.equal(pending.json().salvageInspectionEnabled,true);assert.equal(pending.json().units[0].physicalStatus,'SALVAGE_PENDING');assert.equal(pending.json().units[0].salvageInspectionEventId,pair[0].json().eventId);
   const duplicate=await post(nonstock,request);assert.equal(duplicate.statusCode,409,duplicate.body);
   const disposal=await post(nonstock,{...request,action:'DISPOSE'});assert.equal(disposal.statusCode,409,disposal.body);
   const rejected=await post(nonstock,{...request,action:'SALVAGE_REJECT',reference:'SALVAGE-REINSPECT-QA',inspectionEvidence:'Owner witnessed defect on repeat function test; salvage rejected'});assert.equal(rejected.statusCode,200,rejected.body);
   const rejectedRead=await get(lookup);assert.equal(rejectedRead.json().units[0].physicalStatus,'SALVAGE_REJECTED');
   assert.equal((await post(nonstock,request)).statusCode,409);
   assert.deepEqual(await facts(),before);assert.deepEqual(await ledger(),baseline);
 };
 const invoiceLine=(ids:string[],unit:string)=>({description:name,quantity:String(ids.length),unitPriceMinor:unit===boxUnit?200:400,productId:product,sellingUnitId:unit,physicalPackIds:ids});
 const loose=(serial:string)=>({description:name,quantity:'1',unitPriceMinor:100,productId:product,serialNumbers:[serial]});
 const bill=(lines:object[],total:number)=>({sourceLocationId:location,customer:{name:'Seal QA',phone:'01712345678'},lines,payments:[{method:'MANUAL_BANK',amountMinor:total}]});
 const orderBody=(ids:string[])=>({sourceLocationId:location,customer:{name:'Seal QA',phone:'01712345678'},lines:[{...invoiceLine(ids,boxUnit),requiresDelivery:true}],handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-12-01',initialPayments:[]});
 await pass('authentic sealed carton, four boxes, and loose GRN',async()=>{
 const r=await post('/purchases/'+order+'/receipts',{destinationLocationId:location,reference:'Synthetic exact packs',lines:[{purchaseOrderLineId:poLine,receivePacks:'13',serialNumbers:serials,physicalPack:{
 locationId:location,cartons:[{id:carton,boxes:children.map((id,i)=>({id,serialNumbers:serials.slice(i*2,i*2+2)}))}],
 boxes:boxes.map((id,i)=>({id,serialNumbers:serials.slice(4+i*2,6+i*2)})),looseSerialNumbers:[serials[12]]}}]});assert.equal(r.statusCode,201,r.body);
 assert.equal((await facts()).physical,13);
  if(process.env.A00_PACK_EVENT_LINK_QA==='YES'){
   const {historicalPackViolationCounts,assertHistoricalPackClean}=
    await import('./a2-historical-pack-admission-preflight.mjs');
   assertHistoricalPackClean(await scope(admin,tx=>historicalPackViolationCounts(tx)));
   console.log('A00_PACK_EVENT_LINK_REAL_ORIGINAL_GRN_PASS');
  }
 });
 if(process.env.AGENT_A_EXACT_PACK_EXCHANGE_QUOTE_QA==='YES')await pass('exact G10 original and replacement sealed physical pack quote evidence',async()=>{
   // Provisional G10 allocation read schema only in this isolated test, never
   // admitted to the combined manifest and never activates posting.
   if((await admin.query("SELECT to_regclass('public.g10_exchange_allocations') IS NULL absent")).rows[0].absent){
     const {readFile}=await import('node:fs/promises');
     await admin.query(await readFile(new URL('../sql/candidates/102_g10_non_cash_exchange_allocation.sql',import.meta.url),'utf8'));
   }
   const created=await post('/orders',{...orderBody([boxes[0]]),initialPayments:[{amountMinor:200,method:'MANUAL_BANK',receivedOn:'2026-11-21',branchId:branch}]});assert.equal(created.statusCode,201,created.body);
   const invoice=created.json().order.invoiceId,line=created.json().order.lineItems[0].id;
   const hand=await post('/orders/'+invoice+'/handovers',{items:[{invoiceLineId:line,quantity:'1',physicalPackIds:[boxes[0]]}],handedOverOn:'2026-11-21'});assert.equal(hand.statusCode,200,hand.body);
   const {readG10ExchangeQuoteTx}=await import('../src/commerce/exchange-quote-repository.js');
   const {scopedTx}=await import('../src/db.js');
   const actor={id:owner,shopId:shop,role:'OWNER',name:'Synthetic owner',email:owner+'@example.invalid',shopName:'QA',activeUntil:new Date('2099-01-01'),subscriptionMode:'ONGOING',subscriptionDisabledAt:null} as const;
   const quote=(body:object)=>scopedTx(shop,tx=>readG10ExchangeQuoteTx(tx,actor as any,body),{isolation:'REPEATABLE READ',readOnly:true});
   const draft={originalInvoiceId:invoice,originalInvoiceLineId:line,returnedQuantity:'1',replacementProductId:product,replacementSellingUnitId:boxUnit,replacementQuantity:'1',reason:'Original exact sealed pack exchange quotation',originalReturnInspected:true,returnRestockable:true};
   const before=await facts();
   const advisory=await quote(draft);assert.equal(advisory.postingAllowed,false);assert.equal(advisory.packQuote?.selectionVerified,false);assert.equal(advisory.packQuote?.original.eligibleCount,1);assert.equal(advisory.packQuote?.replacement.eligibleCount,3);
   const selected={...draft,originalPhysicalPackIds:[boxes[0]],replacementPhysicalPackIds:[boxes[1]]};
   const verified=await quote(selected);assert.equal(verified.packQuote?.selectionVerified,true);assert.equal(verified.packQuote?.original.selected[0].physicalId,boxes[0]);assert.equal(verified.packQuote?.replacement.selected[0].physicalId,boxes[1]);assert.equal(verified.postingAllowed,false);assert.equal(verified.returnedCreditMinor,'200');assert.equal(verified.replacementTotalMinor,'200');
   for(const wrong of [{...selected,originalPhysicalPackIds:[boxes[2]]},{...selected,replacementPhysicalPackIds:[children[0]]},{...selected,replacementPhysicalPackIds:[boxes[0]]},{...selected,replacementPhysicalPackIds:[randomUUID()]},{...selected,replacementPhysicalPackIds:[boxes[1],boxes[1]],replacementQuantity:'2'},{...selected,returnedQuantity:'0.5'},{...selected,replacementQuantity:'4',replacementPhysicalPackIds:undefined}]){
     await assert.rejects(quote(wrong),(e:any)=>typeof e.code==='string'&&e.code.startsWith('G10_PACK_'));assert.deepEqual(await facts(),before);
   }
   const opened=await post('/products/'+product+'/physical-packs/operations',{kind:'OPEN_BOX',containerId:boxes[1],locationId:location,reason:'Original physical box opened into individual pieces'});assert.equal(opened.statusCode,201,opened.body);
   const after=await facts();assert.equal(after.physical,before.physical);
   await assert.rejects(quote(selected),(e:any)=>e.code==='G10_PACK_EXACT_SELECTION_REQUIRED');
   await assert.rejects(quote({...draft,replacementQuantity:'3'}),(e:any)=>e.code==='G10_PACK_EXACT_STOCK_SHORTAGE');
   await assert.rejects(quote({...draft,replacementQuantity:'251'}),(e:any)=>e.code==='G10_PACK_PHYSICAL_MEMBER_LIMIT');
   const exact=await quote({...selected,replacementPhysicalPackIds:[boxes[2]]});assert.equal(exact.packQuote?.replacement.eligibleCount,2);assert.equal(exact.packQuote?.selectionVerified,true);assert.deepEqual(await facts(),after);
   if(process.env.AGENT_A_PACK_ATOMIC_CUSTODY_QA==='YES'){
     // Native composition acceptance for Agent A's physical receipt boundary.
     // Use ordinary recorded bank refund and bank collection in this synthetic
     // fixture. This does NOT pretend those are G10 internal exchange credit.
     const {lockG10PackTransitionTx,proveG10PackTransitionTx}=await import('../src/commerce/exchange-pack-transition.js');
     const {returnPartialTrackedOrder}=await import('../src/order-partial-return-repository.js');
     const {createOrder}=await import('../src/order-delivery-repository.js');
     const {createOrderInput,orderReturnInput}=await import('../src/order-delivery-schema.js');
     const {resolveTrackedRefundAllocationTx}=await import('../src/branch/g16-tracked-refund-allocation.js');
     const {reserveTrackedOrderStock,handoverTrackedOrderStock,releaseUnpaidUndeliveredOrderStock}=await import('../src/order-stock-engine.js');
     const stock={reserveTrackedOrderStock,handoverTrackedOrderStock,releaseUnpaidUndeliveredOrderStock};
     const principal={actor:actor as any,sessionHash:hash};
     const currentUnit=(await scope(app,tx=>tx.query("SELECT version FROM product_selling_units WHERE shop_id=$1 AND id=$2",[shop,boxUnit]))).rows[0].version;
     const restockable=process.env.AGENT_A_PACK_ATOMIC_NONSTOCK_QA!=='YES';
     const selection={originalInvoiceId:invoice,originalLineId:line,originalPhysicalPackIds:[boxes[0]],replacementProductId:product,replacementSellingUnitId:boxUnit,replacementUnitVersion:currentUnit,replacementPhysicalPackIds:[boxes[2]],restockable};
     const ledger=async()=>scope(app,async tx=>(await tx.query(`SELECT
       (SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1) returns,
       (SELECT count(*)::int FROM refund_records WHERE shop_id=$1) refunds,
       (SELECT count(*)::int FROM g16_refund_payment_allocations WHERE shop_id=$1) allocations,
       (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) stock,
       (SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1) locations,
       (SELECT count(*)::int FROM cogs_stock_events WHERE shop_id=$1) cost,
       (SELECT count(*)::int FROM electronics_serial_events WHERE shop_id=$1) serial_events
     `,[shop])).rows[0]);
     const start=await ledger(),startFacts=await facts();
     const run=(fault?:'AFTER_RETURN'|'WRONG_REPLACEMENT'|'WRONG_RECEIPT',override:Partial<typeof selection>={})=>scopedTx(shop,async tx=>{
       const intent={...selection,...override};
       const evidence=await lockG10PackTransitionTx(tx,principal,intent);
       assert.equal(Object.isFrozen(evidence),true);
       assert.equal(Object.isFrozen(evidence.original),true);
       assert.equal(Object.isFrozen(evidence.original[0].units),true);
       await assert.rejects(proveG10PackTransitionTx(tx,{...evidence},
        {returnId:randomUUID(),replacementInvoiceId:randomUUID(),replacementLineId:randomUUID()}),
        (e:any)=>e.code==='G10_PACK_TRANSITION_TRANSACTION_REQUIRED');
       const allocations=await resolveTrackedRefundAllocationTx(tx,shop,invoice,200,undefined,0);
       assert.ok(allocations?.length===1);
       const body=orderReturnInput.parse({scope:'PARTIAL_ITEMS',confirmed:true,reason:'Synthetic independent bank refund and physical return',expectedCreditBeforeMinor:0,expectedCreditMinor:200,refundAmountMinor:200,method:'MANUAL_BANK',branchId:branch,returnLocationId:location,items:[{invoiceLineId:line,quantity:'1',receivedQuantity:'1',inspected:true,restockable,physicalPackIds:[boxes[0]],...(restockable?{intactSealsInspected:true}:{damagedPackSerialNumbers:serials.slice(4,6)})}]});
       if(body.scope!=='PARTIAL_ITEMS')throw Error('Unexpected return schema');
       const returned=await returnPartialTrackedOrder(tx,principal.actor,invoice,body,undefined,principal);
       assert.equal(returned.creditMinor,200);assert.ok(returned.refundId);
       await tx.query('SELECT public.g16_allocate_original_return_payment($1,$2,$3,$4,$5,$6::jsonb)',[shop,invoice,returned.refundId,owner,hash,JSON.stringify(allocations)]);
       if(fault==='AFTER_RETURN')throw Error('QA_AFTER_ORIGINAL_RETURN');
       const replacement=await createOrder(tx,shop,owner,createOrderInput.parse({
         sourceLocationId:location,customer:{name:'Seal QA',phone:'01712345678'},lines:[{...invoiceLine([fault==='WRONG_REPLACEMENT'?boxes[3]:boxes[2]],boxUnit),requiresDelivery:true}],
         handoverMethod:'TAKE_NOW',initialPayments:[{amountMinor:200,method:'MANUAL_BANK',receivedOn:'2026-11-21',branchId:branch}],deliveryNote:'Synthetic independent bank payment'
       }),stock,principal.actor,principal);
       const receipt=await proveG10PackTransitionTx(tx,evidence,{returnId:fault==='WRONG_RECEIPT'?randomUUID():returned.returnId,replacementInvoiceId:replacement.order.invoiceId,replacementLineId:replacement.order.lineItems[0].id});
       return {receipt,returned,replacement,evidence};
     });
     for(const fault of ['AFTER_RETURN','WRONG_REPLACEMENT','WRONG_RECEIPT'] as const){
       await assert.rejects(run(fault),(e:any)=>fault==='AFTER_RETURN'?e.message==='QA_AFTER_ORIGINAL_RETURN':e.code===(fault==='WRONG_REPLACEMENT'?'G10_PACK_TRANSITION_REPLACEMENT_RECEIPT_INVALID':'G10_PACK_TRANSITION_RETURN_RECEIPT_INVALID'));assert.deepEqual(await ledger(),start);assert.deepEqual(await facts(),startFacts);
     }
     for(const override of [{replacementPhysicalPackIds:[boxes[1]]},{originalPhysicalPackIds:[boxes[3]]},{replacementUnitVersion:currentUnit+1}]){
       await assert.rejects(run(undefined,override));assert.deepEqual(await ledger(),start);assert.deepEqual(await facts(),startFacts);
     }
     const race=await Promise.allSettled([run(),run()]);
     const success=race.filter(r=>r.status==='fulfilled');assert.equal(success.length,1,JSON.stringify(race));assert.equal(race.filter(r=>r.status==='rejected').length,1);
     const {receipt,returned,replacement,evidence}=success[0].value;
     await assert.rejects(scope(app,tx=>proveG10PackTransitionTx(tx,evidence,
       {returnId:returned.returnId,replacementInvoiceId:replacement.order.invoiceId,
        replacementLineId:replacement.order.lineItems[0].id})),
       (e:any)=>e.code==='G10_PACK_TRANSITION_TRANSACTION_REQUIRED');
     assert.equal(receipt.returned.length,2);assert.equal(receipt.delivered.length,2);assert.equal(receipt.returnMovement?.delta,restockable?2:undefined);assert.equal(receipt.replacementMovement?.delta,-2);assert.equal(receipt.locationId,location);
     assert.equal(receipt.returnCost?.costMinor,restockable?'200':undefined);
     assert.equal(receipt.replacementCost.costMinor,'200');
     assert.equal(receipt.originalCostBound.originalSoldCostMinor,'200');
     assert.equal(receipt.originalCostBound.originalRecoveredCostMinor,restockable?'200':'0');
     assert.equal(receipt.originalCostBound.originalNetPhysicalCostMinor,restockable?'0':'200');
     const end=await ledger(),endFacts=await facts();
     assert.equal(end.returns,start.returns+1);assert.equal(end.refunds,start.refunds+1);assert.equal(end.allocations,start.allocations+1);assert.equal(end.stock,start.stock+(restockable?2:1));assert.equal(end.cost,start.cost+(restockable?2:1));assert.equal(endFacts.physical,startFacts.physical+(restockable?0:-2));assert.equal(endFacts.location,startFacts.location+(restockable?0:-2));assert.equal(endFacts.invoices,startFacts.invoices+1);assert.equal(endFacts.payments,startFacts.payments+1);
     const money=(await scope(app,tx=>tx.query("SELECT (SELECT amount_minor::text FROM refund_records WHERE shop_id=$1 AND id=$2) refund,(SELECT sum(amount_minor)::text FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$3) collected,(SELECT sum(amount_minor)::text FROM g16_refund_payment_allocations WHERE shop_id=$1 AND refund_id=$2) allocated",[shop,returned.refundId,replacement.order.invoiceId]))).rows[0];
     assert.deepEqual(money,{refund:'200',collected:'200',allocated:'200'});
     console.log('AGENT_A_PACK_ATOMIC_CUSTODY_PASS original authenticated return + replacement issue/handover, exact movement/serial receipts, three mid-tx rollback points, competing original lock one commit; synthetic separate bank records, NOT internal credit');
   }
   if(process.env.AGENT_A_LARGE_PACK_EXCHANGE_QUOTE_QA==='YES'){
     const largerOrder=randomUUID(),largerLine=randomUUID(),largeBoxes=Array.from({length:510},()=>({id:randomUUID(),serialNumbers:[randomUUID(),randomUUID()]}));
     await scope(admin,async tx=>{
       await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',102000,$4,$4,now())",[shop,largerOrder,supplier,owner]);
       await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,$5,'PCS','Piece',1,1020,1020,100,102000)",[shop,largerLine,largerOrder,product,name]);
     });
     // Original authenticated GRN, not artificial stock or membership DML.
     for(let i=0;i<largeBoxes.length;i+=170){
       const chunk=largeBoxes.slice(i,i+170),received=await post('/purchases/'+largerOrder+'/receipts',{destinationLocationId:location,reference:'Large exact pack GRN '+i,lines:[{purchaseOrderLineId:largerLine,receivePacks:String(chunk.length*2),serialNumbers:chunk.flatMap(x=>x.serialNumbers),physicalPack:{locationId:location,cartons:[],boxes:chunk,looseSerialNumbers:[]}}]});
       assert.equal(received.statusCode,201,received.body);
     }
     const stock=await facts();assert.equal(stock.physical,after.physical+1020);
     const all=[boxes[2],boxes[3],...largeBoxes.map(x=>x.id)].sort();
     const last=all[all.length-1],scan={...selected,replacementPhysicalPackIds:[last]};
     const firstPage=await quote(scan);assert.equal(firstPage.packQuote?.replacement.eligibleCount,512);assert.equal(firstPage.packQuote?.replacement.selected[0].physicalId,last);assert.equal(firstPage.packQuote?.selectionVerified,true);
     assert.deepEqual(firstPage.packQuote?.replacement.page?.options.map(x=>x.physicalId),all.slice(0,50));
     const visited:string[]=[];let cursor:string|undefined;let pages=0;
     do{
       const response=await quote({...scan,...(cursor?{replacementPackAfterId:cursor}:{})});
       assert.equal(response.packQuote?.replacement.eligibleCount,512);assert.equal(response.packQuote?.selectionVerified,true);assert.equal(response.postingAllowed,false);
       const page=response.packQuote?.replacement.page;assert.ok(page);assert.ok(page.options.length<=50);visited.push(...page.options.map(x=>x.physicalId));
       cursor=page.nextAfterId??undefined;assert.ok(++pages<=11);
     }while(cursor);
     assert.deepEqual(visited,all);assert.equal(pages,11);
     const beyond=await quote({...scan,replacementPackAfterId:last});assert.equal(beyond.packQuote?.replacement.page?.options.length,0);assert.equal(beyond.packQuote?.replacement.page?.nextAfterId,null);assert.equal(beyond.packQuote?.selectionVerified,true);
     assert.deepEqual(await facts(),stock);
     console.log('AGENT_A_LARGE_PACK_EXCHANGE_QUOTE_PASS 512 eligible actual sealed roots, 11 bounded pages, exact selected last-root proof independent of page, immutable facts');
   }
   console.log('AGENT_A_EXACT_PACK_EXCHANGE_QUOTE_PASS original selected delivered pack, same-location sealed replacements only, stale open box/nested/foreign/duplicate denied, no mutation or posting');
 });
 if(process.env.A00_SEALED_TRANSFER_QA==='YES'){
  await pass('intact carton transfer, original receipt identity, split denial and reverse transit',async()=>{
   const destination=randomUUID(),otherBranch=randomUUID(),cashier=randomUUID(),cashierToken=randomUUID()+randomUUID();
   await scope(admin,async tx=>{
    await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Transfer QA','synthetic',now())",[cashier,cashier+'@example.invalid']);
    await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shop,cashier]);
    await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(cashierToken).digest('hex'),cashier]);
    await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'DST','Destination QA',$3)",[shop,otherBranch,owner]);
    await tx.query("INSERT INTO branch_memberships(shop_id,branch_id,user_id,granted_by) VALUES($1,$2,$4,$5),($1,$3,$4,$5)",[shop,branch,otherBranch,cashier,owner]);
    await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'DST','Destination shelf','SALEABLE',$4)",[shop,destination,otherBranch,owner]);
    await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id) VALUES($1,$2,$3)",[shop,destination,product]);
   });
   const exact=async()=>scope(admin,async tx=>(await tx.query(`SELECT u.id,u.serial_number,u.state,u.custody_phase,u.custody_location_id,m.location_id,m.origin_location_id,m.box_id
    FROM electronics_serial_units u JOIN electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id WHERE u.shop_id=$1 ORDER BY u.serial_number`,[shop])).rows);
   const ids=(await exact()).filter(u=>serials.slice(0,4).includes(u.serial_number)).map(u=>u.id);
   assert.equal(ids.length,4);
   async function start(src:string,dst:string,quantity=4){
    const request=await fastify!.inject({method:'POST',url:'/api/shops/'+shop+'/inventory-transfers',headers:{cookie:'ozzyl_session='+cashierToken,'x-ozzyl-client':'1','idempotency-key':key()},payload:{sourceLocationId:src,destinationLocationId:dst,reason:'Intact sealed carton QA',lines:[{productId:product,requestedBase:quantity}]}});
    assert.equal(request.statusCode,200,request.body);const path='/inventory-transfers/'+request.json().transferId;
    const d=await get(path);assert.equal(d.statusCode,200,d.body);const line=d.json().lines[0].id;
    const a=await post(path+'/approve',{expectedRevision:1,lines:[{lineId:line,approvedBase:quantity}]});assert.equal(a.statusCode,200,a.body);
    return {path,line};
   }
   const balances=async()=>scope(admin,async tx=>(await tx.query(`SELECT (SELECT stock_on_hand::int FROM catalog_products WHERE shop_id=$1 AND id=$2) global,
    (SELECT physical_base::int FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$3) src,
    (SELECT physical_base::int FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$4) dst,
    (SELECT count(*)::int FROM electronics_serial_units WHERE shop_id=$1 AND custody_phase IN('FORWARD_TRANSIT','REVERSE_TRANSIT')) transit`,[shop,product,location,destination])).rows[0]);
   const current=await start(location,destination);
   const detail=await get(current.path);assert.equal(detail.statusCode,200,detail.body);const choices=detail.json().lines[0].serialOptions.dispatch;
   assert.deepEqual(choices.find((x:any)=>x.id===carton).memberIds.slice().sort(),ids.slice().sort());
   assert.ok(!choices.some((x:any)=>children.includes(x.id)));
   const scan=await get(current.path+'/serial-scan?'+new URLSearchParams({lineId:current.line,lane:'dispatch',expectedRevision:'2',serialNumber:carton}));
   assert.equal(scan.statusCode,200,scan.body);assert.deepEqual(scan.json().units[0].memberIds.slice().sort(),ids.slice().sort());
   const before=await exact();
   // SQL-level malformed pack membership attacks; no trigger/role bypass.
   // A rejected transaction must leave money/stock/serial/COGS/audit unchanged.
   const packAudit=async()=>scope(admin,async tx=>(await tx.query(`SELECT
     (SELECT count(*)::int FROM electronics_serial_pack_memberships WHERE shop_id=$1) members,
     (SELECT count(*)::int FROM electronics_serial_pack_events WHERE shop_id=$1) packEvents,
     (SELECT count(*)::int FROM electronics_serial_events WHERE shop_id=$1) serialEvents,
     (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) stockEvents,
     (SELECT count(*)::int FROM cogs_stock_events WHERE shop_id=$1) costs,
     (SELECT count(*)::int FROM refund_records WHERE shop_id=$1) refunds,
     (SELECT count(*)::int FROM invoice_payments WHERE shop_id=$1) payments,
     (SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1) locations,
     (SELECT count(*)::int FROM audit_events WHERE shop_id=$1) auditEvents`,[shop])).rows[0]);
   const beforePackAudit=await packAudit(),beforeBalances=await balances();
   for(const attempt of [
     {sql:"DELETE FROM electronics_serial_pack_memberships WHERE shop_id=$1 AND unit_id=$2",error:'SERIAL_PACK_DELETE_FORBIDDEN'},
     {sql:"UPDATE electronics_serial_pack_memberships SET box_id=NULL WHERE shop_id=$1 AND unit_id=$2",error:'SERIAL_PACK_NEW_EVENT_REQUIRED'},
     {sql:"UPDATE electronics_serial_pack_memberships SET receipt_line_id=$3 WHERE shop_id=$1 AND unit_id=$2",error:'SERIAL_PACK_PROVENANCE_IMMUTABLE',receipt:randomUUID()}
   ]){
     await assert.rejects(scope(admin,tx=>tx.query(attempt.sql,[shop,ids[0],...(attempt.receipt?[attempt.receipt]:[])])),
       (error:any)=>error.code==='23514'&&String(error.message).includes(attempt.error));
     assert.deepEqual(await exact(),before);
     assert.deepEqual(await packAudit(),beforePackAudit);
     assert.deepEqual(await balances(),beforeBalances);
   }
   const packRead=async(loc:string)=>{const r=await get('/products/'+product+'/physical-packs?locationId='+loc);assert.equal(r.statusCode,200,r.body);return r.json().serialPack;};
   assert.deepEqual((await packRead(location)).availableUnitIds.slice().sort(),before.map(u=>u.id).sort());
   const partial=await post(current.path+'/dispatch',{expectedRevision:2,lines:[{lineId:current.line,dispatchBase:2,dispatchSerialIds:ids.slice(0,2)}]});
   assert.equal(partial.statusCode,409,partial.body);assert.deepEqual(await exact(),before);
   const dispatch={expectedRevision:2,lines:[{lineId:current.line,dispatchBase:4,dispatchSerialIds:ids}]};
   const idem=key();const sent=await post(current.path+'/dispatch',dispatch,idem);assert.equal(sent.statusCode,200,sent.body);
   assert.equal((await post(current.path+'/dispatch',dispatch,idem)).json().replayed,true);
   assert.deepEqual(await balances(),{global:13,src:9,dst:0,transit:4});
   const inTransit=await packRead(location);
   assert.deepEqual(inTransit.availableUnitIds.slice().sort(),before.filter(u=>!ids.includes(u.id)).map(u=>u.id).sort());
   assert.equal(inTransit.snapshot.pieces.filter((p:any)=>ids.includes(p.unitId)&&p.state==='AVAILABLE').length,4);
   assert.deepEqual((await packRead(destination)).availableUnitIds,[]);
   assert.deepEqual((await options('locationId='+location+'&sellingUnitId='+cartonUnit)).json().units,[]);
   assert.equal((await post('/products/'+product+'/physical-packs/operations',{kind:'OPEN_CARTON',containerId:carton,locationId:location,reason:'Reject opening during original transit'})).statusCode,409);
   const split=await post(current.path+'/receipts',{expectedRevision:3,inspectionEvidence:'Intact carton physical inspection',lines:[{lineId:current.line,acceptedBase:2,acceptedSerialIds:ids.slice(0,2),returnedBase:2,returnedSerialIds:ids.slice(2),quarantinedBase:0,lostBase:0}]});
   assert.equal(split.statusCode,409,split.body);assert.deepEqual(await balances(),{global:13,src:9,dst:0,transit:4});
   const receive=await post(current.path+'/receipts',{expectedRevision:3,inspectionEvidence:'Intact carton physically received',lines:[{lineId:current.line,acceptedBase:4,acceptedSerialIds:ids,returnedBase:0,quarantinedBase:0,lostBase:0}]});
   assert.equal(receive.statusCode,200,receive.body);assert.deepEqual(await balances(),{global:13,src:9,dst:4,transit:0});
   assert.deepEqual((await packRead(destination)).availableUnitIds.slice().sort(),ids.slice().sort());
   assert.ok(!(await packRead(location)).availableUnitIds.some((id:string)=>ids.includes(id)));
   const moved=(await exact()).filter(u=>ids.includes(u.id));assert.ok(moved.every(u=>u.origin_location_id===location&&u.location_id===destination&&u.custody_location_id===destination));
   assert.equal((await options('locationId='+destination+'&sellingUnitId='+cartonUnit)).json().units[0].id,carton);
   if(process.env.A00_SEALED_TRANSFER_ONLY_QA==='YES'){
    const relocatedLedger=async()=>scope(admin,async tx=>(await tx.query(`SELECT
      (SELECT count(*)::int FROM invoices WHERE shop_id=$1) invoices,
      (SELECT count(*)::int FROM invoice_payments WHERE shop_id=$1) payments,
      (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) movements,
      (SELECT count(*)::int FROM cogs_stock_events WHERE shop_id=$1) costs,
      (SELECT count(*)::int FROM electronics_serial_events WHERE shop_id=$1) serials,
      (SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1) locations`,[shop])).rows[0]);
    const movedBefore=await relocatedLedger(),balancesBefore=await balances();
    const staleSourceSale=await post('/bills',{...bill([invoiceLine([carton],cartonUnit)],400),sourceLocationId:location});
    assert.equal(staleSourceSale.statusCode,409,staleSourceSale.body);
    assert.deepEqual(await relocatedLedger(),movedBefore);
    assert.deepEqual(await balances(),balancesBefore);
    const destBill=await post('/bills',{...bill([invoiceLine([carton],cartonUnit)],400),sourceLocationId:destination});assert.equal(destBill.statusCode,201,destBill.body);
   const destLine=await scope(app,async tx=>(await tx.query("SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2",[shop,destBill.json().id])).rows[0].id);
   const destRefund=await post('/bills/'+destBill.json().id+'/refund',{confirmed:true,reason:'Exact intact relocated carton refund',method:'MANUAL_BANK',expectedAmountMinor:400,branchId:otherBranch,receivedItems:[{invoiceLineId:destLine,returnLocationId:destination,inspected:true,physicalPackIds:[carton],intactSealsInspected:true}]},randomUUID());
   assert.equal(destRefund.statusCode,201,destRefund.body);assert.deepEqual(await balances(),{global:13,src:9,dst:4,transit:0});
   }
   const op='/products/'+product+'/physical-packs/operations';
   assert.equal((await post(op,{kind:'OPEN_CARTON',containerId:carton,locationId:destination,reason:'Inspect destination carton after receipt'})).statusCode,201);
   assert.equal((await post(op,{kind:'REPACK_CARTON',containerId:carton,boxIds:children,locationId:destination,reason:'Reseal destination carton after inspection'})).statusCode,201);
   const back=await start(destination,location);
   const sentBack=await post(back.path+'/dispatch',{expectedRevision:2,lines:[{lineId:back.line,dispatchBase:4,dispatchSerialIds:ids}]});assert.equal(sentBack.statusCode,200,sentBack.body);
   const reversed=await post(back.path+'/receipts',{expectedRevision:3,inspectionEvidence:'Whole carton return to dispatch source',lines:[{lineId:back.line,acceptedBase:0,returnedBase:4,returnedSerialIds:ids,quarantinedBase:0,lostBase:0}]});assert.equal(reversed.statusCode,200,reversed.body);
   assert.deepEqual((await packRead(destination)).availableUnitIds,[]);
   const returnBody={expectedRevision:4,inspectionEvidence:'Intact reverse return physically received',lines:[{lineId:back.line,receivedBackBase:4,receivedBackSerialIds:ids}]};
   const recovery=process.env.AGENT_D_ORIGIN_RECOVERY_QA==='YES';
   let returned:Awaited<ReturnType<typeof post>>;
   if(recovery){
     await scope(admin,tx=>tx.query("UPDATE branch_memberships SET active=false WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3",[shop,branch,cashier]));
     const getAsCashier=(p:string)=>fastify!.inject({method:'GET',url:'/api/shops/'+shop+p,headers:{cookie:'ozzyl_session='+cashierToken,'x-ozzyl-client':'1'}});
     assert.equal((await getAsCashier(back.path)).statusCode,403);
     const only=await getAsCashier(back.path+'?originRecovery=1');assert.equal(only.statusCode,200,only.body);
     const opts=only.json().lines[0].serialOptions;
     assert.deepEqual(opts.dispatch,[]);assert.deepEqual(opts.forward,[]);assert.equal(opts.reverse.length,1);
     assert.equal(opts.reverse[0].id,carton);assert.deepEqual(opts.reverse[0].memberIds.slice().sort(),ids.slice().sort());
     const scan=await getAsCashier(back.path+'/serial-scan?'+new URLSearchParams({lineId:back.line,lane:'reverse',expectedRevision:'4',serialNumber:carton}));
     assert.equal(scan.statusCode,200,scan.body);assert.equal(scan.json().units[0].id,carton);
     const receiveAsCashier=(body:object,idem=key())=>fastify!.inject({method:'POST',url:'/api/shops/'+shop+back.path+'/return-receipts',headers:{cookie:'ozzyl_session='+cashierToken,'x-ozzyl-client':'1','idempotency-key':idem},payload:body});
     const split=await receiveAsCashier({...returnBody,lines:[{...returnBody.lines[0],receivedBackBase:2,receivedBackSerialIds:ids.slice(0,2)}]});assert.equal(split.statusCode,409,split.body);
     const idem=key();returned=await receiveAsCashier(returnBody,idem);assert.equal(returned.statusCode,200,returned.body);
     assert.equal((await receiveAsCashier(returnBody,idem)).json().replayed,true);
     await scope(admin,tx=>tx.query("UPDATE branch_memberships SET active=true WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3",[shop,branch,cashier]));
   }else returned=await post(back.path+'/return-receipts',returnBody);
   assert.equal(returned.statusCode,200,returned.body);
   assert.deepEqual(await balances(),{global:13,src:9,dst:4,transit:0});
   assert.deepEqual((await packRead(destination)).availableUnitIds.slice().sort(),ids.slice().sort());
   const final=await start(destination,location);
   assert.equal((await post(final.path+'/dispatch',{expectedRevision:2,lines:[{lineId:final.line,dispatchBase:4,dispatchSerialIds:ids}]})).statusCode,200);
   const receivedBack=await post(final.path+'/receipts',{expectedRevision:3,inspectionEvidence:'Intact carton back at original shelf',lines:[{lineId:final.line,acceptedBase:4,acceptedSerialIds:ids,returnedBase:0,quarantinedBase:0,lostBase:0}]});assert.equal(receivedBack.statusCode,200,receivedBack.body);
   assert.deepEqual(await balances(),{global:13,src:13,dst:0,transit:0});
   assert.ok((await exact()).filter(u=>ids.includes(u.id)).every(u=>u.origin_location_id===location&&u.location_id===location));
   if(process.env.A00_OPENED_LOOSE_QA==='YES'){
    // Separate original open-before-transfer and previously moved sealed box
    // paths. Restore all original intact groups so existing regression continues.
    const moveOne=async(src:string,dst:string,unit:string)=>{
     const t=await start(src,dst,1);
     const d=await get(t.path);assert.equal(d.statusCode,200,d.body);
     assert.ok(d.json().lines[0].serialOptions.dispatch.some((o:any)=>o.id===unit),d.body);
     assert.equal((await post(t.path+'/dispatch',{expectedRevision:2,lines:[{lineId:t.line,dispatchBase:1,dispatchSerialIds:[unit]}]})).statusCode,200);
     const payload={expectedRevision:3,inspectionEvidence:'Witnessed exact loose opened member receipt',lines:[{lineId:t.line,acceptedBase:1,acceptedSerialIds:[unit],quarantinedBase:0,lostBase:0,returnedBase:0}]};
     const idem=key(),receipt=await post(t.path+'/receipts',payload,idem);assert.equal(receipt.statusCode,200,receipt.body);
     assert.equal((await post(t.path+'/receipts',payload,idem)).json().replayed,true);
     const row=(await exact()).find(u=>u.id===unit);assert.equal(row.location_id,dst);assert.equal(row.custody_location_id,dst);assert.equal(row.origin_location_id,location);assert.equal(row.box_id,null);
    };
    assert.equal((await post(op,{kind:'OPEN_CARTON',containerId:carton,locationId:location,reason:'Open previously moved carton for individual custody QA'})).statusCode,201);
    for(const box of [children[0],boxes[0]]){
     const opened=await post(op,{kind:'OPEN_BOX',containerId:box,locationId:location,reason:'Exact witnessed opened box custody'});assert.equal(opened.statusCode,201,opened.body);
     const units=opened.json().plan.affectedUnitIds;assert.equal(units.length,2);
     const base=await balances();
     await moveOne(location,destination,units[0]);assert.deepEqual(await balances(),{...base,src:base.src-1,dst:base.dst+1});
     const reject=await post(op,{kind:'REPACK_BOX',containerId:box,locationId:location,unitIds:units,reason:'Must reject member absent from original box location'});assert.equal(reject.statusCode,409,reject.body);
     await moveOne(destination,location,units[0]);assert.deepEqual(await balances(),base);
     // Simulate historical stale pack metadata in disposable QA only. The
     // original serial and stock movement evidence is never modified.
     if(box===children[0]){
      const setMembershipLocation=async(loc:string)=>scope(admin,async tx=>{
       await tx.query('ALTER TABLE public.electronics_serial_pack_memberships DISABLE TRIGGER serial_pack_memberships_guard');
       await tx.query('SET CONSTRAINTS ALL IMMEDIATE');
       await tx.query('UPDATE public.electronics_serial_pack_memberships SET location_id=$3 WHERE shop_id=$1 AND unit_id=$2',[shop,units[0],loc]);
       await tx.query('ALTER TABLE public.electronics_serial_pack_memberships ENABLE TRIGGER serial_pack_memberships_guard');
      });
      await setMembershipLocation(destination);
      try{
       const stale=await start(location,destination,1),prior=await balances();
       const rejected=await post(stale.path+'/dispatch',{expectedRevision:2,lines:[{lineId:stale.line,dispatchBase:1,dispatchSerialIds:[units[0]]}]});
       assert.equal(rejected.statusCode,409,rejected.body);assert.deepEqual(await balances(),prior);
       assert.equal((await exact()).find(u=>u.id===units[0]).custody_location_id,location);
      }finally{await setMembershipLocation(location);}
     }
     const closed=await post(op,{kind:'REPACK_BOX',containerId:box,locationId:location,unitIds:units,reason:'Repack after exact original member returns'});assert.equal(closed.statusCode,201,closed.body);
     const ev=await scope(admin,async tx=>(await tx.query("SELECT count(*)::int n FROM electronics_serial_pack_events WHERE shop_id=$1 AND kind='TRANSFER_ACCEPT' AND affected_unit_ids=ARRAY[$2::uuid] AND cardinality(affected_container_ids)=0",[shop,units[0]])).rows[0].n);assert.equal(ev,2);
    }
    assert.equal((await post(op,{kind:'REPACK_CARTON',containerId:carton,boxIds:children,locationId:location,reason:'Restore intact original carton for continuing regression'})).statusCode,201);
    assert.deepEqual(await balances(),{global:13,src:13,dst:0,transit:0});
    console.log('OPENED_LOOSE_TRANSFER_PASS: original and previously relocated opened box members, partial movement, replay, missing member denial and exact repack');
   }
   if(process.env.A00_PACK_QUARANTINE_QA==='YES'){
    assert.equal(process.env.A00_SEALED_TRANSFER_ONLY_QA,'YES');
    const qloc=randomUUID();
    await scope(admin,async tx=>tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'QPK','Pack quarantine','QUARANTINE',$4)",[shop,qloc,otherBranch,owner]));
    const t=await start(location,destination);
    assert.equal((await post(t.path+'/dispatch',{expectedRevision:2,lines:[{lineId:t.line,dispatchBase:4,dispatchSerialIds:ids}]})).statusCode,200);
    const qbody={expectedRevision:3,quarantineLocationId:qloc,inspectionEvidence:'Damaged sealed outside carton physically witnessed',lines:[{lineId:t.line,acceptedBase:0,quarantinedBase:4,quarantinedSerialIds:ids,lostBase:0,returnedBase:0}]};
    const split=await post(t.path+'/receipts',{...qbody,lines:[{...qbody.lines[0],quarantinedBase:2,quarantinedSerialIds:ids.slice(0,2),acceptedBase:2,acceptedSerialIds:ids.slice(2)}]});
    assert.equal(split.statusCode,409,split.body);
    const lost=await post(t.path+'/receipts',{...qbody,lines:[{...qbody.lines[0],quarantinedBase:0,quarantinedSerialIds:[],lostBase:2,lostSerialIds:ids.slice(0,2)}]});assert.equal(lost.statusCode,409,lost.body);
    const recv=await post(t.path+'/receipts',qbody);assert.equal(recv.statusCode,200,recv.body);
    const base='/inventory-locations/'+qloc;
    const packList=await get(base+'/quarantined-packs?rootId='+carton);assert.equal(packList.statusCode,200,packList.body);
    const pack=packList.json().packs[0];assert.equal(pack.id,carton);assert.deepEqual(pack.unitIds,ids.slice().sort());
    assert.deepEqual((await get(base+'/quarantined-serials')).json().units,[]);
    const release={unitId:ids[0],destinationLocationId:destination,expectedTransferId:pack.expectedTransferId,inspectionEvidence:'Exact serial inspected after unpack'};
    assert.equal((await post(base+'/release-serial',release)).statusCode,409);
    const opening={rootId:carton,productId:product,expectedTransferId:pack.expectedTransferId,inspectionEvidence:'Entire carton and every contained unit physically inspected',confirmed:true};
    const factsBefore=await facts(),exactBefore=await exact();
    for(const bad of [{...opening,rootId:children[0]},{...opening,expectedTransferId:randomUUID()},{...opening,productId:randomUUID()},{...opening,confirmed:false}]){
      const denied=await post(base+'/open-quarantined-pack',bad);assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);assert.deepEqual(await exact(),exactBefore);
    }
    const cashierOpen=await fastify!.inject({method:'POST',url:'/api/shops/'+shop+base+'/open-quarantined-pack',headers:{cookie:'ozzyl_session='+cashierToken,'x-ozzyl-client':'1','idempotency-key':key()},payload:opening});
    assert.equal(cashierOpen.statusCode,403,cashierOpen.body);
    const k=key(),pair=await Promise.all([post(base+'/open-quarantined-pack',opening,k),post(base+'/open-quarantined-pack',opening,k)]);
    for(const r of pair)assert.equal(r.statusCode,200,r.body);
    assert.deepEqual(pair.map(r=>r.json().replayed).sort(),[false,true]);assert.equal(pair[0].json().eventId,pair[1].json().eventId);
    assert.deepEqual(pair[0].json().unitIds,ids.slice().sort());assert.equal(pair[0].json().stockChanged,false);assert.equal(pair[0].json().moneyPosted,false);
    assert.deepEqual(await facts(),factsBefore);
    assert.equal((await post(base+'/open-quarantined-pack',opening)).statusCode,409);
    assert.deepEqual((await get(base+'/quarantined-packs')).json().packs,[]);
    const looseOptions=(await get(base+'/quarantined-serials')).json().units;assert.deepEqual(looseOptions.map((u:any)=>u.id).sort(),ids.slice().sort());
    const originalMember=(await exact()).find(u=>u.id===ids[0]);
    const priorMember=(await scope(admin,async tx=>(await tx.query("SELECT last_event_id,origin_location_id,location_id FROM electronics_serial_pack_memberships WHERE shop_id=$1 AND unit_id=$2",[shop,ids[0]])).rows[0]));
    const released=await post(base+'/release-serial',release);assert.equal(released.statusCode,200,released.body);assert.equal(released.json().globalStockChanged,false);
    if(process.env.AGENT_B_HISTORICAL_RELEASE_QA==='YES'){
     // Reproduce pre-#57 omitted pack metadata only on this private synthetic
     // fixture. Preserve the original actual serial release and stock movements.
     const priorBalances=await balances();
     const ledgerFacts=async()=>scope(admin,async tx=>(await tx.query("SELECT (SELECT count(*) FROM location_stock_events WHERE shop_id=$1) location_events,(SELECT count(*) FROM stock_movements WHERE shop_id=$1) stock_events,(SELECT count(*) FROM invoice_payments WHERE shop_id=$1) payments,(SELECT count(*) FROM refund_records WHERE shop_id=$1) refunds,(SELECT count(*) FROM electronics_serial_events WHERE shop_id=$1) serial_events",[shop])).rows[0]);
     const originalLedgers=await ledgerFacts();
     const currentPack=await scope(admin,async tx=>(await tx.query("SELECT id FROM electronics_serial_pack_events WHERE shop_id=$1 AND inspection_event_id=$2",[shop,released.json().eventId])).rows[0]);
     assert.ok(currentPack);
     await scope(admin,async tx=>{
      await tx.query('SET CONSTRAINTS ALL IMMEDIATE');
      await tx.query('ALTER TABLE electronics_serial_pack_memberships DISABLE TRIGGER serial_pack_memberships_guard');
      await tx.query("UPDATE electronics_serial_pack_memberships SET location_id=$3,origin_location_id=$4,last_event_id=$5 WHERE shop_id=$1 AND unit_id=$2",[shop,ids[0],priorMember.location_id,priorMember.origin_location_id,priorMember.last_event_id]);
      await tx.query('ALTER TABLE electronics_serial_pack_memberships ENABLE TRIGGER serial_pack_memberships_guard');
      await tx.query('ALTER TABLE electronics_serial_pack_events DISABLE TRIGGER serial_pack_events_immutable');
      await tx.query("DELETE FROM electronics_serial_pack_events WHERE shop_id=$1 AND id=$2",[shop,currentPack.id]);
      await tx.query('ALTER TABLE electronics_serial_pack_events ENABLE TRIGGER serial_pack_events_immutable');
     });
     const historical='/inventory-locations/'+destination+'/historical-serial-release';
     const found=await get(historical+'?serialNumber='+encodeURIComponent(originalMember.serial_number));assert.equal(found.statusCode,200,found.body);
     const c=found.json().units[0];assert.equal(c.unitId,ids[0]);assert.equal(c.inspectionEventId,released.json().eventId);
     const payload={unitId:c.unitId,productId:c.productId,sourceLocationId:c.sourceLocationId,priorEventId:c.priorEventId,inspectionEventId:c.inspectionEventId,serialNumber:c.serialNumber,inspectionEvidence:'Actual current physical serial and original historical release independently reviewed',confirmed:true};
     const cashier=await fastify!.inject({method:'POST',url:'/api/shops/'+shop+historical,headers:{cookie:'ozzyl_session='+cashierToken,'x-ozzyl-client':'1','idempotency-key':key()},payload});
     assert.equal(cashier.statusCode,403,cashier.body);
     for(const bad of [{...payload,serialNumber:'WRONG-SERIAL'},{...payload,priorEventId:randomUUID()},{...payload,inspectionEventId:randomUUID()},{...payload,confirmed:false}]){
      const denied=await post(historical,bad);assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);
     }
     await assert.rejects(scope(app,tx=>tx.query('UPDATE electronics_serial_pack_memberships SET location_id=$3 WHERE shop_id=$1 AND unit_id=$2',[shop,c.unitId,destination])));
     assert.deepEqual(await balances(),priorBalances);
     const idem=key(),pair=await Promise.all([post(historical,payload,idem),post(historical,payload,idem)]);
     for(const result of pair)assert.equal(result.statusCode,200,result.body);
     assert.deepEqual(pair.map(x=>x.json().replayed).sort(),[false,true]);assert.equal(pair[0].json().eventId,pair[1].json().eventId);
     assert.equal(pair[0].json().stockChanged,false);assert.equal(pair[0].json().moneyPosted,false);
     assert.equal((await post(historical,{...payload,inspectionEvidence:'Different request under original key'},idem)).statusCode,409);
     assert.equal((await post(historical,payload)).statusCode,409);
     assert.equal((await get(historical+'?serialNumber='+encodeURIComponent(c.serialNumber))).json().units.length,0);
     assert.deepEqual(await balances(),priorBalances);
     assert.deepEqual(await ledgerFacts(),originalLedgers);
     console.log('AGENT_B_HISTORICAL_RELEASE_RECONCILIATION_PASS: original physical release and exact stock evidence retained, one metadata correction and replay');
    }
    const checkReleased=async(loc:string)=>{
      const row=(await exact()).find(u=>u.id===ids[0]);assert.equal(row.location_id,loc);assert.equal(row.custody_location_id,loc);assert.equal(row.origin_location_id,location);
    };
    await checkReleased(destination);
    const receiptProof=await scope(admin,async tx=>(await tx.query("SELECT count(*)::int n FROM electronics_serial_pack_events e JOIN electronics_serial_events se ON se.shop_id=e.shop_id AND se.id=e.inspection_event_id WHERE e.shop_id=$1 AND e.kind IN ('QUARANTINE_RELEASE','HISTORICAL_RELEASE_RECONCILED') AND e.affected_unit_ids=ARRAY[$2::uuid] AND se.event_type='QUARANTINE_RELEASED'",[shop,ids[0]])).rows[0].n);assert.equal(receiptProof,1);
    for(const [from,to] of [[destination,location],[location,destination]]){
      const re=await start(from,to,1);
      const sent=await post(re.path+'/dispatch',{expectedRevision:2,lines:[{lineId:re.line,dispatchBase:1,dispatchSerialIds:[ids[0]]}]});assert.equal(sent.statusCode,200,sent.body);
      if(to===destination){
        const done=await post(re.path+'/receipts',{expectedRevision:3,quarantineLocationId:qloc,inspectionEvidence:'Previously unpacked loose member requires renewed inspection',lines:[{lineId:re.line,acceptedBase:0,quarantinedBase:1,quarantinedSerialIds:[ids[0]],lostBase:0,returnedBase:0}]});assert.equal(done.statusCode,200,done.body);await checkReleased(qloc);
        const quarantined=(await get(base+'/quarantined-serials')).json().units.find((u:any)=>u.id===ids[0]);assert.ok(quarantined);
        const laterRelease=await post(base+'/release-serial',{...release,expectedTransferId:quarantined.expectedTransferId});assert.equal(laterRelease.statusCode,200,laterRelease.body);await checkReleased(destination);
      }else{
        const done=await post(re.path+'/receipts',{expectedRevision:3,inspectionEvidence:'Released exact member witnessed at next shelf',lines:[{lineId:re.line,acceptedBase:1,acceptedSerialIds:[ids[0]],quarantinedBase:0,lostBase:0,returnedBase:0}]});assert.equal(done.statusCode,200,done.body);await checkReleased(to);
      }
    }

    const disposable=(await get(base+'/quarantined-serials')).json().units.find((u:any)=>u.id===ids[1]);
    const dispose=await post(base+'/dispose-serial',{unitId:disposable.id,productId:product,expectedTransferId:disposable.expectedTransferId,stockRevision:Number(disposable.stockRevision),inspectionEvidence:'Witnessed actual disposal of one damaged unit',confirmed:true});
    assert.equal(dispose.statusCode,200,dispose.body);assert.equal(dispose.json().moneyPosted,false);assert.equal(dispose.json().quantityBase,1);
    assert.deepEqual(await balances(),{global:12,src:9,dst:1,transit:0});
    const held=(await get(base+'/quarantined-serials')).json().units;assert.deepEqual(held.map((u:any)=>u.id).sort(),ids.slice(2).sort());
    const boxIds=(await exact()).filter(u=>u.box_id===boxes[0]).map(u=>u.id);
    assert.equal(boxIds.length,2);
    const boxTransfer=await start(location,destination,2);
    const boxDispatch=await post(boxTransfer.path+'/dispatch',{expectedRevision:2,lines:[{lineId:boxTransfer.line,dispatchBase:2,dispatchSerialIds:boxIds}]});assert.equal(boxDispatch.statusCode,200,boxDispatch.body);
    const boxRecv=await post(boxTransfer.path+'/receipts',{expectedRevision:3,quarantineLocationId:qloc,inspectionEvidence:'Damaged original sealed individual box',lines:[{lineId:boxTransfer.line,acceptedBase:0,quarantinedBase:2,quarantinedSerialIds:boxIds,lostBase:0,returnedBase:0}]});assert.equal(boxRecv.statusCode,200,boxRecv.body);
    const boxed=(await get(base+'/quarantined-packs?rootId='+boxes[0])).json().packs[0];
    assert.equal(boxed.kind,'BOX');assert.deepEqual(boxed.unitIds,boxIds.slice().sort());
    if(process.env.AGENT_A_PACK_CLASSIFICATION_QA==='YES'){
     assert.equal(boxed.members.length,2);
     const body={...opening,rootId:boxes[0],expectedTransferId:boxed.expectedTransferId,destinationLocationId:destination,
      members:boxed.members.map((m:any,i:number)=>({...m,disposition:i===0?'RELEASE':'HOLD'}))};
     const before=await exact(),balanceBefore=await balances();
     const path=base+'/classify-quarantined-pack';
     for(const invalid of [{...body,members:body.members.slice(0,1)},{...body,members:[body.members[0],body.members[0]]},{...body,members:[body.members[0],{...body.members[1],serialNumber:'INVALID-WITNESS'}]},{...body,destinationLocationId:location}]){
      const denied=await post(path,invalid);assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);
      assert.deepEqual(await exact(),before);assert.deepEqual(await balances(),balanceBefore);
     }
     const cashier=await fastify!.inject({method:'POST',url:'/api/shops/'+shop+path,headers:{cookie:'ozzyl_session='+cashierToken,'x-ozzyl-client':'1','idempotency-key':key()},payload:body});assert.equal(cashier.statusCode,403,cashier.body);
     const k=key(),pair=await Promise.all([post(path,body,k),post(path,body,k)]);
     for(const r of pair)assert.equal(r.statusCode,200,r.body);
     assert.deepEqual(pair.map(r=>r.json().replayed).sort(),[false,true]);
     const result=pair[0].json();assert.equal(result.eventId,pair[1].json().eventId);assert.equal(result.heldBase,1);assert.equal(result.releasedBase,1);assert.equal(result.moneyPosted,false);assert.equal(result.globalStockChanged,false);
     assert.deepEqual(await balances(),{global:12,src:7,dst:2,transit:0});
     const now=await exact();const good=now.find(u=>u.id===body.members[0].unitId),bad=now.find(u=>u.id===body.members[1].unitId);
     assert.equal(good.state,'AVAILABLE');assert.equal(good.custody_location_id,destination);assert.equal(good.box_id,null);
     assert.equal(bad.state,'AVAILABLE');assert.equal(bad.custody_location_id,qloc);assert.equal(bad.box_id,null);
     const heldAfter=(await get(base+'/quarantined-serials')).json().units;
     assert.deepEqual(heldAfter.map((u:any)=>u.id).sort(),[...ids.slice(2),bad.id].sort());
     assert.equal((await post(path,body)).statusCode,409);
     const heldUnit=heldAfter.find((u:any)=>u.id===bad.id);
     const disposal=await post(base+'/dispose-serial',{unitId:bad.id,productId:product,expectedTransferId:heldUnit.expectedTransferId,stockRevision:Number(heldUnit.stockRevision),inspectionEvidence:'Separately authorized physical disposal after mixed inspection',confirmed:true});assert.equal(disposal.statusCode,200,disposal.body);
     assert.deepEqual(await balances(),{global:11,src:7,dst:2,transit:0});
     console.log('AGENT_A_PACK_CLASSIFICATION_PASS: atomic unpack, exact member witness, release/hold, separate disposal, rollback and concurrency');
    }else{
     const boxOpen=await post(base+'/open-quarantined-pack',{...opening,rootId:boxes[0],expectedTransferId:boxed.expectedTransferId});assert.equal(boxOpen.statusCode,200,boxOpen.body);
     assert.deepEqual((await get(base+'/quarantined-serials')).json().units.map((u:any)=>u.id).sort(),[...ids.slice(2),...boxIds].sort());
     assert.deepEqual(await balances(),{global:12,src:7,dst:1,transit:0});
    }
    console.log('A00 PACK QUARANTINE PASS: whole carton and box receipt, explicit unpack, replay, unchanged money/stock, original inspected release and one-unit witnessed disposal');
   }
   if(process.env.AGENT_A_DAMAGED_SUPPLIER_RETURN_QA==='YES'){
    const qloc=randomUUID();
    await scope(admin,tx=>tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'QSUP','Supplier damage quarantine','QUARANTINE',$4)",[shop,qloc,otherBranch,owner]));
    const src=await scope(app,async tx=>(await tx.query("SELECT p.id payable,l.id line FROM purchase_receipt_lines l JOIN purchase_payables p ON p.shop_id=l.shop_id AND p.receipt_id=l.receipt_id WHERE l.shop_id=$1 AND l.product_id=$2",[shop,product])).rows[0]);
    const path='/purchase-payables/'+src.payable+'/returns';
    const t=await start(location,destination,4);
    assert.equal((await post(t.path+'/dispatch',{expectedRevision:2,lines:[{lineId:t.line,dispatchBase:4,dispatchSerialIds:ids}]})).statusCode,200);
    const recv=await post(t.path+'/receipts',{expectedRevision:3,quarantineLocationId:qloc,inspectionEvidence:'Owner witnessed original damaged carton at destination',lines:[{lineId:t.line,acceptedBase:0,quarantinedBase:4,quarantinedSerialIds:ids,lostBase:0,returnedBase:0}]});assert.equal(recv.statusCode,200,recv.body);
    const body={purchaseReceiptLineId:src.line,returnBaseUnits:'4',reason:'Original damaged carton returned to supplier',reference:'SUP-QA-1',physicalPackIds:[carton],damagedQuarantineLocationId:qloc,damageInspectionEvidence:'Original supplier carton formally rejected and physically handed over'};
    const payableRead=await get('/purchases/'+order+'/payables');assert.equal(payableRead.statusCode,200,payableRead.body);
    assert.deepEqual(payableRead.json().payables[0].lines[0].damagedReturnLocations,[{id:qloc,name:'Supplier damage quarantine'}]);
    const before=await exact(),prior=await balances();
    for(const invalid of [{...body,damagedQuarantineLocationId:undefined},{...body,damageInspectionEvidence:undefined},{...body,damagedQuarantineLocationId:destination},{...body,physicalPackIds:[children[0]]},{...body,returnBaseUnits:'3'},{...body,physicalPackIds:undefined,serialNumbers:serials.slice(0,4)}]){
     const denied=await post(path,invalid);assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);assert.deepEqual(await exact(),before);assert.deepEqual(await balances(),prior);
    }
    const cashierReturn=await fastify!.inject({method:'POST',url:'/api/shops/'+shop+path,headers:{cookie:'ozzyl_session='+cashierToken,'x-ozzyl-client':'1','idempotency-key':key()},payload:body});assert.equal(cashierReturn.statusCode,403,cashierReturn.body);
    const k=key(),pair=await Promise.all([post(path,body,k),post(path,body,k)]);
    assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join(' / '));
    const result=pair[0].json();assert.equal(result.returnId,pair[1].json().returnId);assert.equal(result.creditMinor,'400');assert.equal(result.apOffsetMinor,'400');assert.equal(result.returnedLocationId,qloc);assert.equal(result.receivedMoney,false);assert.equal(result.bankRefundRecorded,false);
    assert.deepEqual(await balances(),{global:9,src:9,dst:0,transit:0});assert.ok((await exact()).filter(u=>ids.includes(u.id)).every(u=>u.state==='SUPPLIER_RETURNED'&&u.location_id===qloc&&u.box_id!==null));
    const boxMembers=(await exact()).filter(u=>u.box_id===boxes[0]).map(u=>u.id);
    const boxT=await start(location,destination,2);
    assert.equal((await post(boxT.path+'/dispatch',{expectedRevision:2,lines:[{lineId:boxT.line,dispatchBase:2,dispatchSerialIds:boxMembers}]})).statusCode,200);
    const boxRecv=await post(boxT.path+'/receipts',{expectedRevision:3,quarantineLocationId:qloc,inspectionEvidence:'Owner witnessed original damaged individual box',lines:[{lineId:boxT.line,acceptedBase:0,quarantinedBase:2,quarantinedSerialIds:boxMembers,lostBase:0,returnedBase:0}]});assert.equal(boxRecv.statusCode,200,boxRecv.body);
    const qbase='/inventory-locations/'+qloc,box=(await get(qbase+'/quarantined-packs?rootId='+boxes[0])).json().packs[0];
    const opened=await post(qbase+'/open-quarantined-pack',{rootId:boxes[0],productId:product,expectedTransferId:box.expectedTransferId,inspectionEvidence:'Exact original box members inspected before supplier return',confirmed:true});assert.equal(opened.statusCode,200,opened.body);
    const loose=(await get(qbase+'/quarantined-serials')).json().units.find((u:any)=>u.id===boxMembers[0]);
    const looseReturn=await post(path,{...body,reference:'SUP-QA-2',returnBaseUnits:'1',physicalPackIds:undefined,serialNumbers:[loose.serialNumber]});assert.equal(looseReturn.statusCode,201,looseReturn.body);assert.equal(looseReturn.json().creditMinor,'100');assert.equal(looseReturn.json().returnedLocationId,qloc);
    assert.deepEqual(await balances(),{global:8,src:7,dst:0,transit:0});
    const proof=await scope(admin,tx=>tx.query("SELECT r.returned_base_units::int qty,r.credit_minor::int credit,r.damaged_quarantine_location_id,s.location_id,s.delta_pieces::int delta,a.ap_offset_minor::int ap FROM purchase_supplier_returns r JOIN stock_movements s ON s.shop_id=r.shop_id AND s.purchase_supplier_return_id=r.id JOIN purchase_supplier_return_allocations a ON a.shop_id=r.shop_id AND a.return_id=r.id WHERE r.shop_id=$1 ORDER BY qty DESC",[shop]));
    assert.deepEqual(proof.rows.map(x=>[x.qty,x.credit,x.delta,x.ap,x.location_id,x.damaged_quarantine_location_id]),[[4,400,-4,400,qloc,qloc],[1,100,-1,100,qloc,qloc]]);
    const held=(await get(qbase+'/quarantined-serials')).json().units;assert.deepEqual(held.map((u:any)=>u.id),[boxMembers[1]]);
    assert.ok((await post(path,body)).statusCode>=400);
    const normal=await post(path,{purchaseReceiptLineId:src.line,returnBaseUnits:'1',reason:'Normal original loose GRN stock return',reference:'SUP-QA-3',serialNumbers:[serials[12]]});assert.equal(normal.statusCode,201,normal.body);assert.equal(normal.json().returnedLocationId,location);assert.equal(normal.json().creditMinor,'100');
    assert.deepEqual(await balances(),{global:7,src:6,dst:0,transit:0});
    const money=await scope(admin,tx=>tx.query("SELECT (SELECT count(*)::int FROM purchase_supplier_refund_receipts WHERE shop_id=$1) refunds,(SELECT count(*)::int FROM purchase_supplier_payments WHERE shop_id=$1) payments",[shop]));
    assert.deepEqual(money.rows,[{refunds:0,payments:0}]);
    console.log('AGENT_A_DAMAGED_SUPPLIER_RETURN_PASS original quarantine whole carton and loose member, immutable cost and AP, rollback, exact replay, normal GRN return unchanged, no money received');
   }
   if(process.env.AGENT_A_SEALED_SHORTAGE_QA==='YES'){
    const qloc=randomUUID();
    await scope(admin,tx=>tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'QSHORT','Shortage inspection','QUARANTINE',$4)",[shop,qloc,otherBranch,owner]));
    const t=await start(location,destination,4);
    assert.equal((await post(t.path+'/dispatch',{expectedRevision:2,lines:[{lineId:t.line,dispatchBase:4,dispatchSerialIds:ids}]})).statusCode,200);
    const before=await exact(),balanceBefore=await balances(),qids=ids.slice(0,3),lost=ids.slice(3);
    const line={lineId:t.line,acceptedBase:0,quarantinedBase:3,quarantinedSerialIds:qids,lostBase:1,lostSerialIds:lost,returnedBase:0};
    const body={expectedRevision:3,quarantineLocationId:qloc,inspectionEvidence:'Owner witnessed damaged opened carton and missing exact serial',damagedShortageRootIds:[carton],lines:[line]};
    for(const invalid of [{...body,damagedShortageRootIds:undefined},{...body,damagedShortageRootIds:[children[0]]},{...body,damagedShortageRootIds:[carton,carton]},{...body,lines:[{...line,lostBase:0,lostSerialIds:[]}]},{...body,lines:[{...line,acceptedBase:1,acceptedSerialIds:[qids[0]],quarantinedBase:2,quarantinedSerialIds:qids.slice(1)}]}]){
     const denied=await post(t.path+'/receipts',invalid);assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);assert.deepEqual(await exact(),before);assert.deepEqual(await balances(),balanceBefore);
    }
    const cashier=await fastify!.inject({method:'POST',url:'/api/shops/'+shop+t.path+'/receipts',headers:{cookie:'ozzyl_session='+cashierToken,'x-ozzyl-client':'1','idempotency-key':key()},payload:body});assert.equal(cashier.statusCode,403,cashier.body);
    const idem=key(),pair=await Promise.all([post(t.path+'/receipts',body,idem),post(t.path+'/receipts',body,idem)]);
    for(const r of pair)assert.equal(r.statusCode,200,r.body);
    assert.deepEqual(pair.map(r=>r.json().replayed).sort(),[false,true]);assert.deepEqual(await balances(),{global:12,src:9,dst:0,transit:0});
    const states=await exact();assert.ok(states.filter(u=>qids.includes(u.id)).every(u=>u.state==='AVAILABLE'&&u.custody_location_id===qloc&&u.location_id===qloc&&u.box_id===null));
    assert.ok(states.filter(u=>lost.includes(u.id)).every(u=>u.state==='TRANSFER_LOST'&&u.custody_phase==='LOST'&&u.custody_location_id===null&&u.box_id===null));
    const proof=await scope(admin,tx=>tx.query("SELECT e.before_state,e.affected_unit_ids,s.delta_pieces::int delta FROM electronics_serial_pack_events e JOIN stock_movements s ON s.shop_id=e.shop_id AND s.product_id=e.product_id AND s.reason='G16 approved transfer loss '||e.transfer_event_id::text WHERE e.shop_id=$1 AND e.kind='TRANSFER_SHORTAGE_OPEN'",[shop]));
    assert.equal(proof.rows.length,1);assert.equal(proof.rows[0].delta,-1);assert.deepEqual(proof.rows[0].affected_unit_ids,ids.slice().sort());
    const opts=(await get('/inventory-locations/'+qloc+'/quarantined-serials')).json().units;assert.deepEqual(opts.map((u:any)=>u.id).sort(),qids.slice().sort());
    const release=await post('/inventory-locations/'+qloc+'/release-serial',{unitId:opts[0].id,destinationLocationId:destination,expectedTransferId:opts[0].expectedTransferId,inspectionEvidence:'Exact present member physically verified after shortage'});assert.equal(release.statusCode,200,release.body);
    assert.deepEqual(await balances(),{global:12,src:9,dst:1,transit:0});
    assert.equal((await post(t.path+'/receipts',body)).statusCode,409);
    console.log('AGENT_A_SEALED_SHORTAGE_PASS exact missing and quarantine members, rollback, parallel replay, recognized loss and subsequent salvage');
   }
   if(process.env.AGENT_B_WHOLE_PACK_LOSS_QA==='YES'){
    assert.equal(process.env.A00_PACK_QUARANTINE_QA,undefined);
    const boxMembers=(await exact()).filter(u=>u.box_id===boxes[0]).map(u=>u.id);
    for(const [root,unitIds,unitKind] of [[carton,ids,cartonUnit],[boxes[0],boxMembers,boxUnit]] as [string,string[],string][]){
     const quantity=unitIds.length,prior=await balances(),t=await start(location,destination,quantity);
     const sent=await post(t.path+'/dispatch',{expectedRevision:2,lines:[{lineId:t.line,dispatchBase:quantity,dispatchSerialIds:unitIds}]});
     assert.equal(sent.statusCode,200,sent.body);
     const transit=await balances();assert.deepEqual(transit,{...prior,src:prior.src-quantity,transit:quantity});
     const scan=await get(t.path+'/serial-scan?'+new URLSearchParams({lineId:t.line,lane:'forward',expectedRevision:'3',serialNumber:root}));
     assert.equal(scan.statusCode,200,scan.body);assert.equal(scan.json().units[0].lossAllowed,true);
     assert.deepEqual(scan.json().units[0].memberIds.slice().sort(),unitIds.slice().sort());
     const payload={expectedRevision:3,inspectionEvidence:'Owner independently verified the complete sealed pack lost in transit',lines:[{lineId:t.line,acceptedBase:0,quarantinedBase:0,lostBase:quantity,lostSerialIds:unitIds,returnedBase:0}]};
     const cashierLoss=await fastify!.inject({method:'POST',url:'/api/shops/'+shop+t.path+'/receipts',headers:{cookie:'ozzyl_session='+cashierToken,'x-ozzyl-client':'1','idempotency-key':key()},payload});
     assert.equal(cashierLoss.statusCode,403,cashierLoss.body);
     const partial=await post(t.path+'/receipts',{...payload,lines:[{...payload.lines[0],lostBase:quantity-1,lostSerialIds:unitIds.slice(1)}]});
     assert.equal(partial.statusCode,409,partial.body);assert.deepEqual(await balances(),transit);
     const bad=await post(t.path+'/receipts',{...payload,inspectionEvidence:'short'});assert.ok(bad.statusCode>=400&&bad.statusCode<500,bad.body);
     const money=async()=>scope(admin,async tx=>(await tx.query("SELECT (SELECT count(*) FROM invoice_payments WHERE shop_id=$1) payments,(SELECT count(*) FROM refund_records WHERE shop_id=$1) refunds",[shop])).rows[0]);
     const beforeMoney=await money(),idem=key(),pair=await Promise.all([post(t.path+'/receipts',payload,idem),post(t.path+'/receipts',payload,idem)]);
     for(const r of pair)assert.equal(r.statusCode,200,r.body);
     assert.deepEqual(pair.map(r=>r.json().replayed).sort(),[false,true]);
     assert.deepEqual(await balances(),{...prior,src:prior.src-quantity,global:prior.global-quantity,transit:0});
     assert.deepEqual(await money(),beforeMoney);
     assert.ok((await exact()).filter(u=>unitIds.includes(u.id)).every(u=>u.state==='TRANSFER_LOST'&&u.custody_phase==='LOST'&&u.custody_location_id===null&&u.box_id!==null&&u.location_id===location));
     const proof=await scope(admin,async tx=>(await tx.query("SELECT e.affected_unit_ids,e.affected_container_ids,e.after_state,s.delta_pieces FROM electronics_serial_pack_events e JOIN stock_movements s ON s.shop_id=e.shop_id AND s.product_id=e.product_id AND s.reason='G16 approved transfer loss '||e.transfer_event_id::text WHERE e.shop_id=$1 AND e.kind='TRANSFER_LOSS' AND (e.before_state->>'rootId')::uuid=$2",[shop,root])).rows);
     assert.equal(proof.length,1);assert.deepEqual(proof[0].affected_unit_ids,unitIds.slice().sort());assert.ok(proof[0].affected_container_ids.includes(root));assert.equal(proof[0].after_state.physicalLocationId,null);assert.equal(Number(proof[0].delta_pieces),-quantity);
     const pick=await options('locationId='+location+'&sellingUnitId='+unitKind);assert.equal(pick.statusCode,200,pick.body);assert.ok(!pick.json().units.some((x:any)=>x.id===root));
     assert.equal((await post(op,{kind:root===carton?'OPEN_CARTON':'OPEN_BOX',containerId:root,locationId:location,reason:'Cannot open original lost pack'})).statusCode,409);
     const duplicate=await post(t.path+'/receipts',payload);assert.equal(duplicate.statusCode,409,duplicate.body);
    }
    const historical=await get('/products/'+product+'/physical-packs?locationId='+location);
    assert.equal(historical.statusCode,200,historical.body);
    const hist=historical.json().serialPack.snapshot;
    const lostIds=[...ids,...boxMembers].sort();
    const packHistory=historical.json().serialPack;
    assert.deepEqual(packHistory.history.filter((h:any)=>h.kind==='TRANSFER_LOSS').flatMap((h:any)=>h.affectedUnitIds).sort(),lostIds);
    assert.deepEqual(packHistory.availableUnitIds.slice().sort(),(await exact()).filter(u=>!lostIds.includes(u.id)).map(u=>u.id).sort());
    assert.deepEqual(hist.pieces.filter((p:any)=>p.state==='TRANSFER_LOST').map((p:any)=>p.unitId).sort(),lostIds);
    const beforeSibling=await balances(),lostBefore=(await exact()).filter(u=>lostIds.includes(u.id));
    const opened=await post(op,{kind:'OPEN_BOX',containerId:boxes[1],locationId:location,reason:'Open unaffected box beside original lost packs'});
    assert.equal(opened.statusCode,201,opened.body);
    const repacked=await post(op,{kind:'REPACK_BOX',containerId:boxes[1],locationId:location,unitIds:opened.json().plan.affectedUnitIds,reason:'Restore unaffected box beside original lost packs'});
    assert.equal(repacked.statusCode,201,repacked.body);
    assert.deepEqual(await balances(),beforeSibling);
    assert.deepEqual((await exact()).filter(u=>lostIds.includes(u.id)),lostBefore);
    console.log('WHOLE_PACK_LOSS_PASS exact carton and box, original loss receipt, replay, historical snapshot and unaffected sibling open/repack, no cash movement');
   }
  });
 }
 if(process.env.A00_SEALED_TRANSFER_ONLY_QA!=='YES'&&process.env.A00_IMMEDIATE_DAMAGED_ONLY_QA!=='YES'){
 if(process.env.AGENT_A_AUTO_EXPIRY_QA==='YES'){
  await pass('automatic expiry rejects sealed and loose serial custody with full original checkout rollback',async()=>{
   const prior=await facts(),today=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
   for(const body of [orderBody([boxes[0]]),{...orderBody([boxes[0]]),lines:[{...loose(serials[12]),requiresDelivery:true}]}]){
    const r=await post('/orders',{...body,reservationExpiresOn:today,autoReleaseReservation:true});assert.equal(r.statusCode,409,r.body);
    assert.equal(r.json().code,'G16_AUTO_EXPIRY_ORIGINAL_PCS_REQUIRED');assert.deepEqual(await facts(),prior);
   }
  });
 }
 await pass('location selling-unit picker and exact UUID scan',async()=>{
 const q='locationId='+location+'&sellingUnitId=';
 const car=await options(q+cartonUnit);assert.equal(car.statusCode,200,car.body);assert.deepEqual(car.json().units.map((u:any)=>u.id),[carton]);
 const box=await options(q+boxUnit);assert.equal(box.statusCode,200,box.body);assert.deepEqual(box.json().units.map((u:any)=>u.id).sort(),[...boxes].sort());
 const scan=await options(q+boxUnit+'&serialNumber='+boxes[0]);assert.equal(scan.statusCode,200,scan.body);assert.deepEqual(scan.json().units.map((u:any)=>u.id),[boxes[0]]);
 const nested=await options(q+boxUnit+'&serialNumber='+children[0]);assert.equal(nested.statusCode,200,nested.body);assert.deepEqual(nested.json().units,[]);
 });
 await pass('wrong factor, nested box, duplicate selection, direct serial and rollback',async()=>{
 const before=await facts();
 for(const payload of [bill([invoiceLine([carton],boxUnit)],200),bill([invoiceLine([children[0]],boxUnit)],200),bill([invoiceLine([boxes[0],boxes[0]],boxUnit)],400),bill([loose(serials[0])],100),bill([invoiceLine([boxes[0]],boxUnit),invoiceLine([boxes[0]],boxUnit)],400)]){
 const r=await post('/bills',payload);assert.equal(r.statusCode,409,r.body);
 assert.deepEqual(await facts(),before);}
 });
 await pass('mixed Carton + Box + loose checkout and same-key replay',async()=>{
 const payload=bill([invoiceLine([carton],cartonUnit),invoiceLine([boxes[0]],boxUnit),loose(serials[12])],700),idem=key();
 const pair=await Promise.all([post('/bills',payload,idem),post('/bills',payload,idem)]);assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join(' / '));
 const r=pair.find(r=>r.statusCode===201)!;const replay=pair.find(r=>r.statusCode===200)!;assert.equal(replay.json().id,r.json().id);
 const receipt=await get('/bills/'+r.json().id+'/receipt');assert.equal(receipt.statusCode,200,receipt.body);const groups=receipt.json().lines.flatMap((l:any)=>l.sealedPackGroups??[]);assert.deepEqual(groups.map((g:any)=>g.physicalId).sort(),[carton,boxes[0]].sort());assert.equal(groups.flatMap((g:any)=>g.serialKeys).length,6);
 const f=await facts();assert.equal(f.physical,6);assert.equal(f.delivered,7);assert.equal(f.groups,2);assert.equal(f.warranty,7);assert.equal(f.payments,1);
 const history=await scope(app,tx=>tx.query("SELECT kind,selling_factor,cardinality(unit_ids) count FROM electronics_serial_pack_invoice_groups WHERE shop_id=$1 ORDER BY kind",[shop]));
 assert.deepEqual(history.rows,[{kind:'BOX',selling_factor:2,count:2},{kind:'CARTON',selling_factor:4,count:4}]);
 });
 await pass('two simultaneous bills selecting same exact remaining Box commit only once',async()=>{
 const payload=bill([invoiceLine([boxes[1]],boxUnit)],200);
 const results=await Promise.all([post('/bills',payload),post('/bills',payload)]);
 assert.deepEqual(results.map(x=>x.statusCode).sort(),[201,409],results.map(x=>x.body).join(' / '));
 const f=await facts();assert.equal(f.physical,4);assert.equal(f.delivered,9);assert.equal(f.groups,3);
 });
 await pass('whole pack reservation, idempotent replay and unpaid cancellation restore exact packs',async()=>{
 const body=orderBody(boxes.slice(2)),idem=key();
 const r=await post('/orders',body,idem);assert.equal(r.statusCode,201,r.body);const invoice=r.json().order.invoiceId;
 const replay=await post('/orders',body,idem);assert.equal(replay.statusCode,200,replay.body);
 const before=await facts();assert.equal(before.reserved,4);assert.equal(before.allocated,4);
 const blocked=await post('/bills',bill([invoiceLine([boxes[2]],boxUnit)],200));assert.equal(blocked.statusCode,409,blocked.body);assert.deepEqual(await facts(),before);
 const cancel=await post('/orders/'+invoice+'/cancel',{reason:'Exact sealed reservation cancellation'});assert.equal(cancel.statusCode,200,cancel.body);
 const f=await facts();assert.equal(f.reserved,0);assert.equal(f.allocated,0);assert.equal(f.physical,4);assert.equal(f.available,4);
 });
 await pass('paid undelivered order cancellation releases complete original packs without restocking',async()=>{
 for(const amount of [400,100]){
 const body={...orderBody(boxes.slice(2)),initialPayments:[{amountMinor:amount,method:'MANUAL_BANK',receivedOn:'2026-11-21',branchId:branch}]};
 const created=await post('/orders',body);assert.equal(created.statusCode,201,created.body);const invoice=created.json().order.invoiceId;
 const payload={scope:amount===400?'FULL_UNDELIVERED':'FULL_RETURN',...(amount===100?{receivedItems:[]}:{}),confirmed:true,reason:'Synthetic paid never delivered pack cancellation',expectedCreditMinor:400,refundAmountMinor:amount,method:'MANUAL_BANK',branchId:branch};
 const idem=key(),pair=await Promise.all([post('/orders/'+invoice+'/returns',payload,idem),post('/orders/'+invoice+'/returns',payload,idem)]);
 assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join(' / '));
 const result=pair[0].json();assert.equal(result.refundAmountMinor,amount);assert.equal(result.physicalRestockedPieces,0);
 assert.deepEqual(result.releasedByProduct,[{productId:product,pieces:2*2}]);
 const f=await facts();assert.equal(f.physical,4);assert.equal(f.available,4);assert.equal(f.reserved,0);assert.equal(f.allocated,0);
 }
 });
 await pass('inspected intact paid full return after partial physical delivery releases remaining pack',async()=>{
 const body={...orderBody(boxes.slice(2)),initialPayments:[{amountMinor:100,method:'MANUAL_BANK',receivedOn:'2026-11-21',branchId:branch}]};
 const created=await post('/orders',body);assert.equal(created.statusCode,201,created.body);
 const invoice=created.json().order.invoiceId,line=created.json().order.lineItems[0].id;
 const first=await post('/orders/'+invoice+'/handovers',{items:[{invoiceLineId:line,quantity:'1',physicalPackIds:[boxes[2]]}],handedOverOn:'2026-11-21'});assert.equal(first.statusCode,200,first.body);
 const detail=await get('/orders/'+invoice);assert.equal(detail.statusCode,200,detail.body);assert.equal(detail.json().g16FullReturnLocation.id,location);
 const returnedPicker=await options('invoiceLineId='+line+'&state=DELIVERED');assert.equal(returnedPicker.statusCode,200,returnedPicker.body);assert.deepEqual(returnedPicker.json().units.map((u:any)=>u.id),[boxes[2]]);
 const path='/orders/'+invoice+'/returns';
 const received={invoiceLineId:line,quantity:'1',inspected:true,intactSealsInspected:true,physicalPackIds:[boxes[2]]};
 const payload={scope:'FULL_RETURN',confirmed:true,reason:'Synthetic intact pack physically inspected',expectedCreditMinor:400,refundAmountMinor:100,method:'MANUAL_BANK',branchId:branch,returnLocationId:location,receivedItems:[received]};
 const before=await facts();assert.equal(before.physical,2);assert.equal(before.reserved,2);
 for(const wrong of [{...received,physicalPackIds:[boxes[3]]},{...received,intactSealsInspected:undefined},{...received,physicalPackIds:[boxes[2],boxes[2]]}]){
 const bad=await post(path,{...payload,receivedItems:[wrong]});assert.equal(bad.statusCode,409,bad.body);assert.deepEqual(await facts(),before);
 }
 const idem=key(),pair=await Promise.all([post(path,payload,idem),post(path,payload,idem)]);
 assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join(' / '));
 const result=pair[0].json();assert.equal(result.returnId,pair[1].json().returnId);assert.equal(result.refundAmountMinor,100);assert.equal(result.physicalRestockedPieces,2);
 assert.deepEqual(result.releasedByProduct,[{productId:product,pieces:2}]);
 const f=await facts();assert.equal(f.physical,4);assert.equal(f.available,4);assert.equal(f.reserved,0);assert.equal(f.allocated,0);
 const evidence=await scope(app,tx=>tx.query('SELECT container_id FROM electronics_serial_pack_return_inspections WHERE shop_id=$1 AND return_id=$2',[shop,result.returnId]));
 assert.deepEqual(evidence.rows,[{container_id:boxes[2]}]);
 const eligible=await options('locationId='+location+'&sellingUnitId='+boxUnit);assert.equal(eligible.statusCode,200,eligible.body);assert.deepEqual(eligible.json().units.map((u:any)=>u.id).sort(),boxes.slice(2).sort());
 const op='/products/'+product+'/physical-packs/operations';
 const opened=await post(op,{kind:'OPEN_BOX',containerId:boxes[2],locationId:location,reason:'Inspect returned intact pack and reclassify'});assert.equal(opened.statusCode,201,opened.body);
 const loose=await options('locationId='+location+'&sellingUnitId='+boxUnit);assert.equal(loose.statusCode,200,loose.body);assert.deepEqual(loose.json().units.map((u:any)=>u.id),[boxes[3]]);
 const reclosed=await post(op,{kind:'REPACK_BOX',containerId:boxes[2],locationId:location,unitIds:opened.json().plan.affectedUnitIds,reason:'Reclose equivalent exact pack contents'});assert.equal(reclosed.statusCode,201,reclosed.body);
 assert.deepEqual(await facts(),f);
 const historic=await get('/bills/'+invoice+'/receipt');assert.equal(historic.statusCode,200,historic.body);assert.equal(historic.json().lines[0].sealedPackGroups.length,2);
 });
 await pass('partial handover by whole historical Box, mixed-member attack rolls back, replay, then full',async()=>{
 const r=await post('/orders',orderBody(boxes.slice(2)));assert.equal(r.statusCode,201,r.body);
 const invoice=r.json().order.invoiceId,line=r.json().order.lineItems[0].id;
 const hand=(item:object,idem=key())=>post('/orders/'+invoice+'/handovers',{items:[{invoiceLineId:line,quantity:'1',...item}],handedOverOn:'2026-11-21'},idem);
 const original=r.json().order.lineItems[0].sealedPackGroups;assert.equal(original.length,2);
 const picker=await options('invoiceLineId='+line);assert.equal(picker.statusCode,200,picker.body);assert.deepEqual(picker.json().units.map((u:any)=>u.id).sort(),boxes.slice(2).sort());
 const before=await facts();const split=await hand({serialNumbers:[serials[8],serials[10]]});assert.equal(split.statusCode,409,split.body);assert.deepEqual(await facts(),before);
 const idem=key(),partial=await hand({physicalPackIds:[boxes[2]]},idem);assert.equal(partial.statusCode,200,partial.body);
 const replay=await hand({physicalPackIds:[boxes[2]]},idem);assert.equal(replay.statusCode,200,replay.body);
 const f=await facts();assert.equal(f.physical,2);assert.equal(f.reserved,2);assert.equal(f.allocated,2);assert.equal(f.delivered,11);
 const last=await hand({physicalPackIds:[boxes[3]]});assert.equal(last.statusCode,200,last.body);
 const end=await facts();assert.equal(end.physical,0);assert.equal(end.location,0);assert.equal(end.reserved,0);assert.equal(end.allocated,0);assert.equal(end.delivered,13);assert.equal(end.warranty,15); // retain the first returned sale's two immutable warranty histories
 });
 await pass('mixed whole Box and loose serial full return is atomic with original return-linked serial events',async()=>{
  const lastOrder=await scope(admin,tx=>tx.query("SELECT id FROM invoices WHERE shop_id=$1 AND tracked_order AND delivery_stage='FULFILLED' AND status='POSTED' ORDER BY created_at DESC LIMIT 1",[shop]));
  const prior=lastOrder.rows[0].id,detail=(await get('/orders/'+prior)).json();
  const restore={scope:'FULL_RETURN',confirmed:true,reason:'Synthetic original two intact boxes inspected',expectedCreditMinor:400,refundAmountMinor:0,returnLocationId:location,receivedItems:[{invoiceLineId:detail.order.lineItems[0].id,quantity:'2',inspected:true,intactSealsInspected:true,physicalPackIds:boxes.slice(2)}]};
  const restored=await post('/orders/'+prior+'/returns',restore);assert.equal(restored.statusCode,201,restored.body);
  const op='/products/'+product+'/physical-packs/operations';
  const opened=await post(op,{kind:'OPEN_BOX',containerId:boxes[3],locationId:location,reason:'Original box physically opened for exact loose sale'});assert.equal(opened.statusCode,201,opened.body);
  const body={...orderBody([boxes[2]]),lines:[{...invoiceLine([boxes[2]],boxUnit),requiresDelivery:true},{...loose(serials[10]),requiresDelivery:true}],initialPayments:[{amountMinor:200,method:'MANUAL_BANK',receivedOn:'2026-11-21',branchId:branch}]};
  const orderReply=await post('/orders',body);assert.equal(orderReply.statusCode,201,orderReply.body);
  const invoice=orderReply.json().order.invoiceId,lines=orderReply.json().order.lineItems;
  const packed=lines.find((l:any)=>l.sealedPackGroups?.length),piece=lines.find((l:any)=>!l.sealedPackGroups?.length);
  const handed=await post('/orders/'+invoice+'/handovers',{items:[{invoiceLineId:packed.id,quantity:'1',physicalPackIds:[boxes[2]]},{invoiceLineId:piece.id,quantity:'1',serialNumbers:[serials[10]]}],handedOverOn:'2026-11-21'});assert.equal(handed.statusCode,200,handed.body);
  const read=await get('/orders/'+invoice);assert.equal(read.statusCode,200,read.body);assert.equal(read.json().g16FullReturnLocation.id,location);
  const received=[{invoiceLineId:packed.id,quantity:'1',inspected:true,intactSealsInspected:true,physicalPackIds:[boxes[2]]},{invoiceLineId:piece.id,quantity:'1',inspected:true,serialNumbers:[serials[10]]}];
  const payload={scope:'FULL_RETURN',confirmed:true,reason:'Synthetic exact mixed return inspection',expectedCreditMinor:300,refundAmountMinor:200,method:'MANUAL_BANK',branchId:branch,returnLocationId:location,receivedItems:received};
  const before=await facts();
  const wrong=await post('/orders/'+invoice+'/returns',{...payload,receivedItems:[received[0],{...received[1],serialNumbers:[serials[11]]}]});assert.equal(wrong.statusCode,409,wrong.body);assert.deepEqual(await facts(),before);
  // Challenge the full sealed/loose original partition with incomplete,
  // duplicate, over-counted and cross-line evidence; every rejected attempt
  // must preserve financial, physical, serial and COGS ledgers.
  const mixedLedger=async()=>scope(admin,async tx=>(await tx.query(`SELECT
   (SELECT count(*)::int FROM refund_records WHERE shop_id=$1) refunds,
   (SELECT count(*)::int FROM invoice_payments WHERE shop_id=$1) payments,
   (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) movements,
   (SELECT count(*)::int FROM cogs_stock_events WHERE shop_id=$1) costs,
   (SELECT count(*)::int FROM electronics_serial_events WHERE shop_id=$1) serials,
   (SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1) locations,
   (SELECT count(*)::int FROM electronics_serial_pack_return_inspections WHERE shop_id=$1) inspections,
   (SELECT count(*)::int FROM idempotency_keys WHERE shop_id=$1) idempotency`,[shop])).rows[0]);
  const beforeMixedLedger=await mixedLedger();
  for(const wrongItems of [
   [received[0]],
   [{...received[0],physicalPackIds:[boxes[2],boxes[2]]},received[1]],
   [{...received[0],quantity:'2'},received[1]],
   [{...received[0],invoiceLineId:piece.id},received[1]],
   [received[0],{...received[1],invoiceLineId:packed.id}],
   [received[0],{...received[1],serialNumbers:[serials[8]]}]
  ]){
   const denied=await post('/orders/'+invoice+'/returns',{...payload,receivedItems:wrongItems});
   assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);
   assert.deepEqual(await facts(),before);
   assert.deepEqual(await mixedLedger(),beforeMixedLedger);
  }
  // Two independent idempotency keys race for the same original money and
  // stock return. Exactly one committed FULL_RETURN is allowed.
  const distinctKeys=[key(),key()];
  const raced=await Promise.all(distinctKeys.map(idem=>post('/orders/'+invoice+'/returns',payload,idem)));
  assert.deepEqual(raced.map(x=>x.statusCode).sort(),[201,409],raced.map(x=>x.body).join(' / '));
  const returned=raced.find(x=>x.statusCode===201)!;
  const result=returned.json();assert.equal(result.refundAmountMinor,200);assert.equal(result.physicalRestockedPieces,3);
  const commitCount=await scope(app,tx=>tx.query("SELECT count(*)::int n FROM invoice_order_returns WHERE shop_id=$1 AND invoice_id=$2",[shop,invoice]));
  assert.equal(commitCount.rows[0].n,1);
  const afterSingle=await mixedLedger();
  assert.deepEqual(afterSingle,{
   ...beforeMixedLedger,
   refunds:beforeMixedLedger.refunds+1,
   inspections:beforeMixedLedger.inspections+1,
   payments:beforeMixedLedger.payments,
   movements:beforeMixedLedger.movements+2,
   costs:beforeMixedLedger.costs+2,
   serials:beforeMixedLedger.serials+6,
   locations:beforeMixedLedger.locations+2,
   idempotency:beforeMixedLedger.idempotency+1
  },'Distinct-key losing request must add zero finance, stock, COGS, serial, location or idempotency side effects');
  const after=await facts();assert.equal(after.available,4);assert.equal(after.physical,4);assert.equal(after.reserved,0);
  const audit=await scope(app,tx=>tx.query("SELECT event_type,count(*)::int n FROM electronics_serial_events WHERE shop_id=$1 AND order_return_id=$2 GROUP BY event_type ORDER BY event_type",[shop,result.returnId]));
  assert.deepEqual(audit.rows,[{event_type:'RESTOCKED',n:3},{event_type:'RETURNED',n:3}]);
  await assert.rejects(scope(app,tx=>tx.query("UPDATE electronics_serial_pack_return_inspections SET actor_user_id=$1 WHERE shop_id=$2 AND return_id=$3",[owner,shop,result.returnId])),/permission denied/);
 });
 await pass('mixed paid undelivered cancellations bind all released serials to the original return',async()=>{
  for(const amount of [300,100]){
   const body={...orderBody([boxes[2]]),lines:[{...invoiceLine([boxes[2]],boxUnit),requiresDelivery:true},{...loose(serials[10]),requiresDelivery:true}],initialPayments:[{amountMinor:amount,method:'MANUAL_BANK',receivedOn:'2026-11-21',branchId:branch}]};
   const created=await post('/orders',body);assert.equal(created.statusCode,201,created.body);
   const invoice=created.json().order.invoiceId;
   const payload={scope:amount===300?'FULL_UNDELIVERED':'FULL_RETURN',...(amount===100?{receivedItems:[]}:{}),confirmed:true,reason:'Synthetic mixed exact paid cancellation',expectedCreditMinor:300,refundAmountMinor:amount,method:'MANUAL_BANK',branchId:branch};
   const before=await facts();assert.equal(before.reserved,3);assert.equal(before.physical,4);
   const wrong=await post('/orders/'+invoice+'/returns',{...payload,refundAmountMinor:amount-1});assert.equal(wrong.statusCode,409,wrong.body);assert.deepEqual(await facts(),before);
   const idem=key(),pair=await Promise.all([post('/orders/'+invoice+'/returns',payload,idem),post('/orders/'+invoice+'/returns',payload,idem)]);
   assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join(' / '));
   const result=pair[0].json();assert.equal(result.refundAmountMinor,amount);assert.equal(result.physicalRestockedPieces,0);
   assert.deepEqual(result.releasedByProduct,[{productId:product,pieces:3}]);
   const audit=await scope(app,tx=>tx.query("SELECT event_type,count(*)::int n FROM electronics_serial_events WHERE shop_id=$1 AND order_return_id=$2 GROUP BY event_type",[shop,result.returnId]));
   assert.deepEqual(audit.rows,[{event_type:'RELEASED',n:3}]);
   const after=await facts();assert.equal(after.physical,4);assert.equal(after.available,4);assert.equal(after.reserved,0);
  }
  const op='/products/'+product+'/physical-packs/operations';
  const opened=await post(op,{kind:'OPEN_BOX',containerId:boxes[2],locationId:location,reason:'Physically open retained intact pack after mixed return'});assert.equal(opened.statusCode,201,opened.body);
  const reclosed=await post(op,{kind:'REPACK_BOX',containerId:boxes[2],locationId:location,unitIds:opened.json().plan.affectedUnitIds,reason:'Reclose exact original units after inspection'});assert.equal(reclosed.statusCode,201,reclosed.body);
  const after=await facts();assert.equal(after.physical,4);assert.equal(after.available,4);assert.equal(after.reserved,0);
 });
 await pass('exact repeated partial intact pack and loose return, remaining reservation release, and terminal refund',async()=>{
  const body={...orderBody([boxes[2]]),lines:[{...invoiceLine([boxes[2]],boxUnit),requiresDelivery:true},{...loose(serials[10]),quantity:'2',serialNumbers:serials.slice(10,12),requiresDelivery:true}],initialPayments:[{amountMinor:400,method:'MANUAL_BANK',receivedOn:'2026-11-21',branchId:branch}]};
  const created=await post('/orders',body);assert.equal(created.statusCode,201,created.body);
  const invoice=created.json().order.invoiceId,lines=created.json().order.lineItems;
  const packed=lines.find((l:any)=>l.sealedPackGroups?.length),piece=lines.find((l:any)=>!l.sealedPackGroups?.length);
  const handed=await post('/orders/'+invoice+'/handovers',{items:[{invoiceLineId:packed.id,quantity:'1',physicalPackIds:[boxes[2]]},{invoiceLineId:piece.id,quantity:'1',serialNumbers:[serials[10]]}],handedOverOn:'2026-11-21'});
  assert.equal(handed.statusCode,200,handed.body);
  const path='/orders/'+invoice+'/returns',detail=(await get('/orders/'+invoice)).json();assert.equal(detail.g16PartialReturnEnabled,true);
  const receive={invoiceLineId:packed.id,quantity:'1',receivedQuantity:'1',inspected:true,restockable:true,intactSealsInspected:true,physicalPackIds:[boxes[2]]};
  const release={invoiceLineId:piece.id,quantity:'1',receivedQuantity:'0',inspected:false,restockable:false,releaseSerialNumbers:[serials[11]]};
  const draft={scope:'PARTIAL_ITEMS',items:[receive,release],refundAmountMinor:300};
  const quote=await post(path+'/preview',draft);assert.equal(quote.statusCode,200,quote.body);assert.equal(quote.json().expectedCreditMinor,300);
  const payload={...draft,confirmed:true,reason:'Synthetic exact partial return and reservation release',expectedCreditBeforeMinor:0,expectedCreditMinor:300,returnLocationId:location,method:'MANUAL_BANK',branchId:branch};
  const before=await facts();assert.equal(before.physical,1);assert.equal(before.reserved,1);
  for(const invalid of [{...receive,physicalPackIds:[boxes[3]]},{...receive,intactSealsInspected:undefined},{...receive,physicalPackIds:[boxes[2],boxes[2]]}]){
    const bad=await post(path,{...payload,items:[invalid,release]});assert.equal(bad.statusCode,409,bad.body);assert.deepEqual(await facts(),before);
  }
  const wrongRelease=await post(path,{...payload,items:[receive,{...release,releaseSerialNumbers:[serials[10]]}]});assert.equal(wrongRelease.statusCode,409,wrongRelease.body);assert.deepEqual(await facts(),before);
  // Exact original line identity: rejected serial/pack attempts must leave
  // refund, stock, serial and cost history unchanged.
  const exactReturnLedger=async()=>scope(admin,async tx=>(await tx.query(`SELECT
    (SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1) partials,
    (SELECT count(*)::int FROM refund_records WHERE shop_id=$1) refunds,
    (SELECT count(*)::int FROM electronics_serial_events WHERE shop_id=$1) serials,
    (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) movements,
    (SELECT count(*)::int FROM cogs_stock_events WHERE shop_id=$1) costs,
    (SELECT count(*)::int FROM invoice_order_partial_return_lines WHERE shop_id=$1) partialLines,
    (SELECT count(*)::int FROM invoice_payments WHERE shop_id=$1) payments,
    (SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1) locationEvents,
    (SELECT count(*)::int FROM idempotency_keys WHERE shop_id=$1) idempotency`,[shop])).rows[0]);
  const beforeInvalidLineLedger=await exactReturnLedger();
  for(const invalidLineItems of [
    [{...receive,invoiceLineId:piece.id},release],
    [receive,{...release,invoiceLineId:packed.id}],
    [receive,{...release,invoiceLineId:randomUUID()}]
  ]){
    const denied=await post(path,{...payload,items:invalidLineItems});
    assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);
    assert.deepEqual(await facts(),before);
    assert.deepEqual(await exactReturnLedger(),beforeInvalidLineLedger);
  }
  // Original PG18 restricted-writer boundary: a direct synthetic owner
  // INSERT lacking the approved G16 financial/serial writer must be denied
  // before deferred evidence evaluation. Never bypass its executor role.
  const forgedPartial=randomUUID();
  await assert.rejects(scope(admin,async tx=>{
   await tx.query('SET CONSTRAINTS ALL DEFERRED');
   await tx.query("INSERT INTO invoice_order_partial_returns(shop_id,id,invoice_id,actor_user_id,credit_minor,refund_minor,reason) VALUES($1,$2,$3,$4,100,0,'Synthetic incomplete same XID serial return')",[shop,forgedPartial,invoice,owner]);
   await tx.query("INSERT INTO invoice_order_partial_return_lines(shop_id,partial_return_id,invoice_id,invoice_line_id,quantity,unhanded_quantity,received_quantity,released_pieces,restocked_pieces,credit_minor,inspected,restockable) VALUES($1,$2,$3,$4,1,0,1,0,1,100,true,true)",[shop,forgedPartial,invoice,piece.id]);
  }),(error:any)=>error.code==='42501'&&/G16_PARTIAL_RETURN_WRITER_REQUIRED/.test(error.message));
  assert.deepEqual(await exactReturnLedger(),beforeInvalidLineLedger);
  assert.deepEqual(await facts(),before);
  // Isolated PostgreSQL-only attempted role simulation, not an authenticated
  // original app path: restricted definer role cannot INSERT raw header rows.
  // This is an ACL denial; deferred same-XID evidence remains untested here.
  const incompleteApprovedXid=randomUUID();
  await assert.rejects(scope(admin,async tx=>{
   await tx.query('SET LOCAL ROLE ozzyl_g16_bill_poster');
   await tx.query('SET CONSTRAINTS ALL DEFERRED');
   await tx.query("INSERT INTO invoice_order_partial_returns(shop_id,id,invoice_id,actor_user_id,credit_minor,refund_minor,reason) VALUES($1,$2,$3,$4,100,0,'Synthetic definer incomplete serial receipt')",[shop,incompleteApprovedXid,invoice,owner]);
   await tx.query("INSERT INTO invoice_order_partial_return_lines(shop_id,partial_return_id,invoice_id,invoice_line_id,quantity,unhanded_quantity,received_quantity,released_pieces,restocked_pieces,credit_minor,inspected,restockable) VALUES($1,$2,$3,$4,1,0,1,0,1,100,true,true)",[shop,incompleteApprovedXid,invoice,piece.id]);
  }),(error:any)=>error.code==='42501'&&/permission denied for table invoice_order_partial_returns/.test(String(error.message)));
  assert.deepEqual(await exactReturnLedger(),beforeInvalidLineLedger);
  assert.deepEqual(await facts(),before);
  // Original signed application -> SECURITY DEFINER function, not synthetic
  // direct line INSERT. The same-XID header/refund are real original rows.
  // The ordinary PCS writer MUST reject an attempted packed or loose SERIAL
  // return before posting monetary, stock, serial, custody, COGS or audit effects.
  const signedLedger=async()=>scope(admin,async tx=>{
   const snapshot:Record<string,{rows:number;hash:string}>={};
   for(const table of [
    'invoice_order_partial_returns','invoice_order_partial_return_lines',
    'refund_records','invoice_payments','stock_movements','cogs_stock_events',
    'electronics_serial_events','electronics_serial_units',
    'electronics_serial_pack_memberships','electronics_serial_pack_events',
    'location_stock','catalog_products','idempotency_keys','audit_events'
   ]){
    const q=await tx.query(`SELECT count(*)::int AS rows,
     md5(coalesce(string_agg(md5(to_jsonb(x)::text),'|' ORDER BY md5(to_jsonb(x)::text)),'')) AS hash
     FROM public.${table} x WHERE x.shop_id=$1`,[shop]);
    snapshot[table]=q.rows[0];
   }
   return snapshot;
  });
  const signedBefore=await signedLedger();
  for(const {line,credit,evidence,expectedError} of [
    {line:piece,credit:100,evidence:{},expectedError:'SERIAL_PARTIAL_RETURN_EXACT_SERIALS_REQUIRED'},
    {line:piece,credit:100,evidence:{serialNumbers:[serials[12]]},expectedError:'SERIAL_PARTIAL_RETURN_QUANTITY_MISMATCH'},
    {line:packed,credit:200,evidence:{},expectedError:'SERIAL_PARTIAL_RETURN_INTACT_PACK_REQUIRED'},
    {line:packed,credit:200,evidence:{physicalPackIds:[boxes[1]],intactSealsInspected:true},expectedError:'SERIAL_PARTIAL_RETURN_QUANTITY_MISMATCH'}
   ]){
   await assert.rejects(scope(app,async tx=>{
    const header=await tx.query(`INSERT INTO invoice_order_partial_returns
      (shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason)
      VALUES($1,$2,$3,$4,$4,'Original same-XID signed serial custody denial')
      RETURNING id`,[shop,invoice,owner,credit]);
    assert.equal(header.rowCount,1);
    const forgedId=header.rows[0].id;
    const original=await tx.query('SELECT cashier_user_id FROM invoices WHERE shop_id=$1 AND id=$2',[shop,invoice]);
    assert.equal(original.rowCount,1);
    await tx.query(`INSERT INTO refund_records(
      shop_id,invoice_id,actor_user_id,original_cashier_user_id,
      partial_return_id,amount_minor,method,reason,refund_branch_id)
      VALUES($1,$2,$3,$4,$5,$6,'MANUAL_BANK',
       'Original same-XID signed serial custody denial',$7)`,
      [shop,invoice,owner,original.rows[0].cashier_user_id,forgedId,credit,branch]);
    await tx.query(`SELECT public.g16_apply_original_partial_return(
      $1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::text,$6::bigint,$7::uuid,$8::jsonb)`,
      [shop,invoice,forgedId,owner,hash,1,null,JSON.stringify([{
        invoiceLineId:line.id,quantity:'1',unhandedQuantity:'0',
        receivedQuantity:'1',creditMinor:String(credit),
        returnLocationId:location,inspected:true,restockable:true,...evidence
      }])]);
   }),(error:any)=>error.code==='23514'&&
      String(error.message).includes(expectedError));
   assert.deepEqual(await signedLedger(),signedBefore);
   assert.deepEqual(await exactReturnLedger(),beforeInvalidLineLedger);
   assert.deepEqual(await facts(),before);
  }
  const idem=key(),pair=await Promise.all([post(path,payload,idem),post(path,payload,idem)]);assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join(' / '));
  const result=pair[0].json();assert.equal(result.status,'POSTED');assert.equal(result.adjustedTotalMinor,100);assert.equal(result.cumulativeCreditMinor,300);assert.equal(result.dueMinor,0);
  const events=await scope(app,tx=>tx.query("SELECT event_type,count(*)::int n FROM electronics_serial_events WHERE shop_id=$1 AND order_partial_return_id=$2 GROUP BY event_type ORDER BY event_type",[shop,result.returnId]));
  assert.deepEqual(events.rows,[{event_type:'RELEASED',n:1},{event_type:'RESTOCKED',n:2},{event_type:'RETURNED',n:2}]);
  const after=await facts();assert.equal(after.physical,3);assert.equal(after.reserved,0);
  const fresh=(await get('/orders/'+invoice)).json();assert.equal(fresh.g16PartialReturnEnabled,true);
  const tail={scope:'PARTIAL_ITEMS',confirmed:true,reason:'Synthetic final exact loose return',expectedCreditBeforeMinor:300,expectedCreditMinor:100,refundAmountMinor:100,method:'MANUAL_BANK',branchId:branch,returnLocationId:location,items:[{invoiceLineId:piece.id,quantity:'1',receivedQuantity:'1',inspected:true,restockable:true,serialNumbers:[serials[10]]}]};
  const replayWrong=await post(path,payload);assert.equal(replayWrong.statusCode,409,replayWrong.body);assert.deepEqual(await facts(),after);
  const final=await post(path,tail);assert.equal(final.statusCode,201,final.body);assert.equal(final.json().status,'REFUNDED');assert.equal(final.json().cumulativeCreditMinor,400);assert.equal(final.json().cumulativeRefundMinor,400);
  const end=await facts();assert.equal(end.physical,4);assert.equal(end.available,4);assert.equal(end.reserved,0);
  await assert.rejects(scope(app,tx=>tx.query("UPDATE electronics_serial_partial_return_units SET action='RELEASED' WHERE shop_id=$1 AND partial_return_id=$2",[shop,result.returnId])),/permission denied/);
  const op='/products/'+product+'/physical-packs/operations';
  const opened=await post(op,{kind:'OPEN_BOX',containerId:boxes[2],locationId:location,reason:'Open inspected intact pack following exact partial return'});assert.equal(opened.statusCode,201,opened.body);
  const closed=await post(op,{kind:'REPACK_BOX',containerId:boxes[2],locationId:location,unitIds:opened.json().plan.affectedUnitIds,reason:'Reclose exact physical members following inspection'});assert.equal(closed.statusCode,201,closed.body);
  assert.deepEqual(await facts(),end);
 });
 await pass('exact whole reserved pack partial cancellation keeps handed loose sale',async()=>{
  const body={...orderBody([boxes[2]]),lines:[{...invoiceLine([boxes[2]],boxUnit),requiresDelivery:true},{...loose(serials[10]),requiresDelivery:true}],initialPayments:[{amountMinor:100,method:'MANUAL_BANK',receivedOn:'2026-11-21',branchId:branch}]};
  const created=await post('/orders',body);assert.equal(created.statusCode,201,created.body);const invoice=created.json().order.invoiceId,lines=created.json().order.lineItems;
  const packed=lines.find((l:any)=>l.sealedPackGroups?.length),piece=lines.find((l:any)=>!l.sealedPackGroups?.length);
  const handed=await post('/orders/'+invoice+'/handovers',{items:[{invoiceLineId:piece.id,quantity:'1',serialNumbers:[serials[10]]}],handedOverOn:'2026-11-21'});assert.equal(handed.statusCode,200,handed.body);
  const payload={scope:'PARTIAL_ITEMS',confirmed:true,reason:'Synthetic cancel exact unhanded whole pack only',expectedCreditBeforeMinor:0,expectedCreditMinor:200,refundAmountMinor:0,items:[{invoiceLineId:packed.id,quantity:'1',receivedQuantity:'0',inspected:false,restockable:false,releasePhysicalPackIds:[boxes[2]]}]};
  const path='/orders/'+invoice+'/returns',before=await facts();
  const bad=await post(path,{...payload,items:[{...payload.items[0],releasePhysicalPackIds:[boxes[3]]}]});assert.equal(bad.statusCode,409,bad.body);assert.deepEqual(await facts(),before);
  const returned=await post(path,payload);assert.equal(returned.statusCode,201,returned.body);assert.equal(returned.json().status,'POSTED');assert.equal(returned.json().dueMinor,0);
  const after=await facts();assert.equal(after.physical,before.physical);assert.equal(after.reserved,0);
  const audit=await scope(app,tx=>tx.query("SELECT event_type,count(*)::int n FROM electronics_serial_events WHERE shop_id=$1 AND order_partial_return_id=$2 GROUP BY event_type",[shop,returned.json().returnId]));
  assert.deepEqual(audit.rows,[{event_type:'RELEASED',n:2}]);
 });
 await pass('original immediate Carton + Box + loose refund restores exact SALE evidence only once',async()=>{
  const id=await scope(app,async tx=>(await tx.query("SELECT i.id FROM invoices i JOIN invoice_lines l ON l.shop_id=i.shop_id AND l.invoice_id=i.id JOIN electronics_serial_pack_invoice_groups g ON g.shop_id=l.shop_id AND g.invoice_line_id=l.id WHERE i.shop_id=$1 AND NOT i.tracked_order AND g.kind='CARTON' AND i.status='POSTED'",[shop])).rows[0].id);
  const receipt=(await get('/bills/'+id+'/receipt')).json();
  const items=await scope(app,async tx=>(await tx.query("SELECT l.id, l.source_location_id, g.container_id FROM invoice_lines l LEFT JOIN electronics_serial_pack_invoice_groups g ON g.shop_id=l.shop_id AND g.invoice_line_id=l.id WHERE l.shop_id=$1 AND l.invoice_id=$2 ORDER BY l.line_no",[shop,id])).rows.map(l=>({invoiceLineId:l.id,returnLocationId:l.source_location_id,inspected:true,...(l.container_id?{physicalPackIds:[l.container_id],intactSealsInspected:true}:{serialNumbers:[serials[12]]})})));
  const context=await get('/bills/'+id+'/refund-context');assert.equal(context.statusCode,200,context.body);assert.equal(context.json().active,true);assert.equal(context.json().eligible,true);
  assert.deepEqual(context.json().lines.map((l:any)=>[l.packCount,l.serialCount,l.sourceLocationId]),[[1,4,location],[1,2,location],[0,1,location]]);
  for(const item of items.filter(x=>x.physicalPackIds)){
    const picker=await options('invoiceLineId='+item.invoiceLineId+'&state=DELIVERED');assert.equal(picker.statusCode,200,picker.body);
    assert.deepEqual(picker.json().units.map((u:any)=>u.id),item.physicalPackIds);
  }
  const payload={confirmed:true,reason:'Synthetic exact original immediate return',method:'MANUAL_BANK',expectedAmountMinor:700,branchId:branch,receivedItems:items};
  const path='/bills/'+id+'/refund',before=await facts();
  for(const badItems of [items.slice(1),[{...items[0],physicalPackIds:[boxes[1]]},...items.slice(1)],[{...items[0],intactSealsInspected:undefined},...items.slice(1)],[...items.slice(0,2),{...items[2],serialNumbers:[serials[10]]}]]) {
   const bad=await post(path,{...payload,receivedItems:badItems},randomUUID());assert.equal(bad.statusCode,409,bad.body);assert.deepEqual(await facts(),before);
  }
  const idem=randomUUID(),pair=await Promise.all([post(path,payload,idem),post(path,payload,idem)]);assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join(' / '));
  const refund=pair[0].json();assert.equal(refund.invoiceId,id);assert.equal(refund.amountMinor,700);
  const after=await facts();assert.equal(after.physical,before.physical+7);assert.equal(after.available,before.available+7);assert.equal(after.reserved,before.reserved);
  const proof=await scope(app,tx=>tx.query("SELECT count(*)::int n,sum(m.delta_pieces)::int pieces,sum(cardinality(q.serial_unit_ids))::int serials FROM g16_immediate_refund_lines q JOIN stock_movements m ON m.shop_id=q.shop_id AND m.id=q.reversal_movement_id JOIN stock_movements original ON original.shop_id=m.shop_id AND original.id=m.reverses_id WHERE q.shop_id=$1 AND q.refund_id=$2 AND m.kind='REFUND' AND original.kind='SALE' AND m.delta_pieces=-original.delta_pieces",[shop,refund.id]));
  assert.deepEqual(proof.rows,[{n:3,pieces:7,serials:7}]);
  assert.equal((await post(path,payload,randomUUID())).statusCode,409);
  assert.deepEqual((await get('/bills/'+id+'/receipt')).json().lines,receipt.lines);
  await assert.rejects(scope(app,tx=>tx.query("DELETE FROM g16_immediate_refund_lines WHERE shop_id=$1 AND refund_id=$2",[shop,refund.id])),/permission denied/);
  const opened=await post('/products/'+product+'/physical-packs/operations',{kind:'OPEN_CARTON',containerId:carton,locationId:location,reason:'Inspect original intact returned carton'});assert.equal(opened.statusCode,201,opened.body);
  assert.deepEqual(await facts(),after);
 });
 await pass('whole Carton and Box plus loose supplier return keeps original GRN and AP evidence',async()=>{
  const op='/products/'+product+'/physical-packs/operations';
  const closed=await post(op,{kind:'REPACK_CARTON',containerId:carton,locationId:location,boxIds:children,reason:'Repack original intact child boxes'});assert.equal(closed.statusCode,201,closed.body);
  const src=await scope(app,async tx=>(await tx.query("SELECT p.id payable,l.id line FROM purchase_receipt_lines l JOIN purchase_payables p ON p.shop_id=l.shop_id AND p.receipt_id=l.receipt_id WHERE l.shop_id=$1 AND l.product_id=$2",[shop,product])).rows[0]);
  const path='/purchase-payables/'+src.payable+'/returns';
  const body={purchaseReceiptLineId:src.line,returnBaseUnits:'7',reason:'Exact inspected supplier package return',reference:null,physicalPackIds:[carton,boxes[0]],serialNumbers:[serials[12]]};
  const before=await facts();
  for(const bad of [{...body,physicalPackIds:[carton,children[0]]},{...body,physicalPackIds:[carton,carton]},{...body,physicalPackIds:[carton,boxes[1]]},{...body,physicalPackIds:undefined,serialNumbers:serials.slice(0,7)},{...body,returnBaseUnits:'6'},{...body,physicalPackIds:[carton,boxes[0],randomUUID()]}]){
   const response=await post(path,bad);assert.ok(response.statusCode>=400&&response.statusCode<500,response.body);assert.deepEqual(await facts(),before);
  }
  const idem=key(),pair=await Promise.all([post(path,body,idem),post(path,body,idem)]);assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join(' / '));
  const result=pair[0].json();assert.deepEqual(result.physicalPackIds,[carton,boxes[0]]);assert.equal(result.creditMinor,'700');assert.equal(result.apOffsetMinor,'700');assert.equal(result.receivedMoney,false);assert.equal(result.returnedLocationId,location);
  const after=await facts();assert.equal(after.physical,before.physical-7);assert.equal(after.available,before.available-7);assert.equal(after.reserved,before.reserved);
  const ev=await scope(app,tx=>tx.query("SELECT count(*)::int n FROM electronics_serial_events WHERE shop_id=$1 AND supplier_return_id=$2 AND event_type='SUPPLIER_RETURNED'",[shop,result.returnId]));assert.equal(ev.rows[0].n,7);
  const duplicate=await post(path,body);assert.ok(duplicate.statusCode>=400&&duplicate.statusCode<500,duplicate.body);assert.deepEqual(await facts(),after);
  const sold=await post('/bills',bill([invoiceLine([carton],cartonUnit)],400));assert.ok(sold.statusCode>=400&&sold.statusCode<500,sold.body);
  const remaining=await scope(app,tx=>tx.query("SELECT m.box_id,u.serial_key,u.state FROM electronics_serial_pack_memberships m JOIN electronics_serial_units u ON u.shop_id=m.shop_id AND u.id=m.unit_id WHERE m.shop_id=$1 AND m.box_id=$2",[shop,boxes[2]]));
  assert.equal(remaining.rows.filter(x=>x.state==='AVAILABLE').length,2,JSON.stringify(remaining.rows));
  const opened=await post(op,{kind:'OPEN_BOX',containerId:boxes[2],locationId:location,reason:'Open remaining available pack after supplier return'});assert.equal(opened.statusCode,201,opened.body);assert.deepEqual(await facts(),after);
 });
 await pass('damaged customer pack exact all-member receipt, nonstock hold and disposal',async()=>{
   const ids=(await scope(app,tx=>tx.query("SELECT id FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=ANY($2::text[]) AND state='AVAILABLE' ORDER BY id",[shop,serials.slice(8,10)]))).rows.map(x=>x.id);
   assert.equal(ids.length,2);
   const op='/products/'+product+'/physical-packs/operations';
   const repack=await post(op,{kind:'REPACK_BOX',containerId:boxes[2],locationId:location,unitIds:ids,reason:'Repack exact original available members'});assert.equal(repack.statusCode,201,repack.body);
   const created=await post('/orders',orderBody([boxes[2]]));assert.equal(created.statusCode,201,created.body);
   const invoice=created.json().order.invoiceId,line=created.json().order.lineItems[0].id;
   const delivery=await post('/orders/'+invoice+'/handovers',{items:[{invoiceLineId:line,quantity:'1',physicalPackIds:[boxes[2]]}],handedOverOn:'2026-11-21'});assert.equal(delivery.statusCode,200,delivery.body);
   const item={invoiceLineId:line,quantity:'1',receivedQuantity:'1',inspected:true,restockable:false,physicalPackIds:[boxes[2]],damagedPackSerialNumbers:serials.slice(8,10)};
   const path='/orders/'+invoice+'/returns',draft={scope:'PARTIAL_ITEMS',items:[item],refundAmountMinor:0};
   const quote=await post(path+'/preview',draft);assert.equal(quote.statusCode,200,quote.body);assert.equal(quote.json().expectedCreditMinor,200);
   const payload={...draft,confirmed:true,reason:'Witnessed all original damaged pack members',expectedCreditBeforeMinor:0,expectedCreditMinor:200,returnLocationId:location};
   const before=await facts();
   for(const wrong of [{...item,damagedPackSerialNumbers:undefined},{...item,damagedPackSerialNumbers:[serials[8]]},{...item,damagedPackSerialNumbers:[serials[8],serials[8]]},{...item,damagedPackSerialNumbers:[serials[8],serials[12]]},{...item,intactSealsInspected:true},{...item,physicalPackIds:[boxes[0]]}]){
    const bad=await post(path,{...payload,items:[wrong]});assert.ok(bad.statusCode>=400&&bad.statusCode<500,bad.body);assert.deepEqual(await facts(),before);
   }
   const idem=key(),pair=await Promise.all([post(path,payload,idem),post(path,payload,idem)]);assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join(' / '));
   const result=pair[0].json(),after=await facts();assert.equal(after.physical,before.physical);assert.equal(after.available,before.available);assert.equal(after.delivered,before.delivered-2);
   const proof=await scope(app,tx=>tx.query("SELECT u.id,u.state,e.id event_id,u.serial_number FROM electronics_serial_partial_return_units q JOIN electronics_serial_units u ON u.shop_id=q.shop_id AND u.id=q.unit_id JOIN electronics_serial_events e ON e.shop_id=q.shop_id AND e.unit_id=q.unit_id AND e.order_partial_return_id=q.partial_return_id AND e.event_type='RETURNED' WHERE q.shop_id=$1 AND q.partial_return_id=$2 AND q.container_id=$3 ORDER BY u.id",[shop,result.returnId,boxes[2]]));
   assert.equal(proof.rows.length,2);assert.ok(proof.rows.every(x=>x.state==='RETURN_NONSTOCK'));
   const qloc=randomUUID();await scope(admin,tx=>tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'DAMAGE','Damaged return quarantine','QUARANTINE',$4)",[shop,qloc,branch,owner]));
   const nonstock='/inventory-locations/'+qloc+'/nonstock-serials';
   // Independent 232 negative acceptance: before each nonstock disposition,
   // verify an unrelated unit's RETURNED event cannot supply original authority.
   const nonstockLedger=async()=>scope(admin,async tx=>(await tx.query(`SELECT
     (SELECT count(*)::int FROM electronics_serial_events WHERE shop_id=$1) events,
     (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) movements,
     (SELECT count(*)::int FROM cogs_stock_events WHERE shop_id=$1) costs,
     (SELECT count(*)::int FROM refund_records WHERE shop_id=$1) refunds`,[shop])).rows[0]);
   // Cross-tenant authenticated boundary: a genuine current-shop RETURNED
   // receipt cannot be used through a different merchant's shop endpoint.
   const foreignShop=randomUUID(),foreignOwner=randomUUID(),
    foreignBranch=randomUUID(),foreignLocation=randomUUID(),
    foreignToken=randomUUID()+randomUUID();
   await scope(admin,async tx=>{
    await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Foreign QA','synthetic',now())",[foreignOwner,foreignOwner+'@example.invalid']);
    await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Foreign tenant QA',$3,now()+interval '30 days')",[foreignShop,'foreign-'+foreignShop.slice(0,12),foreignOwner]);
    await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[foreignShop,foreignOwner]);
    await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(foreignToken).digest('hex'),foreignOwner]);
    await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'FOREIGN','Foreign QA branch',$3)",[foreignShop,foreignBranch,foreignOwner]);
    await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'FQUAR','Foreign QA quarantine','QUARANTINE',$4)",[foreignShop,foreignLocation,foreignBranch,foreignOwner]);
    await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'synthetic-foreign-empty','qa-foreign-only')",[foreignShop]);
   });
   const foreignBefore=await nonstockLedger();
   const deniedForeign=await fastify!.inject({method:'POST',
    url:'/api/shops/'+foreignShop+nonstock,
    headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key()},
    payload:{unitId:proof.rows[0].id,originalReturnEventId:proof.rows[0].event_id,
      serialNumber:proof.rows[0].serial_number,action:'HOLD',
      reference:'QA-FOREIGN-ORIGIN',inspectionEvidence:'Cross-tenant historical event must never be accepted',confirmed:true}});
   assert.equal(deniedForeign.statusCode,403,deniedForeign.body);
   assert.deepEqual(await nonstockLedger(),foreignBefore);
   assert.deepEqual(await facts(),after);
   const ledgerForShop=async(targetShop:string)=>(await admin.query(`SELECT
     (SELECT count(*)::int FROM electronics_serial_events WHERE shop_id=$1) serials,
     (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) movements,
     (SELECT count(*)::int FROM cogs_stock_events WHERE shop_id=$1) costs,
     (SELECT count(*)::int FROM refund_records WHERE shop_id=$1) refunds,
     (SELECT count(*)::int FROM idempotency_keys WHERE shop_id=$1) idempotency,
     (SELECT count(*)::int FROM invoice_payments WHERE shop_id=$1) payments,
     (SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1) partials,
     (SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1) locationEvents,
     (SELECT count(*)::int FROM electronics_serial_pack_events WHERE shop_id=$1) packEvents,
     (SELECT count(*)::int FROM audit_events WHERE shop_id=$1) audit,
     (SELECT coalesce(sum(stock_on_hand),0)::bigint FROM catalog_products WHERE shop_id=$1) stockUnits,
     (SELECT coalesce(sum(physical_base),0)::bigint FROM location_stock WHERE shop_id=$1) locationUnits,
     (SELECT coalesce(sum(amount_minor),0)::bigint FROM invoice_payments WHERE shop_id=$1) paymentMinor,
     (SELECT coalesce(sum(amount_minor),0)::bigint FROM refund_records WHERE shop_id=$1) refundMinor,
     (SELECT coalesce(sum(cost_minor),0)::bigint FROM cogs_stock_events WHERE shop_id=$1) cogsMinor,
     (SELECT coalesce(sum(delta_pieces),0)::bigint FROM stock_movements WHERE shop_id=$1) stockDelta,
     (SELECT md5(coalesce(string_agg(md5(to_jsonb(x)::text),'|' ORDER BY md5(to_jsonb(x)::text)),''))
       FROM invoice_payments x WHERE x.shop_id=$1) "paymentHash",
     (SELECT md5(coalesce(string_agg(md5(to_jsonb(x)::text),'|' ORDER BY md5(to_jsonb(x)::text)),''))
       FROM refund_records x WHERE x.shop_id=$1) "refundHash",
     (SELECT md5(coalesce(string_agg(md5(to_jsonb(x)::text),'|' ORDER BY md5(to_jsonb(x)::text)),''))
       FROM stock_movements x WHERE x.shop_id=$1) "movementHash",
     (SELECT md5(coalesce(string_agg(md5(to_jsonb(x)::text),'|' ORDER BY md5(to_jsonb(x)::text)),''))
       FROM cogs_stock_events x WHERE x.shop_id=$1) "cogsHash",
     (SELECT md5(coalesce(string_agg(md5(to_jsonb(x)::text),'|' ORDER BY md5(to_jsonb(x)::text)),''))
       FROM electronics_serial_events x WHERE x.shop_id=$1) "serialHash",
     (SELECT md5(coalesce(string_agg(md5(to_jsonb(x)::text),'|' ORDER BY md5(to_jsonb(x)::text)),''))
       FROM location_stock_events x WHERE x.shop_id=$1) "locationHash",
     (SELECT md5(coalesce(string_agg(md5(to_jsonb(x)::text),'|' ORDER BY md5(to_jsonb(x)::text)),''))
       FROM idempotency_keys x WHERE x.shop_id=$1) "idempotencyHash",
     (SELECT md5(coalesce(string_agg(md5(to_jsonb(x)::text),'|' ORDER BY md5(to_jsonb(x)::text)),''))
       FROM electronics_serial_pack_events x WHERE x.shop_id=$1) "packEventHash",
     (SELECT md5(coalesce(string_agg(md5(to_jsonb(x)::text),'|' ORDER BY md5(to_jsonb(x)::text)),''))
       FROM audit_events x WHERE x.shop_id=$1) "auditHash"`,[targetShop])).rows[0];
   const foreignOwnerBefore=await ledgerForShop(foreignShop);
   const originalOwnerBefore=await ledgerForShop(shop);
   const forgedOrigin=await fastify!.inject({method:'POST',
     url:'/api/shops/'+foreignShop+'/inventory-locations/'+foreignLocation+'/nonstock-serials',
     headers:{cookie:'ozzyl_session='+foreignToken,'x-ozzyl-client':'1','idempotency-key':key()},
     payload:{unitId:proof.rows[0].id,originalReturnEventId:proof.rows[0].event_id,
       serialNumber:proof.rows[0].serial_number,action:'HOLD',
       reference:'QA-FOREIGN-OWNER-ORIGIN',
       inspectionEvidence:'Foreign owner cannot reuse another merchant original RETURNED event',confirmed:true}});
   assert.equal(forgedOrigin.statusCode,409,forgedOrigin.body);
   assert.equal(forgedOrigin.json().code,'G16_SERIAL_NONSTOCK_UNIT_INVALID',forgedOrigin.body);
   assert.deepEqual(await ledgerForShop(foreignShop),foreignOwnerBefore);
   assert.deepEqual(await ledgerForShop(shop),originalOwnerBefore);
   assert.deepEqual(await nonstockLedger(),foreignBefore);
   assert.deepEqual(await facts(),after);
   // Direct SQL attack (not HTTP): real app PostgreSQL login, foreign owner's
   // valid session hash, matching foreign-shop SQL context and original first
   // merchant's signed serial/event. No helper privilege or trigger bypass.
   await assert.rejects(scope(app,async tx=>{
     await tx.query("SELECT set_config('app.shop_id',$1,true)",[foreignShop]);
     await tx.query(`SELECT public.g16_serial_nonstock_disposition(
       $1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::text,
       $7::bigint,$8::text,$9::text,$10::text,$11::text,$12::boolean)`,[
       foreignShop,proof.rows[0].id,proof.rows[0].event_id,foreignLocation,
       foreignOwner,createHash('sha256').update(foreignToken).digest('hex'),
       1,'HOLD',proof.rows[0].serial_number,'QA-SQL-FOREIGN-ORIGIN',
       'Foreign owner must never claim another merchant original RETURNED event at SQL level',true
     ]);
   }),(e:any)=>e.code==='23514'&&/G16_SERIAL_NONSTOCK_UNIT_INVALID/.test(String(e.message)));
   assert.deepEqual(await ledgerForShop(foreignShop),foreignOwnerBefore);
   assert.deepEqual(await ledgerForShop(shop),originalOwnerBefore);
   assert.deepEqual(await nonstockLedger(),foreignBefore);
   assert.deepEqual(await facts(),after);
   // SQL-level same-shop original event binding: a valid original unit and
   // valid signed same-shop actor may not borrow the other returned unit's
   // genuine event. This deliberately passes the unit lookup but fails the
   // later original-event association guard within the SECURITY DEFINER.
   assert.equal(proof.rows.length,2);
   await assert.rejects(scope(app,tx=>tx.query(`SELECT public.g16_serial_nonstock_disposition(
     $1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::text,
     $7::bigint,$8::text,$9::text,$10::text,$11::text,$12::boolean)`,[
       shop,proof.rows[0].id,proof.rows[1].event_id,qloc,owner,hash,
       1,'HOLD',proof.rows[0].serial_number,'QA-SQL-CROSS-EVENT',
       'Valid original shop but mismatched second unit original returned event',true
     ])),(e:any)=>e.code==='23514'&&
       /G16_SERIAL_NONSTOCK_ORIGINAL_RECEIPT_REQUIRED/.test(String(e.message)));
   assert.deepEqual(await ledgerForShop(foreignShop),foreignOwnerBefore);
   assert.deepEqual(await ledgerForShop(shop),originalOwnerBefore);
   assert.deepEqual(await nonstockLedger(),foreignBefore);
   assert.deepEqual(await facts(),after);
   for(const u of proof.rows){
    const found=await get(nonstock+'?serialNumber='+encodeURIComponent(u.serial_number));assert.equal(found.statusCode,200,found.body);assert.equal(found.json().units[0].id,u.id);
    const hold={unitId:u.id,originalReturnEventId:u.event_id,serialNumber:u.serial_number,action:'HOLD',reference:'QA-DAMAGE-HOLD',inspectionEvidence:'Witnessed physical serial in quarantine',confirmed:true};
    const beforeWrongOrigin=await nonstockLedger();
    for(const originId of [proof.rows.find(x=>x.id!==u.id)!.event_id,randomUUID()]){
     const denied=await post(nonstock,{...hold,originalReturnEventId:originId},key());
     assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);
     assert.deepEqual(await nonstockLedger(),beforeWrongOrigin);
     assert.deepEqual(await facts(),after);
    }
    const hk=key(),held=await post(nonstock,hold,hk);assert.equal(held.statusCode,200,held.body);assert.equal(held.json().globalStockChanged,false);assert.equal((await post(nonstock,hold,hk)).json().replayed,true);
    if(process.env.AGENT_A_NONSTOCK_SALVAGE_QA==='YES')await certifySalvageInspection(nonstock,hold);
    const done=await post(nonstock,{...hold,action:'DISPOSE',reference:'QA-DAMAGE-DISPOSE',inspectionEvidence:'Owner witnessed physical disposal of exact damaged serial'});assert.equal(done.statusCode,200,done.body);assert.equal(done.json().moneyChanged,false);
    const afterDisposal=await nonstockLedger();
    const duplicate=await post(nonstock,{...hold,action:'DISPOSE',reference:'QA-DAMAGE-DISPOSE',inspectionEvidence:'Owner witnessed physical disposal of exact damaged serial'},key());
    assert.ok(duplicate.statusCode>=400&&duplicate.statusCode<500,duplicate.body);
    assert.deepEqual(await nonstockLedger(),afterDisposal);
    assert.deepEqual(await facts(),after);
   }
   assert.deepEqual(await facts(),after);assert.equal((await post(op,{kind:'OPEN_BOX',containerId:boxes[2],locationId:location,reason:'Attempt to reopen nonstock historical damaged pack'})).statusCode,409);
 });
 }
 if(process.env.A00_IMMEDIATE_DAMAGED_PACK_QA==='YES')await pass('damaged immediate original pack refund keeps sale cost and exact nonstock receipt',async()=>{
   const op='/products/'+product+'/physical-packs/operations';
   const newOrder=randomUUID(),newLine=randomUUID(),newBox=randomUUID();
   const damagedSerials=Array.from({length:2},()=> 'IMMEDIATE-DAMAGE-'+randomUUID().toUpperCase()).sort();
   await scope(admin,async tx=>{
    await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',200,$4,$4,now())",[shop,newOrder,supplier,owner]);
    await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,$5,'PCS','Piece',1,2,2,100,200)",[shop,newLine,newOrder,product,name]);
   });
   const grn=await post('/purchases/'+newOrder+'/receipts',{destinationLocationId:location,reference:'Synthetic independent immediate damaged pack',lines:[{purchaseOrderLineId:newLine,receivePacks:'2',serialNumbers:damagedSerials,physicalPack:{locationId:location,cartons:[],boxes:[{id:newBox,serialNumbers:damagedSerials}],looseSerialNumbers:[]}}]});assert.equal(grn.statusCode,201,grn.body);
   const created=await post('/bills',bill([invoiceLine([newBox],boxUnit)],200));assert.equal(created.statusCode,201,created.body);
   const invoice=created.json().id;
   const line=(await scope(app,tx=>tx.query("SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2",[shop,invoice]))).rows[0].id;
   const context=await get('/bills/'+invoice+'/refund-context');assert.equal(context.statusCode,200,context.body);assert.equal(context.json().damagedPackAvailable,true);
   const path='/bills/'+invoice+'/refund';
   const item={invoiceLineId:line,returnLocationId:location,inspected:true,physicalPackIds:[newBox],damagedPackSerialNumbers:damagedSerials};
   const payload={confirmed:true,reason:'Physically witnessed original damaged immediate pack',method:'MANUAL_BANK',expectedAmountMinor:200,branchId:branch,receivedItems:[item]};
   const before=await facts();
   for(const badItem of [{...item,damagedPackSerialNumbers:[damagedSerials[0]]},{...item,damagedPackSerialNumbers:[damagedSerials[0],damagedSerials[0]]},{...item,damagedPackSerialNumbers:[damagedSerials[0],serials[12]]},{...item,intactSealsInspected:true},{...item,physicalPackIds:[boxes[2]]},{...item,returnLocationId:randomUUID()}]){
    const bad=await post(path,{...payload,receivedItems:[badItem]},randomUUID());assert.equal(bad.statusCode,409,bad.body);assert.deepEqual(await facts(),before);
   }
   const idem=randomUUID(),pair=await Promise.all([post(path,payload,idem),post(path,payload,idem)]);
   assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join(' / '));
   const refund=pair[0].json();assert.equal(refund.amountMinor,200);assert.equal(refund.invoiceId,invoice);assert.equal(refund.externalReversalExecuted,false);
   const after=await facts();assert.equal(after.physical,before.physical);assert.equal(after.available,before.available);assert.equal(after.delivered,before.delivered-2);assert.equal(after.location,before.location);
   const q=await scope(app,tx=>tx.query("SELECT q.reversal_movement_id,q.damaged_serial_keys,cardinality(q.serial_unit_ids)::int n,(SELECT count(*)::int FROM stock_movements s WHERE s.shop_id=q.shop_id AND s.reverses_id=q.sale_movement_id) reversals FROM g16_immediate_refund_lines q WHERE q.shop_id=$1 AND q.refund_id=$2",[shop,refund.id]));
   assert.deepEqual(q.rows,[{reversal_movement_id:null,damaged_serial_keys:damagedSerials,n:2,reversals:0}]);
   const evidence=await scope(app,tx=>tx.query("SELECT u.id,u.serial_number,u.state,e.id event_id FROM electronics_serial_units u JOIN electronics_serial_events e ON e.shop_id=u.shop_id AND e.unit_id=u.id AND e.invoice_line_id=u.invoice_line_id AND e.event_type='RETURNED' WHERE u.shop_id=$1 AND u.invoice_line_id=$2",[shop,line]));
   assert.equal(evidence.rows.length,2);assert.ok(evidence.rows.every(x=>x.state==='RETURN_NONSTOCK'));
   const qloc=randomUUID();await scope(admin,tx=>tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'IDAMAGE','Immediate damage quarantine','QUARANTINE',$4)",[shop,qloc,branch,owner]));
   const nonstock='/inventory-locations/'+qloc+'/nonstock-serials';
   for(const u of evidence.rows){
    const found=await get(nonstock+'?serialNumber='+encodeURIComponent(u.serial_number));assert.equal(found.statusCode,200,found.body);assert.equal(found.json().units[0].id,u.id);
    const hold={unitId:u.id,originalReturnEventId:u.event_id,serialNumber:u.serial_number,action:'HOLD',reference:'QA-IMMEDIATE-HOLD',inspectionEvidence:'Witnessed exact damaged unit actual nonstock quarantine',confirmed:true};
    const held=await post(nonstock,hold);assert.equal(held.statusCode,200,held.body);
    if(process.env.AGENT_A_NONSTOCK_SALVAGE_QA==='YES')await certifySalvageInspection(nonstock,hold);
    const done=await post(nonstock,{...hold,action:'DISPOSE',reference:'QA-IMMEDIATE-DISPOSE',inspectionEvidence:'Witnessed actual physical disposal of exact immediate unit'});assert.equal(done.statusCode,200,done.body);assert.equal(done.json().moneyChanged,false);
   }
   assert.equal((await post(path,payload,randomUUID())).statusCode,409);
   assert.equal((await post(op,{kind:'OPEN_BOX',containerId:newBox,locationId:location,reason:'Reject reopening original nonstock damaged pack'})).statusCode,409);
   assert.deepEqual(await facts(),after);
 });
 if(process.env.A00_IMMEDIATE_DAMAGED_ONLY_QA==='YES'&&process.env.AGENT_A_MIXED_LINE_QA!=='YES')await pass('mixed damaged immediate carton and intact box preserves original financial and physical classification',async()=>{
   const created=await post('/bills',bill([invoiceLine([carton],cartonUnit),invoiceLine([boxes[0]],boxUnit)],600));assert.equal(created.statusCode,201,created.body);
   const invoice=created.json().id;
   const lines=(await scope(app,tx=>tx.query("SELECT l.id,g.container_id FROM invoice_lines l JOIN electronics_serial_pack_invoice_groups g ON g.shop_id=l.shop_id AND g.invoice_line_id=l.id WHERE l.shop_id=$1 AND l.invoice_id=$2 ORDER BY l.line_no",[shop,invoice]))).rows;
   assert.equal(lines.length,2);
   const items=lines.map(l=>({invoiceLineId:l.id,returnLocationId:location,inspected:true,physicalPackIds:[l.container_id],...(l.container_id===carton?{damagedPackSerialNumbers:serials.slice(0,4)}:{intactSealsInspected:true})}));
   const body={confirmed:true,reason:'Actual mixed damaged carton and intact box original refund',method:'MANUAL_BANK',expectedAmountMinor:600,branchId:branch,receivedItems:items};
   const before=await facts();
   const result=await post('/bills/'+invoice+'/refund',body,randomUUID());assert.equal(result.statusCode,201,result.body);
   assert.equal(result.json().amountMinor,600);
   const after=await facts();assert.equal(after.physical,before.physical+2);assert.equal(after.location,before.location+2);assert.equal(after.available,before.available+2);assert.equal(after.delivered,before.delivered-6);
   const proof=await scope(app,tx=>tx.query("SELECT g.container_id,q.reversal_movement_id IS NULL AS nonstock,cardinality(q.serial_unit_ids)::int n,m.delta_pieces::int delta FROM g16_immediate_refund_lines q JOIN electronics_serial_pack_invoice_groups g ON g.shop_id=q.shop_id AND g.invoice_line_id=q.invoice_line_id LEFT JOIN stock_movements m ON m.shop_id=q.shop_id AND m.id=q.reversal_movement_id WHERE q.shop_id=$1 AND q.refund_id=$2",[shop,result.json().id]));
   assert.deepEqual(proof.rows.find(x=>x.container_id===carton),{container_id:carton,nonstock:true,n:4,delta:null});
   assert.deepEqual(proof.rows.find(x=>x.container_id===boxes[0]),{container_id:boxes[0],nonstock:false,n:2,delta:2});
   assert.equal((await post('/bills/'+invoice+'/refund',body,randomUUID())).statusCode,409);
   if(process.env.AGENT_A_IMMEDIATE_CARTON_NONSTOCK_QA==='YES'){
    const damagedLine=lines.find(l=>l.container_id===carton)!.id,qloc=randomUUID();
    await scope(admin,tx=>tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'CARTON-DAMAGE','Carton quarantine','QUARANTINE',$4)",[shop,qloc,branch,owner]));
    const endpoint='/inventory-locations/'+qloc+'/nonstock-serials',pack='/inventory-locations/'+qloc+'/nonstock-packs';
    const members=(await scope(app,tx=>tx.query("SELECT u.id AS \"unitId\",u.serial_number AS \"serialNumber\",e.id AS \"originalReturnEventId\" FROM electronics_serial_units u JOIN electronics_serial_events e ON e.shop_id=u.shop_id AND e.unit_id=u.id AND e.invoice_line_id=u.invoice_line_id AND e.event_type='RETURNED' WHERE u.shop_id=$1 AND u.invoice_line_id=$2 AND u.state='RETURN_NONSTOCK' ORDER BY u.serial_number",[shop,damagedLine]))).rows;
    assert.equal(members.length,4);
    for(const m of members){
     const hold=await post(endpoint,{...m,action:'HOLD',reference:'CARTON-HOLD',inspectionEvidence:'Witnessed member physically held in original damaged carton',confirmed:true});assert.equal(hold.statusCode,200,hold.body);
    }
    const lookup=await get(pack+'?rootId='+carton);assert.equal(lookup.statusCode,200,lookup.body);assert.equal(lookup.json().pack.factor,4);
    const opened=await post(pack+'/open',{rootId:carton,members,confirmed:true,inspectionEvidence:'Physically opened original carton and both nested boxes; verified every member'});assert.equal(opened.statusCode,200,opened.body);
    const containers=await scope(app,tx=>tx.query("SELECT state,location_id,parent_carton_id FROM electronics_serial_pack_containers WHERE shop_id=$1 AND id=ANY($2::uuid[])",[shop,[carton,...children]]));assert.equal(containers.rows.length,3);assert.ok(containers.rows.every(x=>x.state==='OPEN'&&x.location_id===qloc&&x.parent_carton_id===null));
    const m=members[0],restore={...m,destinationLocationId:location,reference:'CARTON-RESTORE',inspectionEvidence:'One physically verified functional member moved to original shelf',confirmed:true};
    const beforeRestore=await facts();assert.equal((await post(endpoint+'/restore',restore)).statusCode,409);assert.deepEqual(await facts(),beforeRestore);
    const inspected=await post(endpoint,{...m,action:'SALVAGE_INSPECT',reference:'CARTON-INSPECT',inspectionEvidence:'Owner verified individual functional condition after unpacking',confirmed:true});assert.equal(inspected.statusCode,200,inspected.body);
    const restored=await post(endpoint+'/restore',restore);assert.equal(restored.statusCode,200,restored.body);assert.equal(restored.json().recoveredCogsMinor,'100');
    const final=await facts();assert.equal(final.physical,after.physical+1);assert.equal(final.available,after.available+1);assert.equal(final.payments,after.payments);
    const net=await get('/retail/cogs/invoices/'+invoice);assert.equal(net.statusCode,200,net.body);assert.equal(net.json().originalPhysicalExitCostMinor,'600');assert.equal(net.json().physicalReturnCostRecoveredMinor,'300');assert.equal(net.json().netPhysicalCogsMinor,'300');
    const siblings=await scope(app,tx=>tx.query("SELECT state,count(*)::int n FROM electronics_serial_units WHERE shop_id=$1 AND id=ANY($2::uuid[]) GROUP BY state ORDER BY state",[shop,members.map(x=>x.unitId)]));assert.deepEqual(siblings.rows,[{state:'AVAILABLE',n:1},{state:'RETURN_NONSTOCK',n:3}]);
    console.log('AGENT_A_IMMEDIATE_CARTON_NONSTOCK_PASS original nested carton opening, one exact member recovered, three held, bounded historical cost');
   }
 });
 if(process.env.AGENT_A_MIXED_LINE_QA==='YES')await pass('same invoice line mixed packs, exact disjoint stock and nonstock, replay and later operations',async()=>{
   const original=await post('/bills',bill([invoiceLine([boxes[1],boxes[2]],boxUnit)],400));assert.equal(original.statusCode,201,original.body);
   const invoice=original.json().id,line=(await scope(app,tx=>tx.query("SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2",[shop,invoice]))).rows[0].id;
   const context=await get('/bills/'+invoice+'/refund-context');assert.equal(context.statusCode,200,context.body);assert.equal(context.json().mixedPackAvailable,true);
   const good=serials.slice(6,8),badKeys=serials.slice(8,10);
   const item={invoiceLineId:line,returnLocationId:location,inspected:true,physicalPackIds:[boxes[1],boxes[2]],intactSealsInspected:true,damagedPackSerialNumbers:badKeys};
   const body={confirmed:true,reason:'Physically verified original intact box and damaged box on one line',method:'MANUAL_BANK',expectedAmountMinor:400,branchId:branch,receivedItems:[item]};
   const path='/bills/'+invoice+'/refund',before=await facts();
   for(const wrong of [{...item,damagedPackSerialNumbers:[badKeys[0]]},{...item,damagedPackSerialNumbers:[badKeys[0],good[0]]},{...item,damagedPackSerialNumbers:[badKeys[0],badKeys[0]]},{...item,damagedPackSerialNumbers:[badKeys[0],serials[12]]},{...item,damagedPackSerialNumbers:[...badKeys,...good]},{...item,physicalPackIds:[boxes[2]]},{...item,intactSealsInspected:undefined}]){
    const denied=await post(path,{...body,receivedItems:[wrong]},randomUUID());assert.equal(denied.statusCode,409,denied.body);assert.deepEqual(await facts(),before);
   }
   const idem=randomUUID(),pair=await Promise.all([post(path,body,idem),post(path,body,idem)]);assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join(' / '));
   const refund=pair[0].json();assert.equal(refund.amountMinor,400);assert.equal(refund.externalReversalExecuted,false);
   const after=await facts();assert.equal(after.physical,before.physical+2);assert.equal(after.location,before.location+2);assert.equal(after.available,before.available+2);assert.equal(after.delivered,before.delivered-4);
   const proof=(await scope(app,tx=>tx.query("SELECT q.damaged_serial_keys,cardinality(q.serial_unit_ids)::int good,cardinality(q.damaged_unit_ids)::int damaged,s.delta_pieces::int restored,(SELECT count(*)::int FROM stock_movements x WHERE x.shop_id=q.shop_id AND x.reverses_id=q.sale_movement_id) reversals FROM g16_immediate_refund_lines q JOIN stock_movements s ON s.shop_id=q.shop_id AND s.id=q.reversal_movement_id WHERE q.shop_id=$1 AND q.refund_id=$2",[shop,refund.id]))).rows;
   assert.deepEqual(proof,[{damaged_serial_keys:badKeys.slice().sort(),good:2,damaged:2,restored:2,reversals:1}]);
   const states=(await scope(app,tx=>tx.query("SELECT id,serial_number,state,invoice_line_id FROM electronics_serial_units WHERE shop_id=$1 AND serial_number=ANY($2::text[]) ORDER BY serial_number",[shop,[...good,...badKeys]]))).rows;
   assert.ok(states.filter(u=>good.includes(u.serial_number)).every(u=>u.state==='AVAILABLE'&&u.invoice_line_id===null));assert.ok(states.filter(u=>badKeys.includes(u.serial_number)).every(u=>u.state==='RETURN_NONSTOCK'&&u.invoice_line_id===line));
   const qloc=randomUUID();await scope(admin,tx=>tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'MIXDAMAGE','Mixed pack damage quarantine','QUARANTINE',$4)",[shop,qloc,branch,owner]));
   const nonstock='/inventory-locations/'+qloc+'/nonstock-serials';
   const recoverImmediate=process.env.AGENT_A_IMMEDIATE_NONSTOCK_RESTORE_QA==='YES';
   const immediateMembers:Array<{unitId:string;originalReturnEventId:string;serialNumber:string}>=[];
   for(const u of states.filter(u=>badKeys.includes(u.serial_number))){
    const found=await get(nonstock+'?serialNumber='+encodeURIComponent(u.serial_number));assert.equal(found.statusCode,200,found.body);assert.equal(found.json().units[0].id,u.id);
    const hold={unitId:u.id,originalReturnEventId:found.json().units[0].originalReturnEventId,serialNumber:u.serial_number,action:'HOLD',reference:'MIX-RETURN-HOLD',inspectionEvidence:'Actual mixed refund damaged serial independently witnessed in quarantine',confirmed:true};
    const h=await post(nonstock,hold);assert.equal(h.statusCode,200,h.body);
    if(recoverImmediate){
      immediateMembers.push({unitId:hold.unitId,originalReturnEventId:hold.originalReturnEventId,serialNumber:hold.serialNumber});
      const inspect=await post(nonstock,{...hold,action:'SALVAGE_INSPECT',reference:'MIX-RETURN-INSPECT'});assert.equal(inspect.statusCode,200,inspect.body);
      continue;
    }
    if(process.env.AGENT_A_NONSTOCK_SALVAGE_QA==='YES')await certifySalvageInspection(nonstock,hold);
    const d=await post(nonstock,{...hold,action:'DISPOSE',reference:'MIX-RETURN-DISPOSE'});assert.equal(d.statusCode,200,d.body);assert.equal(d.json().moneyChanged,false);
   }
   for(const s of good){const found=await get(nonstock+'?serialNumber='+encodeURIComponent(s));assert.equal(found.statusCode,200,found.body);assert.deepEqual(found.json().units,[]);}
   const op='/products/'+product+'/physical-packs/operations';
   const opened=await post(op,{kind:'OPEN_BOX',containerId:boxes[1],locationId:location,reason:'Open inspected intact refunded box'});assert.equal(opened.statusCode,201,opened.body);
   assert.equal((await post(op,{kind:'OPEN_BOX',containerId:boxes[2],locationId:location,reason:'Deny reopening mixed damaged box'})).statusCode,409);
   assert.equal((await post(path,body,randomUUID())).statusCode,409);assert.deepEqual(await facts(),after);
   if(recoverImmediate){
    const endpoint=nonstock+'/restore',packEndpoint='/inventory-locations/'+qloc+'/nonstock-packs';
    const original=await scope(app,tx=>tx.query("SELECT s.id sale_id,e.cost_minor::int cost,q.reversal_movement_id,v.cost_minor::int restored FROM g16_immediate_refund_lines q JOIN stock_movements s ON s.shop_id=q.shop_id AND s.id=q.sale_movement_id JOIN cogs_stock_events e ON e.shop_id=s.shop_id AND e.stock_movement_id=s.id JOIN cogs_stock_events v ON v.shop_id=q.shop_id AND v.stock_movement_id=q.reversal_movement_id WHERE q.shop_id=$1 AND q.refund_id=$2",[shop,refund.id]));
    assert.equal(original.rows[0].cost,400);assert.equal(original.rows[0].restored,200);
    const makeRecovery=(m:typeof immediateMembers[number])=>({...m,destinationLocationId:location,confirmed:true,reference:'MIX-RETURN-RESTORE',inspectionEvidence:'Confirmed usable inspected actual item at original saleable shelf'});
    const first=makeRecovery(immediateMembers[0]);
    const notOpened=await post(endpoint,first);assert.equal(notOpened.statusCode,409,notOpened.body);assert.deepEqual(await facts(),after);
    const eligible=await get(packEndpoint+'?rootId='+boxes[2]);assert.equal(eligible.statusCode,200,eligible.body);assert.equal(eligible.json().pack.members.length,2);
    const payload={rootId:boxes[2],members:immediateMembers,confirmed:true,inspectionEvidence:'Physically opened damaged original box and verified all serial members'};
    const unpack=await post(packEndpoint+'/open',payload);assert.equal(unpack.statusCode,200,unpack.body);
    const read=await get(nonstock+'?serialNumber='+encodeURIComponent(first.serialNumber));assert.equal(read.json().units[0].salvageDestinationId,location);
    const counts=async()=>scope(app,async tx=>(await tx.query("SELECT (SELECT count(*)::int FROM refund_records WHERE shop_id=$1) refunds,(SELECT count(*)::int FROM invoice_payments WHERE shop_id=$1) payments,(SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1) partials,(SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) stocks,(SELECT count(*)::int FROM cogs_stock_events WHERE shop_id=$1) costs",[shop])).rows[0]);
    const prior=await counts();
    for(const wrong of [{...first,serialNumber:'WRONG'},{...first,destinationLocationId:qloc},{...first,originalReturnEventId:randomUUID()}]){
      const denied=await post(endpoint,wrong);assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);assert.deepEqual(await counts(),prior);assert.deepEqual(await facts(),after);
    }
    const k=key(),actual=await Promise.all([post(endpoint,first,k),post(endpoint,first,k)]);
    for(const r of actual)assert.equal(r.statusCode,200,r.body);assert.equal(actual[0].json().eventId,actual[1].json().eventId);assert.deepEqual(actual.map(r=>r.json().replayed).sort(),[false,true]);assert.equal(actual[0].json().recoveredCogsMinor,'100');
    const second=await post(endpoint,makeRecovery(immediateMembers[1]));assert.equal(second.statusCode,200,second.body);assert.equal(second.json().recoveredCogsMinor,'100');
    assert.deepEqual(await counts(),{...prior,stocks:prior.stocks+2,costs:prior.costs+2});
    const final=await facts();assert.equal(final.physical,after.physical+2);assert.equal(final.location,after.location+2);assert.equal(final.available,after.available+2);
    assert.equal((await post(endpoint,first)).statusCode,409);assert.deepEqual(await facts(),final);
    const receipt=await scope(app,tx=>tx.query("SELECT sum(m.delta_pieces)::int physical,sum(c.cost_minor)::int value,count(*)::int count FROM stock_movements m JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id WHERE m.shop_id=$1 AND m.invoice_line_id=$2 AND m.kind IN('RETURN','REFUND')",[shop,line]));
    assert.deepEqual(receipt.rows,[{physical:4,value:400,count:3}]);
    const invoiceCost=await get('/retail/cogs/invoices/'+invoice);assert.equal(invoiceCost.statusCode,200,invoiceCost.body);
    assert.equal(invoiceCost.json().originalPhysicalExitCostMinor,'400');assert.equal(invoiceCost.json().physicalReturnCostRecoveredMinor,'400');assert.equal(invoiceCost.json().netPhysicalCogsMinor,'0');
    const physicalProof=await get('/retail/cogs/physical-evidence?productId='+product+'&limit=50');assert.equal(physicalProof.statusCode,200,physicalProof.body);
    const proofEvents=physicalProof.json().events.filter((e:any)=>e.invoiceLineId===line&&e.movementKind==='RETURN');assert.equal(proofEvents.length,2);
    for(const proof of proofEvents){assert.equal(proof.status,'INSPECTED_RETURN_COST_VERIFIED');assert.equal(proof.inventoryAssetDeltaVerified,true);assert.equal(proof.verifiedPhysicalCostMinor,'100');}
    const resold=await post('/bills',bill([loose(first.serialNumber)],100));assert.equal(resold.statusCode,201,resold.body);
    console.log('AGENT_A_IMMEDIATE_NONSTOCK_RESTORE_PASS historical mixed refund +2 PCS, exact bounded total cost, duplicate denial, resale; no extra cash or credit');
   }
 });
 if(process.env.AGENT_A_TRACKED_MIXED_PACK_QA==='YES')await pass('tracked same-line mixed whole packs and remaining reservation cancellation',async()=>{
  const paidMixed=process.env.AGENT_A_TRACKED_MIXED_PAID_QA==='YES';
  const created=await post('/orders',{...orderBody([boxes[0],boxes[1],boxes[2]]),...(paidMixed?{initialPayments:[{amountMinor:600,method:'MANUAL_BANK',receivedOn:'2026-11-21',branchId:branch}]}:{})});assert.equal(created.statusCode,201,created.body);
  const invoice=created.json().order.invoiceId,line=created.json().order.lineItems[0].id;
  const delivery=await post('/orders/'+invoice+'/handovers',{items:[{invoiceLineId:line,quantity:'2',physicalPackIds:[boxes[0],boxes[1]]}],handedOverOn:'2026-11-21'});assert.equal(delivery.statusCode,200,delivery.body);
  const badKeys=serials.slice(6,8),goodKeys=serials.slice(4,6);
  const item={invoiceLineId:line,quantity:'3',receivedQuantity:'2',inspected:true,restockable:true,physicalPackIds:[boxes[0],boxes[1]],releasePhysicalPackIds:[boxes[2]],intactSealsInspected:true,damagedPackSerialNumbers:badKeys};
  const path='/orders/'+invoice+'/returns',draft={scope:'PARTIAL_ITEMS',items:[item],refundAmountMinor:paidMixed?600:0};
  const quote=await post(path+'/preview',draft);assert.equal(quote.statusCode,200,quote.body);assert.equal(quote.json().expectedCreditMinor,600);assert.equal(quote.json().effects[0].restockedPieces,2);assert.equal(quote.json().effects[0].releasedPieces,2);
  const body={...draft,confirmed:true,reason:'One intact and one damaged complete box, cancel reserved box',expectedCreditBeforeMinor:0,expectedCreditMinor:600,returnLocationId:location,...(paidMixed?{method:'MANUAL_BANK',branchId:branch}:{})};
  const before=await facts();
   // Full transaction state, not just stock-on-hand, before every rejected
   // original paid mixed-pack partition and distinct-key replay.
   const mixedLedger=async()=>scope(admin,async tx=>{
    const out:Record<string,{rows:number;digest:string}>={};
    for(const table of [
     'invoices','invoice_payments','invoice_order_partial_returns',
     'invoice_order_partial_return_lines','refund_records',
     'g16_refund_payment_allocations','stock_movements',
     'location_stock','location_stock_events','catalog_products',
     'cogs_stock_events','cogs_product_valuations','electronics_serial_units',
     'electronics_serial_events','electronics_serial_pack_invoice_groups',
     'electronics_serial_pack_memberships','electronics_serial_pack_events',
     'electronics_serial_partial_return_units','idempotency_keys','audit_events'
    ]){
     const rows=await tx.query(`SELECT count(*)::int AS rows,
      md5(coalesce(string_agg(md5(to_jsonb(t)::text),'|' ORDER BY md5(to_jsonb(t)::text)),'')) AS digest
      FROM public.${table} t WHERE t.shop_id=$1`,[shop]);
     out[table]=rows.rows[0];
    }
    return out;
   });
   const beforeMixedLedger=await mixedLedger();
   // The ordinary runtime login must not be able to impersonate the trusted
   // NOLOGIN posting role or synthesize direct serial/partial evidence. This
   // checks the *installed* PostgreSQL 18 ACL, not a source-text assertion.
   const roleGraph=await scope(admin,tx=>tx.query(`SELECT
     pg_has_role('ozzyl_app','ozzyl_g16_bill_poster','SET') can_set_poster,
     has_table_privilege('ozzyl_app','invoice_order_partial_return_lines','INSERT') partial_insert,
     has_table_privilege('ozzyl_app','electronics_serial_partial_return_units','INSERT') serial_evidence_insert,
     has_table_privilege('ozzyl_app','electronics_serial_events','INSERT') serial_event_insert`));
   assert.deepEqual(roleGraph.rows,[{can_set_poster:false,partial_insert:true,
     serial_evidence_insert:false,serial_event_insert:true}],
     'Runtime role has legacy direct INSERT grants, but no trusted role switch or partial serial evidence INSERT');
   await assert.rejects(scope(app,tx=>tx.query('SET LOCAL ROLE ozzyl_g16_bill_poster')),
    (e:any)=>e.code==='42501');
   assert.deepEqual(await mixedLedger(),beforeMixedLedger,
    'Denied ordinary app role escalation changed Finance/Stock/Serial/COGS/Audit');
   console.log('A00_APP_CANNOT_ASSUME_APPROVED_WRITER_PASS');
   // A deliberately compromised *approved SQL role* simulation. Parent header
   // is staged by disposable owner; poster only inserts the child. This is
   // not a forged production session and does not grant anything to ozzyl_app.
   // Explicitly fire the actual deferred mixed-partition constraint with no
   // matching original RETURNED/RESTOCKED evidence in the same XID.
   const badOriginalUnitIds=(await scope(admin,tx=>tx.query(
    "SELECT id FROM electronics_serial_units WHERE shop_id=$1 AND serial_number=ANY($2::text[]) ORDER BY id",
    [shop,badKeys]))).rows.map(x=>x.id);
   assert.equal(badOriginalUnitIds.length,2);
   // Even with the broader historical event-table INSERT grant, an original
   // partial-return event must originate in the trusted same-XID Serial writer.
   await assert.rejects(scope(app,tx=>tx.query(`INSERT INTO public.electronics_serial_events
     (shop_id,unit_id,event_type,invoice_line_id,actor_user_id,order_partial_return_id,note)
     VALUES($1,$2,'RETURNED',$3,$4,$5,'Denied direct partial Serial event')`,
     [shop,badOriginalUnitIds[0],line,owner,randomUUID()])),
    (e:any)=>e.code==='42501'&&/SERIAL_PARTIAL_RETURN_EVENT_UNPROVEN/.test(String(e.message)));
   assert.deepEqual(await mixedLedger(),beforeMixedLedger,
    'Denied direct raw Serial RETURNED event modified original money/stock/custody/audit');
   const forgedPartition=randomUUID();
   await assert.rejects(scope(admin,async tx=>{
    await tx.query(`INSERT INTO invoice_order_partial_returns(
      shop_id,id,invoice_id,actor_user_id,credit_minor,refund_minor,reason)
      VALUES($1,$2,$3,$4,600,0,'Test-only approved-role incomplete mixed partition')`,
      [shop,forgedPartition,invoice,owner]);
    await tx.query('SET LOCAL ROLE ozzyl_g16_bill_poster');
    await tx.query(`INSERT INTO invoice_order_partial_return_lines(
      shop_id,partial_return_id,invoice_id,invoice_line_id,quantity,
      unhanded_quantity,received_quantity,released_pieces,restocked_pieces,
      credit_minor,inspected,restockable,damaged_unit_ids)
      VALUES($1,$2,$3,$4,3,1,2,2,2,600,true,true,$5::uuid[])`,
      [shop,forgedPartition,invoice,line,badOriginalUnitIds]);
    await tx.query('SET CONSTRAINTS g16_partial_mixed_return_complete IMMEDIATE');
   }),(e:any)=>e.code==='23514'&&
     /SERIAL_PARTIAL_MIXED_INCOMPLETE/.test(String(e.message)));
   assert.deepEqual(await mixedLedger(),beforeMixedLedger,
     'Compromised approved-role incomplete same-XID mixed partition persisted');
   console.log('A00_APPROVED_ROLE_DEFERRED_MIXED_COMMIT_DENIED_PASS');
    if(process.env.A00_FORGED_COMPLETE_APPROVED_PRINCIPAL_QA==='YES'){
     // A privileged migration/test actor can SET ROLE to the approved NOLOGIN
     // poster, but that is not an authentic ozzyl_app session. Check the
     // precise principal boundary before it can fabricate same-XID evidence
     // for an otherwise valid-looking original mixed partition.
     const forgedComplete=randomUUID();
     const originalMember=(await scope(admin,tx=>tx.query(
      "SELECT id,handover_line_id FROM electronics_serial_units WHERE shop_id=$1 AND id=$2",
      [shop,badOriginalUnitIds[0]]))).rows[0];
     assert.ok(originalMember?.handover_line_id);
     await assert.rejects(scope(admin,async tx=>{
      await tx.query(`INSERT INTO invoice_order_partial_returns(
       shop_id,id,invoice_id,actor_user_id,credit_minor,refund_minor,reason)
       VALUES($1,$2,$3,$4,600,0,'Test-only forged signed mixed partition')`,
       [shop,forgedComplete,invoice,owner]);
      await tx.query('SET LOCAL ROLE ozzyl_g16_bill_poster');
      const principal=(await tx.query('SELECT current_user AS current,session_user AS session')).rows[0];
      assert.equal(principal.current,'ozzyl_g16_bill_poster');
      assert.equal(principal.session,'postgres');
      await tx.query(`INSERT INTO invoice_order_partial_return_lines(
       shop_id,partial_return_id,invoice_id,invoice_line_id,quantity,
       unhanded_quantity,received_quantity,released_pieces,restocked_pieces,
       credit_minor,inspected,restockable,damaged_unit_ids)
       VALUES($1,$2,$3,$4,3,1,2,2,2,600,true,true,$5::uuid[])`,
       [shop,forgedComplete,invoice,line,badOriginalUnitIds]);
      await tx.query(`INSERT INTO electronics_serial_partial_return_units(
       shop_id,partial_return_id,invoice_line_id,unit_id,container_id,
       handover_line_id,action,actor_user_id)
       VALUES($1,$2,$3,$4,$5,$6,'RECEIVED',$7)`,
       [shop,forgedComplete,line,originalMember.id,boxes[1],originalMember.handover_line_id,owner]);
      throw Error('FORGED_COMPLETE_WRITER_ORIGINAL_SESSION_CHECK_BYPASSED');
     }),(e:any)=>e.code==='42501'&&
       /SERIAL_PARTIAL_RETURN_ORIGINAL_HEADER_REQUIRED/.test(String(e.message)));
     assert.deepEqual(await mixedLedger(),beforeMixedLedger,
      'Wrong-session approved role attempted to forge original same-XID Serial partition');
     console.log('A00_APPROVED_ROLE_WRONG_SESSION_COMPLETE_FORGERY_REJECTED_PASS');
     if(process.env.A00_FORGED_COMPLETE_APP_POSTER_QA==='YES'){
       const {qaForgedApprovedPosterMixed}=await import('./a00-qa-app-poster-forged-mixed.js');
       await qaForgedApprovedPosterMixed({
         admin,app,scope,shop,invoice,line,owner,
         receiveBoxes:[boxes[0],boxes[1]],
         releaseBoxes:[boxes[2]],
         damagedIds:badOriginalUnitIds,
         before:beforeMixedLedger,fingerprint:mixedLedger
       });
     }
    }

  for(const wrong of [{...item,damagedPackSerialNumbers:[badKeys[0]]},{...item,damagedPackSerialNumbers:[badKeys[0],goodKeys[0]]},{...item,damagedPackSerialNumbers:[badKeys[0],badKeys[0]]},{...item,damagedPackSerialNumbers:serials.slice(4,8)},{...item,damagedPackSerialNumbers:serials.slice(8,10)},{...item,intactSealsInspected:undefined},{...item,physicalPackIds:[boxes[0],boxes[2]]}]){
    const denied=await post(path,{...body,items:[wrong]});assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);assert.deepEqual(await facts(),before);assert.deepEqual(await mixedLedger(),beforeMixedLedger,'Rejected mixed partition mutated money/stock/custody/COGS/idempotency/audit');
  }
  const idem=key(),pair=await Promise.all([post(path,body,idem),post(path,body,idem)]);assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join(' / '));
  const result=pair[0].json();assert.equal(result.returnId,pair[1].json().returnId);assert.equal(result.refundAmountMinor,paidMixed?600:0);
   const postedMixedLedger=await mixedLedger();
   // Direct PostgreSQL-role attack against committed deferred mixed partition.
   // The transaction is rolled back even if a privilege regression permits it.
   await assert.rejects(scope(app,async tx=>{
    await tx.query("UPDATE invoice_order_partial_return_lines SET damaged_unit_ids=NULL WHERE shop_id=$1 AND partial_return_id=$2 AND invoice_line_id=$3",[shop,result.returnId,line]);
    throw Error('DIRECT_MIXED_PARTITION_CORRUPTION_PERMITTED');
   }),(e:any)=>e.code==='42501'||e.code==='23514');
   assert.deepEqual(await mixedLedger(),postedMixedLedger,
    'Direct app SQL mixed-partition corruption mutated a committed ledger');
   const distinctKeyDuplicate=await post(path,body,key());assert.equal(distinctKeyDuplicate.statusCode,409,distinctKeyDuplicate.body);
   assert.deepEqual(await mixedLedger(),postedMixedLedger,'Distinct-key duplicate mutated posted mixed money/stock/serial/COGS/audit');
  if(paidMixed){const finance=await scope(app,tx=>tx.query("SELECT f.amount_minor::int amount,coalesce(sum(a.amount_minor),0)::int allocated,count(a.payment_id)::int sources FROM refund_records f LEFT JOIN g16_refund_payment_allocations a ON a.shop_id=f.shop_id AND a.refund_id=f.id WHERE f.shop_id=$1 AND f.partial_return_id=$2 GROUP BY f.id",[shop,result.returnId]));assert.deepEqual(finance.rows,[{amount:600,allocated:600,sources:1}]);}
  const after=await facts();assert.equal(after.physical,before.physical+2);assert.equal(after.location,before.location+2);assert.equal(after.available,before.available+4);assert.equal(after.reserved,before.reserved-2);assert.equal(after.delivered,before.delivered-4);
  const proof=await scope(app,tx=>tx.query("SELECT a.credit_minor::int credit,a.restocked_pieces::int restored,a.released_pieces::int released,cardinality(a.damaged_unit_ids)::int damaged,s.delta_pieces::int delta,e.cost_minor::int cost FROM invoice_order_partial_return_lines a JOIN stock_movements s ON s.shop_id=a.shop_id AND s.order_partial_return_id=a.partial_return_id AND s.invoice_line_id=a.invoice_line_id LEFT JOIN cogs_stock_events e ON e.shop_id=s.shop_id AND e.stock_movement_id=s.id WHERE a.shop_id=$1 AND a.partial_return_id=$2",[shop,result.returnId]));assert.deepEqual(proof.rows.map(({credit,restored,released,damaged,delta})=>({credit,restored,released,damaged,delta})),[{credit:600,restored:2,released:2,damaged:2,delta:2}]);assert.equal(proof.rows[0].cost,200,JSON.stringify(proof.rows));
  const serialProof=await scope(app,tx=>tx.query("SELECT u.id,u.serial_number,u.state,e.id event_id FROM electronics_serial_units u JOIN electronics_serial_events e ON e.shop_id=u.shop_id AND e.unit_id=u.id AND e.order_partial_return_id=$2 AND e.event_type='RETURNED' WHERE u.shop_id=$1",[shop,result.returnId]));
  assert.equal(serialProof.rows.length,4);assert.ok(serialProof.rows.filter(u=>badKeys.includes(u.serial_number)).every(u=>u.state==='RETURN_NONSTOCK'));assert.ok(serialProof.rows.filter(u=>goodKeys.includes(u.serial_number)).every(u=>u.state==='AVAILABLE'));
  const qloc=randomUUID();await scope(admin,tx=>tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'TMIX','Tracked mixed quarantine','QUARANTINE',$4)",[shop,qloc,branch,owner]));
  const nonstock='/inventory-locations/'+qloc+'/nonstock-serials';
  const damagedMembers=serialProof.rows.filter(u=>badKeys.includes(u.serial_number));
  const restoreMode=process.env.AGENT_A_TRACKED_NONSTOCK_RESTORE_QA==='YES';
  const packEndpoint='/inventory-locations/'+qloc+'/nonstock-packs';
  if(process.env.AGENT_A_NONSTOCK_PACK_OPEN_QA==='YES'){
   const notYet=await get(packEndpoint+'?rootId='+boxes[1]);assert.equal(notYet.statusCode,200,notYet.body);assert.equal(notYet.json().pack,null);
  }
  for(const u of damagedMembers){
    const found=await get(nonstock+'?serialNumber='+encodeURIComponent(u.serial_number));assert.equal(found.statusCode,200,found.body);assert.equal(found.json().units[0].id,u.id);
    const hold={unitId:u.id,originalReturnEventId:u.event_id,serialNumber:u.serial_number,action:'HOLD',reference:'TRACKED-MIX-HOLD',inspectionEvidence:'Original damaged member physically witnessed in quarantine after mixed receipt',confirmed:true};
    const held=await post(nonstock,hold);assert.equal(held.statusCode,200,held.body);
    if(restoreMode&&u.id===damagedMembers[0].id){
      const inspect=await post(nonstock,{...hold,action:'SALVAGE_INSPECT',reference:'TRACKED-SALVAGE-INSPECT'});assert.equal(inspect.statusCode,200,inspect.body);
      const blocked=await post(nonstock+'/restore',{unitId:u.id,originalReturnEventId:u.event_id,serialNumber:u.serial_number,destinationLocationId:location,reference:'TRACKED-SALVAGE-RESTORE',inspectionEvidence:'Confirmed physical usability at original saleable shelf',confirmed:true});
      assert.equal(blocked.statusCode,409,blocked.body);
    }else await certifySalvageInspection(nonstock,hold);
  }
  if(process.env.AGENT_A_NONSTOCK_PACK_OPEN_QA==='YES'){
   const available=await get(packEndpoint+'?rootId='+boxes[1]);assert.equal(available.statusCode,200,available.body);assert.equal(available.json().pack.id,boxes[1]);assert.equal(available.json().pack.members.length,2);
   const members=damagedMembers.map(u=>({unitId:u.id,serialNumber:u.serial_number,originalReturnEventId:u.event_id}));
   const open={rootId:boxes[1],confirmed:true,inspectionEvidence:'Physically opened original damaged box and checked every original serial',members};
   const evidence=async()=>scope(app,async tx=>(await tx.query("SELECT (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) stock,(SELECT count(*)::int FROM cogs_stock_events WHERE shop_id=$1) cost,(SELECT count(*)::int FROM refund_records WHERE shop_id=$1) refunds,(SELECT count(*)::int FROM electronics_serial_pack_events WHERE shop_id=$1 AND kind='NONSTOCK_OPEN') opens",[shop])).rows[0]);
   const prior=await evidence();
   for(const wrong of [{...open,members:members.slice(0,1)},{...open,members:[members[0],members[0]]},{...open,members:[{...members[0],serialNumber:'WRONG'},members[1]]},{...open,members:[{...members[0],originalReturnEventId:randomUUID()},members[1]]},{...open,rootId:boxes[0]}]){
    const denied=await post(packEndpoint+'/open',wrong);assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);assert.deepEqual(await evidence(),prior);
   }
   const keyOpen=key(),opened=await Promise.all([post(packEndpoint+'/open',open,keyOpen),post(packEndpoint+'/open',open,keyOpen)]);
   for(const r of opened)assert.equal(r.statusCode,200,r.body);
   assert.equal(opened[0].json().eventId,opened[1].json().eventId);assert.deepEqual(opened.map(r=>r.json().replayed).sort(),[false,true]);
   assert.deepEqual(await evidence(),{...prior,opens:prior.opens+1});
   const meta=await scope(app,tx=>tx.query("SELECT c.state,c.location_id,c.origin_location_id,(SELECT count(*)::int FROM electronics_serial_pack_memberships m WHERE m.shop_id=c.shop_id AND m.box_id=c.id) members FROM electronics_serial_pack_containers c WHERE c.shop_id=$1 AND c.id=$2",[shop,boxes[1]]));
   assert.deepEqual(meta.rows,[{state:'OPEN',location_id:qloc,origin_location_id:location,members:0}]);
   const detached=await scope(app,tx=>tx.query("SELECT u.state,m.box_id,m.location_id FROM electronics_serial_units u JOIN electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id WHERE u.shop_id=$1 AND u.id=ANY($2::uuid[])",[shop,members.map(x=>x.unitId)]));
   assert.equal(detached.rows.length,2);assert.ok(detached.rows.every(x=>x.state==='RETURN_NONSTOCK'&&x.box_id===null&&x.location_id===location));
   if(process.env.A00_PACK_EVENT_LINK_QA==='YES'){
    const {historicalPackViolationCounts,assertHistoricalPackClean}=
     await import('./a2-historical-pack-admission-preflight.mjs');
    assertHistoricalPackClean(await scope(admin,tx=>historicalPackViolationCounts(tx)));
    console.log('A00_PACK_EVENT_LINK_REAL_NONSTOCK_OPEN_PASS');
   }
   assert.equal((await post(packEndpoint+'/open',open)).statusCode,409);assert.equal((await get(packEndpoint+'?rootId='+boxes[1])).json().pack,null);
   assert.deepEqual(await facts(),after);
   console.log('AGENT_A_NONSTOCK_PACK_OPEN_PASS original physical held member witnesses, duplicate denial, exact metadata, no stock/COGS/refund');
  }
  for(const k of goodKeys){const found=await get(nonstock+'?serialNumber='+encodeURIComponent(k));assert.equal(found.statusCode,200,found.body);assert.deepEqual(found.json().units,[]);}
  assert.equal((await post(path,body)).statusCode,409);assert.deepEqual(await facts(),after);
  if(restoreMode){
   const unit=damagedMembers[0],other=damagedMembers[1],ep=nonstock+'/restore';
   const recovery={unitId:unit.id,originalReturnEventId:unit.event_id,serialNumber:unit.serial_number,destinationLocationId:location,reference:'TRACKED-SALVAGE-RESTORE',inspectionEvidence:'Confirmed physical usability at original saleable shelf',confirmed:true};
   const lookup=await get(nonstock+'?serialNumber='+encodeURIComponent(unit.serial_number));assert.equal(lookup.statusCode,200,lookup.body);assert.equal(lookup.json().units[0].salvageDestinationId,location);
   const counts=async()=>scope(app,async tx=>(await tx.query("SELECT (SELECT count(*)::int FROM refund_records WHERE shop_id=$1) refunds,(SELECT count(*)::int FROM invoice_payments WHERE shop_id=$1) payments,(SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1) partials,(SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) stocks,(SELECT count(*)::int FROM cogs_stock_events WHERE shop_id=$1) costs",[shop])).rows[0]);
   const original=await counts(),originalRecoveryLedger=await mixedLedger();
   for(const bad of [{...recovery,serialNumber:'WRONG'},{...recovery,originalReturnEventId:randomUUID()},{...recovery,destinationLocationId:qloc},{...recovery,unitId:other.id,serialNumber:other.serial_number,originalReturnEventId:other.event_id}]){
    const denied=await post(ep,bad);assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);assert.deepEqual(await counts(),original);assert.deepEqual(await facts(),after);assert.deepEqual(await mixedLedger(),originalRecoveryLedger,'Denied Nonstock recovery modified finance/stock/serial/COGS/audit row content');
   }
   if(process.env.AGENT_A_TRACKED_NONSTOCK_UNKNOWN_COST_QA==='YES'){
     // Genuine legacy immediate refund without newer COGS successor, not direct valuation DML.
     const sold=await post('/bills',bill([invoiceLine([boxes[3]],boxUnit)],200));assert.equal(sold.statusCode,201,sold.body);
     const saleInvoice=sold.json().id;
     const saleLine=(await scope(app,tx=>tx.query("SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2",[shop,saleInvoice]))).rows[0].id;
     const legacyRefund=await post('/bills/'+saleInvoice+'/refund',{confirmed:true,reason:'Original legacy immediate refund without certified carrying-cost successor',method:'MANUAL_BANK',expectedAmountMinor:200,branchId:branch,receivedItems:[{invoiceLineId:saleLine,returnLocationId:location,inspected:true,physicalPackIds:[boxes[3]],intactSealsInspected:true}]},randomUUID());
     assert.equal(legacyRefund.statusCode,201,legacyRefund.body);
     const valuation=async()=>scope(app,async tx=>(await tx.query("SELECT on_hand_base,unknown_base,known_asset_minor,version FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2",[shop,product])).rows[0]);
     const v=await valuation();assert.ok(Number(v.unknown_base)>0,JSON.stringify(v));
     const initial=await counts(),balance=await facts(),failedKey=key();
     const rejected=await post(ep,recovery,failedKey);assert.equal(rejected.statusCode,409,rejected.body);assert.equal(rejected.json().code,'G16_NONSTOCK_SALVAGE_COST_UNPROVEN');
     assert.deepEqual(await counts(),initial);assert.deepEqual(await facts(),balance);assert.deepEqual(await valuation(),v);
     const idemCount=(await scope(app,tx=>tx.query("SELECT count(*)::int n FROM idempotency_keys WHERE shop_id=$1 AND action='G16_NONSTOCK_SALVAGE_RESTORE' AND idem_key=$2",[shop,failedKey]))).rows[0].n;
     assert.equal(idemCount,0);
     const pending=await get(nonstock+'?serialNumber='+encodeURIComponent(unit.serial_number));assert.equal(pending.json().units[0].physicalStatus,'SALVAGE_PENDING');
     console.log('AGENT_A_TRACKED_NONSTOCK_UNKNOWN_COST_PASS genuine legacy immediate refund taints cost; recovery and idempotency fully roll back');
     return;
    }
    const sideEffects=async()=>scope(app,async tx=>(await tx.query(`SELECT
      (SELECT count(*)::int FROM electronics_serial_events WHERE shop_id=$1) serials,
      (SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1) locations,
      (SELECT count(*)::int FROM idempotency_keys WHERE shop_id=$1 AND action='G16_NONSTOCK_SALVAGE_RESTORE') keys,
      (SELECT count(*)::int FROM audit_events WHERE shop_id=$1) audits`,[shop])).rows[0]);
    const beforeRestoreSideEffects=await sideEffects();
    const distinctKeys=[key(),key()];
    let pair:Awaited<ReturnType<typeof post>>[];
    if(process.env.A00_G16_COMMIT_ACK_KILL_QA==='YES'){
     // Genuine Fastify child processes lose their HTTP connection either
     // just before COMMIT (rollback) or after PG18 acknowledges COMMIT.
     // The synthetic shop and disposable PG18 DB survive for hash assertions.
     // The original app POST uses scopedTx(ozzyl_app), with a dedicated
     // SECURITY DEFINER posting function; no fake trusted-role fallback.
     const {killOriginalNonstockAtCommit}=await import('./a00-g16-salvage-commit-ack-runner.mjs');
     const worker={shop,endpoint:ep,sessionToken:token,idempotencyKey:distinctKeys[0],body:recovery};
     const pre=await killOriginalNonstockAtCommit({...worker,phase:'PRECOMMIT'});
     assert.equal(pre.terminated,'SIGKILL');
     assert.deepEqual(await mixedLedger(),originalRecoveryLedger,
      'SIGKILL before COMMIT left an uncommitted original Finance/Stock/Serial/COGS/Audit row');
     assert.deepEqual(await counts(),original);
     assert.deepEqual(await facts(),after);
     const absent=await scope(app,tx=>tx.query(
      "SELECT count(*)::int n FROM idempotency_keys WHERE shop_id=$1 AND action='G16_NONSTOCK_SALVAGE_RESTORE' AND idem_key=$2",
      [shop,distinctKeys[0]]));
     assert.equal(absent.rows[0].n,0,'Precommit process death left an original idempotency row');
     console.log('A00_G16_REAL_PROCESS_SIGKILL_PRECOMMIT_ROLLBACK_PASS');
     const postAck=await killOriginalNonstockAtCommit({...worker,phase:'POSTACK'});
     assert.equal(postAck.terminated,'SIGKILL');
     const committed=await scope(app,tx=>tx.query(
      "SELECT response_json->>'eventId' AS event_id,response_json->>'stockMovementId' AS movement_id FROM idempotency_keys WHERE shop_id=$1 AND action='G16_NONSTOCK_SALVAGE_RESTORE' AND idem_key=$2",
      [shop,distinctKeys[0]]));
     assert.equal(committed.rows.length,1,'Committed child must leave durable original idempotency');
     assert.ok(committed.rows[0].event_id&&committed.rows[0].movement_id);
     const atCrashLedger=await mixedLedger();
     pair=[await post(ep,recovery,distinctKeys[0]),await post(ep,recovery,distinctKeys[1])];
     assert.equal(pair[0].statusCode,200,pair[0].body);
     assert.equal(pair[0].json().replayed,true);
     assert.equal(pair[0].json().eventId,committed.rows[0].event_id);
     assert.equal(pair[0].json().stockMovementId,committed.rows[0].movement_id);
     assert.deepEqual(await mixedLedger(),atCrashLedger,
      'Replaying an actual killed committed G16 process changed money/stock/serial/custody/COGS/audit');
     const wrongPayload=await post(ep,{...recovery,reference:'Different original request on committed key'},distinctKeys[0]);
     assert.equal(wrongPayload.statusCode,409,wrongPayload.body);
     assert.deepEqual(await mixedLedger(),atCrashLedger,
      'Different-payload replay after actual process death modified durable original ledgers');
     console.log('A00_G16_REAL_PROCESS_SIGKILL_AFTER_COMMIT_ACK_PASS');
    }else{
     pair=await Promise.all(distinctKeys.map(idem=>post(ep,recovery,idem)));
    }
    assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,409],pair.map(r=>r.body).join(' / '));
    const deniedReply=pair.find(r=>r.statusCode===409)!;
    assert.equal(deniedReply.json().code,'G16_NONSTOCK_SALVAGE_ORIGINAL_EVIDENCE_REQUIRED',deniedReply.body);
    const restoredReply=pair.find(r=>r.statusCode===200)!;
    assert.equal(restoredReply.json().recoveredCogsMinor,'100');
    const recordedKeys=await scope(app,tx=>tx.query(
      "SELECT idem_key,response_json->>'eventId' AS event_id FROM idempotency_keys WHERE shop_id=$1 AND action='G16_NONSTOCK_SALVAGE_RESTORE' AND idem_key=ANY($2::text[])",
      [shop,distinctKeys]));
    assert.equal(recordedKeys.rows.length,1);
    assert.ok(distinctKeys.includes(recordedKeys.rows[0].idem_key));
    assert.equal(recordedKeys.rows[0].event_id,restoredReply.json().eventId);
    assert.deepEqual(await counts(),{...original,stocks:original.stocks+1,costs:original.costs+1});
    const afterRestoreEffects=await sideEffects();
    assert.deepEqual(afterRestoreEffects,{...beforeRestoreSideEffects,
      serials:beforeRestoreSideEffects.serials+1,
      locations:beforeRestoreSideEffects.locations+1,
      keys:beforeRestoreSideEffects.keys+1
    },'Losing distinct-key salvage restore must not double-post money, serial, stock or COGS');
   const restored=await facts();assert.equal(restored.physical,after.physical+1);assert.equal(restored.available,after.available+1);assert.equal(restored.location,after.location+1);assert.equal(restored.reserved,after.reserved);
   const afterRecoveryLedger=await mixedLedger();
    assert.equal((await post(ep,recovery)).statusCode,409);assert.deepEqual(await facts(),restored);
    assert.deepEqual(await mixedLedger(),afterRecoveryLedger,'Postcommit Nonstock replay changed original finance/custody/COGS/audit ledgers');
    if(process.env.A00_NONSTOCK_RESTART_REPLAY_QA==='YES'){
     // Simulate losing the success response after COMMIT and recycling Fastify.
     // The disposable PostgreSQL 18 DB stays alive; no financial row is reset.
     const winningKey=recordedKeys.rows[0].idem_key;
     await fastify!.close();
     const {buildApp:buildRestartedApp}=await import('../src/app.js');
     fastify=await buildRestartedApp();await fastify.ready();
     const recovered=await post(ep,recovery,winningKey);
     assert.equal(recovered.statusCode,200,recovered.body);
     assert.equal(recovered.json().replayed,true);
     assert.equal(recovered.json().eventId,restoredReply.json().eventId);
     assert.equal(recovered.json().stockMovementId,restoredReply.json().stockMovementId);
     assert.equal(recovered.json().recoveredCogsMinor,restoredReply.json().recoveredCogsMinor);
     const losingKey=distinctKeys.find(x=>x!==winningKey)!;
     const rejected=await post(ep,recovery,losingKey);
     assert.equal(rejected.statusCode,409,rejected.body);
     assert.equal(rejected.json().code,'G16_NONSTOCK_SALVAGE_ORIGINAL_EVIDENCE_REQUIRED');
     assert.deepEqual(await mixedLedger(),afterRecoveryLedger,
      'Postcommit Fastify recycle replay modified Finance/Stock/Serial/COGS/Audit');
     assert.deepEqual(await facts(),restored);
     console.log('A00_NONSTOCK_RESTART_POSTCOMMIT_REPLAY_PASS');
    }
   const receipt=await scope(app,tx=>tx.query("SELECT m.delta_pieces::int delta,e.cost_minor::int cost,e.unknown_after::int unknown,ev.event_type,u.state,m.order_partial_return_id FROM stock_movements m JOIN cogs_stock_events e ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id JOIN electronics_serial_events ev ON ev.shop_id=m.shop_id AND ev.id=m.nonstock_salvage_event_id JOIN electronics_serial_units u ON u.shop_id=ev.shop_id AND u.id=ev.unit_id WHERE m.shop_id=$1 AND m.id=$2",[shop,restoredReply.json().stockMovementId]));
   assert.deepEqual(receipt.rows,[{delta:1,cost:100,unknown:0,event_type:'NONSTOCK_SALVAGED',state:'AVAILABLE',order_partial_return_id:result.returnId}]);
   const ready=await get(nonstock+'?serialNumber='+encodeURIComponent(unit.serial_number));assert.deepEqual(ready.json().units,[]);
   const sibling=await get(nonstock+'?serialNumber='+encodeURIComponent(other.serial_number));assert.equal(sibling.json().units[0].physicalStatus,'SALVAGE_REJECTED');
   console.log('AGENT_A_TRACKED_NONSTOCK_RESTORE_PASS exact original saleable recovery and historical cost, no cash or second credit');
  }
 });
 console.log('AGENT_A_SEALED_SUMMARY '+passed+'/'+passed+' PASS');
}finally{if(fastify)await fastify.close();await admin.end();await app.end();const {endG16Pool}=await import('../src/branch/g16-db.js');await endG16Pool();}
