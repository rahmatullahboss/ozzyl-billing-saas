/** Real original HTTP writes on the existing isolated combined candidate PG18. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {readFile} from 'node:fs/promises';
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])
 if(process.env[key])throw Error('EXISTING_TARGET_DENIED '+key);
if(process.env.NODE_ENV==='production'||process.env.A00_COMBINED_DISPOSABLE_QA!=='YES')throw Error('DISPOSABLE_QA_REQUIRED');
const port=process.env.G16_QA_PORT;
if(!port||!/^55\d{3}$/.test(port))throw Error('DISPOSABLE_PORT_REQUIRED');
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_URL:'postgres://ozzyl_app@'+target,DATABASE_OWNER_URL:'postgres://postgres@'+target,
 G16_DATABASE_URL:'postgres://g16_writer@'+target,CASH_REFUND_DATABASE_URL:'postgres://g16_fin_refund_qa@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true'});
const db=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:3});
const [shop,owner,branch,location,product,refundBranch]=Array.from({length:6},()=>randomUUID());
const token=randomUUID()+randomUUID();
const shelf=randomUUID(),sku=randomUUID(),otherShelf=randomUUID();
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
try{
 const proof=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger,to_regclass('public.electronics_serial_pack_memberships') pack")).rows[0];
 assert.equal(proof.db,'g16qa');assert.equal(Math.floor(proof.v/10000),18);assert.equal(proof.ledger,87);assert.ok(proof.pack);
 if(process.env.A00_FINAL_COMBINED_QA==='YES')assert.equal((await db.query("SELECT to_regprocedure('public.g16_restore_original_full_tracked_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb)') IS NOT NULL AS installed")).rows[0].installed,true,'combined installed original writer required');
 else await db.query(await readFile(new URL('../sql/candidates/g16_original_full_tracked_return_UNNUMBERED.sql',import.meta.url),'utf8'));
 // Explicit synthetic initial stock provenance; not a claim of production opening certification.
 const tx=await db.connect();
 try{
  await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Order QA','synthetic',now())",[owner,owner+'@example.invalid']);
  await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Order QA',$3,now()+interval '30 days')",[shop,'orderqa-'+shop.slice(0,13),owner]);
  await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,owner]);
  await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),owner]);
  await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'MAIN','Main branch',$3)",[shop,branch,owner]);
  await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'REF','Refund branch',$3)",[shop,refundBranch,owner]);
  await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'SALE','Sale shelf','SALEABLE',$4)",[shop,location,branch,owner]);
  await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,'Synthetic PCS',100,true,true,10,0)",[shop,product]);
  await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,10,0)",[shop,location,product]);
  await tx.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'CUTOVER',$4,0,10,10,0,0,0,$5)",[shop,location,product,randomUUID(),owner]);
  if(process.env.AGENT_D_MULTILOCATION_QA==='YES'){
   await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'SECOND','Second shelf','SALEABLE',$4),($1,$5,$6,'OTHER','Other branch shelf','SALEABLE',$4)",[shop,shelf,branch,owner,otherShelf,refundBranch]);
   await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,'Multi QA PCS',100,true,true,10,0)",[shop,sku]);
   for(const [loc,qty] of [[location,6],[shelf,4]]){
    await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,$4,0)",[shop,loc,sku,qty]);
    await tx.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'CUTOVER',$4,0,$5,$5,0,0,0,$6)",[shop,loc,sku,randomUUID(),qty,owner]);
   }
  }
  await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-opening','qa-opening')",[shop]);
  await tx.query('COMMIT');
 }catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}
 const {buildApp}=await import('../src/app.js');app=await buildApp();const http=app;await http.ready();
 const today=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
 let seq=0;
 const send=(path:string,body?:object,key=randomUUID())=>http.inject({method:body?'POST':'GET',url:'/api/shops/'+shop+path,remoteAddress:'10.232.0.'+(++seq),headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key},...(body?{payload:body}:{})});
 const ok=(r:{statusCode:number;body:string;json:()=>any})=>{assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);return r.json();};
 const create=async(paid:number)=>ok(await send('/orders',{sourceLocationId:location,customer:{name:'Synthetic QA',phone:'01712345678'},
 lines:[{description:'Synthetic PCS',quantity:'2',unitPriceMinor:100,productId:product,requiresDelivery:true}],
 handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:paid?[{amountMinor:paid,method:'MANUAL_BANK',receivedOn:today,branchId:branch}]:[]}));
 const stock=async()=> (await db.query(`SELECT p.stock_on_hand::int physical,p.reserved_pieces::int reserved,l.physical_base::int local,l.reserved_base::int local_reserved
 FROM catalog_products p JOIN location_stock l ON l.shop_id=p.shop_id AND l.product_id=p.id WHERE p.shop_id=$1 AND p.id=$2`,[shop,product])).rows[0];

 const hand=async(o:any,quantity:string)=>ok(await send('/orders/'+o.order.invoiceId+'/handovers',{items:[{invoiceLineId:o.order.lineItems[0].id,quantity}],handedOverOn:today}));
 const bodyFor=(o:any,paid:number,qty:string)=>({scope:'FULL_RETURN',confirmed:true,reason:'Synthetic physically inspected received order',expectedCreditMinor:200,refundAmountMinor:paid,...(paid?{method:'MANUAL_BANK',branchId:refundBranch}:{}),returnLocationId:location,receivedItems:[{invoiceLineId:o.order.lineItems[0].id,quantity:qty,inspected:true}]});
 const opening=ok(await send('/retail/cogs/opening-evidence',{productId:product,physicalBaseUnits:'10',approvedAssetMinor:'400',affirmative:true,evidenceReference:'Synthetic inspected opening valuation'}));
 assert.equal(opening.physicalStockChanged,false);assert.equal(opening.moneyPosted,false);
 const o=await create(100);await hand(o,'1');
 const path='/orders/'+o.order.invoiceId+'/returns',body=bodyFor(o,100,'1');
 assert.deepEqual(ok(await send('/orders/'+o.order.invoiceId)).g16FullReturnLocation,{id:location,name:'Sale shelf',branchId:branch});
 assert.deepEqual(await stock(),{physical:9,reserved:1,local:9,local_reserved:1});
 for(const wrong of [{...body,returnLocationId:undefined},{...body,returnLocationId:randomUUID()},{...body,receivedItems:[{...body.receivedItems[0],quantity:'2'}]},{...body,receivedItems:[]},{...body,refundAmountMinor:101}]){
  const denied=await send(path,wrong); assert.ok(denied.statusCode>=400&&denied.statusCode<500,denied.body);
 }
 assert.deepEqual(await stock(),{physical:9,reserved:1,local:9,local_reserved:1});
 const key=randomUUID(),pair=await Promise.all([send(path,body,key),send(path,body,key)]);
 const a=ok(pair[0]),b=ok(pair[1]);assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201]);assert.equal(a.returnId,b.returnId);assert.equal(a.refundId,b.refundId);
 assert.equal(a.returnLocationId,location);assert.equal(a.refundBranchId,refundBranch);assert.equal(a.refundAmountMinor,100);assert.equal(a.creditMinor,200);assert.equal(a.dueMinor,0);assert.equal(a.physicalRestockedPieces,1);assert.deepEqual(a.releasedByProduct,[{productId:product,pieces:1}]);assert.deepEqual(a.restockedByProduct,[{productId:product,pieces:1}]);
 assert.deepEqual(await stock(),{physical:10,reserved:0,local:10,local_reserved:0});
 const proof2=(await db.query(`SELECT m.delta_pieces::int qty,m.location_id,e.source_id=m.id linked,e.delta_physical_base::int local_qty,m.order_return_id,
  (SELECT count(*)::int FROM invoice_order_return_lines WHERE shop_id=$1 AND return_id=$2) lines,
  (SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$3) refunds,
  (SELECT count(*)::int FROM cogs_stock_events WHERE shop_id=$1 AND stock_movement_id=m.id) cogs,(SELECT cost_minor::int FROM cogs_stock_events WHERE shop_id=$1 AND stock_movement_id=m.id) recovered_cost
  FROM stock_movements m JOIN location_stock_events e ON e.shop_id=m.shop_id AND e.source_kind='RETURN' AND e.source_id=m.id WHERE m.shop_id=$1 AND m.order_return_id=$2`,[shop,a.returnId,o.order.invoiceId])).rows[0];
 assert.deepEqual(proof2,{qty:1,location_id:location,linked:true,local_qty:1,order_return_id:a.returnId,lines:1,refunds:1,cogs:1,recovered_cost:40});
 assert.deepEqual((await db.query("SELECT on_hand_base::int physical,unknown_base::int unknown,known_asset_minor::int asset FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2",[shop,product])).rows[0],{physical:10,unknown:0,asset:400});
 assert.equal((await send(path,body)).statusCode,409);
 console.log('PASS original partial delivery full return, exact sale evidence, remaining release, concurrent replay, separate refund branch, original known COGS restored exactly');
 const o2=await create(200);await hand(o2,'1');await hand(o2,'1');
 const result=ok(await send('/orders/'+o2.order.invoiceId+'/returns',bodyFor(o2,200,'2')));
 assert.deepEqual(result.releasedByProduct,[]);assert.deepEqual(result.restockedByProduct,[{productId:product,pieces:2}]);assert.equal(result.physicalRestockedPieces,2);
 assert.deepEqual(await stock(),{physical:10,reserved:0,local:10,local_reserved:0});
 console.log('PASS fully handed over multiple immutable handovers restored exactly once');
 const o3=await create(0);await hand(o3,'1');
 const zero=ok(await send('/orders/'+o3.order.invoiceId+'/returns',bodyFor(o3,0,'1')));
 assert.equal(zero.refundId,null);assert.equal(zero.recordedOnly,false);assert.equal(zero.refundAmountMinor,0);assert.equal(zero.creditMinor,200);
 assert.deepEqual(await stock(),{physical:10,reserved:0,local:10,local_reserved:0});
 console.log('PASS zero-paid physical return cancels due without inventing refund');
 const o4=await create(200);await hand(o4,'1');
 // Deliberately corrupt only synthetic original SALE-location linkage; ordinary role cannot rewrite.
 const move=(await db.query("SELECT id FROM stock_movements WHERE shop_id=$1 AND invoice_line_id=$2 AND kind='SALE'",[shop,o4.order.lineItems[0].id])).rows[0];
 // Mutate tamper fixture as superuser only; preserve production guards.
 const t=await db.connect();try{await t.query('BEGIN');await t.query("SET LOCAL session_replication_role='replica'");
 await t.query("UPDATE stock_movements SET location_id=NULL WHERE shop_id=$1 AND id=$2",[shop,move.id]);await t.query('COMMIT');}finally{t.release();}
 const denied=await send('/orders/'+o4.order.invoiceId+'/returns',bodyFor(o4,200,'1'));
 assert.equal(denied.statusCode,409,denied.body);assert.equal(denied.json().code,'G16_FULL_RETURN_ORIGINAL_SALE_MISMATCH');
 assert.deepEqual(await stock(),{physical:9,reserved:1,local:9,local_reserved:1});
 assert.equal((await db.query("SELECT count(*)::int n FROM invoice_order_returns WHERE shop_id=$1 AND invoice_id=$2",[shop,o4.order.invoiceId])).rows[0].n,0);
 assert.equal((await db.query("SELECT count(*)::int n FROM refund_records WHERE shop_id=$1 AND invoice_id=$2",[shop,o4.order.invoiceId])).rows[0].n,0);
 console.log('PASS mismatched SALE movement cannot post physical return; refund and line evidence rolled back');
 const acl=(await db.query("SELECT has_table_privilege('ozzyl_app','location_stock','UPDATE') app_write,has_function_privilege('ozzyl_app','g16_restore_original_full_tracked_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb)','EXECUTE') app_exec")).rows[0];
 assert.deepEqual(acl,{app_write:false,app_exec:true});
 const c=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1});
 try{const tx=await c.connect();try{
  const sql="SELECT public.g16_restore_original_full_tracked_return($1,$2,$3,$4,$5,1,NULL,$6,$7::jsonb)";
  const args=[shop,o.order.invoiceId,a.returnId,owner,createHash('sha256').update(token).digest('hex'),location,JSON.stringify(body.receivedItems)];
  await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  await assert.rejects(tx.query(sql,args),/G16_FULL_RETURN_ORDER_INVALID/);await tx.query('ROLLBACK');
  await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[randomUUID()]);
  await assert.rejects(tx.query(sql,args),/G16_FULL_RETURN_PRINCIPAL_DENIED/);await tx.query('ROLLBACK');
 }finally{tx.release();}}finally{await c.end();}
 console.log('PASS direct replay and cross-tenant call denied');
 console.log('A00_G16_FULL_TRACKED_RETURN 5/5 PASS');
 if(process.env.AGENT_D_MULTILOCATION_QA==='YES'){
  if(process.env.A00_FINAL_COMBINED_QA!=='YES') await db.query(await readFile(new URL('../sql/candidates/g16_original_multilocation_return_UNNUMBERED.sql',import.meta.url),'utf8'));
  ok(await send('/retail/cogs/opening-evidence',{productId:sku,physicalBaseUnits:'10',approvedAssetMinor:'400',affirmative:true,evidenceReference:'Synthetic multi-shelf valuation'}));
  const lines=[{description:'Multi QA PCS',quantity:'3',unitPriceMinor:100,productId:sku,requiresDelivery:true},
   {description:'Multi QA PCS',quantity:'2',unitPriceMinor:100,productId:sku,requiresDelivery:true}];
  const draft={sourceLocationId:location,lineSources:[{lineNo:2,sourceLocationId:shelf}],customer:{name:'Synthetic QA',phone:'01712345678'},
   lines,handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:[]};
  const balances=async()=> (await db.query(`SELECT l.location_id,l.physical_base::int physical,l.reserved_base::int reserved
   FROM location_stock l WHERE l.shop_id=$1 AND l.product_id=$2 ORDER BY l.location_id`,[shop,sku])).rows;
  const initial=await balances();
  for(const wrong of [{...draft,lineSources:[{lineNo:2,sourceLocationId:otherShelf}]},{...draft,lineSources:[{lineNo:3,sourceLocationId:shelf}]},
   {...draft,lines:[lines[0],{...lines[1],quantity:'5'}]}]){
   const res=await send('/orders',wrong);assert.ok(res.statusCode>=400&&res.statusCode<500,res.body);
   assert.deepEqual(await balances(),initial);
  }
  const un=ok(await send('/orders',draft));
  const claims=(await db.query("SELECT line_no,source_location_id,reserved_pieces::int n FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY line_no",[shop,un.order.invoiceId])).rows;
  assert.deepEqual(claims,[{line_no:1,source_location_id:location,n:3},{line_no:2,source_location_id:shelf,n:2}]);
  ok(await send('/orders/'+un.order.invoiceId+'/cancel',{reason:'Synthetic original reservation cancel'}));
  assert.deepEqual(await balances(),initial);
  console.log('PASS distinct original line allocation, invalid branch and insufficiency rollback, canonical cancellation');
  const paid=ok(await send('/orders',{...draft,initialPayments:[{amountMinor:150,method:'MANUAL_BANK',receivedOn:today,branchId:branch}]}));
  const [l1,l2]=paid.order.lineItems;
  ok(await send('/orders/'+paid.order.invoiceId+'/handovers',{items:[{invoiceLineId:l1.id,quantity:'1'},{invoiceLineId:l2.id,quantity:'2'}],handedOverOn:today}));
  const detail=ok(await send('/orders/'+paid.order.invoiceId));
  assert.equal(detail.g16FullReturnLocation,null);assert.equal(detail.g16FullReturnLineLocations.length,2);
  const path='/orders/'+paid.order.invoiceId+'/returns';
  const refund={scope:'FULL_RETURN',confirmed:true,reason:'Synthetic inspected original shelf receipt',expectedCreditMinor:500,refundAmountMinor:150,method:'MANUAL_BANK',branchId:refundBranch,
   receivedItems:[{invoiceLineId:l1.id,quantity:'1',inspected:true,returnLocationId:location},{invoiceLineId:l2.id,quantity:'2',inspected:true,returnLocationId:shelf}]};
  const prior=await balances();
  const wrong=await send(path,{...refund,receivedItems:[refund.receivedItems[0],{...refund.receivedItems[1],returnLocationId:location}]});
  assert.equal(wrong.statusCode,422,wrong.body);assert.deepEqual(await balances(),prior);
  const idem=randomUUID(),responses=await Promise.all([send(path,refund,idem),send(path,refund,idem)]);
  const result=ok(responses[0]);assert.equal(ok(responses[1]).returnId,result.returnId);
  assert.equal(result.physicalRestockedPieces,3);assert.deepEqual(result.releasedByProduct,[{productId:sku,pieces:2}]);
  assert.deepEqual(result.returnLineLocations,refund.receivedItems.map(l=>({invoiceLineId:l.invoiceLineId,returnLocationId:l.returnLocationId})));
  assert.deepEqual(await balances(),initial);
  assert.deepEqual((await db.query("SELECT on_hand_base::int physical,unknown_base::int unknown,known_asset_minor::int asset FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2",[shop,sku])).rows[0],{physical:10,unknown:0,asset:400});
  console.log('PASS multi-shelf partial handover then full original return, wrong shelf denied, replay and COGS parity');
  console.log('AGENT_D_MULTILOCATION 2/2 PASS');
  if(process.env.AGENT_D_EXPIRY_QA==='YES'){
   if(process.env.A00_FINAL_COMBINED_QA!=='YES') await db.query(await readFile(new URL('../sql/candidates/g16_original_reservation_expiry_UNNUMBERED.sql',import.meta.url),'utf8'));
   const eDraft={...draft,lines:[{...lines[0],quantity:'1'}],lineSources:undefined,reservationExpiresOn:today};
   const ex=ok(await send('/orders',eDraft));
   const exId=ex.order.invoiceId;
   const expiryBody={reason:'Original reservation deadline elapsed',expireReservation:true};
   assert.equal(ex.order.reservationExpiresOn,today);
   assert.equal(ex.order.reservationExpiryDue,false);
   assert.equal(ex.order.lineItems[0].sourceLocationId,location);
   assert.equal((await send('/orders/'+exId+'/cancel',expiryBody)).statusCode,409);
   assert.equal((await send('/orders',{...eDraft,reservationExpiresOn:'2000-01-01'})).statusCode,422);
   assert.ok((await send('/orders',{...eDraft,initialPayments:[{amountMinor:10,method:'MANUAL_BANK',receivedOn:today,branchId:branch}]})).statusCode>=400);
   const batchOrders=[ok(await send('/orders',eDraft)),ok(await send('/orders',eDraft))];
   const batchIds=batchOrders.map(o=>o.order.invoiceId);
   const protectedOrder=ok(await send('/orders',eDraft));
   const protectedId=protectedOrder.order.invoiceId;
   ok(await send('/orders/'+protectedId+'/payments',{amountMinor:10,method:'MANUAL_BANK',receivedOn:today,branchId:branch}));
   const acl=(await db.query("SELECT has_column_privilege('ozzyl_app','invoices','reservation_expires_on','UPDATE') app_update,has_function_privilege('ozzyl_app','g16_set_original_reservation_expiry(uuid,uuid,uuid,text,date)','EXECUTE') app_exec")).rows[0];
   assert.deepEqual(acl,{app_update:false,app_exec:true});
   const probe=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1});
   try{const p=await probe.connect();try{
    await p.query('BEGIN');await p.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
    const old=ok(await send('/orders',{...eDraft,reservationExpiresOn:undefined}));
    await p.query("UPDATE invoices SET updated_at=now() WHERE shop_id=$1 AND id=$2",[shop,old.order.invoiceId]);
    await assert.rejects(p.query('SELECT public.g16_set_original_reservation_expiry($1,$2,$3,$4,$5::date)',
      [shop,old.order.invoiceId,owner,createHash('sha256').update(token).digest('hex'),today]),/G16_EXPIRY_ORIGINAL_SOURCE_INVALID/);
    await p.query('ROLLBACK');
   }finally{p.release();}}finally{await probe.end();}

   // Disposable fixture clock simulation, only the explicitly listed test invoices.
   const clock=await db.connect();try{
    await clock.query('BEGIN');
    await clock.query('ALTER TABLE invoices DISABLE TRIGGER g16_original_expiry_guard');
    await clock.query("UPDATE invoices SET reservation_expires_on=((now() AT TIME ZONE 'Asia/Dhaka')::date-1) WHERE shop_id=$1 AND id=ANY($2::uuid[])",[shop,[exId,protectedId,...batchIds]]);
    await clock.query('ALTER TABLE invoices ENABLE TRIGGER g16_original_expiry_guard');
    await clock.query('COMMIT');
   }catch(e){await clock.query('ROLLBACK');throw e;}finally{clock.release();}
   const queue=ok(await send('/orders?attention=RESERVATION_EXPIRED'));
   assert.ok(queue.items.some((o:any)=>o.invoiceId===exId));assert.ok(!queue.items.some((o:any)=>o.invoiceId===protectedId));
   const idem=randomUUID(),release=await Promise.all([send('/orders/'+exId+'/cancel',expiryBody,idem),send('/orders/'+exId+'/cancel',expiryBody,idem)]);
   assert.deepEqual(release.map(r=>ok(r).order.status),['VOIDED','VOIDED']);
   assert.equal(ok(release[0]).order.lineItems[0].reservedPieces,0);
   assert.ok(ok(release[0]).audit.some((a:any)=>a.action==='ORDER_CANCELLED'&&a.reservationExpired&&a.expiresOn!==today));
   assert.equal((await send('/orders/'+protectedId+'/cancel',expiryBody)).statusCode,409);
   assert.equal((await db.query("SELECT count(*)::int n FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action='ORDER_CANCELLED' AND detail->>'reservationExpired'='true'",[shop,exId])).rows[0].n,1);
   assert.equal((await db.query("SELECT count(*)::int n FROM line_location_reservations WHERE shop_id=$1 AND invoice_id=$2",[shop,protectedId])).rows[0].n,1);
   console.log('PASS explicit immutable expiry, early and paid denial, queue, exact concurrent original release and audit');
   console.log('AGENT_D_EXPIRY 1/1 PASS');
   // Owner-selected atomic batch, exact original dates, no duplicate posting.
   const batchPath='/order-tracking/expire-reservations',pastDay=queue.items.find((o:any)=>o.invoiceId===exId).reservationExpiresOn;
   const batchBody={confirmed:true,reason:'Owner reviewed exact expired reservation batch',orders:batchIds.map(invoiceId=>({invoiceId,expiresOn:pastDay}))};
   const exact=async()=> (await db.query(`SELECT i.id,i.status,p.stock_on_hand::int physical,p.reserved_pieces::int reserved,l.reserved_pieces::int line_reserved
      FROM invoices i JOIN invoice_lines l ON l.shop_id=i.shop_id AND l.invoice_id=i.id
      JOIN catalog_products p ON p.shop_id=l.shop_id AND p.id=l.product_id WHERE i.shop_id=$1 AND i.id=ANY($2::uuid[]) ORDER BY i.id`,[shop,batchIds])).rows;
   const before=await exact();assert.equal(before.length,2);assert.ok(before.every(x=>x.status==='POSTED'&&x.line_reserved===1));
   const cashier=randomUUID(),cashierToken=randomUUID()+randomUUID();
   await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Expiry QA cashier','synthetic',now())",[cashier,cashier+'@example.invalid']);
   await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shop,cashier]);
   await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(cashierToken).digest('hex'),cashier]);
   for(const cookie of ['ozzyl_session='+cashierToken,'ozzyl_session=invalid']){
     const denied=await http.inject({method:'POST',url:'/api/shops/'+shop+batchPath,remoteAddress:'10.232.1.1',headers:{cookie,'x-ozzyl-client':'1','idempotency-key':randomUUID()},payload:batchBody});
     assert.ok([401,403].includes(denied.statusCode),denied.body);assert.deepEqual(await exact(),before);
   }
   assert.ok(queue.items.filter((o:any)=>batchIds.includes(o.invoiceId)).every((o:any)=>o.reservationExpiryEligible===true));
   for(const bad of [
     {...batchBody,confirmed:false},
     {...batchBody,orders:[batchBody.orders[0],batchBody.orders[0]]},
     {...batchBody,orders:[batchBody.orders[0],{invoiceId:randomUUID(),expiresOn:pastDay}]},
     {...batchBody,orders:[batchBody.orders[0],{invoiceId:protectedId,expiresOn:pastDay}]},
     {...batchBody,orders:[{...batchBody.orders[0],expiresOn:today},batchBody.orders[1]]}
   ]){const denial=await send(batchPath,bad);assert.ok(denial.statusCode>=400&&denial.statusCode<500,denial.body);assert.deepEqual(await exact(),before);}
   const batchKey=randomUUID(),batchPair=await Promise.all([send(batchPath,batchBody,batchKey),send(batchPath,{...batchBody,orders:[...batchBody.orders].reverse()},batchKey)]);
   const [first,second]=batchPair.map(ok);assert.deepEqual([first.replayed,second.replayed].sort(),[false,true]);
   assert.deepEqual(first.released,second.released);assert.deepEqual(first.released.map((r:any)=>r.invoiceId).sort(),[...batchIds].sort());
   assert.ok(first.released.every((r:any)=>r.status==='VOIDED'&&r.expiresOn===pastDay));assert.equal(first.moneyPosted,false);assert.equal(first.stockQuantityChanged,false);
   const after=await exact();assert.ok(after.every((r,i)=>r.line_reserved===0&&r.status==='VOIDED'&&r.physical===before[i].physical&&r.reserved===before[i].reserved-2));
   assert.equal((await send(batchPath,batchBody)).statusCode,409);
   assert.equal((await db.query(`SELECT count(*)::int n FROM audit_events WHERE shop_id=$1 AND target_id=ANY($2::uuid[]) AND action='ORDER_CANCELLED' AND detail->>'reservationExpired'='true'`,[shop,batchIds])).rows[0].n,2);
   assert.equal((await db.query(`SELECT count(*)::int n FROM invoice_payments WHERE shop_id=$1 AND invoice_id=ANY($2::uuid[])`,[shop,batchIds])).rows[0].n,0);
   assert.ok(!ok(await send('/orders?attention=RESERVATION_EXPIRED')).items.some((o:any)=>batchIds.includes(o.invoiceId)));
   console.log('PASS owner batch original releases: exact dates, foreign/paid/duplicate denial, whole-batch rollback, reordered concurrent replay, no money or stock change');
  }
 }
}finally{if(app)await app.close();await db.end();}
