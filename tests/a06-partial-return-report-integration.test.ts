import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';

/** A06-owned read-only reporting acceptance on the exact A01 027 contract.
 * All synthetic writes are isolated to random disposable localhost PG.
 */
test('A06 + A01 migration 027: repeated partial credits/refunds reconcile in CSV, customer, receipt, outstanding and snapshots',
  {timeout:65000},async t=>{
  const {config}=await import('../src/config.js');
  const url=new URL(config.databaseUrl),ownerUrl=new URL(config.ownerUrl);
  if(config.production||process.env.OZZYL_INTEGRATION_QA!=='1'||
    !/^ozzyl_r08_qa_[0-9a-f]{16}$/.test(url.pathname.slice(1))||
    url.hostname!=='127.0.0.1'||url.port!=='55492'||url.username!=='ozzyl_app'||
    ownerUrl.hostname!=='127.0.0.1'||ownerUrl.port!=='55492'||ownerUrl.username!=='ozzyl_owner'||
    ownerUrl.pathname!==url.pathname){
    t.skip('A06 partial-return reporting test requires verified disposable localhost PostgreSQL');return;
  }
  const {buildApp}=await import('../src/app.js');
  const {scopedTx,pool}=await import('../src/db.js');
  const owner=new pg.Client({connectionString:config.ownerUrl});
  await owner.connect();
  const exists=await owner.query("SELECT to_regclass('public.invoice_order_partial_returns') AS table_name");
  if(!exists.rows[0].table_name){await owner.end();t.skip('Migration 027 absent: execute on A01+ A06 combined candidate');return;}
  const app=await buildApp();
  t.after(async()=>{await app.close();await owner.end();await pool.end();});
  async function makeActor(label:string,role:'OWNER'|'CASHIER',shop?:string){
    const id=randomUUID(),shopId=shop??randomUUID(),token=randomUUID()+randomUUID();
    await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!A06 ONLY!',now())",
      [id,id+'@example.invalid',label]);
    if(!shop)await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '7 days')",
      [shopId,'a06-partial-'+id,label,id]);
    await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,$3,true)",
      [shopId,id,role]);
    await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
      [createHash('sha256').update(token).digest('hex'),id]);
    return {id,shopId,cookie:'ozzyl_session='+token};
  }
  const A=await makeActor('A06 A','OWNER'),B=await makeActor('A06 B','OWNER');
  const C=await makeActor('A06 cashier','CASHIER',A.shopId);
  const send=(who:typeof A,method:'GET'|'POST',path:string,body?:object,key?:string,shop=A.shopId)=>
    app.inject({method,url:'/api/shops/'+shop+path,payload:body,headers:{
      cookie:who.cookie,'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})
    }});
  const day1='2026-10-28',day2='2026-10-29',day3='2026-10-30';
  const today=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
  async function product(name:string,price:number,stock:number){
    const r=await send(A,'POST','/products',{name,unitPriceMinor:price,active:true,
      trackStock:true,initialStockPieces:stock});
    assert.equal(r.statusCode,201,r.body);
    return r.json().id as string;
  }
  async function order(name:string,phone:string,productId:string,quantity:string,unitPriceMinor:number,
      paidMinor:number,discount=0){
    const r=await send(A,'POST','/orders',{
      customer:{name,phone},lines:[{description:name,quantity,unitPriceMinor,productId,requiresDelivery:true}],
      ...(discount?{discount:{mode:'FIXED',amountMinor:discount}}:{}),
      handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,
      ...(paidMinor?{initialPayments:[{method:'CASH',amountMinor:paidMinor,receivedOn:today}]}:{initialPayments:[]})
    },randomUUID());
    assert.equal(r.statusCode,201,r.body);
    return {invoiceId:r.json().order.invoiceId as string,lineId:r.json().order.lineItems[0].id as string,
      customerId:(await owner.query('SELECT customer_id FROM invoices WHERE shop_id=$1 AND id=$2',
        [A.shopId,r.json().order.invoiceId])).rows[0].customer_id as string};
  }
  const name='A06 partial product',pid=await product(name,10000,10);
  const o=await order(name,'01712345678',pid,'5',10000,20000,2500);
  await owner.query("UPDATE invoices SET created_at='2026-10-28T11:00:00+06:00' WHERE id=$1 AND shop_id=$2",
    [o.invoiceId,A.shopId]);
  await owner.query("UPDATE invoice_payments SET received_on=$3::date WHERE invoice_id=$1 AND shop_id=$2",
    [o.invoiceId,A.shopId,day1]);
  const handover=await send(A,'POST','/orders/'+o.invoiceId+'/handovers',{
    handedOverOn:today,items:[{invoiceLineId:o.lineId,quantity:'3'}]},randomUUID());
  assert.equal(handover.statusCode,200,handover.body);
  const route='/orders/'+o.invoiceId+'/returns';
  const makeReturn=(quantity:string,receivedQuantity:string,credit:number,refund:number,prior:number)=>({
    confirmed:true,scope:'PARTIAL_ITEMS',reason:'A06 synthetic return reason',
    expectedCreditBeforeMinor:prior,expectedCreditMinor:credit,refundAmountMinor:refund,
    ...(refund?{method:'MANUAL_BANK',reference:'A06-TEST-ONLY'}:{}),
    items:[{invoiceLineId:o.lineId,quantity,receivedQuantity,
      inspected:receivedQuantity!=='0',restockable:receivedQuantity!=='0'}]
  });
  const first=makeReturn('1','0',9500,0,0),key=randomUUID();
  const [retryA,retryB]=await Promise.all([
    send(A,'POST',route,first,key),send(A,'POST',route,first,key)
  ]);
  assert.deepEqual([retryA.statusCode,retryB.statusCode].sort(),[200,201]);
  const firstResult=[retryA,retryB].find(r=>r.statusCode===201)!.json();
  assert.equal(firstResult.creditMinor,9500);
  await owner.query("UPDATE invoice_order_partial_returns SET recorded_at='2026-10-29T11:00:00+06:00' WHERE id=$1",
    [firstResult.returnId]);
  const second=await send(A,'POST',route,makeReturn('1','1',9500,5000,9500),randomUUID());
  assert.equal(second.statusCode,201,second.body);
  await owner.query("UPDATE invoice_order_partial_returns SET recorded_at='2026-10-30T11:00:00+06:00' WHERE id=$1",
    [second.json().returnId]);
  await owner.query("UPDATE refund_records SET recorded_at='2026-10-30T12:00:00+06:00' WHERE shop_id=$1 AND partial_return_id=$2",
    [A.shopId,second.json().returnId]);

  // Active invoice: original 47500 - credit 19000 - netReceived 15000 = 13500 due.
  const profile=await send(A,'GET','/customers/'+o.customerId);
  assert.equal(profile.statusCode,200,profile.body);
  assert.equal(profile.json().summary.invoiceCount,1);
  assert.equal(profile.json().summary.postedInvoiceCount,1);
  assert.equal(profile.json().summary.grossIssuedMinor,47500);
  assert.equal(profile.json().summary.totalMinor,47500);
  assert.equal(profile.json().summary.adjustedActiveSalesMinor,28500);
  assert.equal(profile.json().summary.creditAdjustmentMinor,19000);
  assert.equal(profile.json().summary.collectedEventMinor,20000);
  assert.equal(profile.json().summary.refundedRecordedMinor,5000);
  assert.equal(profile.json().summary.recordedNetFlowMinor,15000);
  assert.equal(profile.json().summary.dueMinor,13500);
  assert.equal(profile.json().invoices[0].adjustedTotalMinor,28500);
  assert.equal(profile.json().invoices[0].netReceivedMinor,15000);
  assert.equal(profile.json().invoices[0].dueMinor,13500);
  assert.deepEqual(profile.json().events.map((e:{kind:string})=>e.kind).sort(),
    ['COLLECTION','CREDIT_ADJUSTMENT','CREDIT_ADJUSTMENT','REFUND_RECORDED'].sort());
  assert.equal(profile.json().events.filter((e:{kind:string})=>e.kind==='CREDIT_ADJUSTMENT').length,2);
  assert.ok(profile.json().events.some((e:{kind:string;day:string;reason:string})=>
    e.kind==='CREDIT_ADJUSTMENT'&&e.day===day2&&e.reason==='A06 synthetic return reason'));
  const receipt=await send(A,'GET','/bills/'+o.invoiceId+'/receipt');
  assert.equal(receipt.statusCode,200,receipt.body);
  assert.equal(receipt.json().status,'POSTED');
  assert.equal(receipt.json().creditAdjustedMinor,19000);
  assert.equal(receipt.json().refundRecordedMinor,5000);
  assert.equal(receipt.json().adjustedTotalMinor,28500);
  assert.equal(receipt.json().netReceivedMinor,15000);
  assert.equal(receipt.json().dueMinor,13500);
  assert.equal(receipt.json().refunds.length,1);
  assert.equal(receipt.json().creditEvents.length,2);
  const d2=await send(A,'GET','/reports/events.csv?from='+day2+'&to='+day2);
  const d3=await send(A,'GET','/reports/events.csv?from='+day3+'&to='+day3);
  assert.equal(d2.statusCode,200,d2.body);
  assert.equal(d3.statusCode,200,d3.body);
  assert.equal((d2.body.match(/"CREDIT_ADJUSTMENT"/g)??[]).length,1);
  assert.equal((d2.body.match(/"REFUND_RECORDED"/g)??[]).length,0);
  assert.equal((d3.body.match(/"CREDIT_ADJUSTMENT"/g)??[]).length,1);
  assert.equal((d3.body.match(/"REFUND_RECORDED"/g)??[]).length,1);
  const d3Report=await send(A,'GET','/reports?from='+day3+'&to='+day3);
  assert.equal(d3Report.statusCode,200,d3Report.body);
  assert.equal(d3Report.json().creditAdjustedMinor,9500);
  assert.equal(d3Report.json().refundRecordedMinor,5000);
  assert.equal(d3Report.json().outstandingMinor,13500);
  const d3Csv=await send(A,'GET','/reports/export.csv?from='+day3+'&to='+day3);
  assert.equal(d3Csv.statusCode,200,d3Csv.body);
  assert.equal((d3Csv.body.match(/"REFUND_RECORDED"/g)??[]).length,1);
  assert.equal((d3Csv.body.match(/"CREDIT_ADJUSTMENT"/g)??[]).length,1);
  assert.equal((d3Csv.body.match(/"ISSUED_INVOICE"/g)??[]).length,0);
  const d1Csv=await send(A,'GET','/reports/export.csv?from='+day1+'&to='+day1);
  assert.equal(d1Csv.statusCode,200,d1Csv.body);
  assert.equal((d1Csv.body.match(/"ISSUED_INVOICE"/g)??[]).length,1,
    'partial refunds must not duplicate original issue row');
  assert.equal((d1Csv.body.match(/"COLLECTION"/g)??[]).length,1);

  // Next real physical pickup, then final 3-unit inspected return.
  const lastHandover=await send(A,'POST','/orders/'+o.invoiceId+'/handovers',{
    handedOverOn:today,items:[{invoiceLineId:o.lineId,quantity:'1'}]},randomUUID());
  assert.equal(lastHandover.statusCode,200,lastHandover.body);
  const concurrent=await Promise.all([
    send(A,'POST',route,makeReturn('3','3',28500,15000,19000),randomUUID()),
    send(A,'GET','/reports?from='+today+'&to='+today)
  ]);
  assert.equal(concurrent[0].statusCode,201,concurrent[0].body);
  assert.equal(concurrent[1].statusCode,200,concurrent[1].body);
  const snapshot=concurrent[1].json();
  // Future event is on today. One RR snapshot cannot see refund without credit,
  // nor a fully refunded status with a pre-return outstanding.
  assert.ok((snapshot.creditAdjustedMinor===0&&snapshot.refundRecordedMinor===0)||
    (snapshot.creditAdjustedMinor===28500&&snapshot.refundRecordedMinor===15000),
    'report must be a consistent pre/post return financial snapshot');
  const closed=await send(A,'GET','/bills/'+o.invoiceId+'/receipt');
  assert.equal(closed.statusCode,200,closed.body);
  assert.equal(closed.json().status,'REFUNDED');
  assert.equal(closed.json().refund,null,'legacy single refund field cannot silently hide second refund');
  assert.equal(closed.json().refunds.length,2);
  assert.deepEqual(closed.json().refunds.map((r:{amountMinor:number})=>r.amountMinor).sort((a:number,b:number)=>a-b),[5000,15000]);
  assert.equal(closed.json().refundRecordedMinor,20000);
  assert.equal(closed.json().creditAdjustedMinor,47500);
  assert.equal(closed.json().creditEvents.length,3);
  assert.equal(closed.json().adjustedTotalMinor,0);
  assert.equal(closed.json().netReceivedMinor,0);
  assert.equal(closed.json().dueMinor,0);
  assert.equal(closed.json().payments[0].amountMinor,20000,'original collection remains immutable');
  const finishedCustomer=await send(A,'GET','/customers/'+o.customerId);
  assert.equal(finishedCustomer.statusCode,200,finishedCustomer.body);
  assert.equal(finishedCustomer.json().summary.refundedRecordedMinor,20000);
  assert.equal(finishedCustomer.json().summary.creditAdjustmentMinor,47500);
  assert.equal(finishedCustomer.json().summary.dueMinor,0);
  assert.equal(finishedCustomer.json().events.filter((e:{kind:string})=>e.kind==='CREDIT_ADJUSTMENT').length,3);
  assert.equal(finishedCustomer.json().events.filter((e:{kind:string})=>e.kind==='REFUND_RECORDED').length,2);
  const finalD1Csv=await send(A,'GET','/reports/export.csv?from='+day1+'&to='+day1);
  assert.equal(finalD1Csv.statusCode,200,finalD1Csv.body);
  assert.equal((finalD1Csv.body.match(/"ISSUED_INVOICE"/g)??[]).length,1);
  assert.match(finalD1Csv.body,/"20000"/,'invoice lifetime refund total must aggregate twice, not duplicate bill');
  const todayFlow=await send(A,'GET','/reports?from='+today+'&to='+today);
  assert.equal(todayFlow.statusCode,200,todayFlow.body);
  assert.equal(todayFlow.json().refundRecordedMinor,15000);
  assert.equal(todayFlow.json().creditAdjustedMinor,28500);
  assert.equal(todayFlow.json().outstandingMinor,0);
  const stock=(await owner.query('SELECT stock_on_hand::int AS physical,reserved_pieces::int AS reserved FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [A.shopId,pid])).rows[0];
  assert.deepEqual(stock,{physical:10,reserved:0},'inspected received stock restored exactly once');

  // Zero-payment return carries credit but never invents a refund record.
  const zeroName='A06 zero-paid',zeroProduct=await product(zeroName,10000,5);
  const z=await order(zeroName,'01723456789',zeroProduct,'2',10000,0);
  const zero=await send(A,'POST','/orders/'+z.invoiceId+'/returns',{
    confirmed:true,scope:'PARTIAL_ITEMS',reason:'Credit-only reservation return',
    expectedCreditBeforeMinor:0,expectedCreditMinor:10000,refundAmountMinor:0,
    items:[{invoiceLineId:z.lineId,quantity:'1',receivedQuantity:'0',inspected:false,restockable:false}]
  },randomUUID());
  assert.equal(zero.statusCode,201,zero.body);
  assert.equal(zero.json().refundId,null);
  const zeroProfile=await send(A,'GET','/customers/'+z.customerId);
  assert.equal(zeroProfile.statusCode,200,zeroProfile.body);
  assert.equal(zeroProfile.json().summary.dueMinor,10000);
  assert.equal(zeroProfile.json().summary.creditAdjustmentMinor,10000);
  assert.equal(zeroProfile.json().summary.refundedRecordedMinor,0);
  const zeroReceipt=await send(A,'GET','/bills/'+z.invoiceId+'/receipt');
  assert.equal(zeroReceipt.statusCode,200,zeroReceipt.body);
  assert.equal(zeroReceipt.json().refunds.length,0);
  assert.equal(zeroReceipt.json().creditEvents.length,1);
  assert.equal(zeroReceipt.json().dueMinor,10000);

  // Larger exact amount: two batches for one invoice, 2e12 original poisha,
  // one 1e12 recorded cash refund, no floating arithmetic.
  const bigName='A06 large-partial',bigProduct=await product(bigName,10000000000,200);
  const large=await order(bigName,'01734567890',bigProduct,'200',10000000000,1000000000000);
  const firstLarge=await send(A,'POST','/orders/'+large.invoiceId+'/returns',{
    confirmed:true,scope:'PARTIAL_ITEMS',reason:'A06 first large partial event',
    expectedCreditBeforeMinor:0,expectedCreditMinor:1000000000000,refundAmountMinor:0,
    items:[{invoiceLineId:large.lineId,quantity:'100',receivedQuantity:'0',inspected:false,restockable:false}]
  },randomUUID());
  assert.equal(firstLarge.statusCode,201,firstLarge.body);
  const lastLarge=await send(A,'POST','/orders/'+large.invoiceId+'/returns',{
    confirmed:true,scope:'PARTIAL_ITEMS',reason:'A06 final large partial event',
    expectedCreditBeforeMinor:1000000000000,expectedCreditMinor:1000000000000,
    refundAmountMinor:1000000000000,method:'MANUAL_BANK',reference:'A06-BIG-ONLY',
    items:[{invoiceLineId:large.lineId,quantity:'100',receivedQuantity:'0',inspected:false,restockable:false}]
  },randomUUID());
  assert.equal(lastLarge.statusCode,201,lastLarge.body);
  const largeReceipt=await send(A,'GET','/bills/'+large.invoiceId+'/receipt');
  assert.equal(largeReceipt.statusCode,200,largeReceipt.body);
  assert.equal(largeReceipt.json().creditAdjustedMinor,2000000000000);
  assert.equal(largeReceipt.json().refundRecordedMinor,1000000000000);
  assert.equal(largeReceipt.json().netReceivedMinor,0);
  assert.equal(largeReceipt.json().dueMinor,0);
  const largeEvent=await send(A,'GET','/reports/events.csv?from='+today+'&to='+today);
  assert.equal(largeEvent.statusCode,200,largeEvent.body);
  assert.match(largeEvent.body,/"1000000000000"/,'exact poisha survive event export');
  const dueReport=await send(A,'GET','/reports?from='+today+'&to='+today);
  assert.equal(dueReport.statusCode,200,dueReport.body);
  assert.equal(dueReport.json().creditAdjustedMinor,2000000038500);
  assert.equal(dueReport.json().refundRecordedMinor,1000000015000);
  assert.equal(dueReport.json().outstandingMinor,10000);
  assert.equal((await send(C,'GET','/reports/events.csv?from='+day1+'&to='+today)).statusCode,403);
  assert.equal((await send(C,'GET','/customers/'+o.customerId)).statusCode,403);
  assert.equal((await send(B,'GET','/reports/export.csv?from='+day1+'&to='+today)).statusCode,403);
  assert.equal((await send(B,'GET','/customers/'+o.customerId)).statusCode,403);
  const other=await send(B,'GET','/reports/events.csv?from='+day1+'&to='+today,undefined,undefined,B.shopId);
  assert.equal(other.statusCode,200,other.body);
  assert.doesNotMatch(other.body,/A06 partial product/);
  await scopedTx(B.shopId,async tx=>{
    assert.equal((await tx.query('SELECT id FROM invoice_order_partial_returns WHERE shop_id=$1',[A.shopId])).rowCount,0);
    assert.equal((await tx.query('SELECT id FROM refund_records WHERE shop_id=$1',[A.shopId])).rowCount,0);
  },{isolation:'REPEATABLE READ',readOnly:true});
});
