/** Requires the preceding combined G16/serial candidates on a private PG18
 * g16qa DB, then the two Agent A sealed-sale overlays. Never production. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg,{type PoolClient} from 'pg';
if(process.env.NODE_ENV==='production'||process.env.DATABASE_URL||process.env.DATABASE_OWNER_URL||
   process.env.G16_DATABASE_URL||process.env.PGHOST||process.env.PGPORT||process.env.PGDATABASE||process.env.CI||process.env.CODESPACES||process.env.GITHUB_ACTIONS)
 throw Error('DISPOSABLE_ONLY');
if(process.env.A00_COMBINED_DISPOSABLE_QA!=='YES')throw Error('DISPOSABLE_ONLY');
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
const name='Agent C original packed refund cost QA';
const serials=Array.from({length:13},(_,i)=>'AGENT-A-PACK-'+i+'-'+randomUUID().toUpperCase());
const carton=randomUUID(),children=[randomUUID(),randomUUID()],boxes=Array.from({length:4},()=>randomUUID());
let passed=0;
const pass=async(label:string,fn:()=>Promise<void>)=>{await fn();console.log('AGENT_C_PACK_COST_PASS',++passed,label);};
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
 const invoiceLine=(ids:string[],unit:string)=>({description:name,quantity:String(ids.length),unitPriceMinor:unit===boxUnit?200:400,productId:product,sellingUnitId:unit,physicalPackIds:ids});
 const loose=(serial:string)=>({description:name,quantity:'1',unitPriceMinor:100,productId:product,serialNumbers:[serial]});
 const bill=(lines:object[],total:number)=>({sourceLocationId:location,customer:{name:'Seal QA',phone:'01712345678'},lines,payments:[{method:'MANUAL_BANK',amountMinor:total}]});
 const orderBody=(ids:string[])=>({sourceLocationId:location,customer:{name:'Seal QA',phone:'01712345678'},lines:[{...invoiceLine(ids,boxUnit),requiresDelivery:true}],handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-12-01',initialPayments:[]});
 await pass('authentic sealed carton, four boxes, and loose GRN',async()=>{
 const r=await post('/purchases/'+order+'/receipts',{destinationLocationId:location,reference:'Synthetic exact packs',lines:[{purchaseOrderLineId:poLine,receivePacks:'13',serialNumbers:serials,physicalPack:{
 locationId:location,cartons:[{id:carton,boxes:children.map((id,i)=>({id,serialNumbers:serials.slice(i*2,i*2+2)}))}],
 boxes:boxes.map((id,i)=>({id,serialNumbers:serials.slice(4+i*2,6+i*2)})),looseSerialNumbers:[serials[12]]}}]});assert.equal(r.statusCode,201,r.body);
 assert.equal((await facts()).physical,13);
 });
 const valuation=async()=>scope(admin,async tx=>(await tx.query("SELECT on_hand_base::text physical,known_asset_minor::text asset,unknown_base::text unknown FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2",[shop,product])).rows[0]);
 const day=new Date(Date.now()+21600000).toISOString().slice(0,10);
 const margin=async(id:string,netCost:string)=>{
   const r=await get('/reports/branch-margin?branchId='+branch+'&from='+day+'&to='+day+'&page=1&limit=25');
   assert.equal(r.statusCode,200,r.body);
   const v=r.json().invoices.find((x:any)=>x.invoiceId===id);
   assert.ok(v,r.body);
   assert.deepEqual([v.coverage,v.netRevenueMinor,v.netPhysicalCogsMinor,v.grossMarginMinor],['KNOWN','0',netCost,String(-BigInt(netCost))],JSON.stringify(v));
   const detail=await get('/retail/cogs/invoices/'+id);
   assert.equal(detail.statusCode,200,detail.body);
   assert.equal(detail.json().netPhysicalCogsMinor,netCost,detail.body);
 };
 await pass('known original Carton Box loose sale returns exact WAC without second cost writer',async()=>{
   assert.deepEqual(await valuation(),{physical:'13',asset:'1300',unknown:'0'});
   const sold=await post('/bills',bill([invoiceLine([carton],cartonUnit),invoiceLine([boxes[0]],boxUnit),loose(serials[12])],700));
   assert.equal(sold.statusCode,201,sold.body);
   assert.deepEqual(await valuation(),{physical:'6',asset:'600',unknown:'0'});
   const id=sold.json().id;
   if(process.env.AGENT_C_REFUND_MARGIN_QA==='YES'){
     const response=await get('/reports/branch-margin?branchId='+branch+'&from='+day+'&to='+day+'&page=1&limit=25');
     assert.equal(response.statusCode,200,response.body);
     const m=response.json().invoices.find((x:any)=>x.invoiceId===id);
     assert.deepEqual([m.coverage,m.netRevenueMinor,m.netPhysicalCogsMinor,m.grossMarginMinor],['KNOWN','700','700','0']);
   }
   const items=await scope(app,async tx=>(await tx.query("SELECT l.id,l.source_location_id,g.container_id FROM invoice_lines l LEFT JOIN electronics_serial_pack_invoice_groups g ON g.shop_id=l.shop_id AND g.invoice_line_id=l.id WHERE l.shop_id=$1 AND l.invoice_id=$2 ORDER BY l.line_no",[shop,id])).rows.map(l=>({invoiceLineId:l.id,returnLocationId:l.source_location_id,inspected:true,...(l.container_id?{physicalPackIds:[l.container_id],intactSealsInspected:true}:{serialNumbers:[serials[12]]})})));
   const path='/bills/'+id+'/refund',body={confirmed:true,reason:'Exact fully inspected original pack refund',method:'MANUAL_BANK',expectedAmountMinor:700,branchId:branch,receivedItems:items};
   const invalid=await post(path,{...body,receivedItems:items.slice(1)},randomUUID());assert.equal(invalid.statusCode,409,invalid.body);
   assert.deepEqual(await valuation(),{physical:'6',asset:'600',unknown:'0'});
   const idem=randomUUID(),pair=await Promise.all([post(path,body,idem),post(path,body,idem)]);
   assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join(';'));
   assert.deepEqual(await valuation(),{physical:'13',asset:'1300',unknown:'0'});
   const proof=await scope(admin,async tx=>(await tx.query("SELECT c.cost_minor::text cost,o.cost_minor::text original,c.source_evidence=o.source_evidence same FROM stock_movements r JOIN cogs_stock_events c ON c.shop_id=r.shop_id AND c.stock_movement_id=r.id JOIN cogs_stock_events o ON o.shop_id=r.shop_id AND o.stock_movement_id=r.reverses_id JOIN invoice_lines l ON l.shop_id=r.shop_id AND l.id=r.invoice_line_id WHERE r.shop_id=$1 AND l.invoice_id=$2 AND r.kind='REFUND' ORDER BY c.cost_minor",[shop,id])).rows);
   assert.deepEqual(proof,[{cost:'100',original:'100',same:true},{cost:'200',original:'200',same:true},{cost:'400',original:'400',same:true}]);
   if(process.env.AGENT_C_REFUND_MARGIN_QA==='YES')await margin(id,'0');
   assert.equal((await post(path,body,randomUUID())).statusCode,409);
 });
 await pass('fully damaged original pack does not restore physical assets or cost',async()=>{
   const sold=await post('/bills',bill([invoiceLine([boxes[1]],boxUnit)],200));assert.equal(sold.statusCode,201,sold.body);
   const id=sold.json().id,line=(await scope(app,tx=>tx.query("SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2",[shop,id]))).rows[0].id;
   const before=await valuation();assert.deepEqual(before,{physical:'11',asset:'1100',unknown:'0'});
   const res=await post('/bills/'+id+'/refund',{confirmed:true,reason:'Witnessed damaged original box not restockable',method:'MANUAL_BANK',expectedAmountMinor:200,branchId:branch,receivedItems:[{invoiceLineId:line,returnLocationId:location,inspected:true,physicalPackIds:[boxes[1]],damagedPackSerialNumbers:serials.slice(6,8).sort()}]},randomUUID());
   assert.equal(res.statusCode,201,res.body);assert.deepEqual(await valuation(),before);
   const receipts=await scope(admin,async tx=>(await tx.query("SELECT reversal_movement_id,cardinality(serial_unit_ids)::int n FROM g16_immediate_refund_lines WHERE shop_id=$1 AND invoice_line_id=$2",[shop,line])).rows);
   assert.deepEqual(receipts,[{reversal_movement_id:null,n:2}]);
   if(process.env.AGENT_C_REFUND_MARGIN_QA==='YES')await margin(id,'200');
 });
 await pass('mixed same line restores only original intact partition cost',async()=>{
   const before=await valuation();assert.deepEqual(before,{physical:'11',asset:'1100',unknown:'0'});
   const sold=await post('/bills',bill([invoiceLine([boxes[2],boxes[3]],boxUnit)],400));assert.equal(sold.statusCode,201,sold.body);
   const id=sold.json().id,line=(await scope(app,tx=>tx.query("SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2",[shop,id]))).rows[0].id;
   assert.deepEqual(await valuation(),{physical:'7',asset:'700',unknown:'0'});
   const body={confirmed:true,reason:'Exact mixed original intact and damaged box',method:'MANUAL_BANK',expectedAmountMinor:400,branchId:branch,receivedItems:[{invoiceLineId:line,returnLocationId:location,inspected:true,physicalPackIds:[boxes[2],boxes[3]],intactSealsInspected:true,damagedPackSerialNumbers:serials.slice(10,12).sort()}]};
   const path='/bills/'+id+'/refund',idem=randomUUID(),pair=await Promise.all([post(path,body,idem),post(path,body,idem)]);
   assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join(';'));
   assert.deepEqual(await valuation(),{physical:'9',asset:'900',unknown:'0'});
   const q=await scope(admin,async tx=>(await tx.query("SELECT c.cost_minor::text cost,o.cost_minor::text original,c.source_evidence=o.source_evidence same,cardinality(q.serial_unit_ids)::int restored,cardinality(q.damaged_unit_ids)::int damaged FROM g16_immediate_refund_lines q JOIN cogs_stock_events c ON c.shop_id=q.shop_id AND c.stock_movement_id=q.reversal_movement_id JOIN cogs_stock_events o ON o.shop_id=q.shop_id AND o.stock_movement_id=q.sale_movement_id WHERE q.shop_id=$1 AND q.invoice_line_id=$2",[shop,line])).rows);
   assert.deepEqual(q,[{cost:'200',original:'400',same:true,restored:2,damaged:2}]);
   const response=await get('/retail/cogs/physical-evidence?productId='+product+'&limit=30');assert.equal(response.statusCode,200,response.body);
   const proof=response.json().events.find((e:any)=>e.invoiceLineId===line&&e.movementKind==='REFUND');
   assert.equal(proof.status,'MIXED_REFUND_RESTORED_COST_VERIFIED');assert.equal(proof.verifiedPhysicalCostMinor,'200');assert.equal(proof.inventoryAssetDeltaVerified,true);
   if(process.env.AGENT_C_REFUND_MARGIN_QA==='YES'){
     await margin(id,'200');
     const r=await get('/reports/branch-margin-totals?branchId='+branch+'&from='+day+'&to='+day);
     assert.equal(r.statusCode,200,r.body);assert.equal(r.json().verifiedInvoices,3);
     assert.equal(r.json().unknownInvoices,0);assert.deepEqual(r.json().verifiedOnlyTotals,{netRevenueMinor:'0',netPhysicalCogsMinor:'400',grossMarginMinor:'-400'});
     assert.equal(r.json().fullPeriodGrossMarginMinor,'-400');
     console.log('PASS original full immediate refund margins including damaged and mixed losses, whole issue-date cohort -400 exact');
   }
 });
 if(process.env.AGENT1_TRACKED_MIXED_PACK_QA==='YES'){
 await pass('unpaid tracked BOX partial: one original handover restocks, other original pack releases, replay atomic',async()=>{
   const baseline=await valuation();
   const created=await post('/orders',orderBody([boxes[0],boxes[2]]));
   assert.equal(created.statusCode,201,created.body);
   const orderId=created.json().order.invoiceId;
   const lineId=created.json().order.lineItems[0].id;
   const before=await valuation();
   assert.deepEqual(before,baseline);
   const hand=await post('/orders/'+orderId+'/handovers',{
     items:[{invoiceLineId:lineId,quantity:'1',physicalPackIds:[boxes[0]]}],handedOverOn:day});
   assert.equal(hand.statusCode,200,hand.body);
   const afterHand=await valuation();
   assert.equal(BigInt(afterHand.physical),BigInt(baseline.physical)-2n);
   const body={scope:'PARTIAL_ITEMS',confirmed:true,reason:'Witnessed original BOX return and reserved BOX release',
     expectedCreditBeforeMinor:0,expectedCreditMinor:400,refundAmountMinor:0,
     returnLocationId:location,items:[{invoiceLineId:lineId,quantity:'2',receivedQuantity:'1',
       inspected:true,restockable:true,physicalPackIds:[boxes[0]],releasePhysicalPackIds:[boxes[2]],
       intactSealsInspected:true}]};
   const path='/orders/'+orderId+'/returns';
   const preview=await post(path+'/preview',{scope:'PARTIAL_ITEMS',refundAmountMinor:0,items:body.items});
   assert.equal(preview.statusCode,200,preview.body);
   assert.equal(preview.json().expectedCreditMinor,400);
   const malformed=await post(path,{...body,items:[{...body.items[0],releasePhysicalPackIds:[boxes[0]]}]});
   assert.equal(malformed.statusCode,409,malformed.body);
   assert.deepEqual(await valuation(),afterHand);
   const idem=key(),pair=await Promise.all([post(path,body,idem),post(path,body,idem)]);
   assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join(';'));
   assert.equal(pair[0].json().returnId,pair[1].json().returnId);
   assert.equal(pair[0].json().status,'REFUNDED');
   assert.deepEqual(await valuation(),baseline);
   const exact=await scope(admin,async tx=>(await tx.query(`SELECT r.restocked_pieces::int restocked,
     r.released_pieces::int released,(SELECT count(*)::int FROM electronics_serial_partial_return_units
     WHERE shop_id=$1 AND partial_return_id=r.partial_return_id AND invoice_line_id=$2 AND action='RECEIVED') received_units,
     (SELECT count(*)::int FROM electronics_serial_partial_return_units
     WHERE shop_id=$1 AND partial_return_id=r.partial_return_id AND invoice_line_id=$2 AND action='RELEASED') released_units
     FROM invoice_order_partial_return_lines r WHERE r.shop_id=$1 AND r.invoice_line_id=$2`,[shop,lineId])).rows);
   assert.deepEqual(exact,[{restocked:2,released:2,received_units:2,released_units:2}]);
   assert.equal((await post(path,body)).statusCode,409);
 });
 await pass('paid unhanded tracked BOX cancellation: release two original packs and refund only collected cashless amount',async()=>{
   const baseline=await valuation();
   const created=await post('/orders',{...orderBody([boxes[0],boxes[2]]),
     initialPayments:[{amountMinor:400,method:'MANUAL_BANK',receivedOn:day,branchId:branch}]});
   assert.equal(created.statusCode,201,created.body);
   const orderId=created.json().order.invoiceId;
   const lineId=created.json().order.lineItems[0].id;
   const body={scope:'PARTIAL_ITEMS',confirmed:true,
     reason:'Paid but not handed original sealed BOX cancellation',
     expectedCreditBeforeMinor:0,expectedCreditMinor:400,refundAmountMinor:400,
     method:'MANUAL_BANK',branchId:branch,returnLocationId:location,
     items:[{invoiceLineId:lineId,quantity:'2',receivedQuantity:'0',
       inspected:false,restockable:false,releasePhysicalPackIds:[boxes[0],boxes[2]]}]};
   const path='/orders/'+orderId+'/returns';
   const malformed=await post(path,{...body,items:[{...body.items[0],
     releasePhysicalPackIds:[boxes[0],boxes[0]]}]});
   assert.equal(malformed.statusCode,409,malformed.body);
   assert.deepEqual(await valuation(),baseline);
   const idem=key(),pair=await Promise.all([post(path,body,idem),post(path,body,idem)]);
   assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join(';'));
   assert.equal(pair[0].json().returnId,pair[1].json().returnId);
   assert.equal(pair[0].json().refundAmountMinor,400);
   assert.equal(pair[0].json().status,'REFUNDED');
   assert.deepEqual(await valuation(),baseline);
   const facts=await scope(admin,async tx=>(await tx.query(`SELECT
     (SELECT COALESCE(sum(released_pieces),0)::int FROM invoice_order_partial_return_lines
       WHERE shop_id=$1 AND invoice_line_id=$2) released,
     (SELECT COALESCE(sum(restocked_pieces),0)::int FROM invoice_order_partial_return_lines
       WHERE shop_id=$1 AND invoice_line_id=$2) restocked,
     (SELECT count(*)::int FROM electronics_serial_partial_return_units
       WHERE shop_id=$1 AND invoice_line_id=$2 AND action='RELEASED') serial_released,
     (SELECT count(*)::int FROM stock_movements
       WHERE shop_id=$1 AND invoice_line_id=$2 AND kind='RETURN') physical_returns,
     (SELECT COALESCE(sum(amount_minor),0)::int FROM refund_records
       WHERE shop_id=$1 AND invoice_id=$3) refund_minor`,[shop,lineId,orderId])).rows[0]);
   assert.deepEqual(facts,{released:4,restocked:0,serial_released:4,physical_returns:0,refund_minor:400});
   assert.equal((await post(path,body)).statusCode,409);
 });
 await pass('paid tracked mixed BOX receipt: intact original subgroup restocks, damaged subgroup remains nonstock',async()=>{
   const baseline=await valuation();
   const created=await post('/orders',{...orderBody([boxes[0],boxes[2]]),initialPayments:[{
     amountMinor:400,method:'MANUAL_BANK',receivedOn:day,branchId:branch}]});
   assert.equal(created.statusCode,201,created.body);
   const orderId=created.json().order.invoiceId;
   const lineId=created.json().order.lineItems[0].id;
   const hand=await post('/orders/'+orderId+'/handovers',{
     items:[{invoiceLineId:lineId,quantity:'2',physicalPackIds:[boxes[0],boxes[2]]}],handedOverOn:day});
   assert.equal(hand.statusCode,200,hand.body);
   const afterHand=await valuation();
   assert.equal(BigInt(afterHand.physical),BigInt(baseline.physical)-4n);
   const body={scope:'PARTIAL_ITEMS',confirmed:true,reason:'Inspected original paid intact plus damaged BOX group',
     expectedCreditBeforeMinor:0,expectedCreditMinor:400,refundAmountMinor:400,method:'MANUAL_BANK',
     branchId:branch,returnLocationId:location,
     items:[{invoiceLineId:lineId,quantity:'2',receivedQuantity:'2',inspected:true,restockable:true,
       physicalPackIds:[boxes[0],boxes[2]],intactSealsInspected:true,
       damagedPackSerialNumbers:serials.slice(8,10).sort()}]};
   const path='/orders/'+orderId+'/returns';
   const malformed=await post(path,{...body,items:[{...body.items[0],
     damagedPackSerialNumbers:serials.slice(6,8).sort()}]});
   assert.equal(malformed.statusCode,409,malformed.body);
   assert.deepEqual(await valuation(),afterHand);
   const idem=key(),pair=await Promise.all([post(path,body,idem),post(path,body,idem)]);
   assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join(';'));
   assert.equal(pair[0].json().returnId,pair[1].json().returnId);
   assert.deepEqual(pair[0].json().effects,[{invoiceLineId:lineId,
     releasedPieces:0,restockedPieces:2,returnedQuantity:'2',receivedQuantity:'2',creditMinor:'400'}]);
   const after=await valuation();
   assert.equal(BigInt(after.physical),BigInt(baseline.physical)-2n);
   assert.equal(BigInt(after.asset),BigInt(baseline.asset)-200n);
   const proof=await scope(admin,async tx=>(await tx.query(`SELECT t.restocked_pieces::int restocked,
     cardinality(t.damaged_unit_ids)::int damaged,
     (SELECT count(*)::int FROM electronics_serial_units u
      JOIN electronics_serial_partial_return_units e ON e.shop_id=u.shop_id AND e.unit_id=u.id
      WHERE e.shop_id=t.shop_id AND e.partial_return_id=t.partial_return_id
        AND e.invoice_line_id=t.invoice_line_id AND u.state='RETURN_NONSTOCK') nonstock
     FROM invoice_order_partial_return_lines t WHERE t.shop_id=$1 AND t.invoice_line_id=$2`,
     [shop,lineId])).rows);
   assert.deepEqual(proof,[{restocked:2,damaged:2,nonstock:2}]);
   assert.equal((await post(path,body)).statusCode,409);
 });
 await pass('one original tracked invoice returns sealed BOX plus loose serial and exact paid COGS',async()=>{
   const baseline=await valuation();
   const created=await post('/orders',{sourceLocationId:location,
     customer:{name:'Mixed physical source QA',phone:'01712345678'},
     lines:[{...invoiceLine([boxes[0]],boxUnit),requiresDelivery:true},
       {...loose(serials[12]),requiresDelivery:true}],
     handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-12-01',
     initialPayments:[{amountMinor:300,method:'MANUAL_BANK',receivedOn:day,branchId:branch}]});
   assert.equal(created.statusCode,201,created.body);
   const orderId=created.json().order.invoiceId;
   const chosen=created.json().order.lineItems;
   assert.equal(chosen.length,2);
   const sealed=chosen.find((x:any)=>x.sellingUnitId===boxUnit);
   const single=chosen.find((x:any)=>x.sellingUnitId==null);
   assert.ok(sealed&&single,created.body);
   const hand=await post('/orders/'+orderId+'/handovers',{handedOverOn:day,items:[
     {invoiceLineId:sealed.id,quantity:'1',physicalPackIds:[boxes[0]]},
     {invoiceLineId:single.id,quantity:'1',serialNumbers:[serials[12]]}]});
   assert.equal(hand.statusCode,200,hand.body);
   const received=await valuation();
   assert.equal(BigInt(received.physical),BigInt(baseline.physical)-3n);
   const body={scope:'PARTIAL_ITEMS',confirmed:true,
     reason:'One inspected original physical BOX plus loose serial in same invoice',
     expectedCreditBeforeMinor:0,expectedCreditMinor:300,refundAmountMinor:300,
     method:'MANUAL_BANK',branchId:branch,returnLocationId:location,
     items:[
       {invoiceLineId:sealed.id,quantity:'1',receivedQuantity:'1',inspected:true,
         restockable:true,physicalPackIds:[boxes[0]],intactSealsInspected:true},
       {invoiceLineId:single.id,quantity:'1',receivedQuantity:'1',inspected:true,
         restockable:true,serialNumbers:[serials[12]]}
     ]};
   const url='/orders/'+orderId+'/returns';
   const wrong=await post(url,{...body,items:[body.items[0],{
     ...body.items[1],serialNumbers:[serials[4]]}]});
   assert.equal(wrong.statusCode,409,wrong.body);
   assert.deepEqual(await valuation(),received);
   const idem=key(),pair=await Promise.all([post(url,body,idem),post(url,body,idem)]);
   assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join(';'));
   assert.equal(pair[0].json().returnId,pair[1].json().returnId);
   assert.equal(pair[0].json().status,'REFUNDED');
   assert.deepEqual(await valuation(),baseline);
   const evidence=await scope(admin,async tx=>(await tx.query(`SELECT l.invoice_line_id,
     l.restocked_pieces::int restored,l.released_pieces::int released,
     (SELECT count(*)::int FROM electronics_serial_partial_return_units x
      WHERE x.shop_id=l.shop_id AND x.invoice_line_id=l.invoice_line_id
       AND x.partial_return_id=l.partial_return_id AND x.action='RECEIVED') physical_units
     FROM invoice_order_partial_return_lines l WHERE l.shop_id=$1 AND l.invoice_id=$2
     ORDER BY l.restocked_pieces DESC`,[shop,orderId])).rows);
   assert.deepEqual(evidence.map((x:any)=>[x.restored,x.released,x.physical_units]),[[2,0,2],[1,0,1]]);
   assert.equal((await post(url,body)).statusCode,409);
 });
 }
 if(process.env.AGENT1_FULL_MIXED_PACK_QA==='YES'){
   const issue=async()=>{
     const order=await post('/orders',{sourceLocationId:location,
       customer:{name:'Full mixed original QA',phone:'01712345678'},
       lines:[{...invoiceLine([boxes[0]],boxUnit),requiresDelivery:true},
         {...loose(serials[12]),requiresDelivery:true}],
       handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-12-01',
       initialPayments:[{amountMinor:300,method:'MANUAL_BANK',receivedOn:day,branchId:branch}]});
     assert.equal(order.statusCode,201,order.body);
     const id=order.json().order.invoiceId, lines=order.json().order.lineItems;
     const pack=lines.find((l:any)=>l.sellingUnitId===boxUnit),single=lines.find((l:any)=>l.sellingUnitId==null);
     assert.ok(pack&&single,order.body);
     return {id,pack,single};
   };
   const fullBody=(id:string,receivedItems:object[])=>({
     scope:'FULL_RETURN',confirmed:true,reason:'Original inspected whole mixed physical return',
     expectedCreditMinor:300,refundAmountMinor:300,method:'MANUAL_BANK',
     branchId:branch,returnLocationId:location,receivedItems
   });
   const packReceipt=(id:string)=>({invoiceLineId:id,quantity:'1',inspected:true,
     physicalPackIds:[boxes[0]],intactSealsInspected:true});
   const looseReceipt=(id:string)=>({invoiceLineId:id,quantity:'1',inspected:true,
     serialNumbers:[serials[12]]});
   await pass('FULL_RETURN original sealed BOX plus loose serial, exact receiving and original cost',async()=>{
     const baseline=await valuation(),o=await issue();
     const hand=await post('/orders/'+o.id+'/handovers',{handedOverOn:day,items:[
       {invoiceLineId:o.pack.id,quantity:'1',physicalPackIds:[boxes[0]]},
       {invoiceLineId:o.single.id,quantity:'1',serialNumbers:[serials[12]]}]});
     assert.equal(hand.statusCode,200,hand.body);
     const afterHand=await valuation();
     assert.equal(BigInt(afterHand.physical),BigInt(baseline.physical)-3n);
     const path='/orders/'+o.id+'/returns',body=fullBody(o.id,[packReceipt(o.pack.id),looseReceipt(o.single.id)]);
     const wrong=await post(path,{...body,receivedItems:[
       packReceipt(o.pack.id),{...looseReceipt(o.single.id),serialNumbers:[serials[4]]}]});
     assert.equal(wrong.statusCode,409,wrong.body);
     assert.deepEqual(await valuation(),afterHand);
     const idem=key(),pair=await Promise.all([post(path,body,idem),post(path,body,idem)]);
     assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join(';'));
     assert.equal(pair[0].json().returnId,pair[1].json().returnId);
     assert.equal(pair[0].json().physicalRestockedPieces,3);
     assert.deepEqual(await valuation(),baseline);
     const proof=await scope(admin,async tx=>(await tx.query(`SELECT l.physical_restocked_pieces::int restored,
       l.released_pieces::int released FROM invoice_order_return_lines l
       WHERE l.shop_id=$1 AND l.invoice_id=$2 ORDER BY l.physical_restocked_pieces DESC`,
       [shop,o.id])).rows);
     assert.deepEqual(proof,[{restored:2,released:0},{restored:1,released:0}]);
     assert.equal((await post(path,body)).statusCode,409);
   });
   await pass('FULL_RETURN partially handed mixed order: exact BOX receipt, loose reservation release, no phantom physical stock',async()=>{
     const baseline=await valuation(),o=await issue();
     const hand=await post('/orders/'+o.id+'/handovers',{handedOverOn:day,items:[
       {invoiceLineId:o.pack.id,quantity:'1',physicalPackIds:[boxes[0]]}]});
     assert.equal(hand.statusCode,200,hand.body);
     const afterHand=await valuation();
     assert.equal(BigInt(afterHand.physical),BigInt(baseline.physical)-2n);
     const path='/orders/'+o.id+'/returns',body=fullBody(o.id,[packReceipt(o.pack.id)]);
     const wrong=await post(path,{...body,receivedItems:[
       packReceipt(o.pack.id),looseReceipt(o.single.id)]});
     assert.equal(wrong.statusCode,409,wrong.body);
     assert.deepEqual(await valuation(),afterHand);
     const idem=key(),pair=await Promise.all([post(path,body,idem),post(path,body,idem)]);
     assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join(';'));
     assert.equal(pair[0].json().returnId,pair[1].json().returnId);
     assert.equal(pair[0].json().physicalRestockedPieces,2);
     assert.deepEqual(await valuation(),baseline);
     const proof=await scope(admin,async tx=>(await tx.query(`SELECT l.physical_restocked_pieces::int restored,
       l.released_pieces::int released FROM invoice_order_return_lines l
       WHERE l.shop_id=$1 AND l.invoice_id=$2 ORDER BY l.physical_restocked_pieces DESC`,
       [shop,o.id])).rows);
     assert.deepEqual(proof,[{restored:2,released:0},{restored:0,released:1}]);
     assert.equal((await post(path,body)).statusCode,409);
   });
 }
 if(process.env.AGENT1_SEQUENTIAL_PACK_RETURN_QA==='YES'){
   // Independent original stock provenance: no scenario may reuse a prior
   // scenario's intentionally damaged or terminal physical pack.
   const [seqPo,seqLine]=[randomUUID(),randomUUID()];
   const seqBoxes=Array.from({length:4},()=>randomUUID());
   const seqSerials=Array.from({length:8},(_,i)=>'AGENT1-SEQUENTIAL-'+i+'-'+randomUUID().toUpperCase());
   await scope(admin,async tx=>{
     await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',800,$4,$4,now())",[shop,seqPo,supplier,owner]);
     await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,$5,'PCS','Piece',1,8,8,100,800)",[shop,seqLine,seqPo,product,name]);
   });
   const actualGrn=await post('/purchases/'+seqPo+'/receipts',{
     destinationLocationId:location,reference:'Agent1 independent sequential pack PG18 provenance',
     lines:[{purchaseOrderLineId:seqLine,receivePacks:'8',serialNumbers:seqSerials,
       physicalPack:{locationId:location,cartons:[],
         boxes:seqBoxes.map((id,i)=>({id,serialNumbers:seqSerials.slice(i*2,i*2+2)})),
         looseSerialNumbers:[]}}]});
   assert.equal(actualGrn.statusCode,201,actualGrn.body);
   const createAndDeliver=async(selectedBoxes:string[])=>{
     const baseline=await valuation();
     const created=await post('/orders',{...orderBody(selectedBoxes),
       initialPayments:[{amountMinor:400,method:'MANUAL_BANK',receivedOn:day,branchId:branch}]});
     assert.equal(created.statusCode,201,created.body);
     const id=created.json().order.invoiceId,lineId=created.json().order.lineItems[0].id;
     const hand=await post('/orders/'+id+'/handovers',{handedOverOn:day,items:[
       {invoiceLineId:lineId,quantity:'2',physicalPackIds:selectedBoxes}]});
     assert.equal(hand.statusCode,200,hand.body);
     const afterHand=await valuation();
     assert.equal(BigInt(afterHand.physical),BigInt(baseline.physical)-4n);
     return {baseline,id,lineId,afterHand};
   };
   const bodyFor=(o:{id:string;lineId:string},packId:string,creditBefore:number,damaged=false)=>({
     scope:'PARTIAL_ITEMS',confirmed:true,reason:damaged?
       'Inspected damaged original sealed subgroup':'Inspected successive original sealed subgroup',
     expectedCreditBeforeMinor:creditBefore,expectedCreditMinor:200,refundAmountMinor:200,
     method:'MANUAL_BANK',branchId:branch,returnLocationId:location,
     items:[{invoiceLineId:o.lineId,quantity:'1',receivedQuantity:'1',
       inspected:true,restockable:!damaged,physicalPackIds:[packId],
       ...(!damaged?{intactSealsInspected:true}:{damagedPackSerialNumbers:seqSerials.slice(6,8).sort()})}]
   });
   await pass('sequential original BOX returns: prior-credit fencing, same-key race, wrong old root, exact two-stage stock/COGS',async()=>{
     const o=await createAndDeliver(seqBoxes.slice(0,2));
     const path='/orders/'+o.id+'/returns';
     const first=bodyFor(o,seqBoxes[0],0);
     const key1=key(),pair=await Promise.all([post(path,first,key1),post(path,first,key1)]);
     assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join(';'));
     assert.equal(pair[0].json().returnId,pair[1].json().returnId);
     assert.equal(pair[0].json().allReturned,false);
     const afterFirst=await valuation();
     assert.equal(BigInt(afterFirst.physical),BigInt(o.baseline.physical)-2n);
     assert.equal(BigInt(afterFirst.asset),BigInt(o.baseline.asset)-200n);
     const stale=await post(path,bodyFor(o,seqBoxes[1],0));
     assert.equal(stale.statusCode,409,stale.body);
     const wrongAlreadyReturned=await post(path,bodyFor(o,seqBoxes[0],200));
     assert.equal(wrongAlreadyReturned.statusCode,409,wrongAlreadyReturned.body);
     assert.deepEqual(await valuation(),afterFirst);
     const second=bodyFor(o,seqBoxes[1],200);
     const key2=key(),last=await Promise.all([post(path,second,key2),post(path,second,key2)]);
     assert.deepEqual(last.map(x=>x.statusCode).sort(),[200,201],last.map(x=>x.body).join(';'));
     assert.equal(last[0].json().returnId,last[1].json().returnId);
     assert.equal(last[0].json().status,'REFUNDED');
     assert.deepEqual(await valuation(),o.baseline);
     const evidence=await scope(admin,async tx=>(await tx.query(`SELECT
       (SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2) events,
       (SELECT COALESCE(sum(credit_minor),0)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2) credit,
       (SELECT COALESCE(sum(amount_minor),0)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$2) refunded,
       (SELECT count(*)::int FROM electronics_serial_partial_return_units x JOIN invoice_order_partial_returns r
        ON r.shop_id=x.shop_id AND r.id=x.partial_return_id
        WHERE x.shop_id=$1 AND r.invoice_id=$2 AND x.action='RECEIVED') returned_serials,
       (SELECT COALESCE(sum(restocked_pieces),0)::int FROM invoice_order_partial_return_lines
        WHERE shop_id=$1 AND invoice_id=$2) restored`,[shop,o.id])).rows[0]);
     assert.deepEqual(evidence,{events:2,credit:400,refunded:400,returned_serials:4,restored:4});
     assert.equal((await post(path,second)).statusCode,409);
   });
   await pass('sequential original damaged BOX then intact BOX: terminal nonstock never resurfaces, refund exact once',async()=>{
     const o=await createAndDeliver(seqBoxes.slice(2,4));
     const path='/orders/'+o.id+'/returns';
     const damaged=bodyFor(o,seqBoxes[3],0,true);
     const first=await post(path,damaged);
     assert.equal(first.statusCode,201,first.body);
     assert.equal(first.json().allReturned,false);
     assert.deepEqual(await valuation(),o.afterHand);
     const reused=await post(path,bodyFor(o,seqBoxes[3],200));
     assert.equal(reused.statusCode,409,reused.body);
     const intact=bodyFor(o,seqBoxes[2],200);
     const k=key(),pair=await Promise.all([post(path,intact,k),post(path,intact,k)]);
     assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join(';'));
     assert.equal(pair[0].json().returnId,pair[1].json().returnId);
     assert.equal(pair[0].json().status,'REFUNDED');
     const final=await valuation();
     assert.equal(BigInt(final.physical),BigInt(o.baseline.physical)-2n);
     assert.equal(BigInt(final.asset),BigInt(o.baseline.asset)-200n);
     const proof=await scope(admin,async tx=>(await tx.query(`SELECT
       (SELECT COALESCE(sum(amount_minor),0)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$2) refund_minor,
       (SELECT COALESCE(sum(credit_minor),0)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2) credit_minor,
       (SELECT count(*)::int FROM electronics_serial_units u
        JOIN electronics_serial_partial_return_units x ON x.shop_id=u.shop_id AND x.unit_id=u.id
        JOIN invoice_order_partial_returns r ON r.shop_id=x.shop_id AND r.id=x.partial_return_id
        WHERE u.shop_id=$1 AND r.invoice_id=$2 AND u.state='RETURN_NONSTOCK') nonstock,
       (SELECT COALESCE(sum(restocked_pieces),0)::int FROM invoice_order_partial_return_lines WHERE shop_id=$1 AND invoice_id=$2) restored`,
       [shop,o.id])).rows[0]);
     assert.deepEqual(proof,{refund_minor:400,credit_minor:400,nonstock:2,restored:2});
     assert.equal((await post(path,intact)).statusCode,409);
   });
 }
 if(process.env.AGENT_C_SPECIAL_LOSS_WAC_QA==='YES'){
 await pass('exact serial and whole carton transit loss, inspected stocked serial disposal, original GRN return maintain shop WAC',async()=>{
   const [destination,otherBranch,qloc,cashier]=Array.from({length:4},()=>randomUUID()),cashierToken=randomUUID()+randomUUID();
   await scope(admin,async tx=>{
     await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Loss QA','synthetic',now())",[cashier,cashier+'@example.invalid']);
     await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shop,cashier]);
     await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(cashierToken).digest('hex'),cashier]);
     await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'DEST','Destination QA',$3)",[shop,otherBranch,owner]);
     await tx.query("INSERT INTO branch_memberships(shop_id,branch_id,user_id,granted_by) VALUES($1,$2,$4,$5),($1,$3,$4,$5)",[shop,branch,otherBranch,cashier,owner]);
     await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'DEST','Destination shelf','SALEABLE',$4),($1,$5,$3,'QLOC','QA quarantine','QUARANTINE',$4)",[shop,destination,otherBranch,owner,qloc]);
   });
   const exact=async(keys:string[])=>scope(admin,async tx=>(await tx.query("SELECT id,serial_number FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$2 AND serial_number=ANY($3::text[]) ORDER BY id",[shop,product,keys])).rows.map(x=>x.id));
   const oneSidedPack=process.env.AGENT1_PACK_ONE_SIDED_QA==='YES';
   const cashierPost=(url:string,payload:object,id=key())=>fastify!.inject({method:'POST',
     url:'/api/shops/'+shop+url,headers:{cookie:'ozzyl_session='+cashierToken,
       'x-ozzyl-client':'1','idempotency-key':id},payload});
   const setGrant=async(branchId:string,active:boolean)=>scope(admin,tx=>tx.query(
     "UPDATE branch_memberships SET active=$4 WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3",
     [shop,branchId,cashier,active]));
   const move=async(ids:string[],loss:boolean)=>{
     const request=await fastify!.inject({method:'POST',url:'/api/shops/'+shop+'/inventory-transfers',headers:{cookie:'ozzyl_session='+cashierToken,'x-ozzyl-client':'1','idempotency-key':key()},payload:{sourceLocationId:location,destinationLocationId:destination,reason:'Synthetic exact original transfer',lines:[{productId:product,requestedBase:ids.length}]}});
     assert.equal(request.statusCode,200,request.body);
     const path='/inventory-transfers/'+request.json().transferId,line=(await get(path)).json().lines[0].id;
     const approve=await post(path+'/approve',{expectedRevision:1,lines:[{lineId:line,approvedBase:ids.length}]});assert.equal(approve.statusCode,200,approve.body);
     const before=await valuation();
     if(oneSidedPack)await setGrant(otherBranch,false);
      const dispatchBody={expectedRevision:2,lines:[{lineId:line,dispatchBase:ids.length,dispatchSerialIds:ids}]};
      const dispatchKey=key();
      const dispatch=oneSidedPack?await cashierPost(path+'/dispatch',dispatchBody,dispatchKey):await post(path+'/dispatch',dispatchBody,dispatchKey);
      assert.equal(dispatch.statusCode,200,dispatch.body);
      if(oneSidedPack){
        const replay=await cashierPost(path+'/dispatch',dispatchBody,dispatchKey);
        assert.equal(replay.statusCode,200,replay.body);
        assert.equal(replay.json().replayed,true);
        await setGrant(otherBranch,true);await setGrant(branch,false);
      }
     assert.deepEqual(await valuation(),before);
     const receiptBody={expectedRevision:3,inspectionEvidence:'Exact witnessed original physical serial custody',...(loss?{}:{quarantineLocationId:qloc}),lines:[{lineId:line,acceptedBase:0,quarantinedBase:loss?0:ids.length,...(loss?{}:{quarantinedSerialIds:ids}),lostBase:loss?ids.length:0,...(loss?{lostSerialIds:ids}:{}),returnedBase:0}]};
      const receiptKey=key();
      const result=oneSidedPack&&!loss?await cashierPost(path+'/receipts',receiptBody,receiptKey):await post(path+'/receipts',receiptBody,receiptKey);
      assert.equal(result.statusCode,200,result.body);
      if(oneSidedPack){
        const replay=oneSidedPack&&!loss?await cashierPost(path+'/receipts',receiptBody,receiptKey):await post(path+'/receipts',receiptBody,receiptKey);
        assert.equal(replay.statusCode,200,replay.body);
        assert.equal(replay.json().replayed,true);
        await setGrant(branch,true);
      }
   };
   assert.deepEqual(await valuation(),{physical:'9',asset:'900',unknown:'0'});
   if(oneSidedPack){
      // The same real source transaction must reject partial sealed-root custody
      // without creating a stock event, original invoice or COGS sidecar.
      const splitIds=await exact(serials.slice(0,2));
      const req=await cashierPost('/inventory-transfers',{sourceLocationId:location,
        destinationLocationId:destination,reason:'Reject split original carton',
        lines:[{productId:product,requestedBase:2}]});
      assert.equal(req.statusCode,200,req.body);
      const splitPath='/inventory-transfers/'+req.json().transferId;
      const detail=await get(splitPath);assert.equal(detail.statusCode,200,detail.body);
      const line=detail.json().lines[0].id;
      const approved=await post(splitPath+'/approve',{expectedRevision:1,lines:[{lineId:line,approvedBase:2}]});
      assert.equal(approved.statusCode,200,approved.body);
      const before=await valuation();
      const split=await cashierPost(splitPath+'/dispatch',{expectedRevision:2,
        lines:[{lineId:line,dispatchBase:2,dispatchSerialIds:splitIds}]});
      assert.equal(split.statusCode,409,split.body);
      assert.deepEqual(await valuation(),before);
    }
    await move(await exact(serials.slice(0,4)),true);
   assert.deepEqual(await valuation(),{physical:'5',asset:'500',unknown:'0'});
   const originalLoss=await scope(admin,async tx=>(await tx.query("SELECT c.cost_minor::text cost,c.unknown_reason FROM cogs_stock_events c JOIN stock_movements m ON m.shop_id=c.shop_id AND m.id=c.stock_movement_id WHERE c.shop_id=$1 AND c.product_id=$2 AND m.kind='OUT'",[shop,product])).rows);
   assert.deepEqual(originalLoss,[{cost:'400',unknown_reason:null}]);
   const [looseId]=await exact([serials[12]]);
   await move([looseId],false);
   assert.deepEqual(await valuation(),{physical:'5',asset:'500',unknown:'0'});
   const options=(await get('/inventory-locations/'+qloc+'/quarantined-serials')).json().units;
   const held=options.find((u:any)=>u.id===looseId);assert.ok(held);
   const disposal=await post('/inventory-locations/'+qloc+'/dispose-serial',{unitId:looseId,productId:product,expectedTransferId:held.expectedTransferId,stockRevision:Number(held.stockRevision),inspectionEvidence:'Owner witnessed irreversible exact serial disposal',confirmed:true});assert.equal(disposal.statusCode,200,disposal.body);
   assert.deepEqual(await valuation(),{physical:'4',asset:'400',unknown:'0'});
   const proof=await scope(admin,async tx=>(await tx.query("SELECT cost_minor::text cost,unknown_reason FROM cogs_stock_events WHERE shop_id=$1 AND stock_movement_id=$2",[shop,disposal.json().stockMovementId])).rows);
   assert.deepEqual(proof,[{cost:'100',unknown_reason:null}]);
   const source=await scope(admin,async tx=>(await tx.query("SELECT p.id payable,l.id line FROM purchase_receipt_lines l JOIN purchase_payables p ON p.shop_id=l.shop_id AND p.receipt_id=l.receipt_id WHERE l.shop_id=$1 AND l.product_id=$2",[shop,product])).rows[0]);
   const ret=await post('/purchase-payables/'+source.payable+'/returns',{purchaseReceiptLineId:source.line,returnBaseUnits:'2',reason:'Exact inspected original sealed supplier return',physicalPackIds:[boxes[0]]},randomUUID());assert.equal(ret.statusCode,201,ret.body);
   assert.deepEqual(await valuation(),{physical:'2',asset:'200',unknown:'0'});
   const supplier=await scope(admin,async tx=>(await tx.query("SELECT c.cost_minor::text cost,c.unknown_reason FROM cogs_stock_events c JOIN stock_movements m ON m.shop_id=c.shop_id AND m.id=c.stock_movement_id WHERE c.shop_id=$1 AND m.purchase_supplier_return_id=$2",[shop,ret.json().returnId])).rows);
   assert.deepEqual(supplier,[{cost:'200',unknown_reason:null}]);
   await move(await exact(serials.slice(8,10)),false);
   assert.deepEqual(await valuation(),{physical:'2',asset:'200',unknown:'0'});
   const damagedBody={purchaseReceiptLineId:source.line,returnBaseUnits:'2',reason:'Witnessed damaged sealed supplier return',physicalPackIds:[boxes[2]],damagedQuarantineLocationId:qloc,damageInspectionEvidence:'Exact inspected original supplier box physically returned'};
   const damaged=await post('/purchase-payables/'+source.payable+'/returns',damagedBody,randomUUID());assert.equal(damaged.statusCode,201,damaged.body);
   assert.equal(damaged.json().receivedMoney,false);assert.equal(damaged.json().creditMinor,'200');
   assert.deepEqual(await valuation(),{physical:'0',asset:'0',unknown:'0'});
   const damagedProof=await scope(admin,async tx=>(await tx.query("SELECT c.cost_minor::text cost,c.unknown_reason FROM cogs_stock_events c JOIN stock_movements m ON m.shop_id=c.shop_id AND m.id=c.stock_movement_id WHERE c.shop_id=$1 AND m.purchase_supplier_return_id=$2",[shop,damaged.json().returnId])).rows);
   assert.deepEqual(damagedProof,[{cost:'200',unknown_reason:null}]);
   if(process.env.AGENT_C_OPERATING_RESULT_QA==='YES'){
     const cat=await post('/expense-categories',{name:'Synthetic Operating Expenses'});assert.equal(cat.statusCode,201,cat.body);
     const expense=await post('/expenses',{categoryId:cat.json().category.id,title:'Synthetic rent',amountMinor:150,spentOn:day,initialPayment:{amountMinor:50,method:'MANUAL_BANK',paidOn:day}});
     assert.equal(expense.statusCode,201,expense.body);
     const report=async(branchId:string)=>{
       const r=await get('/reports/branch-summary?branchId='+branchId+'&from='+day+'&to='+day);
       assert.equal(r.statusCode,200,r.body);return r.json().financePeriod.shopOperatingResult;
     };
     const result=await report(branch);
     assert.deepEqual(result.blockers,[],JSON.stringify(result));assert.equal(result.coverage,'COMPLETE_RECORDED_SOURCES');
     const totals={revenue:result.netRevenueMinor,cogs:result.physicalCogsMinor,gross:result.grossMarginMinor,
       expense:result.expenseIncurredMinor,paid:result.expensePaidMinor,disposal:result.disposalWriteOffMinor,
       transit:result.transitWriteOffMinor,variance:result.supplierReturnVarianceMinor,operating:result.recordedOperatingResultMinor};
     assert.deepEqual(totals,{revenue:'0',cogs:'400',gross:'-400',expense:'150',paid:'50',disposal:'100',transit:'400',variance:'0',operating:'-1050'});
     assert.equal((await report(otherBranch)).recordedOperatingResultMinor,'-1050');
     const pay=await post('/expenses/'+expense.json().expense.id+'/payments',{amountMinor:100,method:'MANUAL_BANK',paidOn:day});assert.equal(pay.statusCode,200,pay.body);
     const after=await report(branch);assert.equal(after.expensePaidMinor,'150');assert.equal(after.recordedOperatingResultMinor,'-1050');
     console.log('PASS integrated original recorded operating result -1050, accrued expense 150 once, loss/return costs, shop parity, payment not double deducted');
   }
 });
 }
 console.log('AGENT_C_PACK_COST_SUMMARY '+passed+'/'+passed+' PASS');
}finally{if(fastify)await fastify.close();await admin.end();await app.end();const {endG16Pool}=await import('../src/branch/g16-db.js');await endG16Pool();}
