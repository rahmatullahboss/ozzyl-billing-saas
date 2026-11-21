/** Real original HTTP writes on the existing isolated combined candidate PG18. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {readFile} from 'node:fs/promises';
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','GITHUB_ACTIONS'])
 if(process.env[key])throw Error('EXISTING_TARGET_DENIED '+key);
if(process.env.NODE_ENV==='production'||process.env.A00_COMBINED_DISPOSABLE_QA!=='YES')throw Error('DISPOSABLE_QA_REQUIRED');
const port=process.env.G16_QA_PORT;
if(!port||!/^55\d{3}$/.test(port))throw Error('DISPOSABLE_PORT_REQUIRED');
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_URL:'postgres://ozzyl_app@'+target,DATABASE_OWNER_URL:'postgres://postgres@'+target,
 G16_DATABASE_URL:'postgres://g16_writer@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true'});
const db=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:3});
const [shop,owner,branch,location,product,settlementBranch]=Array.from({length:6},()=>randomUUID());
const token=randomUUID()+randomUUID();
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
try{
 const proof=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger,to_regclass('public.electronics_serial_pack_memberships') pack")).rows[0];
 assert.equal(proof.db,'g16qa');assert.equal(Math.floor(proof.v/10000),18);assert.equal(proof.ledger,87);assert.ok(proof.pack);
 const installed=(await db.query("SELECT to_regprocedure('public.g16_confirm_original_supplier_cash(uuid,uuid,text,uuid,uuid,uuid)') IS NOT NULL AS ready")).rows[0].ready;
 if(!installed)await db.query(await readFile(new URL('../sql/candidates/g16_original_supplier_cash_settlement_UNNUMBERED.sql',import.meta.url),'utf8'));
 const acl=(await db.query("SELECT has_function_privilege('ozzyl_app','public.g16_confirm_original_supplier_cash(uuid,uuid,text,uuid,uuid,uuid)','EXECUTE') AS app,pg_has_role('ozzyl_app','ozzyl_g16_supplier_cash_writer','USAGE') AS member")).rows[0];
 assert.deepEqual(acl,{app:true,member:false});
 // Explicit synthetic initial stock provenance; not a claim of production opening certification.
 const tx=await db.connect();
 try{
  await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Order QA','synthetic',now())",[owner,owner+'@example.invalid']);
  await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Order QA',$3,now()+interval '30 days')",[shop,'orderqa-'+shop.slice(0,13),owner]);
  await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,owner]);
  await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),owner]);
  await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'MAIN','Main branch',$3),($1,$4,'CASH','Cash settlement branch',$3)",[shop,branch,owner,settlementBranch]);
  await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'SALE','Sale shelf','SALEABLE',$4)",[shop,location,branch,owner]);
  await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,'Synthetic PCS',100,true,true,10,0)",[shop,product]);
  await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,10,0)",[shop,location,product]);
  await tx.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'CUTOVER',$4,0,10,10,0,0,0,$5)",[shop,location,product,randomUUID(),owner]);
  await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-opening','qa-opening')",[shop]);
  await tx.query('COMMIT');
 }catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}
 const {buildApp}=await import('../src/app.js');app=await buildApp();const http=app;await http.ready();
 const today=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
 let seq=0;
 const send=(path:string,body?:object,key=randomUUID())=>http.inject({method:body?'POST':'GET',url:'/api/shops/'+shop+path,remoteAddress:'10.232.0.'+(++seq),headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key},...(body?{payload:body}:{})});
 const ok=(r:{statusCode:number;body:string;json:()=>any})=>{assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);return r.json();};
 const supplier=ok(await send('/suppliers',{name:'Return QA Supplier'})).supplier;
 const draft=ok(await send('/purchases',{supplierId:supplier.id,reference:'QA return',lines:[{productId:product,packageLabel:'Box',packQuantity:'5',contentQuantity:'2',unitCostMinor:100}]}));
 const po=draft.orderId;
 ok(await send('/purchases/'+po+'/confirm',{}));
 const poDetail=ok(await send('/purchases/'+po)).order;
 const grn=ok(await send('/purchases/'+po+'/receipts',{destinationLocationId:location,lines:[{purchaseOrderLineId:poDetail.lines[0].purchaseOrderLineId,receivePacks:'5'}]}));
 const ap=grn.payableId;
 const payables=ok(await send('/purchases/'+po+'/payables')).payables;
 const receiptLine=payables.find((p:any)=>p.payableId===ap).lines[0].receiptLineId;
 const path='/purchase-payables/'+ap+'/returns', paymentPath='/purchase-payables/'+ap+'/payments';
 const originalReturn={purchaseReceiptLineId:receiptLine,returnBaseUnits:'2',reason:'Synthetic original return'};
 const a=ok(await send(path,originalReturn));assert.equal(a.apOffsetMinor,'100');
 const shift=ok(await send('/cash-shifts/open',{openingFloatMinor:'250',branchId:settlementBranch})).shiftId;
 const physicalCash={shiftId:shift,confirmed:true};
 const available=ok(await send('/purchases/'+po+'/payables'));
 assert.equal(available.cashSettlementEnabled,true);assert.ok(available.cashShifts.some((s:any)=>s.id===shift&&s.branchId===settlementBranch));
 const unacceptable=await send(paymentPath,{amountMinor:300,method:'CASH',reference:'Insufficient drawer',physicalCash});
 assert.equal(unacceptable.statusCode,409,unacceptable.body);
 assert.equal((await db.query("SELECT count(*)::int n FROM purchase_supplier_payments WHERE shop_id=$1 AND payable_id=$2",[shop,ap])).rows[0].n,0,'AP source rolls back when drawer cannot pay');
 assert.equal((await send(paymentPath,{amountMinor:100,method:'MANUAL_BANK',reference:'Not a cash event',physicalCash})).statusCode,422);
 const wrongShift=await send(paymentPath,{amountMinor:100,method:'CASH',physicalCash:{shiftId:randomUUID(),confirmed:true}});
 assert.equal(wrongShift.statusCode,409,wrongShift.body);
 const manual=ok(await send(paymentPath,{amountMinor:100,method:'MANUAL_BANK',reference:'Manual bank evidence only'}));
 assert.equal(manual.drawerPosted,undefined);assert.equal(manual.recordedOnly,true);
 const actual={amountMinor:200,method:'CASH',reference:'Cash paid in person',physicalCash};
 const key=randomUUID(),pair=await Promise.all([send(paymentPath,actual,key),send(paymentPath,actual,key)]);
 assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join('\n'));
 const paid=ok(pair[0]);assert.equal(paid.cashSettlement.eventId,ok(pair[1]).cashSettlement.eventId);
 assert.equal(paid.remainingDueMinor,'100');assert.equal(paid.cashSettlement.branchId,settlementBranch);
 assert.equal(paid.cashSettlement.actorUserId,owner);assert.equal(paid.cashSettlement.cashierUserId,owner);
 assert.equal(paid.cashSettlement.amountMinor,'200');assert.equal(paid.bankPosted,false);assert.equal(paid.drawerPosted,true);
 const shiftInfo=ok(await send('/cash-shifts/'+shift));assert.equal(shiftInfo.shift.expectedCashMinor,'50');
 console.log('PASS supplier payable actual cash and concurrent replay, manual bank remains unverified, insufficient and wrong shift rollback');
 // Original receipt return credit 200: first offsets AP 100; remaining 100 becomes refund claim.
 const ret=ok(await send(path,{...originalReturn,returnBaseUnits:'4'}));
 assert.equal(ret.apOffsetMinor,'100');assert.equal(ret.refundReceivableMinor,'100');
 const refundPath='/supplier-refund-receivables/'+ret.refundReceivableId+'/receipts';
 const refund={amountMinor:'60',method:'CASH',reference:'Cash returned in person',receivedAt:new Date().toISOString(),physicalCash};
 const rk=randomUUID(),refundPair=await Promise.all([send(refundPath,refund,rk),send(refundPath,refund,rk)]);
 assert.deepEqual(refundPair.map(x=>x.statusCode).sort(),[200,201],refundPair.map(x=>x.body).join('\n'));
 const received=ok(refundPair[0]);assert.equal(received.cashSettlement.eventId,ok(refundPair[1]).cashSettlement.eventId);
 assert.equal(received.remainingRefundDueMinor,'40');assert.equal(received.cashSettlement.amountMinor,'60');
 assert.equal(received.cashSettlement.branchId,settlementBranch);assert.equal(received.drawerPosted,true);
 assert.equal(ok(await send('/cash-shifts/'+shift)).shift.expectedCashMinor,'110');
 const receiptProof=(await db.query(`SELECT d.event_kind,d.amount_minor::text minor,d.supplier_payment_id,d.supplier_refund_receipt_id,d.branch_id,d.actor_user_id,d.cashier_user_id FROM cash_drawer_events d WHERE d.shop_id=$1 AND d.shift_id=$2 ORDER BY d.recorded_at,d.id`,[shop,shift])).rows;
 assert.deepEqual(receiptProof,[{event_kind:'CASH_PAID_OUT',minor:'200',supplier_payment_id:paid.paymentId,supplier_refund_receipt_id:null,branch_id:settlementBranch,actor_user_id:owner,cashier_user_id:owner},{event_kind:'CASH_TOPUP',minor:'60',supplier_payment_id:null,supplier_refund_receipt_id:received.refundReceiptId,branch_id:settlementBranch,actor_user_id:owner,cashier_user_id:owner}]);
 const originalHistory=ok(await send('/purchases/'+po+'/payables')).payables.find((x:any)=>x.payableId===ap).settlementHistory;
 assert.equal(originalHistory.length,3);
 assert.equal(originalHistory.find((x:any)=>x.sourceId===manual.paymentId).drawerEventId,null);
 assert.equal(originalHistory.find((x:any)=>x.sourceId===paid.paymentId).drawerEventId,paid.cashSettlement.eventId);
 assert.equal(originalHistory.find((x:any)=>x.sourceId===received.refundReceiptId).drawerEventId,received.cashSettlement.eventId);
 const reporting=ok(await send('/reports/branch-summary?branchId='+settlementBranch+'&from='+today+'&to='+today)).financePeriod;
 assert.equal(reporting.supplierCashEvidenceAvailable,true);
 assert.deepEqual(reporting.events.find((x:any)=>x.kind==='SUPPLIER_CASH_PAID').branch,{count:'1',minor:'200'});
 assert.deepEqual(reporting.events.find((x:any)=>x.kind==='SUPPLIER_CASH_RECEIVED').branch,{count:'1',minor:'60'});
 const shiftEvents=ok(await send('/cash-shifts/'+shift)).events;
 assert.ok(shiftEvents.some((x:any)=>x.supplierPaymentId===paid.paymentId));
 assert.ok(shiftEvents.some((x:any)=>x.supplierRefundReceiptId===received.refundReceiptId));
 console.log('PASS cash supplier refund receipt original linkage, no duplicate AP credit or drawer evidence; original receipt and branch report parity');
 const finalRefund={...refund,amountMinor:'40',reference:'Remaining supplier cash',receivedAt:new Date().toISOString()};
 const [close,finish]=await Promise.all([send('/cash-shifts/'+shift+'/close',{countedCashMinor:'150',closingNote:'Concurrent supplier receipt close'}),send(refundPath,finalRefund)]);
 const closed=ok(close);
 assert.ok([201,409].includes(finish.statusCode),finish.body);
 assert.equal(closed.expectedCashMinor,finish.statusCode===201?'150':'110');
 const savedCount=(await db.query("SELECT count(*)::int n FROM purchase_supplier_refund_receipts WHERE shop_id=$1 AND receivable_id=$2",[shop,ret.refundReceivableId])).rows[0].n;
 assert.equal(savedCount,finish.statusCode===201?2:1);
 if(finish.statusCode===409){
   const next=ok(await send('/cash-shifts/open',{openingFloatMinor:'110',branchId:settlementBranch})).shiftId;
   const done=ok(await send(refundPath,{...finalRefund,physicalCash:{shiftId:next,confirmed:true}}));
   assert.equal(done.remainingRefundDueMinor,'0');assert.equal(ok(await send('/cash-shifts/'+next)).shift.expectedCashMinor,'150');
 }
 console.log('PASS concurrent supplier receipt/shift close serializes, no stranded supplier receipt');
 const client=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1});
 try{const c=await client.connect();try{
 await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
 await assert.rejects(c.query("SELECT public.g16_confirm_original_supplier_cash($1,$2,$3,$4,$5,NULL)",[shop,owner,createHash('sha256').update(token).digest('hex'),shift,paid.paymentId]),/G16_SUPPLIER_CASH_SOURCE_UNPROVEN/);
 await c.query('ROLLBACK');
 await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
 await assert.rejects(c.query("INSERT INTO cash_drawer_events(shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,amount_minor,reason,branch_id,supplier_payment_id) VALUES($1,$2,$3,$3,'CASH_PAID_OUT',200,'Synthetic forgery',$4,$5)",[shop,shift,owner,settlementBranch,paid.paymentId]));
 await c.query('ROLLBACK');
 }finally{c.release();}}finally{await client.end();}
 console.log('PASS direct replay and forged source rejected');
 console.log('AGENT_C_SUPPLIER_CASH_HTTP 4/4 PASS');
}finally{if(app)await app.close();await db.end();}
