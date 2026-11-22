// Disposable PG18 only, canonical G16 GRN and immediate-sale definer acceptance.
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.OZZYL_PHARMACY_POST094_DISPOSABLE_QA!=='1'||
 process.env.DATABASE_OWNER_URL!=='postgres://ozzyl_owner@127.0.0.1:55559/pharmacy_post094_qa'||
 process.env.DATABASE_URL!=='postgres://ozzyl_app@127.0.0.1:55559/pharmacy_post094_qa')
 throw Error('PHARMACY_G16_DISPOSABLE_ONLY');
const owner=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL});
const app=new pg.Pool({connectionString:process.env.DATABASE_URL});
const shop=randomUUID(),actor=randomUUID(),reviewer=randomUUID(),product=randomUUID();
const branchA=randomUUID(),branchB=randomUUID(),locA=randomUUID(),locB=randomUUID();
const supplier=randomUUID(),order=randomUUID(),purchaseLine=randomUUID();
const token=randomBytes(32).toString('base64url');
const session=createHash('sha256').update(token).digest('hex'),name='Synthetic G16 pharmacy';
let httpApp;
let number=1000,groups=0;
const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const pass=s=>console.log('PASS',++groups,s);
async function scoped(pool,fn,scope=shop){
 const tx=await pool.connect();try{
  await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[scope]);
  const v=await fn(tx);await tx.query('COMMIT');return v;
 }catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}
}
async function grn(location,qty,expiry,label,manufacturer='Synthetic Manufacturer QA'){
 return scoped(app,async tx=>{
  // Take original product lock before calculating receipt before/after.
  const before=Number((await tx.query('SELECT stock_on_hand FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shop,product])).rows[0].stock_on_hand);
  const receipt=(await tx.query("INSERT INTO purchase_receipts(shop_id,order_id,received_by,reference,total_minor) VALUES($1,$2,$3,$4,$5) RETURNING id",[shop,order,actor,label,qty*100])).rows[0].id;
  await tx.query("INSERT INTO purchase_payables(shop_id,receipt_id,order_id,supplier_id,original_amount_minor) VALUES($1,$2,$3,$4,$5)",[shop,receipt,order,supplier,qty*100]);
  const line=(await tx.query("INSERT INTO purchase_receipt_lines(shop_id,receipt_id,order_id,purchase_order_line_id,product_id,received_pack_quantity,received_base_units,received_cost_minor,stock_before,stock_after) VALUES($1,$2,$3,$4,$5,$6::bigint::numeric,$6::bigint,$7,$8,$9) RETURNING id",[shop,receipt,order,purchaseLine,product,String(qty),qty*100,before,before+qty])).rows[0].id;
   const ready=(await tx.query("SELECT to_regclass('public.pharmacy_original_grn_cost_evidence') IS NOT NULL AS ready")).rows[0].ready;
   const batch=(await tx.query("INSERT INTO pharmacy_batches(shop_id,product_id,batch_number,expires_on,evidence_reference,created_by,purchase_receipt_line_id"+(ready?",manufacturer_snapshot":"")+") VALUES($1,$2,$3,$4,$5,$6,$7"+(ready?",$8":"")+") RETURNING id",[shop,product,label,expiry,'GRN-'+randomUUID(),actor,line,...(ready?[manufacturer]:[])])).rows[0].id;
  await tx.query("SELECT g16_post_canonical_grn($1,$2,$3,$4,$5,'OWNER',1)",[shop,line,location,actor,session]);
  return batch;
 });
}
async function sale(location,branch,qty){
 const n=++number;
 return scoped(app,async tx=>{
  const invoice=(await tx.query("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor,issue_branch_id) VALUES($1,$2,$3,'POSTED',$4,0,$5) RETURNING id",[shop,n,actor,qty*100,branch])).rows[0].id;
  const line=(await tx.query("INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id,unit_code) VALUES($1,$2,1,$3,$4,100,$5,$6,'PCS') RETURNING id",[shop,invoice,name,qty,qty*100,product])).rows[0].id;
  await tx.query("SELECT g16_post_canonical_immediate_sale($1,$2,$3,$4,$5,'OWNER',1)",[shop,line,location,actor,session]);
  return line;
 });
}
const read=fn=>scoped(owner,fn);
try{
 const db=await owner.query("SELECT current_database() AS db,current_setting('server_version_num')::int AS version");
 assert.equal(db.rows[0].db,'pharmacy_post094_qa');assert.equal(Math.floor(db.rows[0].version/10000),18);
 await read(async tx=>{
  for(const u of [actor,reviewer])await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Synthetic QA','!QA!',now())",[u,u+'@example.invalid']);
  await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until,walk_in_full_paid_enabled) VALUES($1,$2,'G16 pharmacy QA',$3,now()+interval '30 days',true)",[shop,'qa-'+shop,actor]);
  await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,actor]);
  await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '40 minutes')",[session,actor]);
  await tx.query("INSERT INTO catalog_products(shop_id,id,name,sku,unit_price_minor,unit_code,track_stock,stock_on_hand) VALUES($1,$2,$3,$4,100,'PCS',true,0)",[shop,product,name,'QA-'+product]);
  await tx.query("UPDATE pharmacy_global_authority SET approved=true,approved_by=$1,approved_at=now() WHERE singleton_id=1",[reviewer]);
  await tx.query("INSERT INTO pharmacy_product_controls(shop_id,product_id,legal_class,regulatory_reference,regulatory_verified_by,regulatory_verified_at,enabled,approved_by,approved_at) VALUES($1,$2,'OTC','SYNTHETIC-NOT-DGDA',$3,now(),true,$3,now())",[shop,product,reviewer]);
  await tx.query("INSERT INTO pharmacy_operator_verification_requests(shop_id,operator_user_id,requested_by,credential_reference) VALUES($1,$2,$2,'SYNTHETIC-QA')",[shop,actor]);
  await tx.query("UPDATE pharmacy_operator_verification_requests SET status='VERIFIED',verified_by=$3,verified_at=now(),authority_reference='SYNTHETIC-QA' WHERE shop_id=$1 AND operator_user_id=$2",[shop,actor,reviewer]);
  await tx.query("INSERT INTO pharmacy_operator_approvals(shop_id,user_id,verified_by,active) VALUES($1,$2,$3,true)",[shop,actor,reviewer]);
  for(const [b,l,c] of [[branchA,locA,'A'],[branchB,locB,'B']]){
   await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,$3,$3,$4)",[shop,b,'BR-'+c,actor]);
   await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,$4,$4,'SALEABLE',$5)",[shop,l,b,'LOC-'+c,actor]);
   await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id) VALUES($1,$2,$3)",[shop,l,product]);
  }
  // Synthetic activation only; production opening gate is unchanged.
  await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest,approved_by,approved_at) VALUES($1,'ACTIVE',1,'SYNTHETIC-QA','SYNTHETIC-QA',$2,now())",[shop,actor]);
  await tx.query("INSERT INTO retail_suppliers(shop_id,id,name,created_by) VALUES($1,$2,'QA supplier',$3)",[shop,supplier,actor]);
  await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',10000,$4,$4,now())",[shop,order,supplier,actor]);
  await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,$5,'PCS','Piece',1,100,100,100,10000)",[shop,purchaseLine,order,product,name]);
 });
 const bOld=await grn(locB,8,day(20),'SAME-PRINTED-LOT');
 const aOld=await grn(locA,5,day(30),'SAME-PRINTED-LOT');
 const aNew=await grn(locA,10,day(60),'A-NEW');
 let rows=await read(tx=>tx.query("SELECT batch_id,location_id FROM pharmacy_original_grn_locations WHERE shop_id=$1 ORDER BY batch_id",[shop]));
 assert.equal(rows.rowCount,3);assert.equal(rows.rows.find(x=>x.batch_id===bOld).location_id,locB);
 assert.notEqual(bOld,aOld);assert.equal(rows.rows.find(x=>x.batch_id===aOld).location_id,locA);
 pass('three original GRNs, exact location provenance, one canonical stock writer');
 await assert.rejects(grn(locA,2,day(-1),'EXPIRED-LOT'),/PHARMACY_GRN_ORIGINAL_LOT_REQUIRED/);
 const rejected=await read(tx=>tx.query("SELECT (SELECT count(*) FROM pharmacy_batches WHERE shop_id=$1) AS batches,(SELECT stock_on_hand FROM catalog_products WHERE shop_id=$1 AND id=$2) AS qty",[shop,product]));
 assert.equal(rejected.rows[0].batches,'3');assert.equal(String(rejected.rows[0].qty),'23');
 pass('expired original GRN rolls back receipt, lot and stock');
 const line=await sale(locA,branchA,7);
 rows=await read(tx=>tx.query("SELECT e.batch_id,e.pieces::int FROM pharmacy_batch_events e JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id WHERE e.shop_id=$1 AND m.invoice_line_id=$2 AND e.kind='SALE'",[shop,line]));
 assert.deepEqual(new Map(rows.rows.map(x=>[x.batch_id,x.pieces])),new Map([[aOld,5],[aNew,2]]));
 pass('location FEFO skips older lot at another branch');
 const totals=async()=>read(tx=>tx.query("SELECT location_id,physical_base::int AS qty FROM location_stock WHERE shop_id=$1 AND product_id=$2 ORDER BY location_id",[shop,product])).then(r=>Object.fromEntries(r.rows.map(x=>[x.location_id,x.qty])));
 assert.deepEqual(await totals(),{[locA]:8,[locB]:8});
 const race=await Promise.allSettled([sale(locA,branchA,5),sale(locA,branchA,5)]);
 assert.equal(race.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(race.filter(x=>x.status==='rejected').length,1);
 assert.deepEqual(await totals(),{[locA]:3,[locB]:8});
 pass('concurrent local allocation: one winner, no oversell');
 await assert.rejects(sale(locA,branchA,4),/G16_BILL_LOCATION_INSUFFICIENT/);
 assert.deepEqual(await totals(),{[locA]:3,[locB]:8});
 pass('local stock shortfall cannot consume remote lot');
 await read(tx=>tx.query("SELECT pharmacy_post094_hold_lot($1,$2,'RECALL','QA recall evidence','QA-RECALL-EVIDENCE',$3)",[shop,aNew,actor]));
 await assert.rejects(sale(locA,branchA,1),/PHARMACY_FEFO_BATCH_SHORTFALL/);
 await sale(locB,branchB,1);
 assert.deepEqual(await totals(),{[locA]:3,[locB]:7});
 pass('recalled local lot blocks dispensing but other branch sale works');
 await assert.rejects(read(tx=>tx.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'RESERVE',$4,7,0,7,0,1,1,$5)",[shop,locB,product,randomUUID(),actor])),/PHARMACY_G16_EXACT_CUSTODY_REQUIRED/);
 await assert.rejects(read(tx=>tx.query("UPDATE location_stock SET physical_base=physical_base+1 WHERE shop_id=$1 AND product_id=$2 AND location_id=$3",[shop,product,locB])),/PHARMACY_G16_BATCH_LOCATION_DRIFT/);
 pass('unsupported reservation and bare location mutation fail closed');
 await assert.rejects(read(tx=>tx.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'GRN',$4,7,1,8,0,0,0,$5)",[shop,locB,product,randomUUID(),actor])),/PHARMACY_G16_ORIGINAL_MOVEMENT_MISSING/);
 assert.deepEqual(await totals(),{[locA]:3,[locB]:7});
 pass('location event without canonical movement fails at commit');
 const foreign=await scoped(app,tx=>tx.query("SELECT * FROM pharmacy_original_grn_locations WHERE shop_id=$1",[shop]),randomUUID());
 assert.equal(foreign.rowCount,0);
 pass('tenant isolation on derived location evidence');
 const transferQa=process.env.OZZYL_PHARMACY_G16_TRANSFER_QA==='1';
 if(transferQa){
  assert.equal(process.env.G16_DATABASE_URL,'postgres://g16_writer@127.0.0.1:55559/pharmacy_post094_qa');
  process.env.OZZYL_G16_RUNTIME_ENABLED='true';
 }
 const {buildApp}=await import('../src/app.js');httpApp=await buildApp();await httpApp.ready();
 const report=await httpApp.inject({method:'GET',url:'/api/shops/'+shop+'/pharmacy/batches?productId='+product,headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
 assert.equal(report.statusCode,200,report.body);
 assert.equal(report.json().batches.find(x=>x.id===bOld).original_grn_location.locationId,locB);
 assert.equal(report.json().batches.find(x=>x.id===aNew).original_grn_location.locationId,locA);
 pass('authenticated pharmacy report displays original location without inventing current custody');
 const costReady=(await owner.query("SELECT to_regclass('public.pharmacy_original_grn_cost_evidence') IS NOT NULL AS ready")).rows[0].ready;
 if(costReady){
   await assert.rejects(grn(locA,1,day(100),'NO-MANUFACTURER',null),/PHARMACY_GRN_MANUFACTURER_REQUIRED/);
   await assert.rejects(read(tx=>tx.query("UPDATE pharmacy_batches SET manufacturer_snapshot='Changed' WHERE shop_id=$1 AND id=$2",[shop,aOld])),/PHARMACY_GRN_MANUFACTURER_IMMUTABLE/);
   await assert.rejects(read(tx=>tx.query("UPDATE purchase_receipt_lines SET received_cost_minor=received_cost_minor+1 WHERE shop_id=$1 AND id=(SELECT purchase_receipt_line_id FROM pharmacy_batches WHERE shop_id=$1 AND id=$2)",[shop,aOld])),/PHARMACY_GRN_COST_SOURCE_IMMUTABLE/);
   const evidence=report.json().batches.find(x=>x.id===aOld).original_grn_cost;
   assert.equal(evidence.originalBase,'5');assert.equal(evidence.originalCostMinor,'500');assert.equal(evidence.manufacturer,'Synthetic Manufacturer QA');
   pass('immutable manufacturer, exact original GRN cost, missing manufacturer rollback');
   const invoiceId=(await read(tx=>tx.query("SELECT invoice_id FROM invoice_lines WHERE shop_id=$1 AND id=$2",[shop,line]))).rows[0].invoice_id;
   const alloc=await httpApp.inject({method:'GET',url:'/api/shops/'+shop+'/pharmacy/invoices/'+invoiceId+'/batch-allocations',headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
   assert.equal(alloc.statusCode,200,alloc.body);
   assert.equal(alloc.json().costBasis,'ORIGINAL_GRN_NOT_POSTED_COGS');
   assert.ok(alloc.json().allocations.every(a=>a.description===name&&a.lineNo===1&&a.invoiceLineId===line&&a.manufacturer==='Synthetic Manufacturer QA'));
   const first=await httpApp.inject({method:'GET',url:'/api/shops/'+shop+'/pharmacy/invoices/'+invoiceId+'/batch-allocations?limit=1',headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
   assert.equal(first.statusCode,200,first.body);assert.equal(first.json().nextOffset,1);
   const second=await httpApp.inject({method:'GET',url:'/api/shops/'+shop+'/pharmacy/invoices/'+invoiceId+'/batch-allocations?limit=1&offset=1',headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
   assert.equal(second.statusCode,200,second.body);assert.equal(second.json().nextOffset,null);
   assert.notEqual(first.json().allocations[0].batchSaleEventId,second.json().allocations[0].batchSaleEventId);
   assert.deepEqual(new Map(alloc.json().allocations.map(x=>[x.batchId,[x.soldBase,x.originalBase,x.originalCostMinor,x.locationId]])),new Map([[aOld,['5','5','500',locA]],[aNew,['2','10','1000',locA]]]));
   const foreign=await httpApp.inject({method:'GET',url:'/api/shops/'+shop+'/pharmacy/invoices/'+randomUUID()+'/batch-allocations',headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
   assert.equal(foreign.statusCode,404,foreign.body);
   pass('authenticated historical invoice exact allocation and original receipt cost; unknown invoice denied');
   const receipt=await httpApp.inject({method:'GET',url:'/api/shops/'+shop+'/bills/'+invoiceId+'/receipt',headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
   assert.equal(receipt.statusCode,200,receipt.body);
   const batches=receipt.json().lines[0].originalBatches;
   assert.equal(batches.length,2);
   assert.deepEqual(batches.map(b=>b.soldBase).sort(),['2','5']);
   assert.ok(batches.every(b=>b.manufacturer==='Synthetic Manufacturer QA'&&b.handoverId===null&&Object.keys(b).sort().join(',')==='batchNumber,expiresOn,handoverId,manufacturer,soldBase'));
   pass('authenticated receipt carries original medicine batch print facts without acquisition cost or internal location');
 }
 if(transferQa){
  const transferBatch=await grn(locA,12,day(90),'TRANSFER-LOT');
  const requestToken=randomBytes(32).toString('base64url');
  await read(async tx=>{
   await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shop,reviewer]);
   await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '40 minutes')",[createHash('sha256').update(requestToken).digest('hex'),reviewer]);
   for(const b of [branchA,branchB])await tx.query("INSERT INTO branch_memberships(shop_id,branch_id,user_id,granted_by) VALUES($1,$2,$3,$4)",[shop,b,reviewer,actor]);
  });
  const base='/api/shops/'+shop+'/inventory-transfers';
  const post=(suffix,payload,who=token,key=randomUUID())=>httpApp.inject({method:'POST',url:base+suffix,headers:{cookie:'ozzyl_session='+who,'x-ozzyl-client':'1','idempotency-key':key},payload});
  const ok=r=>{assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);return r.json();};
  const req=ok(await post('',{sourceLocationId:locA,destinationLocationId:locB,reason:'Move exact medicine lot',lines:[{productId:product,requestedBase:10}]},requestToken));
  const tr='/'+req.transferId;
  const lineId=(await read(tx=>tx.query("SELECT id FROM branch_transfer_lines WHERE shop_id=$1 AND transfer_id=$2",[shop,req.transferId]))).rows[0].id;
  let rev=ok(await post(tr+'/approve',{expectedRevision:req.revision,lines:[{lineId,approvedBase:10}]})).revision;
  const reject=async(suffix,payload,code)=>{const res=await post(tr+suffix,payload);assert.equal(res.statusCode,409,res.body);assert.match(res.body,code);};
  await reject('/dispatch',{expectedRevision:rev,lines:[{lineId,dispatchBase:8}]},/PHARMACY_G16_EXACT_TRANSFER_BATCH_REQUIRED/);
  await reject('/dispatch',{expectedRevision:rev,lines:[{lineId,dispatchBase:8,pharmacyBatchId:bOld}]},/PHARMACY_G16_TRANSFER_LOCAL_BATCH_INSUFFICIENT_OR_HELD/);
  const dispatchBody={expectedRevision:rev,lines:[{lineId,dispatchBase:8,pharmacyBatchId:transferBatch}]};
  const dispatchKey=randomUUID();
  rev=ok(await post(tr+'/dispatch',dispatchBody,token,dispatchKey)).revision;
  assert.equal(ok(await post(tr+'/dispatch',dispatchBody,token,dispatchKey)).revision,rev);
  assert.deepEqual(await totals(),{[locA]:7,[locB]:7});
  pass('authenticated request approval exact dispatch, wrong batch denial and replay');
  await reject('/dispatch',{expectedRevision:rev,lines:[{lineId,dispatchBase:2,pharmacyBatchId:bOld}]},/PHARMACY_G16_TRANSFER_BATCH_CHANGED/);
  rev=ok(await post(tr+'/dispatch',{expectedRevision:rev,lines:[{lineId,dispatchBase:2,pharmacyBatchId:transferBatch}]})).revision;
  const receipt=(acceptedBase,returnedBase,batch=transferBatch)=>({expectedRevision:rev,inspectionEvidence:'Synthetic inspected medicine batch',lines:[{lineId,acceptedBase,returnedBase,quarantinedBase:0,lostBase:0,pharmacyBatchId:batch}]});
  await reject('/receipts',receipt(4,2,aNew),/PHARMACY_G16_TRANSFER_BATCH_CHANGED/);
  rev=ok(await post(tr+'/receipts',receipt(4,2))).revision;
  assert.deepEqual(await totals(),{[locA]:5,[locB]:11});
  pass('partial transfer receipt preserves forward and reverse transit');
  rev=ok(await post(tr+'/return-receipts',{expectedRevision:rev,inspectionEvidence:'Origin inspected exact returned lot',lines:[{lineId,receivedBackBase:1,pharmacyBatchId:transferBatch}]})).revision;
  rev=ok(await post(tr+'/return-receipts',{expectedRevision:rev,inspectionEvidence:'Origin inspected exact returned lot',lines:[{lineId,receivedBackBase:1,pharmacyBatchId:transferBatch}]})).revision;
  rev=ok(await post(tr+'/receipts',receipt(4,0))).revision;
  assert.deepEqual(await totals(),{[locA]:7,[locB]:15});
  const batchLocations=await read(tx=>tx.query("SELECT location_id,physical_base::int FROM pharmacy_g16_lot_locations WHERE shop_id=$1 AND batch_id=$2 AND physical_base>0",[shop,transferBatch]));
  assert.deepEqual(Object.fromEntries(batchLocations.rows.map(x=>[x.location_id,x.physical_base])),{[locA]:4,[locB]:8});
  pass('partial reverse receipts and final acceptance preserve exact batch identity');
  // Remote oldest existing lot has seven pieces; sale of nine requires two
  // from the newly transferred lot, not its remaining origin balance.
  const sold=await sale(locB,branchB,9);
  const saleLots=await read(tx=>tx.query("SELECT e.batch_id,e.pieces::int FROM pharmacy_batch_events e JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id WHERE e.shop_id=$1 AND m.invoice_line_id=$2 AND e.kind='SALE'",[shop,sold]));
  assert.deepEqual(new Map(saleLots.rows.map(x=>[x.batch_id,x.pieces])),new Map([[bOld,7],[transferBatch,2]]));
  const after=await totals();assert.deepEqual(after,{[locA]:7,[locB]:6});
  await assert.rejects(sale(locB,branchB,7),/G16_BILL_LOCATION_INSUFFICIENT/);
  pass('transferred-batch FEFO uses only destination quantity, origin remains unchanged');
 }
 // Independent database contract test, not authenticated endpoint acceptance.
 // It uses the original location repository and synthetic fixture only.
 const candidate=(await owner.query("SELECT to_regclass('public.pharmacy_g16_transfer_evidence') IS NOT NULL AS ready")).rows[0].ready;
 if(candidate&&!transferQa){
  const lot=await grn(locA,10,day(90),'DB-TRANSFER-LOT');
  const id=randomUUID(),line=randomUUID();
  await read(async tx=>{
   await tx.query("INSERT INTO branch_transfers(shop_id,id,source_location_id,destination_location_id,requested_by,approved_by,status,reason,approved_at) VALUES($1,$2,$3,$4,$5,$6,'APPROVED','Synthetic transfer contract',now())",[shop,id,locA,locB,reviewer,actor]);
   await tx.query("INSERT INTO branch_transfer_lines(shop_id,transfer_id,id,product_id,unit_code_snapshot,requested_base,approved_base) VALUES($1,$2,$3,$4,'PCS',6,6)",[shop,id,line,product]);
  });
  const {postG16LocationMovementTx}=await import('../src/stock-repository.js');
  const postEvent=async(action,item,apply=true)=>read(async tx=>{
   const ev=(await tx.query("INSERT INTO branch_transfer_events(shop_id,transfer_id,actor_user_id,action,request_key,event_detail) VALUES($1,$2,$3,$4,$5,$6::jsonb) RETURNING id",[shop,id,actor,action,randomUUID(),JSON.stringify({lines:[{lineId:line,...item}],inspectionEvidence:'Synthetic inspection evidence'})])).rows[0].id;
   if(!apply)return;
   const delta=action==='DISPATCH'?-item.dispatchBase:action==='RECEIVE'?item.acceptedBase:item.receivedBackBase;
   if(delta)await postG16LocationMovementTx(tx,{shopId:shop,locationId:action==='RECEIVE'?locB:locA,productId:product,actorId:actor,sourceKind:action==='DISPATCH'?'TRANSFER_DISPATCH':action==='RECEIVE'?'TRANSFER_ACCEPT':'TRANSFER_RETURN',sourceId:ev,physicalDelta:BigInt(delta),reservedDelta:0n});
   await tx.query("UPDATE branch_transfer_lines SET dispatched_base=dispatched_base+$3,accepted_base=accepted_base+$4,returned_base=returned_base+$5,return_received_base=return_received_base+$6 WHERE shop_id=$1 AND id=$2",[shop,line,item.dispatchBase??0,item.acceptedBase??0,item.returnedBase??0,item.receivedBackBase??0]);
  });
  await assert.rejects(postEvent('DISPATCH',{dispatchBase:6}),/PHARMACY_G16_EXACT_TRANSFER_BATCH_REQUIRED/);
  await assert.rejects(postEvent('DISPATCH',{dispatchBase:6,pharmacyBatchId:bOld}),/PHARMACY_G16_TRANSFER_LOCAL_BATCH_INSUFFICIENT_OR_HELD/);
  await assert.rejects(postEvent('DISPATCH',{dispatchBase:6,pharmacyBatchId:lot},false),/PHARMACY_G16_TRANSFER_LOCATION_POST_MISSING/);
  await postEvent('DISPATCH',{dispatchBase:6,pharmacyBatchId:lot});
  assert.deepEqual(await totals(),{[locA]:7,[locB]:7});
  pass('PG18 exact transfer event dispatch, wrong-lot and missing-location-post denial');
  const receipt=(acceptedBase,returnedBase,batch=lot)=>({acceptedBase,returnedBase,quarantinedBase:0,lostBase:0,pharmacyBatchId:batch});
  await assert.rejects(postEvent('RECEIVE',receipt(2,0,bOld)),/PHARMACY_G16_TRANSFER_BATCH_CHANGED/);
  const lossReady=(await owner.query("SELECT to_regprocedure('public.pharmacy_g16_post_transfer_loss(uuid,uuid,uuid,text,bigint,uuid)') IS NOT NULL AS ready")).rows[0].ready;
  await assert.rejects(postEvent('RECEIVE',{...receipt(0,0),lostBase:1}),/PHARMACY_G16_TRANSFER_RECEIPT_DISPOSITION_UNSUPPORTED|PHARMACY_G16_LOSS_ORIGINAL_MOVEMENT_MISSING|PHARMACY_G16_BATCH_LOCATION_DRIFT/);
  await postEvent('RECEIVE',receipt(2,2));
  assert.deepEqual(await totals(),{[locA]:7,[locB]:9});
  const during=await httpApp.inject({method:'GET',url:'/api/shops/'+shop+'/pharmacy/batches?productId='+product,headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
  assert.equal(during.statusCode,200,during.body);
  const snapshot=during.json().batches.find(b=>b.id===lot);
  assert.equal(snapshot.in_transit_base,'4');
  assert.deepEqual(Object.fromEntries(snapshot.current_locations.map(l=>[l.locationId,l.physicalBase])),{[locA]:'4',[locB]:'2'});
  pass('PG18 partial receipt and authenticated physical/transit report');
  await assert.rejects(postEvent('RETURN_RECEIVE',{receivedBackBase:3,pharmacyBatchId:lot}),/PHARMACY_G16_TRANSFER_REVERSE_OVERFLOW/);
  await postEvent('RETURN_RECEIVE',{receivedBackBase:1,pharmacyBatchId:lot});
  await postEvent('RETURN_RECEIVE',{receivedBackBase:1,pharmacyBatchId:lot});
  await postEvent('RECEIVE',receipt(2,0));
  assert.deepEqual(await totals(),{[locA]:9,[locB]:11});
  pass('PG18 two reverse receipts and final acceptance conserve exact lot');
  const sold=await sale(locB,branchB,9);
  const soldBatches=await read(tx=>tx.query("SELECT e.batch_id,e.pieces::int FROM pharmacy_batch_events e JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id WHERE e.shop_id=$1 AND m.invoice_line_id=$2 AND e.kind='SALE'",[shop,sold]));
  assert.deepEqual(new Map(soldBatches.rows.map(x=>[x.batch_id,x.pieces])),new Map([[bOld,7],[lot,2]]));
  assert.deepEqual(await totals(),{[locA]:9,[locB]:2});
  pass('PG18 FEFO after transfer consumes only destination batch pieces');
  const qReady=(await owner.query("SELECT to_regclass('public.pharmacy_g16_quarantine_receipts') IS NOT NULL AS ready")).rows[0].ready;
  if(qReady){
   const qloc=randomUUID(),qid=randomUUID(),qline=randomUUID();
   await read(async tx=>{
    await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'QA-Q','QA quarantine','QUARANTINE',$4)",[shop,qloc,branchB,actor]);
    await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id) VALUES($1,$2,$3)",[shop,qloc,product]);
    await tx.query("INSERT INTO branch_transfers(shop_id,id,source_location_id,destination_location_id,requested_by,approved_by,status,reason,approved_at) VALUES($1,$2,$3,$4,$5,$6,'APPROVED','Synthetic damage transfer',now())",[shop,qid,locA,locB,reviewer,actor]);
    await tx.query("INSERT INTO branch_transfer_lines(shop_id,transfer_id,id,product_id,unit_code_snapshot,requested_base,approved_base) VALUES($1,$2,$3,$4,'PCS',4,4)",[shop,qid,qline,product]);
   });
   const transferDamage=async(action,item,{location=qloc,who=actor,evidence='Synthetic damaged lot inspection',postQuarantine=true}={})=>read(async tx=>{
    const ev=(await tx.query("INSERT INTO branch_transfer_events(shop_id,transfer_id,actor_user_id,action,request_key,event_detail) VALUES($1,$2,$3,$4,$5,$6::jsonb) RETURNING id",[shop,qid,who,action,randomUUID(),JSON.stringify({lines:[{lineId:qline,pharmacyBatchId:lot,...item}],quarantineLocationId:location,inspectionEvidence:evidence})])).rows[0].id;
    const effects=action==='DISPATCH'?[['TRANSFER_DISPATCH',locA,-item.dispatchBase]]:action==='RETURN_RECEIVE'?[['TRANSFER_RETURN',locA,item.receivedBackBase]]:[['TRANSFER_ACCEPT',locB,item.acceptedBase],['TRANSFER_QUARANTINE',location,postQuarantine?item.quarantinedBase:0]];
    for(const [sourceKind,locationId,delta] of effects)if(delta)await postG16LocationMovementTx(tx,{shopId:shop,locationId,productId:product,actorId:who,sourceKind,sourceId:ev,physicalDelta:BigInt(delta),reservedDelta:0n});
    await tx.query("UPDATE branch_transfer_lines SET dispatched_base=dispatched_base+$3,accepted_base=accepted_base+$4,quarantined_base=quarantined_base+$5,returned_base=returned_base+$6,return_received_base=return_received_base+$7 WHERE shop_id=$1 AND id=$2",[shop,qline,item.dispatchBase??0,item.acceptedBase??0,item.quarantinedBase??0,item.returnedBase??0,item.receivedBackBase??0]);
    return ev;
   });
   const {g16TransferDetailTx}=await import('../src/branch/g16-transfers.js');
   const principal={actor:{id:actor,shopId:shop,role:'OWNER'},sessionHash:session};
   const beforeDetail=await scoped(app,tx=>g16TransferDetailTx(tx,principal,qid));
   assert.deepEqual(beforeDetail.lines[0].pharmacyOptions.dispatch,[{id:lot,batchNumber:'DB-TRANSFER-LOT',expiresOn:day(90),availableBase:'6'}]);
   assert.equal(beforeDetail.lines[0].pharmacyOptions.boundBatchId,null);
   await transferDamage('DISPATCH',{dispatchBase:4});
   const afterDetail=await scoped(app,tx=>g16TransferDetailTx(tx,principal,qid));
   assert.equal(afterDetail.lines[0].pharmacyOptions.boundBatchId,lot);
   assert.equal(afterDetail.lines[0].pharmacyOptions.dispatch[0].availableBase,'2');
   pass('restricted app transfer detail offers exact source lot and pins dispatch identity');
   const damage={acceptedBase:1,quarantinedBase:2,returnedBase:1,lostBase:0};
   await assert.rejects(transferDamage('RECEIVE',damage,{location:locB}),/PHARMACY_G16_QUARANTINE_INSPECTION_REQUIRED/);
   await assert.rejects(transferDamage('RECEIVE',damage,{evidence:'short'}),/PHARMACY_G16_QUARANTINE_INSPECTION_REQUIRED/);
   await assert.rejects(transferDamage('RECEIVE',damage,{who:reviewer}),/PHARMACY_G16_QUARANTINE_OWNER_REQUIRED/);
   await assert.rejects(transferDamage('RECEIVE',damage,{postQuarantine:false}),/PHARMACY_G16_QUARANTINE_LOCATION_POST_MISSING|PHARMACY_G16_BATCH_LOCATION_DRIFT/);
   const beforeHold=await read(tx=>tx.query("SELECT saleable_pieces::int,quarantined_pieces::int FROM pharmacy_batches WHERE shop_id=$1 AND id=$2",[shop,lot]));
   assert.deepEqual(beforeHold.rows[0],{saleable_pieces:8,quarantined_pieces:0});
   pass('PG18 invalid quarantine location, evidence, owner and missing post rollback');
   const ev=await transferDamage('RECEIVE',damage);
   const held=await read(tx=>tx.query("SELECT saleable_pieces::int,quarantined_pieces::int FROM pharmacy_batches WHERE shop_id=$1 AND id=$2",[shop,lot]));
   assert.deepEqual(held.rows[0],{saleable_pieces:0,quarantined_pieces:8});
   const qr=await read(tx=>tx.query("SELECT location_id,quarantined_base::int FROM pharmacy_g16_quarantine_receipts WHERE shop_id=$1 AND event_id=$2",[shop,ev]));
   assert.deepEqual(qr.rows,[{location_id:qloc,quarantined_base:2}]);
   const hold=await read(tx=>tx.query("SELECT pieces::int FROM pharmacy_lot_custody_actions WHERE shop_id=$1 AND batch_id=$2 AND evidence_reference=$3",[shop,lot,'G16 transfer event '+ev]));
   assert.deepEqual(hold.rows,[{pieces:8}]);
   assert.deepEqual(await totals(),{[locA]:5,[locB]:3,[qloc]:2});
   pass('PG18 inspected damage moves exact pieces to quarantine, original whole-lot hold preserves global physical stock');
   const qrReport=await httpApp.inject({method:'GET',url:'/api/shops/'+shop+'/pharmacy/batches?productId='+product,headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
   assert.equal(qrReport.statusCode,200,qrReport.body);
   const snap=qrReport.json().batches.find(b=>b.id===lot);
   assert.equal(snap.in_transit_base,'1');assert.deepEqual(Object.fromEntries(snap.current_locations.map(l=>[l.locationId,l.physicalBase])),{[locA]:'2',[locB]:'3',[qloc]:'2'});
   await assert.rejects(sale(locB,branchB,1),/PHARMACY_FEFO_BATCH_SHORTFALL/);
   await transferDamage('RETURN_RECEIVE',{receivedBackBase:1});
   assert.deepEqual(await totals(),{[locA]:6,[locB]:3,[qloc]:2});
   await assert.rejects(sale(locA,branchA,1),/PHARMACY_FEFO_BATCH_SHORTFALL/);
   pass('PG18 held lot blocks sibling sales and remains held after reverse receipt, report reconciles');
   const dispoReady=(await owner.query("SELECT to_regprocedure('public.pharmacy_g16_dispose_lot(uuid,uuid,uuid,bigint,bigint,text,text,uuid,text)') IS NOT NULL AS ready")).rows[0].ready;
   if(dispoReady){
     const getReport=async()=>{const r=await httpApp.inject({method:'GET',url:'/api/shops/'+shop+'/pharmacy/batches?productId='+product,headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});assert.equal(r.statusCode,200,r.body);return r.json().batches.find(b=>b.id===lot);};
     const initial=await getReport();assert.equal(initial.location_disposal_ready,true);
     const revision=initial.current_locations.find(l=>l.locationId===qloc).revision;
     const payload={pieces:'1',locationId:qloc,locationRevision:revision,reason:'Synthetic verified destruction',evidenceReference:'SYNTHETIC-DISPOSAL-'+randomUUID()};
     const dispose=async(body,key=randomUUID())=>httpApp.inject({method:'POST',url:'/api/shops/'+shop+'/pharmacy/lots/'+lot+'/dispose',headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key},payload:body});
     const noLocation=await dispose({pieces:'1',reason:payload.reason,evidenceReference:payload.evidenceReference});assert.equal(noLocation.statusCode,422,noLocation.body);
     const shortfall=await dispose({...payload,pieces:'3'});assert.equal(shortfall.statusCode,409,shortfall.body);
     const stale=await dispose({...payload,locationRevision:String(BigInt(revision)+1n)});assert.equal(stale.statusCode,409,stale.body);
     assert.deepEqual(await totals(),{[locA]:6,[locB]:3,[qloc]:2});
     pass('PG18 authenticated exact location disposal rejects missing location, local shortfall and stale revision');
     const key=randomUUID(),done=await dispose(payload,key);assert.equal(done.statusCode,201,done.body);
     const replay=await dispose(payload,key);assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().actionId,done.json().actionId);
     const evidence=await read(tx=>tx.query("SELECT a.location_id,a.pieces::int,m.delta_pieces::int,m.kind,c.physical_base::int FROM pharmacy_lot_custody_actions a JOIN stock_movements m ON m.shop_id=a.shop_id AND m.id=a.stock_movement_id JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id WHERE a.shop_id=$1 AND a.id=$2",[shop,done.json().actionId]));
     assert.deepEqual(evidence.rows,[{location_id:qloc,pieces:1,delta_pieces:-1,kind:'DAMAGE',physical_base:-1}]);
     const snapshot=await getReport();assert.equal(snapshot.quarantined_pieces,'7');assert.equal(snapshot.in_transit_base,'0');
     assert.deepEqual(Object.fromEntries(snapshot.current_locations.map(l=>[l.locationId,l.physicalBase])),{[locA]:'3',[locB]:'3',[qloc]:'1'});
     assert.deepEqual(await totals(),{[locA]:6,[locB]:3,[qloc]:1});
     pass('PG18 authenticated exact disposal and idempotent replay preserve global/local/lot conservation and canonical COGS sidecar');
     if(lossReady){
       const lossLot=await grn(locA,6,day(100),'EXACT-TRANSIT-LOSS');
       const lossTransfer=randomUUID(),lossLine=randomUUID();
       await read(async tx=>{
         await tx.query("INSERT INTO branch_transfers(shop_id,id,source_location_id,destination_location_id,requested_by,approved_by,status,reason,approved_at) VALUES($1,$2,$3,$4,$5,$6,'APPROVED','Synthetic loss transfer',now())",[shop,lossTransfer,locA,locB,reviewer,actor]);
         await tx.query("INSERT INTO branch_transfer_lines(shop_id,transfer_id,id,product_id,unit_code_snapshot,requested_base,approved_base) VALUES($1,$2,$3,$4,'PCS',4,4)",[shop,lossTransfer,lossLine,product]);
       });
       const move=async(action,item,{who=actor,evidence='Synthetic physical shortage verification',postLoss=true,postQty=item.lostBase,sessionProof=session}={})=>read(async tx=>{
         const ev=(await tx.query("INSERT INTO branch_transfer_events(shop_id,transfer_id,actor_user_id,action,request_key,event_detail) VALUES($1,$2,$3,$4,$5,$6::jsonb) RETURNING id",[shop,lossTransfer,who,action,randomUUID(),JSON.stringify({lines:[{lineId:lossLine,pharmacyBatchId:lossLot,...item}],inspectionEvidence:evidence})])).rows[0].id;
         const effects=action==='DISPATCH'?[['TRANSFER_DISPATCH',locA,-item.dispatchBase]]:action==='RETURN_RECEIVE'?[['TRANSFER_RETURN',locA,item.receivedBackBase]]:[['TRANSFER_ACCEPT',locB,item.acceptedBase]];
         for(const [sourceKind,locationId,delta] of effects)if(delta)await postG16LocationMovementTx(tx,{shopId:shop,locationId,productId:product,actorId:who,sourceKind,sourceId:ev,physicalDelta:BigInt(delta),reservedDelta:0n});
         if(item.lostBase&&postLoss)await tx.query("SELECT pharmacy_g16_post_transfer_loss($1,$2,$3,$4,$5,$6)",[shop,product,who,sessionProof,String(postQty),ev]);
         await tx.query("UPDATE branch_transfer_lines SET dispatched_base=dispatched_base+$3,accepted_base=accepted_base+$4,lost_base=lost_base+$5,returned_base=returned_base+$6,return_received_base=return_received_base+$7 WHERE shop_id=$1 AND id=$2",[shop,lossLine,item.dispatchBase??0,item.acceptedBase??0,item.lostBase??0,item.returnedBase??0,item.receivedBackBase??0]);
         return ev;
       });
       await move('DISPATCH',{dispatchBase:4});
       const shortage={acceptedBase:2,quarantinedBase:0,lostBase:1,returnedBase:1};
       const before=await totals();
       await assert.rejects(move('RECEIVE',shortage,{who:reviewer}),/PHARMACY_G16_LOSS_OWNER_REQUIRED/);
       await assert.rejects(move('RECEIVE',shortage,{evidence:'short'}),/PHARMACY_G16_LOSS_INSPECTION_REQUIRED/);
       await assert.rejects(move('RECEIVE',shortage,{postLoss:false}),/PHARMACY_G16_LOSS_ORIGINAL_MOVEMENT_MISSING|PHARMACY_G16_BATCH_LOCATION_DRIFT/);
       await assert.rejects(move('RECEIVE',shortage,{postQty:2}),/PHARMACY_G16_LOSS_ORIGINAL_EVENT_REQUIRED/);
       await assert.rejects(move('RECEIVE',shortage,{sessionProof:'invalid-synthetic-session-proof'}),/G16_SESSION_REVOKED/);
       assert.deepEqual(await totals(),before);
       pass('PG18 transit loss rejects nonowner, missing evidence, missing/mismatched OUT, invalid session and rolls back');
       const ev=await move('RECEIVE',shortage);
       const lossEvidence=await read(tx=>tx.query("SELECT v.batch_id,v.lost_base::int,m.location_id,c.physical_base::int FROM pharmacy_g16_transfer_loss_evidence v JOIN stock_movements m ON m.shop_id=v.shop_id AND m.id=v.stock_movement_id JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id WHERE v.shop_id=$1 AND v.event_id=$2",[shop,ev]));
       assert.deepEqual(lossEvidence.rows,[{batch_id:lossLot,lost_base:1,location_id:null,physical_base:-1}]);
       await assert.rejects(read(tx=>tx.query("SELECT pharmacy_g16_post_transfer_loss($1,$2,$3,$4,$5,$6)",[shop,product,actor,session,'1',ev])),/PHARMACY_G16_LOSS_ORIGINAL_EVENT_REQUIRED|duplicate key/);
       await move('RETURN_RECEIVE',{receivedBackBase:1});
       const rr=await httpApp.inject({method:'GET',url:'/api/shops/'+shop+'/pharmacy/batches?productId='+product,headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
       assert.equal(rr.statusCode,200,rr.body);
       const reconciled=rr.json().batches.find(b=>b.id===lossLot);
       assert.equal(reconciled.saleable_pieces,'5');assert.equal(reconciled.in_transit_base,'0');
       assert.deepEqual(Object.fromEntries(reconciled.current_locations.map(l=>[l.locationId,l.physicalBase])),{[locA]:'3',[locB]:'2'});
       pass('PG18 exact transit loss with partial acceptance/reverse return, no location debit, duplicate denial and reconciled report');
        const srReady=(await owner.query("SELECT to_regprocedure('public.pharmacy_g16_verify_supplier_return()') IS NOT NULL AS ready")).rows[0].ready;
        if(srReady){
          const source=(await read(tx=>tx.query("SELECT b.purchase_receipt_line_id,p.id AS payable FROM pharmacy_batches b JOIN purchase_receipt_lines l ON l.shop_id=b.shop_id AND l.id=b.purchase_receipt_line_id JOIN purchase_payables p ON p.shop_id=l.shop_id AND p.receipt_id=l.receipt_id WHERE b.shop_id=$1 AND b.id=$2",[shop,lossLot]))).rows[0];
          process.env.OZZYL_G16_RUNTIME_ENABLED='true';
          const endpoint='/api/shops/'+shop+'/purchase-payables/'+source.payable+'/returns';
          const payload={purchaseReceiptLineId:source.purchase_receipt_line_id,returnBaseUnits:'2',reason:'Synthetic original supplier return',reference:'SYNTHETIC-GRN-RETURN'};
          const submit=async(body,key=randomUUID())=>httpApp.inject({method:'POST',url:endpoint,headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key},payload:body});
          const beforeReturn=await totals();
          const denied=await submit({...payload,returnBaseUnits:'4'});assert.equal(denied.statusCode,409,denied.body);
          assert.deepEqual(await totals(),beforeReturn);
          const empty=await read(tx=>tx.query("SELECT count(*)::int AS count FROM purchase_supplier_returns WHERE shop_id=$1 AND payable_id=$2",[shop,source.payable]));assert.equal(empty.rows[0].count,0);
          pass('PG18 supplier return cannot consume sibling location or another lot; AP rollback');
          const key=randomUUID(),accepted=await submit(payload,key);assert.equal(accepted.statusCode,201,accepted.body);
          const replay=await submit(payload,key);assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().returnId,accepted.json().returnId);
          assert.equal(accepted.json().returnedLocationId,locA);assert.equal(accepted.json().creditMinor,'200');assert.equal(accepted.json().apOffsetMinor,'200');assert.equal(accepted.json().receivedMoney,false);
          await read(tx=>tx.query("SELECT pharmacy_post094_hold_lot($1,$2,'RECALL','QA recall before supplier return','QA-RETURN-RECALL',$3)",[shop,lossLot,actor]));
          const final=await submit({...payload,returnBaseUnits:'1'});assert.equal(final.statusCode,201,final.body);
          const proof=await read(tx=>tx.query("SELECT e.batch_id,e.from_saleable::int,e.from_quarantine::int,m.location_id,c.physical_base::int FROM pharmacy_supplier_lot_return_evidence e JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id WHERE e.shop_id=$1 AND e.batch_id=$2 ORDER BY e.from_saleable DESC",[shop,lossLot]));
          assert.deepEqual(proof.rows,[{batch_id:lossLot,from_saleable:2,from_quarantine:0,location_id:locA,physical_base:-2},{batch_id:lossLot,from_saleable:0,from_quarantine:1,location_id:locA,physical_base:-1}]);
          const excess=await submit({...payload,returnBaseUnits:'1'});assert.equal(excess.statusCode,409,excess.body);
          const recent=await httpApp.inject({method:'GET',url:'/api/shops/'+shop+'/pharmacy/batches?productId='+product,headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
          assert.equal(recent.statusCode,200,recent.body);
          const batch=recent.json().batches.find(b=>b.id===lossLot);
          assert.equal(batch.quarantined_pieces,'2');assert.deepEqual(Object.fromEntries(batch.current_locations.map(l=>[l.locationId,l.physicalBase])),{[locB]:'2'});
          assert.deepEqual(await totals(),{...beforeReturn,[locA]:beforeReturn[locA]-3});
          pass('PG18 authenticated original GRN supplier return, held lot return, AP credit, replay, cost and reconciled location');
          delete process.env.OZZYL_G16_RUNTIME_ENABLED;
        }
     }
   }
  }
 }
 const reservationReady=(await owner.query("SELECT to_regclass('public.pharmacy_g16_batch_claims') IS NOT NULL AS ready")).rows[0].ready;
 if(reservationReady){
   const early=await grn(locA,3,day(10),'RESERVE-LOT-EARLY');
   const later=await grn(locA,4,day(15),'RESERVE-LOT-LATER');
   const create=async qty=>scoped(app,async tx=>{
     const invoice=(await tx.query("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor,tracked_order,issue_branch_id,delivery_stage) VALUES($1,$2,$3,'POSTED',$4,0,true,$5,'PENDING') RETURNING id",[shop,++number,actor,qty*100,branchA])).rows[0].id;
     const line=(await tx.query("INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id,requires_delivery,unit_code) VALUES($1,$2,1,$3,$4,100,$5,$6,true,'PCS') RETURNING id",[shop,invoice,name,qty,qty*100,product])).rows[0].id;
     await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'RESERVE',NULL,NULL)",[shop,invoice,line,locA,actor,session]);
     return {invoice,line};
   });
   const claims=async line=>read(tx=>tx.query("SELECT batch_id,reserved_base::int AS qty FROM pharmacy_g16_batch_claims WHERE shop_id=$1 AND invoice_line_id=$2",[shop,line])).then(r=>Object.fromEntries(r.rows.map(x=>[x.batch_id,x.qty])));
   const deliver=async(order,qty)=>scoped(app,async tx=>{
     const h=(await tx.query("INSERT INTO invoice_handovers(shop_id,invoice_id,handed_over_on,actor_user_id,handover_branch_id) VALUES($1,$2,current_date,$3,$4) RETURNING id",[shop,order.invoice,actor,branchA])).rows[0].id;
     return tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'HANDOVER',$7,$8)",[shop,order.invoice,order.line,locA,actor,session,h,String(qty)]);
   });
   const cancel=async order=>scoped(app,async tx=>{
     await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'RELEASE',NULL,NULL)",[shop,order.invoice,order.line,locA,actor,session]);
     const financeReady=(await tx.query("SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.invoices'::regclass AND attname='void_branch_id' AND NOT attisdropped) AS ready")).rows[0].ready;
     await tx.query("UPDATE invoices SET status='VOIDED',delivery_stage='CANCELLED',voided_at=now(),voided_by=$3,void_reason='Synthetic cancellation',updated_at=now()"+(financeReady?",void_branch_id=$4":"")+" WHERE shop_id=$1 AND id=$2",[shop,order.invoice,actor,...(financeReady?[branchA]:[])]);
   });
   const order1=await create(5);
   assert.deepEqual(await claims(order1.line),{[early]:3,[later]:2});
   const reservedReport=await httpApp.inject({method:'GET',url:'/api/shops/'+shop+'/pharmacy/batches?productId='+product,headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
   assert.equal(reservedReport.statusCode,200,reservedReport.body);
   const byBatch=new Map(reservedReport.json().batches.map(b=>[b.id,b]));
   assert.equal(byBatch.get(early).current_locations.find(l=>l.locationId===locA).reservedBase,'3');
   assert.equal(byBatch.get(later).current_locations.find(l=>l.locationId===locA).reservedBase,'2');
   await assert.rejects(create(3),/PHARMACY_G16_BATCH_CLAIM_SHORTFALL|G16_ORDER_SOURCE_INSUFFICIENT/);
   const rt=randomUUID(),rl=randomUUID();
   await read(async tx=>{
     await tx.query("INSERT INTO branch_transfers(shop_id,id,source_location_id,destination_location_id,requested_by,approved_by,status,reason,approved_at) VALUES($1,$2,$3,$4,$5,$6,'APPROVED','Synthetic reserved transfer',now())",[shop,rt,locA,locB,reviewer,actor]);
     await tx.query("INSERT INTO branch_transfer_lines(shop_id,transfer_id,id,product_id,unit_code_snapshot,requested_base,approved_base) VALUES($1,$2,$3,$4,'PCS',2,2)",[shop,rt,rl,product]);
   });
   const {g16TransferDetailTx}=await import('../src/branch/g16-transfers.js');
   const choices=await scoped(app,tx=>g16TransferDetailTx(tx,{actor:{id:actor,shopId:shop,role:'OWNER'},sessionHash:session},rt));
   assert.deepEqual(choices.lines[0].pharmacyOptions.dispatch,[{id:later,batchNumber:'RESERVE-LOT-LATER',expiresOn:day(15),availableBase:'2'}]);
   await assert.rejects(read(tx=>tx.query("INSERT INTO branch_transfer_events(shop_id,transfer_id,actor_user_id,action,request_key,event_detail) VALUES($1,$2,$3,'DISPATCH',$4,$5::jsonb)",[shop,rt,actor,randomUUID(),JSON.stringify({lines:[{lineId:rl,pharmacyBatchId:early,dispatchBase:1}]})])),/PHARMACY_G16_TRANSFER_LOCAL_BATCH_INSUFFICIENT_OR_HELD/);
   const immediate=await sale(locA,branchA,1);
   const sold=await read(tx=>tx.query("SELECT e.batch_id,e.pieces::int FROM pharmacy_batch_events e JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id WHERE e.shop_id=$1 AND m.invoice_line_id=$2 AND e.kind='SALE'",[shop,immediate]));
   assert.deepEqual(sold.rows,[{batch_id:later,pieces:1}]);
   assert.deepEqual(await claims(order1.line),{[early]:3,[later]:2});
   pass('PG18 exact multi-lot FEFO reservation, competing reservation denied and immediate sale skips reserved pieces');
   await deliver(order1,4);
   assert.deepEqual(await claims(order1.line),{[later]:1});
   await deliver(order1,1);
   assert.deepEqual(await claims(order1.line),{});
   const shipped=await read(tx=>tx.query("SELECT e.batch_id,sum(e.pieces)::int AS qty FROM pharmacy_batch_events e JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id WHERE e.shop_id=$1 AND m.invoice_line_id=$2 AND e.kind='SALE' GROUP BY e.batch_id",[shop,order1.line]));
   assert.deepEqual(Object.fromEntries(shipped.rows.map(x=>[x.batch_id,x.qty])),{[early]:3,[later]:2});
   pass('PG18 partial and final handover consume only original reserved batches');
   const order2=await create(1);
   assert.deepEqual(await claims(order2.line),{[later]:1});
   await read(tx=>tx.query("SELECT pharmacy_post094_hold_lot($1,$2,'RECALL','QA recall after reservation','QA-RESERVATION-RECALL',$3)",[shop,later,actor]));
   await assert.rejects(deliver(order2,1),/PHARMACY_G16_RESERVED_BATCH_HELD_OR_INSUFFICIENT/);
   assert.deepEqual(await claims(order2.line),{[later]:1});
   await cancel(order2);
   assert.deepEqual(await claims(order2.line),{});
   const final=await read(tx=>tx.query("SELECT reserved_pieces::int FROM catalog_products WHERE shop_id=$1 AND id=$2",[shop,product]));
   assert.equal(final.rows[0].reserved_pieces,0);
   pass('PG18 recalled reserved batch cannot hand over; unpaid cancellation releases its exact claim without releasing hold');
   const customerReady=(await owner.query("SELECT to_regprocedure('public.pharmacy_g16_verify_customer_return()') IS NOT NULL AS ready")).rows[0].ready;
   if(customerReady){
     const lot=await grn(locA,9,day(20),'EXACT-CUSTOMER-RETURN');
     const order3=await create(6);
     await deliver(order3,3);
     const source=(await read(tx=>tx.query("SELECT e.id AS event_id,m.id AS movement_id FROM pharmacy_batch_events e JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id WHERE e.shop_id=$1 AND m.invoice_line_id=$2 AND e.batch_id=$3 AND e.kind='SALE'",[shop,order3.line,lot]))).rows[0];
     const ret=async(order,{received=0,unhanded=0,proof=source,refund=0,actorSession=session}={})=>scoped(app,async tx=>{
       const qty=received+unhanded;
       const id=(await tx.query("INSERT INTO invoice_order_partial_returns(shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason) VALUES($1,$2,$3,$4,$5,'Synthetic exact customer return') RETURNING id",[shop,order.invoice,actor,qty*100,refund])).rows[0].id;
       if(refund)await tx.query("INSERT INTO refund_records(shop_id,invoice_id,actor_user_id,original_cashier_user_id,partial_return_id,amount_minor,method,reason,refund_branch_id) VALUES($1,$2,$3,$3,$4,$5,'MANUAL_BANK','Synthetic manual refund',$6)",[shop,order.invoice,actor,id,refund,branchA]);
       const items=[{invoiceLineId:order.line,quantity:String(qty),unhandedQuantity:String(unhanded),receivedQuantity:String(received),inspected:received>0,restockable:received>0,creditMinor:String(qty*100),returnLocationId:received?locA:null,...(received&&proof?{originalSaleMovementId:proof.movement_id,originalBatchSaleEventId:proof.event_id}:{})}];
       const result=(await tx.query("SELECT g16_apply_original_partial_return($1,$2,$3,$4,$5,1,NULL,$6::jsonb) AS result",[shop,order.invoice,id,actor,actorSession,JSON.stringify(items)])).rows[0].result;
       if(result.allReturned)await tx.query("UPDATE invoices SET status='REFUNDED',delivery_stage='CANCELLED',updated_at=now() WHERE shop_id=$1 AND id=$2",[shop,order.invoice]);
       return id;
     });
     const before=await totals();
     await assert.rejects(ret(order3,{received:1,proof:null}),/PHARMACY_G16_CUSTOMER_RETURN_EXACT_SALE_REQUIRED/);
     await assert.rejects(ret(order3,{received:1,proof:{...source,event_id:randomUUID()}}),/PHARMACY_G16_CUSTOMER_RETURN_EXACT_SALE_REQUIRED/);
     assert.deepEqual(await totals(),before);
     assert.deepEqual(await claims(order3.line),{[lot]:3});
     await ret(order3,{received:1,unhanded:1});
     assert.deepEqual(await claims(order3.line),{[lot]:2});
     const b=await read(tx=>tx.query("SELECT saleable_pieces::int AS saleable,quarantined_pieces::int AS held FROM pharmacy_batches WHERE shop_id=$1 AND id=$2",[shop,lot]));
     assert.deepEqual(b.rows,[{saleable:0,held:7}]);
     const evidence=await read(tx=>tx.query("SELECT e.original_sale_event_id,e.pieces::int,m.location_id,c.physical_base::int FROM pharmacy_batch_events e JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id WHERE e.shop_id=$1 AND e.batch_id=$2 AND e.kind='QUARANTINE_RETURN'",[shop,lot]));
     assert.deepEqual(evidence.rows,[{original_sale_event_id:source.event_id,pieces:1,location_id:locA,physical_base:1}]);
     await assert.rejects(ret(order3,{received:3}),/G16_PARTIAL_RETURN_RECEIPT_INVALID|PHARMACY_G16_CUSTOMER_RETURN_EXACT_SALE_REQUIRED/);
     await ret(order3,{received:2,unhanded:2});
     assert.deepEqual(await claims(order3.line),{});
     assert.equal((await read(tx=>tx.query("SELECT status FROM invoices WHERE shop_id=$1 AND id=$2",[shop,order3.invoice]))).rows[0].status,'REFUNDED');
     pass('PG18 exact customer partial and final return, partial reservation release, whole-lot quarantine and over-return rollback');
     const paidLot=await grn(locA,5,day(21),'PAID-CANCEL-LOT');
     const paidOrder=await create(3);
     assert.deepEqual(await claims(paidOrder.line),{[paidLot]:3});
     await read(async tx=>{
       await tx.query("INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor,collected_branch_id) VALUES($1,$2,'MANUAL_BANK',300,$3)",[shop,paidOrder.invoice,branchA]);
       await tx.query("UPDATE invoices SET paid_minor=300 WHERE shop_id=$1 AND id=$2",[shop,paidOrder.invoice]);
     });
     const initial=await totals();
     await assert.rejects(ret(paidOrder,{unhanded:3}),/G16_PARTIAL_RETURN_MONEY_HISTORY_INVALID/);
     assert.deepEqual(await claims(paidOrder.line),{[paidLot]:3});
     await ret(paidOrder,{unhanded:3,refund:300});
     assert.deepEqual(await claims(paidOrder.line),{});
     assert.deepEqual(await totals(),initial);
     const refund=await read(tx=>tx.query("SELECT amount_minor::int,method,refund_branch_id FROM refund_records WHERE shop_id=$1 AND invoice_id=$2",[shop,paidOrder.invoice]));
     assert.deepEqual(refund.rows,[{amount_minor:300,method:'MANUAL_BANK',refund_branch_id:branchA}]);
     pass('PG18 paid unhanded cancellation through original partial return refund, exact reservation release, no physical movement');
     const apiOrder=await create(2);
     await deliver(apiOrder,1);
     const apiProof=(await read(tx=>tx.query("SELECT e.id AS event_id,m.id AS movement_id FROM pharmacy_batch_events e JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id WHERE e.shop_id=$1 AND m.invoice_line_id=$2 AND e.kind='SALE'",[shop,apiOrder.line]))).rows[0];
     process.env.OZZYL_G16_RUNTIME_ENABLED='true';
     const apiUrl='/api/shops/'+shop+'/orders/'+apiOrder.invoice;
     const httpHeaders={cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'};
     const detail=await httpApp.inject({method:'GET',url:apiUrl,headers:httpHeaders});
     assert.equal(detail.statusCode,200,detail.body);
     assert.equal(detail.json().g16PartialReturnEnabled,true);
     assert.equal(detail.json().g16PartialReturnLocation.id,locA);
     assert.equal(detail.json().g16FullReturnLocation,null);
     const printing=detail.json().order.lineItems.find(l=>l.id===apiOrder.line).originalBatches;
     assert.equal(printing.length,1);assert.equal(printing[0].soldBase,'1');assert.equal(printing[0].handoverId,detail.json().handovers[0].id);
     const payload={confirmed:true,scope:'PARTIAL_ITEMS',reason:'Synthetic exact return via API',expectedCreditBeforeMinor:0,expectedCreditMinor:200,refundAmountMinor:0,returnLocationId:locA,
       items:[{invoiceLineId:apiOrder.line,quantity:'2',receivedQuantity:'1',inspected:true,restockable:true,originalBatchSaleEventId:apiProof.event_id,originalSaleMovementId:apiProof.movement_id}]};
     const key=randomUUID();
     const posted=await httpApp.inject({method:'POST',url:apiUrl+'/returns',headers:{...httpHeaders,'idempotency-key':key},payload});
     assert.equal(posted.statusCode,201,posted.body);
     const replay=await httpApp.inject({method:'POST',url:apiUrl+'/returns',headers:{...httpHeaders,'idempotency-key':key},payload});
     assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().returnId,posted.json().returnId);
     assert.deepEqual(await claims(apiOrder.line),{});
     const history=await httpApp.inject({method:'GET',url:'/api/shops/'+shop+'/pharmacy/invoices/'+apiOrder.invoice+'/batch-allocations',headers:httpHeaders});
     assert.equal(history.statusCode,200,history.body);
     assert.deepEqual(history.json().allocations.map(x=>({event:x.batchSaleEventId,sold:x.soldBase,returned:x.returnedBase,remaining:x.remainingBase,description:x.description})),[{event:apiProof.event_id,sold:'1',returned:'1',remaining:'0',description:name}]);
     const afterPrint=await httpApp.inject({method:'GET',url:apiUrl,headers:httpHeaders});
     assert.equal(afterPrint.statusCode,200,afterPrint.body);
     assert.deepEqual(afterPrint.json().order.lineItems.find(l=>l.id===apiOrder.line).originalBatches,printing);
     pass('PG18 authenticated original pharmacy return detail, exact return API and idempotent replay; original handover print remains unchanged');
     delete process.env.OZZYL_G16_RUNTIME_ENABLED;
   }
 }
 const expiryReady=(await owner.query("SELECT to_regprocedure('public.g16_authorize_original_auto_expiry(uuid,uuid,uuid,text)') IS NOT NULL AND to_regprocedure('public.g16_assert_expiry_worker_scope(uuid)') IS NOT NULL AS ready")).rows[0].ready;
 if(expiryReady){
   const lot=await grn(locA,6,day(25),'AUTO-EXPIRY-LOT');
   const deadline=(await owner.query("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date::text AS day")).rows[0].day;
   const createExpiry=async consent=>scoped(app,async tx=>{
     const invoice=(await tx.query("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor,tracked_order,issue_branch_id,delivery_stage,handover_method) VALUES($1,$2,$3,'POSTED',200,0,true,$4,'PENDING','PICKUP_LATER') RETURNING id",[shop,++number,actor,branchA])).rows[0].id;
     const line=(await tx.query("INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id,requires_delivery,unit_code) VALUES($1,$2,1,$3,2,100,200,$4,true,'PCS') RETURNING id",[shop,invoice,name,product])).rows[0].id;
     await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'RESERVE',NULL,NULL)",[shop,invoice,line,locA,actor,session]);
     assert.equal((await tx.query("SELECT g16_set_original_reservation_expiry($1,$2,$3,$4,$5::date) AS saved",[shop,invoice,actor,session,deadline])).rows[0].saved,true);
     if(consent)assert.equal((await tx.query("SELECT g16_authorize_original_auto_expiry($1,$2,$3,$4) AS saved",[shop,invoice,actor,session])).rows[0].saved,true);
     return {invoice,line};
   });
   const delegated=await createExpiry(true);
   const manual=await createExpiry(false);
   const state=async id=>(await read(tx=>tx.query("SELECT reservation_auto_release_by,reservation_expires_on::text,status FROM invoices WHERE shop_id=$1 AND id=$2",[shop,id]))).rows[0];
   assert.deepEqual(await state(delegated.invoice),{reservation_auto_release_by:actor,reservation_expires_on:deadline,status:'POSTED'});
   assert.equal((await state(manual.invoice)).reservation_auto_release_by,null);
   await assert.rejects(scoped(app,tx=>tx.query("SELECT g16_authorize_original_auto_expiry($1,$2,$3,$4)",[shop,manual.invoice,actor,session])),/G16_AUTO_EXPIRY_ORIGINAL_PCS_REQUIRED/);
   await assert.rejects(scoped(app,tx=>tx.query("SELECT g16_expire_original_authorized_order($1,$2)",[shop,delegated.invoice])),/permission denied/);
   const acl=(await owner.query("SELECT has_table_privilege('ozzyl_g16_expiry_executor','pharmacy_g16_reservation_evidence','SELECT,INSERT,UPDATE,DELETE') AS direct,has_function_privilege('ozzyl_g16_expiry_executor','public.g16_apply_original_tracked_order_line(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text,uuid,text)','EXECUTE') AS stock")).rows[0];
   assert.deepEqual(acl,{direct:false,stock:false});
   const before=await totals();
   // Ordinary original cancellation remains permitted and removes exact claims,
   // even if the batch is subsequently restricted. No clock/worker impersonation.
   await read(tx=>tx.query("SELECT pharmacy_post094_hold_lot($1,$2,'RECALL','Synthetic recalled expiry stock','QA-EXPIRY-RECALL',$3)",[shop,lot,actor]));
   for(const order of [delegated,manual])await scoped(app,async tx=>{
     await tx.query("SELECT g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,'OWNER',1,'RELEASE',NULL,NULL)",[shop,order.invoice,order.line,locA,actor,session]);
     await tx.query("UPDATE invoices SET status='VOIDED',delivery_stage='CANCELLED',voided_at=now(),voided_by=$3,void_reason='Synthetic expiry cancellation',void_branch_id=$4,updated_at=now() WHERE shop_id=$1 AND id=$2",[shop,order.invoice,actor,branchA]);
   });
   assert.deepEqual(await totals(),before);
   const count=(await read(tx=>tx.query("SELECT count(*)::int n FROM pharmacy_g16_batch_claims WHERE shop_id=$1 AND invoice_line_id=ANY($2::uuid[])",[shop,[delegated.line,manual.line]]))).rows[0].n;
   assert.equal(count,0);
   pass('PG18 owner-delegated pharmacy expiry consent, no retroactive delegation or direct worker stock access, exact recalled-claim release');
 }
 console.log(JSON.stringify({status:'PHARMACY_G16_GRN_FEFO_PG18_PASS',groups,realDb:true,activation:'SYNTHETIC_ONLY'}));
}catch(e){console.error(e);process.exitCode=1;}finally{await httpApp?.close();await owner.end();await app.end();}
