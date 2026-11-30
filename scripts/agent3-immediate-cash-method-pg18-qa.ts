/** Disposable PG18 only. Tests original immediate POS cash-method reclassification. */
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import pg from 'pg';
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])
 if(process.env[k])throw Error('EXISTING_DATABASE_DENIED_'+k);
if(process.env.NODE_ENV==='production'||process.env.AGENT3_IMMEDIATE_DISPOSABLE_QA!=='YES'||
 !/^55\d{3}$/.test(process.env.G16_QA_PORT??''))throw Error('DISPOSABLE_PG18_ONLY');
const review232=process.env.A00_232_ORIGINAL_CASH_QA==='YES';
if(review232)assert.equal(process.env.A00_COMBINED_DISPOSABLE_QA,'YES');
const expectedLedger=review232?232:87;
const target='127.0.0.1:'+process.env.G16_QA_PORT+'/g16qa';
const admin=new pg.Client({connectionString:'postgres://postgres@'+target});
const [shop,foreignShop,owner,cashier,foreignOwner,branch]=Array.from({length:6},()=>randomUUID());
const ownerToken=randomUUID()+randomUUID(),cashierToken=randomUUID()+randomUUID();
const today=new Date(Date.now()+21600000).toISOString().slice(0,10);
const location=randomUUID(),product=randomUUID();
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|null=null;
try{
 await admin.connect();
 const schema=(await admin.query("SELECT current_database() AS db,current_setting('server_version_num')::int AS pg,(SELECT count(*)::int FROM schema_migrations) AS migrations,to_regprocedure('public.g16_post_original_cash_payment_adjustment(uuid,uuid,uuid,uuid,uuid,text,bigint,text,uuid,bigint,boolean)') IS NOT NULL AS ready")).rows[0];
 assert.deepEqual([schema.db,Math.floor(schema.pg/10000),schema.migrations,schema.ready],['g16qa',18,expectedLedger,true]);
  if(review232){
   const names=['213_agent6_forward_agent3_original_cash_payment_reclassification.sql','214_agent6_forward_agent3_immediate_cash_method_successor.sql'];
   const ledger=(await admin.query("SELECT filename FROM schema_migrations WHERE filename=ANY($1::text[]) ORDER BY filename",[names])).rows.map(r=>r.filename);
   assert.deepEqual(ledger,names);
  }
 for(const [id,token] of [[owner,ownerToken],[cashier,cashierToken],[foreignOwner,randomUUID()+randomUUID()]]){
  await admin.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Retail Cash QA','qa',now())",[id,id+'@example.invalid']);
  await admin.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 days')",[createHash('sha256').update(token).digest('hex'),id]);
 }
 await admin.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Retail Cash QA',$3,now()+interval '30 days'),($4,$5,'Foreign',$6,now()+interval '30 days')",
  [shop,'a3-im-'+shop.slice(0,8),owner,foreignShop,'a3-im-'+foreignShop.slice(0,8),foreignOwner]);
 await admin.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true),($4,$5,'OWNER',true)",
  [shop,owner,cashier,foreignShop,foreignOwner]);
 await admin.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'MAIN','Retail original branch',$3)",[shop,branch,owner]);
 await admin.query('BEGIN');
 await admin.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
 await admin.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'SALE','Retail sale shelf','SALEABLE',$4)",[shop,location,branch,owner]);
 await admin.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,'Retail cash item',100,true,true,10,0)",[shop,product]);
 await admin.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,10,0)",[shop,location,product]);
 await admin.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'CUTOVER',$4,0,10,10,0,0,0,$5)",[shop,location,product,randomUUID(),owner]);
 await admin.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa','qa')",[shop]);
 await admin.query('COMMIT');
 process.env.NODE_ENV='test';
 Object.assign(process.env,{DATABASE_URL:'postgres://ozzyl_app@'+target,
  DATABASE_OWNER_URL:'postgres://postgres@'+target,CASH_REFUND_DATABASE_URL:'postgres://g16_fin_refund_qa@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true'});
 const {buildApp}=await import('../src/app.js');app=await buildApp();await app.ready();
 const send=(url:string,payload?:unknown,key=randomUUID(),token=ownerToken,s=shop)=>app!.inject({
  method:payload===undefined?'GET':'POST',url:'/api/shops/'+s+url,
  remoteAddress:'10.240.0.2',
  headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key},
  ...(payload===undefined?{}:{payload})
 });
 const success=(r:{statusCode:number;body:string;json:()=>any})=>{
  assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);return r.json();
 };
 const opened=success(await send('/cash-shifts/open',{openingFloatMinor:'0',branchId:branch}));
 const shift=opened.shiftId as string;
 const add=async(n:number,method:'CASH'|'MANUAL_BANK',amount:number)=>{
  const invoice=randomUUID(),payment=randomUUID();
  await admin.query("INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,tracked_order,issue_branch_id,status) VALUES($1,$2,$3,$4,$5,$5,false,$6,'POSTED')",[invoice,shop,n,owner,amount,branch]);
  await admin.query("INSERT INTO invoice_payments(id,shop_id,invoice_id,method,amount_minor,collected_branch_id,received_by,received_at,received_on,reference) VALUES($1,$2,$3,$4,$5,$6,$7,clock_timestamp(),$8,'ORIGINAL_RETAIL_QA')",
   [payment,shop,invoice,method,amount,branch,owner,today]);
  if(method==='CASH')await admin.query("INSERT INTO cash_drawer_events(shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,amount_minor,invoice_payment_id,branch_id) VALUES($1,$2,$3,$3,'CASH_SALE',$4,$5,$6)",[shop,shift,owner,amount,payment,branch]);
  return {invoice,payment};
 };
 const path=(invoice:string)=>'/orders/'+invoice+'/payment-correction-review';
 const preview=async(invoice:string,payment:string,amountMinor:number,targetMethod?:'CASH'|'MANUAL_BANK'|'MANUAL_MOBILE')=>{
  const body={paymentId:payment,amountMinor,reason:'Owner witnessed original retail method attribution error',...(targetMethod?{targetMethod}:{})};
  const r=await send(path(invoice)+'/preview',body);return {response:r,body};
 };
 const cash=await add(996001,'CASH',200);
 const sources=success(await send('/bills/'+cash.invoice+'/cash-correction-sources'));
 assert.equal(sources.available,true);assert.equal(sources.historyComplete,true);
 assert.equal(sources.sources.length,1);assert.equal(sources.sources[0].paymentId,cash.payment);
 assert.equal(sources.sources[0].remainingMinor,'200');
 assert.equal((await send('/bills/'+cash.invoice+'/cash-correction-sources',undefined,randomUUID(),cashierToken)).statusCode,403);
 const cross=await send('/bills/'+cash.invoice+'/cash-correction-sources',undefined,randomUUID(),ownerToken,foreignShop);
 assert.ok([403,404].includes(cross.statusCode),cross.body);
 assert.equal((await preview(cash.invoice,cash.payment,20)).response.statusCode,409,
  'immediate standalone amount correction must not create uncollectable due');
 const a=await preview(cash.invoice,cash.payment,200,'MANUAL_MOBILE'),aq=success(a.response);
 assert.equal(aq.invoiceType,'IMMEDIATE_RETAIL');assert.equal(aq.hypotheticalDueMinor,'0');
 const ar=success(await send(path(cash.invoice),{...a.body,snapshotDigest:aq.snapshotDigest,reviewOnly:true}));
 const post=(invoice:string,id:string,digest:string,observedCashMinor:string,key=randomUUID(),token=ownerToken)=>
  send(path(invoice)+'/'+id+'/post-cash',{snapshotDigest:digest,cashShiftId:shift,
   observedCashMinor,confirmedCashReconciliation:true},key,token);
 assert.equal((await post(cash.invoice,ar.reviewId,aq.snapshotDigest,'0',randomUUID(),cashierToken)).statusCode,403);
 assert.equal((await post(cash.invoice,ar.reviewId,aq.snapshotDigest,'1')).statusCode,409);
 const key=randomUUID(),p1=success(await post(cash.invoice,ar.reviewId,aq.snapshotDigest,'0',key));
 assert.equal(p1.status,'POSTED_CASH_METHOD_RECLASSIFICATION');assert.equal(p1.netPaidMinor,'200');
 assert.equal(p1.physicalCashDisbursed,false);assert.equal(p1.externalReversalExecuted,false);
 const replay=success(await post(cash.invoice,ar.reviewId,aq.snapshotDigest,'0',key));
 assert.equal(replay.replayed,true);assert.equal(replay.drawerEventId,p1.drawerEventId);
 assert.ok([409,422].includes((await post(cash.invoice,ar.reviewId,aq.snapshotDigest,'0')).statusCode));
 const first=(await admin.query("SELECT i.paid_minor::text paid,(SELECT SUM(amount_minor)::text FROM invoice_payments WHERE shop_id=i.shop_id AND invoice_id=i.id) net,(SELECT count(*)::int FROM cash_drawer_events WHERE shop_id=i.shop_id AND invoice_payment_id=$3 AND event_kind='CASH_RECORD_CORRECTION') correction FROM invoices i WHERE i.shop_id=$1 AND i.id=$2",[shop,cash.invoice,p1.compensatingPaymentId])).rows[0];
 assert.deepEqual(first,{paid:'200',net:'200',correction:1});
 const sourceAfter=success(await send('/bills/'+cash.invoice+'/cash-correction-sources'));
 assert.equal(sourceAfter.available,true);assert.equal(sourceAfter.sources.length,0);
 const bank=await add(996002,'MANUAL_BANK',80);
 const b=await preview(bank.invoice,bank.payment,80,'CASH'),bq=success(b.response);
 const br=success(await send(path(bank.invoice),{...b.body,snapshotDigest:bq.snapshotDigest,reviewOnly:true}));
 const p2=success(await post(bank.invoice,br.reviewId,bq.snapshotDigest,'80'));
 assert.equal(p2.status,'POSTED_CASH_METHOD_RECLASSIFICATION');assert.equal(p2.netPaidMinor,'80');
 const event=(await admin.query("SELECT event_kind,amount_minor::text AS minor FROM cash_drawer_events WHERE shop_id=$1 AND invoice_payment_id=$2",[shop,p2.reclassifiedPaymentId])).rows[0];
 assert.deepEqual(event,{event_kind:'CASH_SALE',minor:'80'});
 const counts=success(await send('/cash-shifts/'+shift));
 assert.equal(counts.shift.expectedCashMinor,'80');
 assert.equal(counts.shift.collectedCashMinor,'80');
 const methods=await admin.query("SELECT invoice_id,method,SUM(amount_minor)::text AS minor FROM invoice_payments WHERE shop_id=$1 AND invoice_id=ANY($2::uuid[]) GROUP BY invoice_id,method",[shop,[cash.invoice,bank.invoice]]);
 const sum=(invoice:string,method:string)=>methods.rows.find(r=>r.invoice_id===invoice&&r.method===method)?.minor??'0';
 assert.equal(sum(cash.invoice,'CASH'),'0');assert.equal(sum(cash.invoice,'MANUAL_MOBILE'),'200');
 assert.equal(sum(bank.invoice,'CASH'),'80');assert.equal(sum(bank.invoice,'MANUAL_BANK'),'0');
 const effective=await admin.query("SELECT p.invoice_id,p.id,(p.amount_minor+COALESCE((SELECT SUM(c.amount_minor) FROM invoice_payments c WHERE c.shop_id=p.shop_id AND c.invoice_id=p.invoice_id AND c.g16_correction_source_payment_id=p.id),0))::text AS effective FROM invoice_payments p WHERE p.shop_id=$1 AND p.invoice_id=ANY($2::uuid[]) AND p.amount_minor>0",[shop,[cash.invoice,bank.invoice]]);
 assert.equal(effective.rows.filter(x=>x.invoice_id===cash.invoice&&BigInt(x.effective)>0n).length,1);
 assert.equal(effective.rows.filter(x=>x.invoice_id===bank.invoice&&BigInt(x.effective)>0n).length,1);
 assert.equal(effective.rows.reduce((n,x)=>n+BigInt(x.effective),0n),280n);
 // Real original immediate checkout and inspected full refund AFTER recorded CASH reclassification.
 // This verifies two surviving payment sources without refunding the reversed cash source.
 success(await send('/retail/cogs/opening-evidence',{productId:product,physicalBaseUnits:'10',approvedAssetMinor:'400',affirmative:true,evidenceReference:'Synthetic inspected valuation'}));
 const retail=success(await send('/bills',{sourceLocationId:location,
   customer:{name:'Cash source refund QA',phone:'01712345678'},
   lines:[{description:'Retail cash item',quantity:'1',unitPriceMinor:100,productId:product}],
   payments:[{method:'CASH',amountMinor:40},{method:'MANUAL_BANK',amountMinor:60}]}));
 const paidRows=(await admin.query("SELECT id,method,amount_minor::text minor FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2",[shop,retail.id])).rows;
 assert.equal(paidRows.length,2);
 const originalCash=paidRows.find(p=>p.method==='CASH');
 assert.ok(originalCash);assert.equal(originalCash.minor,'40');
 const retailPreview=await preview(retail.id,originalCash.id,40,'MANUAL_MOBILE');
 const retailQuote=success(retailPreview.response);
 const retailReview=success(await send(path(retail.id),{...retailPreview.body,snapshotDigest:retailQuote.snapshotDigest,reviewOnly:true}));
 const retailPost=success(await post(retail.id,retailReview.reviewId,retailQuote.snapshotDigest,'80'));
 assert.equal(retailPost.netPaidMinor,'100');
 const refundContext=success(await send('/bills/'+retail.id+'/refund-context'));
 assert.equal(refundContext.eligible,true);assert.equal(refundContext.allocationRequired,true);
 assert.deepEqual(refundContext.originalPayments.map((x:any)=>[x.method,x.amountMinor]).sort(),
  [['MANUAL_BANK',60],['MANUAL_MOBILE',40]]);
 const line=(await admin.query("SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2",[shop,retail.id])).rows[0].id;
 const refund=success(await send('/bills/'+retail.id+'/refund',
  {confirmed:true,reason:'Inspected original source fully refunded',method:'MANUAL_BANK',
   expectedAmountMinor:100,branchId:branch,
   receivedItems:[{invoiceLineId:line,returnLocationId:location,inspected:true}]}));
 assert.equal(refund.paymentAllocationStatus,'COMPLETE');
 assert.deepEqual(refund.paymentAllocations.map((a:any)=>a.amountMinor).sort((a:number,b:number)=>a-b),[40,60]);
 assert.equal(refund.paymentAllocations.some((a:any)=>a.paymentId===originalCash.id),false);
 const readback=success(await send('/bills/'+retail.id+'/refund'));
 assert.equal(readback.paymentAllocationStatus,'COMPLETE');
 assert.deepEqual(readback.paymentAllocations,refund.paymentAllocations);
 const physical=(await admin.query("SELECT p.stock_on_hand::text AS product,s.physical_base::text AS location FROM catalog_products p JOIN location_stock s ON s.shop_id=p.shop_id AND s.product_id=p.id WHERE p.shop_id=$1 AND p.id=$2 AND s.location_id=$3",[shop,product,location])).rows[0];
 assert.deepEqual(physical,{product:'10',location:'10'});
 const linked=(await admin.query("SELECT COALESCE(SUM(a.amount_minor),0)::text AS minor,COUNT(*)::int AS sources FROM g16_refund_payment_allocations a WHERE a.shop_id=$1 AND a.refund_id=$2",[shop,refund.id])).rows[0];
 assert.deepEqual(linked,{minor:'100',sources:2});
 const report=success(await send('/reports/branch-summary?branchId='+branch+'&from='+today+'&to='+today));
 assert.equal(report.finance.cashCollectionRecordedMinor,'80');
 assert.equal(report.finance.cashDrawerCollectedMinor,'80');
 console.log('PASS original immediate multi-payment CASH reclassification -> inspected full refund, exact surviving source allocations and readback');
 const noPayout=(await admin.query("SELECT count(*)::int n FROM cash_refund_payouts WHERE shop_id=$1",[shop])).rows[0].n;
 assert.equal(noPayout,0);
  // Original mixed-tender checkout -> inspected recorded refund -> witnessed
  // FULL physical CASH payout. Each is a distinct original-source event.
  const sale=success(await send('/bills',{sourceLocationId:location,
    customer:{name:'Mixed original refund QA',phone:'01712345678'},
    lines:[{description:'Retail cash item',quantity:'1',unitPriceMinor:100,productId:product}],
    payments:[{method:'CASH',amountMinor:40},{method:'MANUAL_BANK',amountMinor:60}]}));
  const lineId=(await admin.query('SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',[shop,sale.id])).rows[0].id;
  const cashRefund=success(await send('/bills/'+sale.id+'/refund',{
    confirmed:true,reason:'Physically inspected entire mixed-tender refund',
    expectedAmountMinor:100,method:'CASH',branchId:branch,cashShiftId:shift,
    receivedItems:[{invoiceLineId:lineId,returnLocationId:location,inspected:true}]}));
  assert.equal(cashRefund.recordedOnly,true);
  assert.equal(cashRefund.externalReversalExecuted,false);
  assert.equal(cashRefund.paymentAllocationStatus,'COMPLETE');
  assert.deepEqual(cashRefund.paymentAllocations.map((a:any)=>a.amountMinor).sort((a:number,b:number)=>a-b),[40,60]);
  assert.equal((await admin.query('SELECT count(*)::int n FROM cash_refund_payouts WHERE shop_id=$1 AND refund_record_id=$2',[shop,cashRefund.id])).rows[0].n,0);
  const url='/cash-shifts/'+shift+'/refund-payouts';
  const payout={refundRecordId:cashRefund.id,amountMinor:'100',confirmed:true,
    reason:'Witnessed customer CASH handout counted',reference:null};
  assert.equal((await send(url,{...payout,amountMinor:'40'})).statusCode,409);
  assert.equal((await send(url,payout,randomUUID(),cashierToken)).statusCode,403);
  assert.equal((await send(url,payout,randomUUID(),ownerToken,foreignShop)).statusCode,403);
  const payoutKey=randomUUID();
  const paid=success(await send(url,payout,payoutKey));
  assert.equal(paid.cashPhysicallyDisbursed,true);
  assert.equal(paid.bankSettlementVerified,false);
  assert.equal(paid.expensePosted,false);
  assert.equal(paid.amountMinor,'100');
  const payoutReplay=success(await send(url,payout,payoutKey));
  assert.equal(payoutReplay.replayed,true);
  assert.equal(payoutReplay.payoutId,paid.payoutId);
  assert.equal((await send(url,payout)).statusCode,409);
  const payoutEvents=(await admin.query(
    "SELECT p.amount_minor::text amount,e.event_kind,e.amount_minor::text drawer "+
    "FROM cash_refund_payouts p JOIN cash_drawer_events e ON e.shop_id=p.shop_id AND e.id=p.id "+
    "WHERE p.shop_id=$1 AND p.refund_record_id=$2",[shop,cashRefund.id])).rows;
  assert.deepEqual(payoutEvents,[{amount:'100',event_kind:'CASH_REFUND',drawer:'100'}]);
  const reconciled=success(await send('/cash-shifts/'+shift));
  assert.equal(reconciled.shift.expectedCashMinor,'20');
  const status=success(await send('/cash-refunds/physical-status'));
  assert.equal(status.refunds.find((x:any)=>x.refundRecordId===cashRefund.id).cashPhysicallyDisbursed,true);
  assert.equal(status.bankSettlementVerified,false);
  const closed=success(await send('/cash-shifts/'+shift+'/close',{
    countedCashMinor:'20',closingNote:'Counted full mixed-source cash payout'}));
  assert.equal(closed.status,'CLOSED');
  assert.equal(closed.expectedCashMinor,'20');
  assert.equal(closed.varianceMinor,'0');
  // Both actual original retail checkouts are fully inspected and restored.
  // Their signed COGS/physical movement pairs must conserve original WAC,
  // independently of whether money was recorded BANK, MOBILE or handed CASH.
  const costs=(await admin.query(
    "SELECT m.kind,count(*)::int AS n,COALESCE(sum(c.cost_minor),0)::text AS minor, "+
    "bool_and(c.unknown_reason IS NULL) AS known FROM stock_movements m "+
    "JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id "+
    "JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id "+
    "WHERE m.shop_id=$1 AND l.invoice_id=ANY($2::uuid[]) AND m.kind IN('SALE','REFUND') "+
    "GROUP BY m.kind ORDER BY m.kind",[shop,[retail.id,sale.id]])).rows;
  assert.deepEqual(costs,[
    {kind:'REFUND',n:2,minor:'80',known:true},
    {kind:'SALE',n:2,minor:'80',known:true}
  ],'WAC must be recovered exactly once for each fully returned original sale');
  const valuation=(await admin.query(
    "SELECT on_hand_base::text physical,known_asset_minor::text asset,unknown_base::text unknown "+
    "FROM cogs_product_valuations WHERE shop_id=$1 AND product_id=$2",[shop,product])).rows[0];
  assert.deepEqual(valuation,{physical:'10',asset:'400',unknown:'0'});
  const finance=success(await send('/reports/branch-summary?branchId='+branch+'&from='+today+'&to='+today));
  const operating=finance.financePeriod.shopOperatingResult;
  assert.equal(operating.auditedNetProfit,false);
  assert.equal(operating.bankSettlementIncluded,false);
  assert.equal(operating.verifiedSaleCogsMinor,'80');
  assert.equal(operating.verifiedRecoveredCogsMinor,'80');
  // The synthetic method-only legacy invoice fixtures intentionally lack
  // canonical sale lines. Their incomplete history must NOT be sold as profit.
  assert.equal(operating.coverage,'INCOMPLETE_UNKNOWN');
  assert.equal(operating.recordedOperatingResultMinor,null);
  console.log('PASS original physical sale/refund WAC 80/80, asset 400 restored; missing synthetic historical sale lines keep audited P/L UNKNOWN');
  console.log('PASS genuine mixed CASH/BANK original checkout, recorded refund, exact physical payout, owner/replay/shift close, no fake bank settlement');
 assert.equal((await admin.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,expectedLedger);
 console.log('PASS PG18 immediate CASH_SALE -> MANUAL_MOBILE, MANUAL_BANK -> CASH_SALE ; '+expectedLedger+' ledger unchanged');
  if(review232)console.log('A00_232_ORIGINAL_IMMEDIATE_CASH_METHOD_PASS');
 console.log('PASS owner/open shift/count proof, noncash original net, replay, duplicate, cashier denial, invalid count, amount-only fail-closed');
 console.log('PASS signed original source/drawer; recorded-only first refund and explicit physical CASH payout on second, no provider settlement fiction');
}finally{
 await app?.close().catch(()=>undefined);
 await admin.end().catch(()=>undefined);
}
