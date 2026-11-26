import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';

const {config}=await import('../src/config.js');
const ownerURL=new URL(config.ownerUrl),appURL=new URL(config.databaseUrl);
const qaPort=process.env.OZZYL_ELEC05_QA_PORT==='55493'?'55493':'55492';
if(config.production||process.env.NODE_ENV!=='test'||
 process.env.OZZYL_ELEC05_HTTP_QA!=='YES'||process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED!=='1'||
 ownerURL.hostname!=='127.0.0.1'||ownerURL.port!==qaPort||
 ownerURL.pathname!==appURL.pathname||
 !/^\/ozzyl_ele05_p0_[a-f0-9]{14}$/.test(ownerURL.pathname))
 throw Error('ELEC05 refuses non-disposable local PG18 HTTP tests');
const {buildApp}=await import('../src/app.js');
const {pool}=await import('../src/db.js');
const {cookieName}=await import('../src/auth.js');
const admin=new pg.Client({connectionString:config.ownerUrl});
await admin.connect();const app=await buildApp();await app.ready();
try{
 async function makeOwner(label:string,existingShop?:string,role:'OWNER'|'CASHIER'='OWNER'){
   const id=randomUUID(),token=randomUUID()+randomUUID();
   await admin.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
     VALUES($1,$2,$3,'ELEC05_QA_ONLY',now())`,[id,'elec05-'+label+'@example.invalid',label]);
   const shopId=existingShop??randomUUID();
   if(!existingShop)await admin.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until)
     VALUES($1,$2,$3,$4,now()+interval '30 days')`,[shopId,'elec05-'+label,label,id]);
   await admin.query(`INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,$3,true)`,[shopId,id,role]);
   await admin.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
     VALUES($1,$2,now()+interval '1 day')`,[createHash('sha256').update(token).digest('hex'),id]);
   return {id,shopId,cookie:cookieName+'='+token};
 }
 const owner=await makeOwner('owner-A');
 const other=await makeOwner('owner-B');
 const cashier=await makeOwner('cashier-A',owner.shopId,'CASHIER');
  // Every owner fixture query must obey the tenant's FORCE RLS policy.
  await admin.query("SELECT set_config('app.shop_id',$1,false)",[owner.shopId]);
  // Synthetic, disposable owner enrollment. Restricted writer is tested
  // independently in the capability authority HTTP/PG18 suite.
  await admin.query('BEGIN');
  try{
    await admin.query("SELECT set_config('app.shop_id',$1,true)",[owner.shopId]);
    const reason='Synthetic serial QA enrollment';
    await admin.query("INSERT INTO commerce_shop_capabilities"+
      "(shop_id,capability,enabled,version,changed_by,change_reason)"+
      " VALUES($1,'SERIAL_TRACKING',true,1,$2,$3)",
      [owner.shopId,owner.id,reason]);
    await admin.query("INSERT INTO commerce_capability_events"+
      "(shop_id,capability,version,enabled,actor_id,reason)"+
      " VALUES($1,'SERIAL_TRACKING',1,true,$2,$3)",
      [owner.shopId,owner.id,reason]);
    await admin.query('COMMIT');
  }catch(error){await admin.query('ROLLBACK');throw error;}
 const base='/api/shops/'+owner.shopId;
 const key=()=>randomUUID();
 const today=new Date(Date.now()+21600000).toISOString().slice(0,10);
 const future=new Date(Date.now()+5*86400000+21600000).toISOString().slice(0,10);
 type Person={cookie:string};
 const send=(method:'GET'|'POST'|'PUT',url:string,user:Person,payload?:object,idem?:string)=>
   app.inject({method,url,headers:{cookie:user.cookie,'x-ozzyl-client':'1',
     ...(idem?{'idempotency-key':idem}:{})},
     ...(payload===undefined?{}:{payload})});
 const check=async<T extends {statusCode:number;body:string}>(p:Promise<T>,code:number,why:string)=>{
   const r=await p;assert.equal(r.statusCode,code,why+': '+r.body);return r;
 };
 const db=async(sql:string,values:unknown[]=[])=>(await admin.query(sql,values)).rows;
 const productId=randomUUID();
 await admin.query(`INSERT INTO catalog_products(id,shop_id,name,sku,unit_price_minor,
   active,track_stock,stock_on_hand,reserved_pieces,unit_code)
   VALUES($1,$2,$3,$4,50000,true,true,0,0,'PCS')`,
   [productId,owner.shopId,'ELEC05 Television','ELEC05-TV-QA']);
 const capOn=await send('GET',base+'/warranty/serial-capability',owner);
 assert.equal(capOn.statusCode,200);
 assert.equal(capOn.json().enabled,true,'Enrolled serial shop exposes enabled status');
 // A verified owner still CANNOT start serial intake without an opt-in
 // preference, even when the global Serial deployment flag is enabled.
 await admin.query('BEGIN');
 try{
   await admin.query("SELECT set_config('app.shop_id',$1,true)",[owner.shopId]);
   await admin.query("UPDATE commerce_shop_capabilities SET enabled=false WHERE shop_id=$1 AND capability='SERIAL_TRACKING'",[owner.shopId]);
   await admin.query('COMMIT');
 }catch(e){await admin.query('ROLLBACK');throw e;}
 const capOff=await send('GET',base+'/warranty/serial-capability',owner);
 assert.equal(capOff.statusCode,200);
 assert.equal(capOff.json().enabled,false,'Opted-out serial shop cannot report enabled status');
 const offProfile=await send('PUT',base+'/warranty/serial-profiles/'+productId,owner,{
   manufacturer:'ACME Labs',brand:'ACME',model:'TV-X',serialTrackingEnabled:true,
   brandWarrantyMonths:24,shopWarrantyMonths:12,brandTerms:'Mfg defect',
   shopTerms:'Showroom service'
 });
 assert.equal(offProfile.statusCode,403,'Owner cannot enroll serial product while shop opt-out: '+offProfile.body);
 await admin.query('BEGIN');
 try{
   await admin.query("SELECT set_config('app.shop_id',$1,true)",[owner.shopId]);
   await admin.query("UPDATE commerce_shop_capabilities SET enabled=true WHERE shop_id=$1 AND capability='SERIAL_TRACKING'",[owner.shopId]);
   await admin.query('COMMIT');
 }catch(e){await admin.query('ROLLBACK');throw e;}
 const capRestored=await send('GET',base+'/warranty/serial-capability',owner);
 assert.equal(capRestored.statusCode,200);
 assert.equal(capRestored.json().enabled,true);
 // Only empty physical stock can opt-in.
 await check(send('PUT',base+'/warranty/serial-profiles/'+productId,owner,{
   manufacturer:'ACME Labs',brand:'ACME',model:'TV-X',serialTrackingEnabled:true,
   brandWarrantyMonths:24,shopWarrantyMonths:12,brandTerms:'Mfg defect',
   shopTerms:'Showroom service'
 }),200,'Configure exact-unit serial tracking');
 await check(send('PUT',base+'/warranty/policies/'+productId,owner,{
   durationMonths:12,provider:'BRAND',terms:'Manufacturer limited warranty'
 }),200,'Keep legacy warranty claim policy');
 const supplier=(await check(send('POST',base+'/suppliers',owner,{
   name:'ELEC05 Original Supplier',phone:'01712345678',contact:null,address:null
 }),201,'Supplier')).json().supplier.id;
 const draft=(await check(send('POST',base+'/purchases',owner,{
   supplierId:supplier,reference:'ELEC05-ORDER',note:null,
   lines:[{productId,packageLabel:'Individual unit',packQuantity:'8',
     contentQuantity:'1',unitCostMinor:30000}]
 },key()),201,'Original purchase order')).json();
 const po=draft.orderId;
 const orderDetails=(await check(send('GET',base+'/purchases/'+po,owner),200,'PO detail')).json();
 const poLine=orderDetails.order.lines[0].purchaseOrderLineId;
 await check(send('POST',base+'/purchases/'+po+'/confirm',owner,{}),200,'PO confirm');
 const serials=['A-TV-0001','B-TV-0002','C-TV-0003','D-TV-0004','E-TV-0005',
   'F-TV-0006','G-TV-0007','H-TV-0008'];
 const receipt=(await check(send('POST',base+'/purchases/'+po+'/receipts',owner,{
   reference:'ELEC05-ACTUAL-GRN',lines:[{purchaseOrderLineId:poLine,
     receivePacks:'8',serialNumbers:serials}]
 },key()),201,'GRN + real unit serials')).json();
 assert.ok(receipt.receiptId);
 const provenance=await db(`SELECT count(*)::int n FROM electronics_serial_units u
   JOIN purchase_receipt_lines l ON l.shop_id=u.shop_id AND l.id=u.receipt_line_id
   WHERE u.shop_id=$1 AND l.receipt_id=$2`,[owner.shopId,receipt.receiptId]);
 assert.equal(provenance[0].n,8,'Source purchase receipt evidence on every serial');
 const availability=await check(send('GET',base+'/warranty/serial-options?productId='+productId,owner),200,'Available unit lookup');
 assert.equal(availability.json().units.length,8);
 assert.equal((await send('GET',base+'/warranty/serial-options?productId='+productId,other)).statusCode,403);
 const foreign=await send('POST','/api/shops/'+other.shopId+'/bills',other,{
   customer:{name:'Wrong Shop',phone:'01712345555'},
   lines:[{description:'ELEC05 Television',quantity:'1',unitPriceMinor:50000,
     productId,serialNumbers:[serials[0]]}],
   payments:[{method:'CASH',amountMinor:50000}]
 },key());
 assert.ok([403,404,409,422].includes(foreign.statusCode),'No cross-shop sale: '+foreign.statusCode+' '+foreign.body);

 function basicBody(serial:string){
   return {customer:{name:'ELEC05 Buyer',phone:'01712345678'},
     lines:[{description:'ELEC05 Television',quantity:'1',unitPriceMinor:50000,
       productId,serialNumbers:[serial]}],
     payments:[{method:'CASH',amountMinor:50000}]};
 }
 const basicKey=key();
 const basic=(await check(send('POST',base+'/bills',cashier,basicBody(serials[0]),basicKey),201,
   'Canonical basic checkout with exact serial')).json();
 assert.equal((await send('POST',base+'/bills',cashier,basicBody(serials[0]),basicKey)).statusCode,200,
   'Idempotent replay must preserve original bill');
 const conflicting=await Promise.all([
   send('POST',base+'/bills',cashier,basicBody(serials[0]),key()),
   send('POST',base+'/bills',cashier,basicBody(serials[0]),key())
 ]);
 assert.ok(conflicting.every(x=>x.statusCode===409),'Two duplicate serial sales denied');
 const serialA=(await db('SELECT state,invoice_line_id FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2',
   [owner.shopId,serials[0]]))[0];
 assert.equal(serialA.state,'DELIVERED');
 const originalSerialLines=(await check(send('GET',base+
   '/warranty/invoice-serial-lines?invoiceId='+basic.id,owner),200,
   'Owner returns original invoice serial lines')).json();
 assert.equal(originalSerialLines.lines.length,1);
 assert.equal(originalSerialLines.lines[0].productId,productId);
 assert.equal(originalSerialLines.lines[0].serialCount,1);
 const cashierLines=(await check(send('GET',base+
   '/warranty/invoice-serial-lines?invoiceId='+basic.id,cashier),200,
   'Cashier own-today original serial receipt')).json();
 assert.equal(cashierLines.lines.length,1);
 const foreignLines=await send('GET','/api/shops/'+other.shopId+
   '/warranty/invoice-serial-lines?invoiceId='+basic.id,other);
 assert.equal(foreignLines.statusCode,404,'Cross-shop invoice serial history invisible');
 const receiptLine=await db('SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',
   [owner.shopId,basic.id]);
 assert.equal(serialA.invoice_line_id,receiptLine[0].id);

 const trackedBody=(chosen:string[],delivery:'TAKE_NOW'|'PICKUP_LATER'='PICKUP_LATER')=>({
   customer:{name:'ELEC05 Buyer',phone:'01712345678'},
   lines:[{description:'ELEC05 Television',quantity:String(chosen.length),
     unitPriceMinor:50000,productId,requiresDelivery:true,serialNumbers:chosen}],
   handoverMethod:delivery,
   ...(delivery==='PICKUP_LATER'?{expectedDeliveryOn:future}:{}),
   initialPayments:[],
 });
 const parked=(await check(send('POST',base+'/orders',owner,trackedBody([serials[1],serials[2]]),key()),
   201,'Tracked deferred serial allocation')).json();
 const trackedId=parked.order.invoiceId;
 const lines=await db('SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',
   [owner.shopId,trackedId]);
 const lineId=lines[0].id;
 const hand=(await check(send('POST',base+'/orders/'+trackedId+'/handovers',owner,{
   items:[{invoiceLineId:lineId,quantity:'1',serialNumbers:[serials[1]]}],
   handedOverOn:today,recipientName:'Buyer',recipientPhone:null,note:null
 },key()),200,'Partial handover with chosen physical serial')).json();
 assert.ok(hand.newHandoverId);
 const B=(await db(`SELECT u.state,w.started_at,w.brand_expires_at FROM electronics_serial_units u
   JOIN electronics_serial_warranties w ON w.shop_id=u.shop_id AND w.unit_id=u.id
   WHERE u.shop_id=$1 AND u.serial_key=$2 ORDER BY w.recorded_at DESC LIMIT 1`,
   [owner.shopId,serials[1]]))[0];
 assert.equal(B.state,'DELIVERED');
 assert.ok(B.started_at&&B.brand_expires_at,'Per-unit warranty begins on handover');
 const C=(await db('SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2',
   [owner.shopId,serials[2]]))[0];
 assert.equal(C.state,'ALLOCATED');
 // Legacy coverage exists because an original policy was set before sale.
 const coverages=(await check(send('GET',base+'/warranty/coverages',owner),200,
   'Original warranty coverages')).json().coverages;
 const coverage=coverages.find((x:{invoiceId:string})=>x.invoiceId===trackedId);
 assert.ok(coverage,'Original invoice entitlement recorded');
 const ordinaryReturnClaim=(await check(send('POST',base+'/warranty/claims',owner,{
   coverageId:coverage.id,serialNumber:serials[1],complaint:'Display flickers'
 },key()),201,'Claim must prove the delivered exact serial')).json();
 const bogusClaim=await send('POST',base+'/warranty/claims',owner,{
   coverageId:coverage.id,serialNumber:serials[2],complaint:'Wrong undelivered unit'
 },key());
 assert.equal(bogusClaim.statusCode,409,'Cannot claim for allocated undelivered serial');

 const cancel=(await check(send('POST',base+'/orders',owner,trackedBody([serials[3]]),key()),
   201,'Separate cancellable serial order')).json();
 await check(send('POST',base+'/orders/'+cancel.order.invoiceId+'/cancel',owner,
   {reason:'Customer changed mind before pickup'},key()),200,'Release serial reservation');
 assert.equal((await db('SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2',
   [owner.shopId,serials[3]]))[0].state,'AVAILABLE');

 const fullReturnDraft={
   confirmed:true,scope:'FULL_RETURN',reason:'Buyer returns both original devices',
   expectedCreditMinor:100000,refundAmountMinor:0,
   receivedItems:[{invoiceLineId:lineId,quantity:'1',inspected:true,serialNumbers:[serials[1]]}]
 };
 const blocked=await check(send('POST',base+'/orders/'+trackedId+'/returns',owner,fullReturnDraft,key()),
   409,'Open warranty claim must prevent ordinary physical return');
 assert.equal(blocked.json().code,'SERIAL_OPEN_WARRANTY_CLAIM');
 await check(send('POST',base+'/warranty/claims/'+ordinaryReturnClaim.id+'/status',owner,{
   status:'REJECTED',note:'Owner closes the synthetic service claim before ordinary return'
 },key()),200,'Owner terminal claim disposition');
 const returned=await check(send('POST',base+'/orders/'+trackedId+'/returns',owner,fullReturnDraft,key()),
   201,'Full return after partial handover must restock exact received unit');
 assert.equal(returned.json().scope,'FULL_RETURN');
 assert.equal((await db('SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2',
   [owner.shopId,serials[1]]))[0].state,'AVAILABLE');
 assert.equal((await db('SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2',
   [owner.shopId,serials[2]]))[0].state,'AVAILABLE');

 // A separate mixed delivered + reserved partial return, with immutable
 // quote and exact physical serial evidence, must keep the original invoice.
 const partial=(await check(send('POST',base+'/orders',owner,trackedBody([serials[4],serials[5]]),key()),
   201,'Create two-unit partial return candidate')).json();
 const partialId=partial.order.invoiceId;
 const partialLine=(await db('SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',
   [owner.shopId,partialId]))[0].id;
 await check(send('POST',base+'/orders/'+partialId+'/handovers',owner,{
   items:[{invoiceLineId:partialLine,quantity:'1',serialNumbers:[serials[4]]}],
   handedOverOn:today,recipientName:'Buyer',recipientPhone:null,note:null
 },key()),200,'Partially hand over original serial before itemized return');
 const partialDraft={scope:'PARTIAL_ITEMS',refundAmountMinor:0,items:[{
   invoiceLineId:partialLine,quantity:'2',receivedQuantity:'1',inspected:true,
   restockable:true,serialNumbers:[serials[4]],releaseSerialNumbers:[serials[5]]
 }]};
 const quote=(await check(send('POST',base+'/orders/'+partialId+'/returns/preview',owner,
   partialDraft),200,'Read only exact canonical return quote')).json();
 assert.equal(quote.expectedCreditMinor,100000);
 const partialResult=await check(send('POST',base+'/orders/'+partialId+'/returns',owner,{
   confirmed:true,scope:'PARTIAL_ITEMS',reason:'Partial original delivery returned and cancelled',
   expectedCreditBeforeMinor:quote.expectedCreditBeforeMinor,
   expectedCreditMinor:quote.expectedCreditMinor,refundAmountMinor:0,
   items:partialDraft.items
 },key()),201,'Atomic partial return with both delivered and reserved physical serials');
 assert.equal(partialResult.json().scope,'PARTIAL_ITEMS');
 for(const code of [serials[4],serials[5]]){
   const state=(await db('SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2',
     [owner.shopId,code]))[0].state;
   assert.equal(state,'AVAILABLE','Partial returned/cancelled exact serial '+code);
 }
 const partialEvents=(await db(`SELECT count(*)::int n FROM invoice_order_partial_return_lines
   WHERE shop_id=$1 AND invoice_id=$2`,[owner.shopId,partialId]))[0];
 assert.equal(partialEvents.n,1,'Existing partial-return ledger records exactly one event');

 // Explicit basic refund with original single-unit physical inspection.
 const refund=await check(send('POST',base+'/bills/'+basic.id+'/refund',owner,{
   confirmed:true,reason:'Device returned after inspection',method:'CASH',expectedAmountMinor:50000,
   receivedSerials:[{invoiceLineId:receiptLine[0].id,serialNumbers:[serials[0]],inspected:true}]
 },key()),201,'Basic full refund with exact serialized physical return');
 assert.equal(refund.json().status,'REFUNDED');
 assert.equal((await db('SELECT state FROM electronics_serial_units WHERE shop_id=$1 AND serial_key=$2',
   [owner.shopId,serials[0]]))[0].state,'AVAILABLE');

 // Last units are conserved across purchase, sales and both return routes.
 const physical=(await db('SELECT stock_on_hand::int AS stock,reserved_pieces::int AS reserved FROM catalog_products WHERE shop_id=$1 AND id=$2',
   [owner.shopId,productId]))[0];
 const active=(await db(`SELECT count(*)::int AS count FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$2
   AND state IN ('AVAILABLE','ALLOCATED','RETURN_QUARANTINE')`,[owner.shopId,productId]))[0];
 assert.equal(physical.stock,active.count,'Serial physical inventory equals canonical catalog stock');
 assert.equal(physical.reserved,0,'No phantom reservation from cancelled/full-return orders');
 const crossClaims=await send('GET','/api/shops/'+other.shopId+'/warranty/serial-options?productId='+productId,other);
 assert.equal(crossClaims.statusCode,200);
 assert.equal(crossClaims.json().tracked,false);
 // Two genuinely concurrent FIRST sales compete for the same AVAILABLE
 // physical serial with distinct idempotency keys. Exactly one may commit.
 const firstRace=await Promise.all([
   send('POST',base+'/bills',cashier,basicBody(serials[6]),key()),
   send('POST',base+'/bills',cashier,basicBody(serials[6]),key())
 ]);
 assert.deepEqual(firstRace.map(x=>x.statusCode).sort(),[201,409],
   'Only one physical serial may be sold under concurrent first-sale requests');
 const raceOwner=(await db(`SELECT invoice_line_id,state FROM electronics_serial_units
   WHERE shop_id=$1 AND serial_key=$2`,[owner.shopId,serials[6]]))[0];
 assert.equal(raceOwner.state,'DELIVERED');
 const saleProof=(await db(`SELECT count(*)::int n FROM stock_movements
   WHERE shop_id=$1 AND product_id=$2 AND kind='SALE'
     AND invoice_line_id=$3`,
   [owner.shopId,productId,raceOwner.invoice_line_id]))[0];
 assert.equal(saleProof.n,1,'One canonical SALE stock movement after double-submit race');
 const finalBalance=(await db(`SELECT stock_on_hand::int AS physical FROM catalog_products
   WHERE shop_id=$1 AND id=$2`,[owner.shopId,productId]))[0].physical as number;
 const serialPhysical=(await db(`SELECT count(*)::int n FROM electronics_serial_units
   WHERE shop_id=$1 AND product_id=$2
   AND state IN('AVAILABLE','ALLOCATED','RETURN_QUARANTINE')`,
   [owner.shopId,productId]))[0].n;
 assert.equal(finalBalance,serialPhysical,'Canonical stock conservation after concurrent first sale');

 // A product with ONLY brand/showroom terms and no legacy product policy
 // still has an independently provable, serial-specific claim entitlement.
 const bareProduct=randomUUID();
 await admin.query(`INSERT INTO catalog_products(id,shop_id,name,sku,unit_price_minor,
   active,track_stock,stock_on_hand,reserved_pieces,unit_code)
   VALUES($1,$2,'No Legacy Policy Fridge','ELEC05-FRIDGE-QA',60000,
   true,true,0,0,'PCS')`,[bareProduct,owner.shopId]);
 await check(send('PUT',base+'/warranty/serial-profiles/'+bareProduct,owner,{
   manufacturer:'ACME Labs',brand:'ACME',model:'FR-Z',serialTrackingEnabled:true,
   brandWarrantyMonths:24,shopWarrantyMonths:6,brandTerms:'Compressor coverage',
   shopTerms:'Showroom labor'
 }),200,'Original serial-only warranty terms');
 const fridgeOrder=(await check(send('POST',base+'/purchases',owner,{
   supplierId:supplier,reference:'FRIDGE-ORDER',note:null,
   lines:[{productId:bareProduct,packageLabel:'Single fridge',
     packQuantity:'1',contentQuantity:'1',unitCostMinor:35000}]
 },key()),201,'Fridge purchase without legacy warranty policy')).json();
 const fridgePo=fridgeOrder.orderId;
 const fridgeLine=(await check(send('GET',base+'/purchases/'+fridgePo,owner),200,'Fridge PO')).json().order.lines[0].purchaseOrderLineId;
 await check(send('POST',base+'/purchases/'+fridgePo+'/confirm',owner,{}),200,'Confirm fridge PO');
 await check(send('POST',base+'/purchases/'+fridgePo+'/receipts',owner,{
   reference:'ACTUAL-FRIDGE-GRN',
   lines:[{purchaseOrderLineId:fridgeLine,receivePacks:'1',
     serialNumbers:['FRIDGE-IMEI-0001']}]
 },key()),201,'Authentic one-unit fridge GRN');
 const fridgeBill=(await check(send('POST',base+'/bills',owner,{
   customer:{name:'Fridge Buyer',phone:'01711112222'},
   lines:[{description:'No Legacy Policy Fridge',quantity:'1',unitPriceMinor:60000,
     productId:bareProduct,serialNumbers:['FRIDGE-IMEI-0001']}],
   payments:[{method:'CASH',amountMinor:60000}]
 },key()),201,'Serial-only warranty invoice')).json();
 const unit=(await db(`SELECT id FROM electronics_serial_units WHERE shop_id=$1 AND
   serial_key='FRIDGE-IMEI-0001'`,[owner.shopId]))[0];
 const claim=(await check(send('POST',base+'/warranty/serial-claims',owner,{
   serialUnitId:unit.id,complaint:'Fridge compressor is not running'
 },key()),201,'Serial warranty without synthetic legacy coverage')).json();
 assert.equal(claim.serialUnitId,unit.id);
 const repeated=await send('POST',base+'/warranty/serial-claims',owner,{
   serialUnitId:unit.id,complaint:'Duplicate complaint'
 },key());
 assert.equal(repeated.statusCode,409,'One active claim per original physical unit');
 const allClaims=(await check(send('GET',base+'/warranty/claims',owner),200,
   'Serial-only claims appear in existing service list')).json();
 assert.ok(allClaims.claims.some((c:{id:string})=>c.id===claim.id));
 const crossClaim=await send('POST','/api/shops/'+other.shopId+'/warranty/serial-claims',
   other,{serialUnitId:unit.id,complaint:'Cross tenant spoofed service'},key());
 assert.equal(crossClaim.statusCode,404,'A foreign shop cannot claim this physical unit');
 const unproven=await db(`SELECT COUNT(*)::int AS n FROM warranty_coverages
   WHERE shop_id=$1 AND invoice_id=$2`,[owner.shopId,fridgeBill.id]);
 assert.equal(unproven[0].n,0,'Never fabricate legacy coverage');
 const originalInvoiceNo=(await db('SELECT invoice_no FROM invoices WHERE shop_id=$1 AND id=$2',
   [owner.shopId,fridgeBill.id]))[0].invoice_no as number;
 const originalFridgeLine=(await db('SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',
   [owner.shopId,fridgeBill.id]))[0].id as string;
 await check(send('POST',base+'/warranty/claims/'+claim.id+'/status',owner,{
   status:'REJECTED',note:'Owner terminates the synthetic claim before refund and resale'
 },key()),200,'Terminal claim disposition before refund');
 await check(send('POST',base+'/bills/'+fridgeBill.id+'/refund',owner,{
   confirmed:true,reason:'Original fridge physically returned after inspection',
   method:'CASH',expectedAmountMinor:60000,
   receivedSerials:[{invoiceLineId:originalFridgeLine,
     serialNumbers:['FRIDGE-IMEI-0001'],inspected:true}]
 },key()),201,'Original fridge fully returned, claim evidence retained');
 const resold=(await check(send('POST',base+'/bills',owner,{
   customer:{name:'Second Fridge Buyer',phone:'01722223333'},
   lines:[{description:'No Legacy Policy Fridge',quantity:'1',unitPriceMinor:60000,
     productId:bareProduct,serialNumbers:['FRIDGE-IMEI-0001']}],
   payments:[{method:'CASH',amountMinor:60000}]
 },key()),201,'Returned exact unit resold with distinct original invoice')).json();
 assert.notEqual(resold.id,fridgeBill.id);
 const afterResale=(await check(send('GET',base+'/warranty/claims',owner),200,
   'Original claim history after physical unit resale')).json();
 const stable=afterResale.claims.find((c:{id:string})=>c.id===claim.id);
 assert.equal(stable.invoiceNumber,String(originalInvoiceNo).padStart(6,'0'),
   'Existing warranty claim must continue pointing to the ORIGINAL invoice');
 const originalLink=(await db(`SELECT serial_invoice_line_id FROM warranty_claims
   WHERE shop_id=$1 AND id=$2`,[owner.shopId,claim.id]))[0];
 assert.equal(originalLink.serial_invoice_line_id,originalFridgeLine,
   'Claim immutable original invoice line not current physical-unit holder');

 {
 // Snapshot-based Carton -> Box -> Piece serial custody (no alternate stock writer).
 const packProduct=randomUUID();
 await admin.query(`INSERT INTO catalog_products(id,shop_id,name,sku,unit_price_minor,
   active,track_stock,stock_on_hand,reserved_pieces,unit_code)
   VALUES($1,$2,'ELEC05 Unit Conversion TV','ELEC05-CONVERT-TV',50000,
   true,true,0,0,'PCS')`,[packProduct,owner.shopId]);
 await check(send('PUT',base+'/warranty/serial-profiles/'+packProduct,owner,{
   manufacturer:'ACME',brand:'ACME',model:'Unit TV',serialTrackingEnabled:true,
   brandWarrantyMonths:12,shopWarrantyMonths:6,
   brandTerms:'Original parts',shopTerms:'Per serial'
 }),200,'Enable original physical serial tracking');
 const unit=async(code:string,factor:number,price:number,parent:string|null,def=false)=>{
   const a=await db(`INSERT INTO product_selling_units
     (shop_id,product_id,code,label,base_units_per_unit,parent_unit_id,
      retail_price_minor,is_default,change_reason)
     VALUES($1,$2,$3,$3,$4,$5,$6,$7,'SERIAL_QA_PHYSICAL') RETURNING id`,
     [owner.shopId,packProduct,code,factor,parent,price,def]);
   return a[0].id as string;
 };
 const defaultPiece=await db(`SELECT id FROM product_selling_units
   WHERE shop_id=$1 AND product_id=$2 AND code='PCS' AND is_default=true`,
   [owner.shopId,packProduct]);
 assert.equal(defaultPiece.length,1,'Canonical catalog owns only one physical PCS default');
 const piece=defaultPiece[0].id as string;
 const box=await unit('BOX',2,100000,piece);
 const carton=await unit('CARTON',4,200000,box);
 const order=(await check(send('POST',base+'/purchases',owner,{
   supplierId:supplier,reference:'UNIT-CONVERSION-PO',note:null,
   lines:[{productId:packProduct,packageLabel:'Single device',
     packQuantity:'8',contentQuantity:'1',unitCostMinor:30000}]
 },key()),201,'Pack physical GRN purchase')).json();
 const poline=(await check(send('GET',base+'/purchases/'+order.orderId,owner),
   200,'Pack PO line')).json().order.lines[0].purchaseOrderLineId;
 await check(send('POST',base+'/purchases/'+order.orderId+'/confirm',owner,{}),
   200,'Confirm pack PO');
 const packSerials=Array.from({length:8},(_,i)=>'PACK-TV-00'+(i+1));
 await check(send('POST',base+'/purchases/'+order.orderId+'/receipts',owner,{
   reference:'UNIT-CONVERSION-GRN',
   lines:[{purchaseOrderLineId:poline,receivePacks:'8',serialNumbers:packSerials}]
 },key()),201,'Eight real serials admitted against source GRN');
 const boxOrder=(await check(send('POST',base+'/orders',owner,{
   customer:{name:'Box Buyer',phone:'01712345678'},
   lines:[{description:'ELEC05 Unit Conversion TV',quantity:'2',
     unitPriceMinor:100000,productId:packProduct,sellingUnitId:box,
     requiresDelivery:true,serialNumbers:packSerials.slice(0,4)}],
   handoverMethod:'PICKUP_LATER',expectedDeliveryOn:future,initialPayments:[]
 },key()),201,'2 BOX reserve 4 serials')).json();
 const boxInvoice=boxOrder.order.invoiceId;
 const boxLine=(await db(`SELECT id,quantity::text AS quantity,
   selling_factor::text AS factor,base_stock_units::text AS base
   FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2`,
   [owner.shopId,boxInvoice]))[0];
 assert.equal(boxLine.factor,'2');assert.equal(boxLine.base,'4');
 await check(send('POST',base+'/orders/'+boxInvoice+'/handovers',owner,{
   items:[{invoiceLineId:boxLine.id,quantity:'1',
     serialNumbers:packSerials.slice(0,2)}],handedOverOn:today,
   recipientName:'Box Buyer',recipientPhone:null,note:null
 },key()),200,'One BOX hands over two exact serials');
 const delivered=(await db(`SELECT count(*)::int AS n
   FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$2 AND state='DELIVERED'`,
   [owner.shopId,packProduct]))[0].n;
 const allocated=(await db(`SELECT count(*)::int AS n
   FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$2 AND state='ALLOCATED'`,
   [owner.shopId,packProduct]))[0].n;
 assert.equal(delivered,2);assert.equal(allocated,2);
 const partial={scope:'PARTIAL_ITEMS' as const,refundAmountMinor:0,items:[{
   invoiceLineId:boxLine.id,quantity:'2',receivedQuantity:'1',
   inspected:true,restockable:true,serialNumbers:packSerials.slice(0,2),
   releaseSerialNumbers:packSerials.slice(2,4)
 }]};
 const quote=(await check(send('POST',base+'/orders/'+boxInvoice+'/returns/preview',
   owner,partial),200,'Return preview from immutable BOX price')).json();
 assert.equal(quote.expectedCreditMinor,200000);
 await check(send('POST',base+'/orders/'+boxInvoice+'/returns',owner,{
   confirmed:true,scope:'PARTIAL_ITEMS',
   reason:'Physical box received and undelivered box cancelled',
   expectedCreditBeforeMinor:quote.expectedCreditBeforeMinor,
   expectedCreditMinor:quote.expectedCreditMinor,refundAmountMinor:0,
   items:partial.items
 },key()),201,'Exact partial returned and unhanded serial released');
 const cartonBody={customer:{name:'Carton Buyer',phone:'01712345678'},
   lines:[{description:'ELEC05 Unit Conversion TV',quantity:'1',
     unitPriceMinor:200000,productId:packProduct,sellingUnitId:carton,
     serialNumbers:packSerials.slice(4,8)}],
   payments:[{method:'CASH' as const,amountMinor:200000}]};
 const cartonBill=(await check(send('POST',base+'/bills',owner,cartonBody,key()),
   201,'One CARTON sells exactly four pieces')).json();
 const cartonLine=(await db(`SELECT id,quantity::text AS quantity,
   selling_factor::text AS factor,base_stock_units::text AS base
   FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2`,
   [owner.shopId,cartonBill.id]))[0];
 assert.equal(cartonLine.factor,'4');assert.equal(cartonLine.base,'4');
 const duplicate=await send('POST',base+'/bills',owner,cartonBody,key());
 assert.equal(duplicate.statusCode,409,'Duplicate carton serial sale must not commit');
 await check(send('POST',base+'/bills/'+cartonBill.id+'/refund',owner,{
   confirmed:true,reason:'All four carton physical devices inspected',
   method:'CASH',expectedAmountMinor:200000,
   receivedSerials:[{invoiceLineId:cartonLine.id,
     serialNumbers:packSerials.slice(4,8),inspected:true}]
 },key()),201,'CARTON refund restocks all original serials');
 const physical=(await db(`SELECT stock_on_hand::int AS physical,
   reserved_pieces::int AS reserved FROM catalog_products
   WHERE shop_id=$1 AND id=$2`,[owner.shopId,packProduct]))[0];
 const available=(await db(`SELECT count(*)::int AS n FROM electronics_serial_units
   WHERE shop_id=$1 AND product_id=$2 AND state='AVAILABLE'`,
   [owner.shopId,packProduct]))[0].n;
 assert.deepEqual([physical.physical,physical.reserved,available],[8,0,8]);
  const attribution=(await db(`SELECT i.status,i.total_minor::text AS total,
    i.paid_minor::text AS paid,
    (SELECT COALESCE(SUM(r.amount_minor),0)::text FROM refund_records r
     WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id) AS refunded,
    (SELECT COUNT(*)::int FROM stock_movements m
     WHERE m.shop_id=i.shop_id AND m.invoice_line_id=$3 AND m.kind='SALE') AS sales,
    (SELECT COUNT(*)::int FROM stock_movements m
     WHERE m.shop_id=i.shop_id AND m.invoice_line_id=$3 AND m.kind='REFUND') AS refunds
    FROM invoices i WHERE i.shop_id=$1 AND i.id=$2`,
    [owner.shopId,cartonBill.id,cartonLine.id]))[0];
  assert.deepEqual([attribution.status,attribution.total,attribution.paid,
    attribution.refunded,attribution.sales,attribution.refunds],
    ['REFUNDED','200000','200000','200000',1,1],
    'Original sale and one original refund remain immutable and balanced');
 console.log('ELEC05_MUS_CARTON_BOX_PIECE_SERIAL_PG18_PASS');
 }
 console.log('ELEC05_FULL_PG18_CANONICAL_GRN_SALES_HANDOVER_RETURN_RLS_PASS');
}finally{
 await app.close();await admin.end();await pool.end();
}
