/** Agent C real HTTP event-date reconciliation on an already staged disposable A00 PG18. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {readFile} from 'node:fs/promises';
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])if(process.env[k])throw Error('EXISTING_TARGET_DENIED '+k);
if(process.env.NODE_ENV==='production'||process.env.A00_COMBINED_DISPOSABLE_QA!=='YES')throw Error('DISPOSABLE_QA_REQUIRED');
const port=process.env.G16_QA_PORT;assert.match(port??'',/^55\d{3}$/);
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_URL:'postgres://ozzyl_app@'+target,DATABASE_OWNER_URL:'postgres://postgres@'+target,G16_DATABASE_URL:'postgres://g16_writer@'+target,CASH_REFUND_DATABASE_URL:'postgres://g16_fin_refund_qa@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true'});
const db=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:3});
const [shop,owner,cashier,branch,otherBranch,location,product,legacyId,foreignShop,foreignOwner]=Array.from({length:10},()=>randomUUID());
const token=randomUUID()+randomUUID(),cashierToken=randomUUID()+randomUUID();
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
try{
 const proof=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger,to_regclass('public.g16_cash_shift_handover_receipts') handover")).rows[0];
 assert.equal(proof.db,'g16qa');assert.equal(Math.floor(proof.v/10000),18);assert.equal(proof.ledger,87);assert.ok(proof.handover);
 if(process.env.A00_FINAL_COMBINED_QA==='YES')assert.equal((await db.query("SELECT to_regprocedure('public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)') IS NOT NULL AS installed")).rows[0].installed,true,'combined installed original writer required');
 else await db.query(await readFile(new URL('../sql/candidates/g16_original_partial_tracked_return_UNNUMBERED.sql',import.meta.url),'utf8'));
 if(process.env.A00_FINAL_COMBINED_QA==='YES'||process.env.AGENT_C_ALLOC_PREINSTALLED==='YES'){
   const proof=(await db.query("SELECT to_regprocedure('public.g16_allocate_original_return_payment(uuid,uuid,uuid,uuid,text,jsonb)') IS NOT NULL AS installed,(SELECT relforcerowsecurity FROM pg_class WHERE oid=to_regclass('public.g16_refund_payment_allocations')) AS rls,has_table_privilege('ozzyl_app','public.g16_refund_payment_allocations','INSERT,UPDATE,DELETE') AS dml")).rows[0];
   assert.deepEqual(proof,{installed:true,rls:true,dml:false});
 }else await db.query(await readFile(new URL('../sql/candidates/g16_original_return_payment_allocation_UNNUMBERED.sql',import.meta.url),'utf8'));
 const payoutGuard=process.env.AGENT_C_PAYOUT_GUARD_QA==='YES';
 if(payoutGuard){
  if(process.env.A00_FINAL_COMBINED_QA==='YES')assert.ok((await db.query("SELECT to_regprocedure('public.g16_assert_cash_refund_principal(uuid,uuid,text,uuid,uuid)') AS installed")).rows[0].installed);
  else await db.query(await readFile(new URL('../sql/candidates/agent_c_g16_cash_refund_session_branch_UNNUMBERED.sql',import.meta.url),'utf8'));
 }
 const strictAllocation=process.env.AGENT_C_REQUIRED_ALLOCATION_QA==='YES';
 if(strictAllocation){
  if(process.env.A00_FINAL_COMBINED_QA==='YES')assert.ok((await db.query("SELECT to_regprocedure('public.g16_tracked_refund_allocation_required()') AS installed")).rows[0].installed);
  else if(!(await db.query("SELECT to_regprocedure('public.g16_tracked_refund_allocation_required()') IS NOT NULL AS ready")).rows[0].ready)await db.query(await readFile(new URL('../sql/candidates/agent_c_g16_required_tracked_refund_allocation_UNNUMBERED.sql',import.meta.url),'utf8'));
 }
 const tx=await db.connect();
 try{
 await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
 for(const [id,session] of [[owner,token],[cashier,cashierToken],[foreignOwner,randomUUID()+randomUUID()]]){
   await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Finance QA','synthetic',now())",[id,id+'@example.invalid']);
   await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(session).digest('hex'),id]);
 }
 await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Finance QA',$3,now()+interval '30 days'),($4,$5,'Other QA',$6,now()+interval '30 days')",[shop,'finqa-'+shop.slice(0,13),owner,foreignShop,'finqa-'+foreignShop.slice(0,13),foreignOwner]);
 await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true),($4,$5,'OWNER',true)",[shop,owner,cashier,foreignShop,foreignOwner]);
 await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'MAIN','Main branch',$3),($1,$4,'REF','Other branch',$3)",[shop,branch,owner,otherBranch]);
 await tx.query("INSERT INTO branch_memberships(shop_id,branch_id,user_id,granted_by) VALUES($1,$2,$3,$4),($1,$5,$3,$4)",[shop,branch,cashier,owner,otherBranch]);
 await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'SALE','Sale shelf','SALEABLE',$4)",[shop,location,branch,owner]);
 await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,'Synthetic PCS',100,true,true,10,0)",[shop,product]);
 await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,10,0)",[shop,location,product]);
 await tx.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'CUTOVER',$4,0,10,10,0,0,0,$5)",[shop,location,product,randomUUID(),owner]);
 // Historic records deliberately lack attribution. Dhaka midnight boundary:
 // 18:00 UTC on November 19 = November 20 local, previous second belongs to November 19.
 await tx.query("INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,created_at) VALUES($1,$2,990001,$3,77,77,'2026-11-19T18:00:00Z'),($4,$2,990002,$3,88,0,'2026-11-19T17:59:59Z')",[legacyId,shop,owner,randomUUID()]);
 await tx.query("INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor,received_on,received_by) VALUES($1,$2,'MANUAL_BANK',77,'2026-11-20',$3)",[shop,legacyId,owner]);
 await tx.query("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,created_at) VALUES($1,990001,$2,9999,0,'2026-11-19T18:00:00Z')",[foreignShop,foreignOwner]);
 await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-opening','qa-opening')",[shop]);
 await tx.query('COMMIT');
 }catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}
 const {buildApp}=await import('../src/app.js');app=await buildApp();const http=app;await http.ready();
 const today=new Date(Date.now()+21600000).toISOString().slice(0,10);
 let seq=0;
 const send=(path:string,body?:object,key=randomUUID(),who=token)=>http.inject({method:body?'POST':'GET',url:'/api/shops/'+shop+path,remoteAddress:'10.234.0.'+(++seq),headers:{cookie:'ozzyl_session='+who,'x-ozzyl-client':'1','idempotency-key':key},...(body?{payload:body}:{})});
 const ok=(r:{statusCode:number;body:string;json:()=>any})=>{assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);return r.json();};
 const query=(b:string,f:string,t=f)=>'/reports/branch-summary?branchId='+b+'&from='+f+'&to='+t;
 const period=async(b:string,f:string,t=f)=>ok(await send(query(b,f,t))).financePeriod;
 const row=(x:any,k:string)=>{const r=x.events.find((e:any)=>e.kind===k);assert.ok(r,k);return r;};
 const hist=await period(branch,'2026-11-20');
 assert.deepEqual(row(hist,'INVOICE_ISSUED').unattributed,{count:'1',minor:'77'});
 assert.deepEqual(row(hist,'MANUAL_NONCASH_COLLECTION_RECORDED').shop,{count:'1',minor:'77'});
 assert.deepEqual(row(await period(branch,'2026-11-19'),'INVOICE_ISSUED').shop,{count:'1',minor:'88'});
 assert.equal((await send(query(branch,'2026-02-30'))).statusCode,422);
 assert.equal((await send(query(branch,today),undefined,randomUUID(),cashierToken)).statusCode,403);
 console.log('PASS historical NULL source, Dhaka boundary, tenant isolation and owner-only period');
 ok(await send('/retail/cogs/opening-evidence',{productId:product,physicalBaseUnits:'10',approvedAssetMinor:'400',affirmative:true,evidenceReference:'Synthetic inspected opening valuation'}));

 const o=ok(await send('/orders',{sourceLocationId:location,customer:{name:'Partial QA',phone:'01712345678'},
 lines:[{description:'Synthetic PCS',quantity:'4',unitPriceMinor:100,productId:product,requiresDelivery:true}],
 handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:[{amountMinor:200,method:'MANUAL_BANK',receivedOn:today,branchId:branch}]}));
 const id=o.order.invoiceId,line=o.order.lineItems[0].id;
 ok(await send('/orders/'+id+'/handovers',{items:[{invoiceLineId:line,quantity:'2'}],handedOverOn:today}));
 ok(await send('/orders/'+id+'/payments',{amountMinor:100,method:'MANUAL_BANK',receivedOn:today,branchId:otherBranch}));
 const path='/orders/'+id+'/returns';
 const base={scope:'PARTIAL_ITEMS',confirmed:true,reason:'Synthetic inspected partial return',expectedCreditBeforeMinor:0,expectedCreditMinor:100,refundAmountMinor:0,returnLocationId:location,items:[{invoiceLineId:line,quantity:'1',receivedQuantity:'1',inspected:true,restockable:true}]};
 assert.equal(ok(await send('/orders/'+id)).g16PartialReturnEnabled,true);
 assert.equal((await send(path,{...base,returnLocationId:randomUUID()})).statusCode,422);
 const k=randomUUID();
 const pair=await Promise.all([send(path,base,k),send(path,base,k)]);
 const a=ok(pair[0]);assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201]);assert.equal(a.returnId,ok(pair[1]).returnId);
 assert.equal(a.dueMinor,0);assert.equal(a.effects[0].restockedPieces,1);
 assert.equal((await send(path,base)).statusCode,409);
 const cancel={...base,expectedCreditBeforeMinor:100,expectedCreditMinor:100,refundAmountMinor:100,method:'MANUAL_BANK',branchId:otherBranch,items:[{invoiceLineId:line,quantity:'1',receivedQuantity:'0',inspected:false,restockable:false}]};
 const original=ok(await send('/orders/'+id));assert.equal(original.g16RefundAllocation.available,true);const [p1,p2]=original.payments;
 if(strictAllocation){
   const ambiguous=await send(path,cancel);
   assert.equal(ambiguous.statusCode,422,ambiguous.body);
   assert.equal(ambiguous.json().code,'G16_REFUND_ALLOCATION_SELECTION_REQUIRED');
   assert.equal(ok(await send('/orders/'+id)).order.refundedMinor,0);
 }
 assert.equal(p1.amountMinor,200);assert.equal(p2.amountMinor,100);
 assert.equal((await send(path,{...cancel,refundPaymentAllocations:[{paymentId:randomUUID(),amountMinor:100}]})).statusCode,422);
 assert.equal((await send(path,{...cancel,refundPaymentAllocations:[{paymentId:p1.id,amountMinor:99}]})).statusCode,422);
 const configured={...cancel,refundPaymentAllocations:[{paymentId:p1.id,amountMinor:100}]};
 const pair2=await Promise.all([send(path,configured,'payment-allocation-qa-key'),send(path,configured,'payment-allocation-qa-key')]);assert.deepEqual(pair2.map(x=>x.statusCode).sort(),[200,201]);
 const b=ok(pair2[0]);assert.deepEqual(b.refundPaymentAllocations,configured.refundPaymentAllocations);assert.equal(b.effects[0].releasedPieces,1);assert.equal(b.refundBranchId,otherBranch);
 const last={...cancel,expectedCreditBeforeMinor:200,expectedCreditMinor:200,refundAmountMinor:200,items:[{invoiceLineId:line,quantity:'2',receivedQuantity:'1',inspected:true,restockable:true}]};
 assert.equal((await send(path,{...last,refundPaymentAllocations:[{paymentId:p1.id,amountMinor:200}]})).statusCode,422);
 const interim=ok(await send('/orders/'+id));
 assert.equal(interim.order.refundedMinor,100);
 assert.equal(interim.g16RefundAllocation.sources.find((x:any)=>x.paymentId===p1.id).remainingMinor,'100');
 assert.equal(interim.g16RefundAllocation.history.length,1);
 const c=ok(await send(path,{...last,refundPaymentAllocations:[{paymentId:p1.id,amountMinor:100},{paymentId:p2.id,amountMinor:100}]}));assert.equal(c.refundPaymentAllocations.length,2);assert.equal(c.status,'REFUNDED');assert.equal(c.allReturned,true);assert.equal(c.cumulativeRefundMinor,300);assert.equal(c.dueMinor,0);
 const stock=(await db.query("SELECT p.stock_on_hand::int physical,p.reserved_pieces::int reserved,l.physical_base::int local,l.reserved_base::int local_reserved FROM catalog_products p JOIN location_stock l ON l.shop_id=p.shop_id AND l.product_id=p.id WHERE p.shop_id=$1 AND p.id=$2",[shop,product])).rows[0];
 assert.deepEqual(stock,{physical:10,reserved:0,local:10,local_reserved:0});
 const reports=await period(otherBranch,today);assert.equal(row(reports,'MANUAL_NONCASH_REFUND_RECORDED').branch.minor,'300');
 const value=(await db.query("SELECT known_asset_minor::int asset,unknown_base::int unknown FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2",[shop,product])).rows[0];assert.deepEqual(value,{asset:400,unknown:0});
 console.log('PASS repeated inspected partial return, stale/replay, subsequent paid terminal return, exact stock/COGS and refund branch');
 const shift=ok(await send('/cash-shifts/open',{openingFloatMinor:'500',branchId:otherBranch})).shiftId;
 const o2=ok(await send('/orders',{sourceLocationId:location,customer:{name:'Cash refund QA',phone:'01712345678'},
 lines:[{description:'Synthetic PCS',quantity:'2',unitPriceMinor:100,productId:product,requiresDelivery:true}],
 handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:[{amountMinor:200,method:'CASH',receivedOn:today,branchId:otherBranch,cashShiftId:shift}]}));
 const id2=o2.order.invoiceId,line2=o2.order.lineItems[0].id;
 const bearer=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1});
 try{const c=await bearer.connect();try{
   await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
   await c.query("INSERT INTO invoice_order_partial_returns(shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason) VALUES($1,$2,$3,100,100,'Forged header QA')",[shop,id2,owner]);
   await assert.rejects(c.query('COMMIT'),/G16_PARTIAL_RETURN_HEADER_INCOMPLETE/);
   await c.query('ROLLBACK');
   await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
   await assert.rejects(c.query("SELECT public.g16_apply_original_partial_return($1,$2,$3,$4,$5,1,NULL,'[]'::jsonb)",[shop,id, a.returnId,owner,createHash('sha256').update(token).digest('hex')]),/G16_PARTIAL_RETURN_INVOICE_INVALID/);
   await c.query('ROLLBACK');
 }finally{c.release();}}finally{await bearer.end();}
 const cashReturn={scope:'PARTIAL_ITEMS',confirmed:true,reason:'Cancel reserved paid items',expectedCreditBeforeMinor:0,expectedCreditMinor:100,refundAmountMinor:100,method:'CASH',branchId:otherBranch,cashShiftId:shift,items:[{invoiceLineId:line2,quantity:'1',receivedQuantity:'0',inspected:false,restockable:false}]};
 const cash=ok(await send('/orders/'+id2+'/returns',{...cashReturn,refundPaymentAllocations:[{paymentId:o2.payments[0].id,amountMinor:100}]}));
 assert.equal(ok(await send('/cash-shifts/'+shift)).shift.expectedCashMinor,'700');
 const payoutPath='/cash-shifts/'+shift+'/refund-payouts',payout={refundRecordId:cash.refundId,amountMinor:'100',confirmed:true,reason:'Actual cash returned',reference:'QA cash receipt'};
 if(payoutGuard){
   const c=new pg.Client({connectionString:process.env.CASH_REFUND_DATABASE_URL});await c.connect();
   const auth='SELECT public.g16_assert_cash_refund_principal($1,$2,$3,NULL,NULL)';
   const hash=createHash('sha256').update(token).digest('hex');
   const original='SELECT * FROM confirm_physical_cash_refund($1,$2,$3,$4,$5,$6,$7)';
   const args=[shop,cash.refundId,shift,owner,'100','QA original payout','QA'];
   try{
     await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
     await assert.rejects(c.query(original,args),/G16_CASH_REFUND_PRINCIPAL_DENIED/);
     await c.query('ROLLBACK');
     await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
     await c.query("SELECT set_config('app.g16_cash_refund_session_hash',$1,true)",['0'.repeat(64)]);
     await assert.rejects(c.query(original,args),/G16_CASH_REFUND_SESSION_REVOKED/);
     await c.query('ROLLBACK');
     await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
     await c.query(auth,[shop,owner,hash]);
     const revoker=await db.connect();
     try{await revoker.query('BEGIN');await revoker.query("SET LOCAL lock_timeout='100ms'");
       await assert.rejects(revoker.query('DELETE FROM sessions WHERE token_hash=$1',[hash]),(e:any)=>e.code==='55P03');
       await revoker.query('ROLLBACK');
     }finally{revoker.release();}
     await c.query('ROLLBACK');
   }finally{await c.end();}
   const standard=new pg.Client({connectionString:process.env.DATABASE_URL});await standard.connect();
   try{await standard.query('BEGIN');await standard.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
     await assert.rejects(standard.query(auth,[shop,owner,hash]),(e:any)=>e.code==='42501');
     await standard.query('ROLLBACK');
   }finally{await standard.end();}
   assert.equal(ok(await send('/cash-shifts/'+shift)).shift.expectedCashMinor,'700');
 }
 const pk=randomUUID(),p=await Promise.all([send(payoutPath,payout,pk),send(payoutPath,payout,pk)]);
 assert.deepEqual(p.map(x=>x.statusCode).sort(),[200,201],p.map(x=>x.body).join(';'));
 assert.equal(ok(p[0]).payoutId,ok(p[1]).payoutId);
 assert.equal(ok(await send('/cash-shifts/'+shift)).shift.expectedCashMinor,'600');
 const closed=ok(await send('/cash-shifts/'+shift+'/close',{countedCashMinor:'600',closingNote:'Verified physical close',handoverToUserId:cashier}));
 assert.equal(closed.expectedCashMinor,'600');
 const successor=ok(await send('/cash-shifts/open',{openingFloatMinor:'600',branchId:otherBranch,handoverFromShiftId:shift},randomUUID(),cashierToken));
 assert.equal(ok(await send('/cash-shifts/'+successor.shiftId,undefined,randomUUID(),cashierToken)).shift.expectedCashMinor,'600');
 const handover=(await db.query("SELECT accepted_by,destination_shift_id FROM g16_cash_shift_handover_receipts WHERE shop_id=$1 AND source_shift_id=$2",[shop,shift])).rows[0];
 assert.deepEqual(handover,{accepted_by:cashier,destination_shift_id:successor.shiftId});
 console.log('PASS independently authenticated successor shift accepts exactly the counted physical cash');
 console.log('PASS forged header and replay denied, cash obligation distinct from physical payout, concurrent payout replay and closing reconciliation');
 const closedDetail=ok(await send('/orders/'+id));
 assert.equal(closedDetail.g16RefundAllocation.available,false);assert.equal(closedDetail.g16RefundAllocation.history.length,3);
 assert.ok(closedDetail.g16RefundAllocation.sources.every((x:any)=>x.remainingMinor==='0'));
 const full=ok(await send('/orders',{sourceLocationId:location,customer:{name:'Full allocation QA',phone:'01712345678'},
 lines:[{description:'Synthetic PCS',quantity:'1',unitPriceMinor:100,productId:product,requiresDelivery:true}],
 handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:[{amountMinor:100,method:'MANUAL_BANK',receivedOn:today,branchId:branch}]}));
 const fullId=full.order.invoiceId;
 const fullRefund=ok(await send('/orders/'+fullId+'/returns',{scope:'FULL_UNDELIVERED',confirmed:true,reason:'Original paid cancellation',expectedCreditMinor:100,refundAmountMinor:100,method:'MANUAL_BANK',branchId:otherBranch,refundPaymentAllocations:[{paymentId:full.payments[0].id,amountMinor:100}]}));
 assert.equal(fullRefund.status,'REFUNDED');assert.equal(fullRefund.refundPaymentAllocations[0].paymentId,full.payments[0].id);
 const unlinked=ok(await send('/orders/'+id2));
 assert.equal(unlinked.g16RefundAllocation.historyComplete,true);assert.equal(unlinked.g16RefundAllocation.sources[0].remainingMinor,'100');
 const old=ok(await send('/orders/'+id2+'/returns',{...cashReturn,expectedCreditBeforeMinor:100,branchId:branch,method:'MANUAL_BANK',cashShiftId:undefined}));
 assert.equal(old.status,'REFUNDED');
 const unproven=ok(await send('/orders/'+id2));
 assert.equal(unproven.g16RefundAllocation.historyComplete,strictAllocation);assert.equal(unproven.g16RefundAllocation.unallocatedRefundMinor,strictAllocation?'0':'100');
 if(strictAllocation)assert.deepEqual(old.refundPaymentAllocations,[{paymentId:o2.payments[0].id,amountMinor:100}]);
 const links=(await db.query("SELECT payment_id,sum(amount_minor)::int amount FROM g16_refund_payment_allocations WHERE shop_id=$1 AND invoice_id=$2 GROUP BY payment_id ORDER BY amount DESC",[shop,id])).rows;
 assert.deepEqual(links,[{payment_id:p1.id,amount:200},{payment_id:p2.id,amount:100}]);
 assert.equal((await db.query("SELECT has_table_privilege('ozzyl_app','g16_refund_payment_allocations','INSERT,UPDATE,DELETE') AS allowed")).rows[0].allowed,false);
 console.log('PASS original payment allocation, exact partial/terminal amounts, cross-branch, no duplicate, rejected foreign and excess; physical payout separate');
 console.log('PASS owner read history, exact paid cancellation and allocation coverage');
 if(strictAllocation){
   const split=ok(await send('/orders',{sourceLocationId:location,customer:{name:'Exact all-source QA',phone:'01712345678'},
     lines:[{description:'Synthetic PCS',quantity:'1',unitPriceMinor:100,productId:product,requiresDelivery:true}],
     handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:[{amountMinor:60,method:'MANUAL_BANK',receivedOn:today,branchId:branch},{amountMinor:40,method:'MANUAL_MOBILE',receivedOn:today,branchId:otherBranch}]}));
   const splitBody={scope:'FULL_UNDELIVERED',confirmed:true,reason:'Exact total of original split payments',expectedCreditMinor:100,refundAmountMinor:100,method:'MANUAL_BANK',branchId:otherBranch};
   const splitPath='/orders/'+split.order.invoiceId+'/returns',splitKey=randomUUID();
   const attempts=await Promise.all([send(splitPath,splitBody,splitKey),send(splitPath,splitBody,splitKey)]);
   assert.deepEqual(attempts.map(x=>x.statusCode).sort(),[200,201],attempts.map(x=>x.body).join(';'));
   const receipt=ok(attempts[0]);
   assert.deepEqual(receipt.refundPaymentAllocations.sort((a:any,b:any)=>a.paymentId.localeCompare(b.paymentId)),split.payments.map((p:any)=>({paymentId:p.id,amountMinor:p.amountMinor})).sort((a:any,b:any)=>a.paymentId.localeCompare(b.paymentId)));
   assert.deepEqual(ok(attempts[1]).refundPaymentAllocations,receipt.refundPaymentAllocations);
   const direct=new pg.Client({connectionString:process.env.DATABASE_URL});await direct.connect();
   try{
     // Force just the new constraint inside a disposable rollback-only
     // transaction to prove the original refund row cannot escape unlinked.
     await direct.query('BEGIN');await direct.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
     const inv=ok(await send('/orders',{sourceLocationId:location,customer:{name:'Unlinked guard QA',phone:'01712345678'},
       lines:[{description:'Synthetic PCS',quantity:'1',unitPriceMinor:100,productId:product,requiresDelivery:true}],
       handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:[{amountMinor:100,method:'MANUAL_BANK',receivedOn:today,branchId:branch}]}));
     await direct.query("INSERT INTO refund_records(shop_id,invoice_id,actor_user_id,original_cashier_user_id,amount_minor,method,reason,refund_branch_id) VALUES($1,$2,$3,$3,100,'MANUAL_BANK','QA rollback only',$4)",[shop,inv.order.invoiceId,owner,branch]);
     await assert.rejects(direct.query('SET CONSTRAINTS g16_tracked_refund_allocation_complete_guard IMMEDIATE'),/G16_TRACKED_REFUND_ALLOCATION_REQUIRED/);
   }finally{await direct.query('ROLLBACK');await direct.end();}
   console.log('PASS mandatory tracked refund allocation: no ambiguous auto-selection, single source and full split exact, direct unlinked write rejected');
 }
 // Real competing original collection, independently confirmed physical payout,
 // and close against one shift. Each successful event must be included exactly
 // once in the immutable closing snapshot, no matter which request wins.
 const competingShift=ok(await send('/cash-shifts/open',{openingFloatMinor:'500',branchId:otherBranch})).shiftId;
 const competing=ok(await send('/orders',{sourceLocationId:location,customer:{name:'Concurrent settlement QA',phone:'01712345678'},
 lines:[{description:'Synthetic PCS',quantity:'2',unitPriceMinor:100,productId:product,requiresDelivery:true}],
 handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:[{amountMinor:100,method:'CASH',receivedOn:today,branchId:otherBranch,cashShiftId:competingShift}]}));
 const competingId=competing.order.invoiceId;
 const refunded=ok(await send('/orders/'+competingId+'/returns',{...cashReturn,cashShiftId:competingShift,items:[{invoiceLineId:competing.order.lineItems[0].id,quantity:'1',receivedQuantity:'0',inspected:false,restockable:false}],refundPaymentAllocations:[{paymentId:competing.payments[0].id,amountMinor:100}]}));
 const collect={amountMinor:100,method:'CASH',receivedOn:today,branchId:otherBranch,cashShiftId:competingShift};
 const payoutBody={refundRecordId:refunded.refundId,amountMinor:'100',confirmed:true,reason:'Concurrent physical refund',reference:'QA physical refund'};
 if(payoutGuard){
   // Revoking the actual drawer cashier's branch grant blocks payout even when
   // the initiating owner is authorized. No cash effect on either drawer.
   const admin=await db.connect();try{
     await admin.query('BEGIN');await admin.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
     await admin.query("UPDATE branch_memberships SET active=false,revoked_at=now() WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3",[shop,otherBranch,cashier]);
     await admin.query('COMMIT');
     const d=await send('/cash-shifts/'+successor.shiftId+'/refund-payouts',payoutBody);
     assert.equal(d.statusCode,403,d.body);
     assert.equal((await db.query("SELECT count(*)::int n FROM cash_refund_payouts WHERE shop_id=$1 AND refund_record_id=$2",[shop,refunded.refundId])).rows[0].n,0);
   }finally{
     await admin.query('BEGIN');await admin.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
     await admin.query("UPDATE branch_memberships SET active=true,revoked_at=NULL WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3",[shop,otherBranch,cashier]);
     await admin.query('COMMIT');admin.release();
   }
   assert.equal(ok(await send('/cash-shifts/'+successor.shiftId)).shift.expectedCashMinor,'600');
   console.log('PASS restricted payout session lock, missing/revoked session denial, ordinary app function denial, revoked actual drawer grant and no cash mutation');
 }
 const collectionKey=randomUUID(),payoutKey=randomUUID(),closeKey=randomUUID();
 const [collectResult,payoutResult,closeResult]=await Promise.all([
  send('/orders/'+competingId+'/payments',collect,collectionKey),
  send('/cash-shifts/'+competingShift+'/refund-payouts',payoutBody,payoutKey),
  send('/cash-shifts/'+competingShift+'/close',{countedCashMinor:'600',closingNote:'Concurrent close QA'},closeKey)
 ]);
 const isSuccess=(r:{statusCode:number})=>r.statusCode>=200&&r.statusCode<300;
 for(const r of [collectResult,payoutResult,closeResult])assert.ok(isSuccess(r)||[403,409,422].includes(r.statusCode),r.body);
 const actual=600+(isSuccess(collectResult)?100:0)-(isSuccess(payoutResult)?100:0);
 const finalClose=isSuccess(closeResult)?ok(closeResult):ok(await send('/cash-shifts/'+competingShift+'/close',{countedCashMinor:String(actual),closingNote:'Reconciled QA close'}));
 assert.equal(finalClose.expectedCashMinor,String(actual));
 const identity=(await db.query("SELECT count(*) FILTER(WHERE event_kind='CASH_COLLECTION')::int collections,count(*) FILTER(WHERE event_kind='CASH_REFUND')::int payouts FROM cash_drawer_events WHERE shop_id=$1 AND shift_id=$2",[shop,competingShift])).rows[0];
 assert.equal(identity.collections,isSuccess(collectResult)?2:1);
 assert.equal(identity.payouts,isSuccess(payoutResult)?1:0);
 const end=ok(await send('/orders/'+competingId));
 assert.equal(end.order.dueMinor,isSuccess(collectResult)?0:100);
 assert.equal(end.g16RefundAllocation.history.length,1);
 const denied=await send('/orders/'+competingId+'/payments',collect);
 assert.ok(!isSuccess(denied),denied.body);
 const latePayout=await send('/cash-shifts/'+competingShift+'/refund-payouts',payoutBody);
 assert.ok(!isSuccess(latePayout),latePayout.body);
 console.log('PASS concurrent collection, physical payout and close: exact committed ledger, closed shift denial and no duplicate allocation');
 if(payoutGuard){
   const originShift=ok(await send('/cash-shifts/open',{openingFloatMinor:'200',branchId:branch})).shiftId;
   const cross=ok(await send('/orders',{sourceLocationId:location,customer:{name:'Cross branch payout QA',phone:'01712345678'},
     lines:[{description:'Synthetic PCS',quantity:'1',unitPriceMinor:100,productId:product,requiresDelivery:true}],
     handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:[{amountMinor:100,method:'MANUAL_BANK',receivedOn:today,branchId:branch}]}));
   const obligation=ok(await send('/orders/'+cross.order.invoiceId+'/returns',{scope:'FULL_UNDELIVERED',confirmed:true,reason:'Cross branch cash obligation QA',expectedCreditMinor:100,refundAmountMinor:100,method:'CASH',branchId:branch,cashShiftId:originShift,refundPaymentAllocations:[{paymentId:cross.payments[0].id,amountMinor:100}]}));
   const actualBody={refundRecordId:obligation.refundId,amountMinor:'100',confirmed:true,reason:'Cash physically paid at other branch'};
   const beforeA=await period(branch,today),beforeB=await period(otherBranch,today);
   const dest='/cash-shifts/'+successor.shiftId+'/refund-payouts',key=randomUUID();
   const actual=ok(await send(dest,actualBody,key));
   assert.equal(ok(await send(dest,actualBody,key)).payoutId,actual.payoutId);
   assert.equal((await send(dest,actualBody)).statusCode,409);
   const actualProof=(await db.query(`SELECT r.refund_branch_id,d.branch_id,d.cashier_user_id,d.amount_minor::text minor
      FROM cash_refund_payouts p JOIN refund_records r ON r.shop_id=p.shop_id AND r.id=p.refund_record_id
      JOIN cash_drawer_events d ON d.shop_id=p.shop_id AND d.id=p.id WHERE p.shop_id=$1 AND p.id=$2`,[shop,actual.payoutId])).rows[0];
   assert.deepEqual(actualProof,{refund_branch_id:branch,branch_id:otherBranch,cashier_user_id:cashier,minor:'100'});
   const afterA=await period(branch,today),afterB=await period(otherBranch,today);
   assert.deepEqual(row(afterA,'CASH_REFUND_RECORDED').branch,row(beforeA,'CASH_REFUND_RECORDED').branch);
   const drawer=(x:any)=>BigInt(row(x,'DRAWER_REFUND_DISBURSED').branch.minor);
   assert.equal(drawer(afterA)-drawer(beforeA),0n);assert.equal(drawer(afterB)-drawer(beforeB),100n);
   assert.equal(ok(await send('/cash-shifts/'+originShift)).shift.expectedCashMinor,'200');
   assert.equal(ok(await send('/cash-shifts/'+successor.shiftId)).shift.expectedCashMinor,'500');
   console.log('PASS original refund obligation at A and independent physical cash payout at B by active authorized drawer custodian, exact report and replay');
 }
 const groups=7+(payoutGuard?2:0)+(strictAllocation?1:0);
 console.log('AGENT_C_REFUND_ALLOCATION_HTTP '+groups+'/'+groups+' PASS');
}finally{if(app)await app.close();await db.end();}
