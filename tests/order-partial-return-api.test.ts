import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';

// Real Fastify + isolated native PostgreSQL; never production or shared merchant DB.
test('A01 partial items: repeat batches, discount credit, manual refund, restock, future delivery, eventual full close',async t=>{
  const {config}=await import('../src/config.js');
  const aUrl=new URL(config.databaseUrl),oUrl=new URL(config.ownerUrl);
  if(config.production||process.env.OZZYL_INTEGRATION_QA!=='1'||
    !/^ozzyl_r08_qa_[0-9a-f]{16}$/.test(aUrl.pathname.slice(1))||
    aUrl.hostname!=='127.0.0.1'||oUrl.hostname!=='127.0.0.1'||
    aUrl.port!=='55492'||oUrl.port!=='55492'||aUrl.pathname!==oUrl.pathname||
    aUrl.username!=='ozzyl_app'||oUrl.username!=='ozzyl_owner'){
    t.skip('Local disposable PostgreSQL QA only');return;
  }
  const {buildApp}=await import('../src/app.js');
  const {scopedTx}=await import('../src/db.js');
  const app=await buildApp(),owner=new pg.Client({connectionString:config.ownerUrl});
  await owner.connect();
  // Shared pg pool is closed by this file's final integration subtest.
  t.after(async()=>{await app.close();await owner.end();});
  async function identity(role:'OWNER'|'CASHIER',inShop?:string){
    const id=randomUUID(),shopId=inShop??randomUUID(),token=randomUUID()+randomUUID();
    await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Partial QA','!QA!',now())",[id,id+'@example.invalid']);
    if(!inShop)await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Partial QA',$3,now()+interval '7 days')",[shopId,'partial-'+id,id]);
    await owner.query('INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,$3,true)',[shopId,id,role]);
    await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),id]);
    return {id,shopId,cookie:'ozzyl_session='+token};
  }
  const a=await identity('OWNER'),b=await identity('OWNER'),cashier=await identity('CASHIER',a.shopId);
  const rls=await owner.query(
    "SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname=ANY($1::text[])",
    [['invoice_order_partial_returns','invoice_order_partial_return_lines','refund_records']]);
  assert.equal(rls.rowCount,3);
  assert.ok(rls.rows.every(x=>x.relrowsecurity&&x.relforcerowsecurity));
  const dbRole=(await owner.query("SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname='ozzyl_app'")).rows[0];
  assert.deepEqual(dbRole,{rolsuper:false,rolbypassrls:false});
  const root='/api/shops/'+a.shopId;
  const key=()=>randomUUID();
  const day=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
  const send=(method:'GET'|'POST',path:string,payload?:object,idem?:string,cookie=a.cookie)=>app.inject({
    method,url:root+path,payload,
    headers:{cookie,'x-ozzyl-client':'1',...(idem?{'idempotency-key':idem}:{})}
  });
  async function newOrder(quantity:string,paid:number,discount=0,price=10000){
    const label='Item partial '+randomUUID();
    const p=await send('POST','/products',{name:label,unitPriceMinor:price,
      active:true,trackStock:true,initialStockPieces:10});
    assert.equal(p.statusCode,201,p.body);
    const r=await send('POST','/orders',{
      customer:{name:'Synthetic Partial',phone:'01712345678'},
      lines:[{description:label,quantity,unitPriceMinor:price,productId:p.json().id,requiresDelivery:true}],
      ...(discount?{discount:{mode:'FIXED',amountMinor:discount}}:{}),
      handoverMethod:'PICKUP_LATER',expectedDeliveryOn:day,
      paymentDueOn:day,
      initialPayments:paid?[{amountMinor:paid,method:'CASH',receivedOn:day}]:[]
    },key());
    assert.equal(r.statusCode,201,r.body);
    return {id:r.json().order.invoiceId as string,line:r.json().order.lineItems[0].id as string,
      pid:p.json().id as string,total:r.json().order.totalMinor as number,paid};
  }
  const physical=async(pid:string)=>(await owner.query(
    'SELECT stock_on_hand::int AS physical,reserved_pieces::int AS reserved FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [a.shopId,pid])).rows[0] as {physical:number;reserved:number};
  const state=async(id:string)=>{
    const r=await send('GET','/orders/'+id);
    assert.equal(r.statusCode,200,r.body);
    return r.json().order;
  };
  const ret=(line:string,quantity:string,receivedQuantity:string,credit:number,refund=0,restockable=false,priorCredit=0)=>({
    confirmed:true,scope:'PARTIAL_ITEMS' as const,reason:'Synthetic inspected partial return',
    expectedCreditMinor:credit,expectedCreditBeforeMinor:priorCredit,refundAmountMinor:refund,
    ...(refund?{method:'MANUAL_BANK' as const,reference:'QA-MANUAL'}:{}),
    items:[{invoiceLineId:line,quantity,receivedQuantity,inspected:receivedQuantity!=='0',restockable}]
  });
  const o=await newOrder('5',20000,2500); // original 50k gross, 47.5k net
  assert.equal(o.total,47500);
  const h=await send('POST','/orders/'+o.id+'/handovers',{
    handedOverOn:day,items:[{invoiceLineId:o.line,quantity:'3'}]},key());
  assert.equal(h.statusCode,200,h.body);
  assert.deepEqual(await physical(o.pid),{physical:7,reserved:2});
  const initial=await owner.query(
    'SELECT id,quantity::text,total_minor::text,unit_price_minor::text,delivered_quantity::text FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',
    [a.shopId,o.id]);
  const oldPayment=await owner.query(
    'SELECT id,amount_minor,method,received_on FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2',
    [a.shopId,o.id]);
  await owner.query('UPDATE shops SET cashier_refunds_enabled=true WHERE id=$1',[a.shopId]);
  const partialUrl='/orders/'+o.id+'/returns';
  const first=ret(o.line,'1','0',9500);
  assert.equal((await send('POST',partialUrl,first,key(),cashier.cookie)).statusCode,403);
  assert.equal((await send('POST',partialUrl,first,key(),b.cookie)).statusCode,403);
  assert.equal((await send('POST',partialUrl,{...first,expectedCreditMinor:9600},key())).statusCode,409);
  assert.equal((await send('POST',partialUrl,{...first,refundAmountMinor:10000,method:'CASH'},key())).statusCode,409);
  assert.equal((await send('POST',partialUrl,ret(o.line,'1','2',9500,0,true),key())).statusCode,409,
    'physical return cannot exceed the selected return quantity');

  const once=key(),both=await Promise.all([
    send('POST',partialUrl,first,once),send('POST',partialUrl,first,once)
  ]);
  assert.deepEqual(both.map(x=>x.statusCode).sort(),[200,201],both.map(x=>x.body).join('\n'));
  assert.equal(both.find(x=>x.statusCode===201)!.json().creditMinor,9500);
  assert.deepEqual(await physical(o.pid),{physical:7,reserved:1});
  assert.equal((await state(o.id)).dueMinor,18000);
  assert.equal((await state(o.id)).lineItems[0].returnedUnhandedQuantity,'1');
  assert.equal((await send('POST',partialUrl,{...first,reason:'Different request'},once)).statusCode,409);
  assert.equal((await send('POST',partialUrl,{...first,items:[{...first.items[0],quantity:'3'}]},key())).statusCode,409);
  assert.equal((await send('POST','/orders/'+o.id+'/handovers',{
    handedOverOn:day,items:[{invoiceLineId:o.line,quantity:'2'}]},key())).statusCode,409,
    'cannot hand over a returned but originally undelivered unit');

  // Recorded money refund is distinct from the 9500 credit and has a real
  // physical receipt. It is never an executed external transfer.
  const second=ret(o.line,'1','1',9500,5000,true,9500),secondResult=await send('POST',partialUrl,second,key());
  assert.equal(secondResult.statusCode,201,secondResult.body);
  assert.equal(secondResult.json().recordedOnly,true);
  assert.equal(secondResult.json().externalReversalExecuted,false);
  assert.equal(secondResult.json().refundAmountMinor,5000);
  assert.deepEqual(await physical(o.pid),{physical:8,reserved:1});
  let detail=await state(o.id);
  assert.equal(detail.creditAdjustmentMinor,19000);
  assert.equal(detail.refundedMinor,5000);
  assert.equal(detail.adjustedTotalMinor,28500);
  assert.equal(detail.netReceivedMinor,15000);
  assert.equal(detail.dueMinor,13500);
  assert.equal(detail.lineItems[0].returnedQuantity,'2');
  assert.equal(detail.lineItems[0].netDeliveredQuantity,'2');
  assert.equal((await send('POST','/orders/'+o.id+'/payments',{
    amountMinor:13501,method:'CASH',receivedOn:day},key())).statusCode,409);
  const due=(await send('GET','/orders?attention=DUE')).json();
  assert.ok(due.items.some((x:{invoiceId:string})=>x.invoiceId===o.id));
  const partialDelivery=(await send('GET','/orders?deliveryStatus=PARTIAL')).json();
  assert.ok(partialDelivery.items.some((x:{invoiceId:string})=>x.invoiceId===o.id),
    'delivery filter must use net delivered and returned-unhanded quantity');
  const report=(await send('GET','/order-tracking/report?from='+day+'&to='+day)).json();
  assert.equal(report.grossIssuedMinor,47500);
  assert.equal(report.creditAdjustedMinor,19000);
  assert.equal(report.refundRecordedMinor,5000);
  assert.equal(report.receivedMinor,20000);
  assert.equal(report.recordedNetFlowMinor,15000);
  assert.equal(report.outstandingMinor,13500);
  const exportCsv=await send('GET','/order-tracking/export.csv');
  assert.equal(exportCsv.statusCode,200,exportCsv.body);
  assert.ok(exportCsv.body.includes('Manual Recorded Refund Poisha'));
  assert.ok(exportCsv.body.includes('19000'));

  // Follow-up handover is still possible for the ONE active reserved unit.
  const later=await send('POST','/orders/'+o.id+'/handovers',{
    handedOverOn:day,items:[{invoiceLineId:o.line,quantity:'1'}]},key());
  assert.equal(later.statusCode,200,later.body);
  assert.deepEqual(await physical(o.pid),{physical:7,reserved:0});
  const final=ret(o.line,'3','3',28500,15000,true,19000);
  const done=await send('POST',partialUrl,final,key());
  assert.equal(done.statusCode,201,done.body);
  assert.equal(done.json().status,'REFUNDED');
  assert.equal(done.json().dueMinor,0);
  assert.deepEqual(await physical(o.pid),{physical:10,reserved:0});
  detail=await state(o.id);
  assert.equal(detail.creditAdjustmentMinor,47500);
  assert.equal(detail.refundedMinor,20000);
  assert.equal(detail.dueMinor,0);
  assert.equal((await send('POST',partialUrl,first,key())).statusCode,409);
  assert.equal((await send('POST','/orders/'+o.id+'/payments',{
    amountMinor:1,method:'CASH',receivedOn:day},key())).statusCode,409);
  assert.equal((await send('POST','/orders/'+o.id+'/returns',{
    confirmed:true,scope:'FULL_RETURN',reason:'Should not double refund',
    expectedCreditMinor:47500,refundAmountMinor:20000,method:'CASH',
    receivedItems:[{invoiceLineId:o.line,quantity:'4',inspected:true}]
  },key())).statusCode,409);
  const events=await owner.query(`SELECT
    (SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2) AS partials,
    (SELECT COALESCE(SUM(credit_minor),0)::text FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2) AS credit,
    (SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$2) AS refunds,
    (SELECT COALESCE(SUM(amount_minor),0)::text FROM refund_records WHERE shop_id=$1 AND invoice_id=$2) AS refund_amount,
    (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1 AND invoice_line_id=$3 AND kind='RETURN') AS stock_receipts`,[a.shopId,o.id,o.line]);
  assert.deepEqual(events.rows[0],{partials:3,credit:'47500',refunds:2,refund_amount:'20000',stock_receipts:2});
  const finalLines=await owner.query(
    'SELECT id,quantity::text,total_minor::text,unit_price_minor::text,delivered_quantity::text FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',
    [a.shopId,o.id]);
  const originalFields=(rows:Array<Record<string,unknown>>)=>rows.map(({delivered_quantity,...original})=>original);
  assert.deepEqual(originalFields(finalLines.rows),originalFields(initial.rows),
    'original invoice quantity and money remain immutable');
  assert.equal(finalLines.rows[0].delivered_quantity,'4.000',
    'one legitimate new handover increases the historical delivered accumulator');
  const payments=await owner.query(
    'SELECT id,amount_minor,method,received_on FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2',
    [a.shopId,o.id]);
  assert.deepEqual(payments.rows,oldPayment.rows,'original collection history unchanged');
  await scopedTx(b.shopId,async tx=>{
    assert.equal((await tx.query('SELECT id FROM invoice_order_partial_returns WHERE shop_id=$1',[a.shopId])).rowCount,0);
    assert.equal((await tx.query('SELECT invoice_line_id FROM invoice_order_partial_return_lines WHERE shop_id=$1',[a.shopId])).rowCount,0);
    assert.equal((await tx.query('SELECT id FROM refund_records WHERE shop_id=$1',[a.shopId])).rowCount,0);
  });
  await assert.rejects(()=>scopedTx(a.shopId,tx=>tx.query(
    'UPDATE invoice_order_partial_returns SET credit_minor=1 WHERE shop_id=$1',[a.shopId]
  )),(e:unknown)=>(e as {code:string}).code==='42501');
  await assert.rejects(()=>scopedTx(a.shopId,tx=>tx.query(
    'DELETE FROM invoice_order_partial_return_lines WHERE shop_id=$1',[a.shopId]
  )),(e:unknown)=>(e as {code:string}).code==='42501');
});

test('A01 partial return: zero-paid credit-only, nonrestockable receipt, separate-key concurrency and revoked owner',async t=>{
  const {config}=await import('../src/config.js');
  const url=new URL(config.databaseUrl);
  if(process.env.OZZYL_INTEGRATION_QA!=='1'||config.production||
    !/^ozzyl_r08_qa_[0-9a-f]{16}$/.test(url.pathname.slice(1))){
    t.skip('Disposable PostgreSQL required');return;
  }
  const {buildApp}=await import('../src/app.js');
  const {pool}=await import('../src/db.js');
  const app=await buildApp(),owner=new pg.Client({connectionString:config.ownerUrl});
  await owner.connect();
  t.after(async()=>{await app.close();await pool.end();await owner.end();});
  const shop=randomUUID(),uid=randomUUID(),token=randomUUID()+randomUUID();
  await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Partial Owner','!QA!',now())",[uid,uid+'@example.invalid']);
  await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Partial Owner',$3,now()+interval '7 days')",[shop,'partial-owner-'+uid,uid]);
  await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,uid]);
  await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),uid]);
  const day=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
  const send=(method:'POST'|'GET',suffix:string,payload?:object,key=randomUUID())=>app.inject({
    method,url:'/api/shops/'+shop+suffix,payload,
    headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key}
  });
  const name='No-restock '+randomUUID();
  const product=await send('POST','/products',{name,unitPriceMinor:10000,active:true,trackStock:true,initialStockPieces:3});
  assert.equal(product.statusCode,201,product.body);
  const order=await send('POST','/orders',{
    customer:{name:'Synthetic',phone:'01712345678'},
    lines:[{description:name,quantity:'3',unitPriceMinor:10000,productId:product.json().id,requiresDelivery:true}],
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:day,initialPayments:[]
  });
  assert.equal(order.statusCode,201,order.body);
  const id=order.json().order.invoiceId,line=order.json().order.lineItems[0].id;
  const credit={confirmed:true,scope:'PARTIAL_ITEMS',reason:'Credit only for unused stock',
    expectedCreditMinor:10000,expectedCreditBeforeMinor:0,refundAmountMinor:0,
    items:[{invoiceLineId:line,quantity:'1',receivedQuantity:'0',inspected:false,restockable:false}]};
  const keys=[randomUUID(),randomUUID()];
  const raced=await Promise.all(keys.map(k=>send('POST','/orders/'+id+'/returns',credit,k)));
  assert.deepEqual(raced.map(r=>r.statusCode).sort(),[201,409],raced.map(r=>r.body).join('\n'));
  assert.equal(raced.find(r=>r.statusCode===201)!.json().dueMinor,20000);
  const stock=await owner.query('SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [shop,product.json().id]);
  assert.deepEqual(stock.rows[0],{stock_on_hand:'3',reserved_pieces:'2'});
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM refund_records WHERE shop_id=$1 AND invoice_id=$2',[shop,id])).rows[0].n,0);
  // Still allowed: zero paid, give one of the remaining two goods to customer.
  const hand=await send('POST','/orders/'+id+'/handovers',{handedOverOn:day,
    items:[{invoiceLineId:line,quantity:'1'}]});
  assert.equal(hand.statusCode,200,hand.body);
  const returned=await send('POST','/orders/'+id+'/returns',{
    ...credit,expectedCreditBeforeMinor:10000,items:[{invoiceLineId:line,quantity:'1',receivedQuantity:'1',
      inspected:true,restockable:false}]});
  assert.equal(returned.statusCode,201,returned.body);
  assert.equal(returned.json().effects[0].restockedPieces,0);
  const after=await owner.query('SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [shop,product.json().id]);
  assert.deepEqual(after.rows[0],{stock_on_hand:'2',reserved_pieces:'1'});
  // Two discounted lines: the remainder lands deterministically on the
  // final original line; repeated quantity-credit sums EXACTLY to the memo.
  const otherName='Second discount '+randomUUID();
  const secondProduct=await send('POST','/products',{
    name:otherName,unitPriceMinor:15000,active:true,trackStock:true,initialStockPieces:3});
  assert.equal(secondProduct.statusCode,201,secondProduct.body);
  const twoLine=await send('POST','/orders',{
    customer:{name:'Synthetic',phone:'01712345678'},
    lines:[
      {description:name,quantity:'1',unitPriceMinor:10000,productId:product.json().id,requiresDelivery:true},
      {description:otherName,quantity:'1',unitPriceMinor:15000,productId:secondProduct.json().id,requiresDelivery:true}
    ],
    discount:{mode:'FIXED',amountMinor:1001},
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:day,initialPayments:[]
  });
  assert.equal(twoLine.statusCode,201,twoLine.body);
  const memo=twoLine.json().order,firstId=memo.lineItems[0].id,secondId=memo.lineItems[1].id;
  assert.equal(memo.totalMinor,23999);
  const c1=await send('POST','/orders/'+memo.invoiceId+'/returns',{
    confirmed:true,scope:'PARTIAL_ITEMS',reason:'First discounted line return',
    expectedCreditBeforeMinor:0,expectedCreditMinor:9599,refundAmountMinor:0,
    items:[{invoiceLineId:firstId,quantity:'1',receivedQuantity:'0',inspected:false,restockable:false}]
  });
  assert.equal(c1.statusCode,201,c1.body);
  assert.equal(c1.json().dueMinor,14400);
  const c2=await send('POST','/orders/'+memo.invoiceId+'/returns',{
    confirmed:true,scope:'PARTIAL_ITEMS',reason:'Second discounted line return',
    expectedCreditBeforeMinor:9599,expectedCreditMinor:14400,refundAmountMinor:0,
    items:[{invoiceLineId:secondId,quantity:'1',receivedQuantity:'0',inspected:false,restockable:false}]
  });
  assert.equal(c2.statusCode,201,c2.body);
  assert.equal(c2.json().status,'REFUNDED');
  assert.equal(c2.json().cumulativeCreditMinor,23999);
  assert.equal(c2.json().cumulativeRefundMinor,0);
  assert.equal(c2.json().dueMinor,0);

  await owner.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[shop,uid]);
  assert.equal((await send('POST','/orders/'+id+'/returns',credit,keys[0])).statusCode,403,
    'revocation fences even a previously successful idempotent key');
});
