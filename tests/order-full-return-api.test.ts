import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';

// Native PostgreSQL; automatically runs only on a freshly disposable QA DB.
test('FULL_RETURN: part-paid/part-delivered, cash vs credit, inspected stock, RLS, immutable history and races',async t=>{
  const {config}=await import('../src/config.js');
  const appUrl=new URL(config.databaseUrl),ownerUrl=new URL(config.ownerUrl);
  if(process.env.OZZYL_INTEGRATION_QA!=='1'||config.production||
    !/^ozzyl_r08_qa_[0-9a-f]{16}$/.test(appUrl.pathname.slice(1))||
    appUrl.hostname!=='127.0.0.1'||ownerUrl.hostname!=='127.0.0.1'||
    appUrl.port!=='55492'||ownerUrl.port!=='55492'||ownerUrl.pathname!==appUrl.pathname||
    appUrl.username!=='ozzyl_app'||ownerUrl.username!=='ozzyl_owner'){
    t.skip('Disposable localhost QA database required');return;
  }
  const {buildApp}=await import('../src/app.js');
  const {pool,scopedTx}=await import('../src/db.js');
  const app=await buildApp(),owner=new pg.Client({connectionString:config.ownerUrl});
  await owner.connect();
  t.after(async()=>{await app.close();await pool.end();await owner.end();});
  async function identity(role:'OWNER'|'CASHIER',shop?:string){
    const id=randomUUID(),shopId=shop??randomUUID(),token=randomUUID()+randomUUID();
    await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Return QA','!QA!',now())",[id,id+'@example.invalid']);
    if(!shop)await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Return QA',$3,now()+interval '7 days')",[shopId,'full-return-'+id,id]);
    await owner.query('INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,$3,true)',[shopId,id,role]);
    await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),id]);
    return {id,shopId,cookie:'ozzyl_session='+token};
  }
  const a=await identity('OWNER'),b=await identity('OWNER'),cashier=await identity('CASHIER',a.shopId);
  const root='/api/shops/'+a.shopId,day=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
  const send=(method:'GET'|'POST',url:string,body?:object,key?:string,cookie=a.cookie)=>app.inject({
    method,url:root+url,payload:body,
    headers:{cookie,'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})}
  });
  const key=()=>randomUUID();
  async function newOrder(qty:number,paid:number){
    const name='Physical Return '+randomUUID();
    const p=await send('POST','/products',{name,unitPriceMinor:5000,active:true,
      trackStock:true,initialStockPieces:10});
    assert.equal(p.statusCode,201,p.body);
    const pid=p.json().id as string;
    const r=await send('POST','/orders',{
      customer:{name:'Synthetic Refund',phone:'01712345678'},
      lines:[{description:name,quantity:String(qty),unitPriceMinor:5000,
        productId:pid,requiresDelivery:true}],
      handoverMethod:'PICKUP_LATER',expectedDeliveryOn:day,
      initialPayments:paid?[{amountMinor:paid,method:'CASH',receivedOn:day}]:[]
    },key());
    assert.equal(r.statusCode,201,r.body);
    const id=r.json().order.invoiceId as string;
    const line=r.json().order.lineItems[0].id as string;
    return {id,line,pid,total:qty*5000,paid,qty};
  }
  const stock=async(pid:string)=>(await owner.query(
    'SELECT stock_on_hand::int AS physical,reserved_pieces::int AS reserved FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [a.shopId,pid])).rows[0] as {physical:number;reserved:number};
  const history=async(id:string)=>({
    payments:(await owner.query('SELECT id,amount_minor,method,received_on FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2 ORDER BY id',[a.shopId,id])).rows,
    handovers:(await owner.query('SELECT id,invoice_line_id,quantity::text FROM invoice_handover_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY id',[a.shopId,id])).rows,
    originalLines:(await owner.query('SELECT id,quantity::text AS qty,total_minor::text,delivered_quantity::text FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY id',[a.shopId,id])).rows
  });
  const fullBody=(o:{id:string;line:string;total:number;paid:number},receivedQty?:string)=>({
    confirmed:true,scope:'FULL_RETURN' as const,reason:'Inspected physical return QA-only',
    expectedCreditMinor:o.total,refundAmountMinor:o.paid,
    ...(o.paid?{method:'MANUAL_BANK' as const,reference:'QA-ONLY'}:{}),
    receivedItems:receivedQty?[{invoiceLineId:o.line,quantity:receivedQty,inspected:true as const}]:[]
  });
  const partial=await newOrder(3,3000);
  const delivered=await send('POST','/orders/'+partial.id+'/handovers',
    {handedOverOn:day,items:[{invoiceLineId:partial.line,quantity:'1'}]},key());
  assert.equal(delivered.statusCode,200,delivered.body);
  assert.deepEqual(await stock(partial.pid),{physical:9,reserved:2});
  const before=await history(partial.id);
  const url='/orders/'+partial.id+'/returns',body=fullBody(partial,'1');
  await owner.query('UPDATE shops SET cashier_refunds_enabled=true WHERE id=$1',[a.shopId]);
  assert.equal((await send('POST',url,body,key(),cashier.cookie)).statusCode,403);
  assert.equal((await send('POST',url,body,key(),b.cookie)).statusCode,403);
  assert.equal((await send('POST',url,{...body,refundAmountMinor:3001},key())).statusCode,409);
  assert.equal((await send('POST',url,{...body,expectedCreditMinor:15001},key())).statusCode,409);
  assert.equal((await send('POST',url,{...body,receivedItems:[]},key())).statusCode,409);
  assert.equal((await send('POST',url,{...body,receivedItems:[{
    invoiceLineId:partial.line,quantity:'2',inspected:true
  }]},key())).statusCode,409,'cannot return more than actually handed over');
  assert.equal((await send('POST',url,{...body,receivedItems:[{
    invoiceLineId:randomUUID(),quantity:'1',inspected:true
  }]},key())).statusCode,409,'no foreign or unrelated return line');
  assert.equal((await send('POST',url,{...body,receivedItems:[{invoiceLineId:partial.line,quantity:'1',inspected:false}]},key())).statusCode,422);
  assert.deepEqual(await stock(partial.pid),{physical:9,reserved:2},'rejections must be atomic');
  assert.deepEqual(await history(partial.id),before,'rejections must not rewrite original history');
  const idem=key();
  const raced=await Promise.all([send('POST',url,body,idem),send('POST',url,body,idem)]);
  assert.deepEqual(raced.map(r=>r.statusCode).sort(),[200,201],raced.map(r=>r.body).join('\n'));
  const result=raced.find(r=>r.statusCode===201)!.json();
  assert.equal(result.creditMinor,15000);
  assert.equal(result.refundAmountMinor,3000);
  assert.equal(result.dueMinor,0);
  assert.equal(result.physicalRestockedPieces,1);
  assert.equal(result.externalReversalExecuted,false);
  assert.deepEqual(await stock(partial.pid),{physical:10,reserved:0});
  assert.deepEqual(await history(partial.id),before,'invoice delivery and payment snapshots remain immutable');
  assert.equal((await send('POST',url,body,key())).statusCode,409);
  assert.equal((await send('POST',url,{...body,reason:'Changed request payload'},idem)).statusCode,409);
  const counts=await owner.query(`SELECT
    (SELECT count(*)::int FROM invoice_order_returns WHERE shop_id=$1 AND invoice_id=$2) AS returns,
    (SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$2) AS refunds,
    (SELECT count(*)::int FROM stock_movements
      WHERE shop_id=$1 AND invoice_line_id=$3 AND kind='RETURN') AS stock_returns,
    (SELECT count(*)::int FROM audit_events WHERE shop_id=$1 AND target_id=$2
      AND action='ORDER_RETURNED') AS audit`,[a.shopId,partial.id,partial.line]);
  assert.deepEqual(counts.rows[0],{returns:1,refunds:1,stock_returns:1,audit:1});
  const money=await owner.query('SELECT amount_minor::text FROM refund_records WHERE shop_id=$1 AND invoice_id=$2',[a.shopId,partial.id]);
  assert.equal(money.rows[0].amount_minor,'3000');
  const stockEffect=await owner.query('SELECT released_pieces,physical_restocked_pieces FROM invoice_order_return_lines WHERE shop_id=$1 AND invoice_id=$2',[a.shopId,partial.id]);
  assert.equal(stockEffect.rows[0].released_pieces,'2');
  assert.equal(stockEffect.rows[0].physical_restocked_pieces,'1');
  const detail=await send('GET','/orders/'+partial.id);
  assert.equal(detail.json().order.refundedMinor,3000);
  assert.equal(detail.json().order.creditAdjustmentMinor,15000);
  assert.equal(detail.json().order.dueMinor,0);
  const report=await send('GET','/order-tracking/report?from='+day+'&to='+day);
  assert.equal(report.json().receivedMinor,3000);
  assert.equal(report.json().refundRecordedMinor,3000);
  assert.equal(report.json().creditAdjustedMinor,15000);

  const unpaid=await newOrder(2,0);
  const unpaidBody=fullBody(unpaid);
  const zero=await send('POST','/orders/'+unpaid.id+'/returns',unpaidBody,key());
  assert.equal(zero.statusCode,409,zero.body);
  assert.equal(zero.json().code,'USE_UNPAID_CANCEL');
  const cancelled=await send('POST','/orders/'+unpaid.id+'/cancel',
    {reason:'Synthetic unpaid untouched cancellation'},key());
  assert.equal(cancelled.statusCode,200,cancelled.body);
  assert.deepEqual(await stock(unpaid.pid),{physical:10,reserved:0});
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM refund_records WHERE shop_id=$1 AND invoice_id=$2',[a.shopId,unpaid.id])).rows[0].n,0);
  assert.equal((await owner.query("SELECT status FROM invoices WHERE shop_id=$1 AND id=$2",[a.shopId,unpaid.id])).rows[0].status,'VOIDED');

  const partiallyPaidUndelivered=await newOrder(2,2500);
  const noDelivery=await send('POST','/orders/'+partiallyPaidUndelivered.id+'/returns',
    fullBody(partiallyPaidUndelivered),key());
  assert.equal(noDelivery.statusCode,201,noDelivery.body);
  assert.equal(noDelivery.json().creditMinor,10000);
  assert.equal(noDelivery.json().refundAmountMinor,2500);
  assert.equal(noDelivery.json().physicalRestockedPieces,0);
  assert.deepEqual(await stock(partiallyPaidUndelivered.pid),{physical:10,reserved:0});
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM stock_movements
     WHERE shop_id=$1 AND invoice_line_id=$2 AND kind='RETURN'`,
    [a.shopId,partiallyPaidUndelivered.line])).rows[0].n,0);

  const fullDelivered=await newOrder(2,10000);
  const h=await send('POST','/orders/'+fullDelivered.id+'/handovers',
    {handedOverOn:day,items:[{invoiceLineId:fullDelivered.line,quantity:'2'}]},key());
  assert.equal(h.statusCode,200,h.body);
  assert.deepEqual(await stock(fullDelivered.pid),{physical:8,reserved:0});
  const full=await send('POST','/orders/'+fullDelivered.id+'/returns',fullBody(fullDelivered,'2'),key());
  assert.equal(full.statusCode,201,full.body);
  assert.equal(full.json().physicalRestockedPieces,2);
  assert.deepEqual(await stock(fullDelivered.pid),{physical:10,reserved:0});

  const soldAndUnpaid=await newOrder(1,0);
  const deliveredUnpaid=await send('POST','/orders/'+soldAndUnpaid.id+'/handovers',
    {handedOverOn:day,items:[{invoiceLineId:soldAndUnpaid.line,quantity:'1'}]},key());
  assert.equal(deliveredUnpaid.statusCode,200,deliveredUnpaid.body);
  const recovered=await send('POST','/orders/'+soldAndUnpaid.id+'/returns',fullBody(soldAndUnpaid,'1'),key());
  assert.equal(recovered.statusCode,201,recovered.body);
  assert.equal(recovered.json().refundAmountMinor,0);
  assert.equal(recovered.json().physicalRestockedPieces,1);
  assert.deepEqual(await stock(soldAndUnpaid.pid),{physical:10,reserved:0});

  // Different idempotency keys must still serialize on the same invoice and
  // create one outflow, one return event and one stock restore.
  const competing=await newOrder(2,2500);
  const competingHandover=await send('POST','/orders/'+competing.id+'/handovers',
    {handedOverOn:day,items:[{invoiceLineId:competing.line,quantity:'1'}]},key());
  assert.equal(competingHandover.statusCode,200,competingHandover.body);
  const competingBody=fullBody(competing,'1');
  const competingResults=await Promise.all([
    send('POST','/orders/'+competing.id+'/returns',competingBody,key()),
    send('POST','/orders/'+competing.id+'/returns',competingBody,key())
  ]);
  assert.deepEqual(competingResults.map(r=>r.statusCode).sort(),[201,409],
    competingResults.map(r=>r.body).join('\n'));
  assert.deepEqual(await stock(competing.pid),{physical:10,reserved:0});
  const competingCounts=await owner.query(`SELECT
    (SELECT count(*)::int FROM invoice_order_returns WHERE shop_id=$1 AND invoice_id=$2) AS returns,
    (SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$2) AS refunds,
    (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1
       AND invoice_line_id=$3 AND kind='RETURN') AS physical_returns`,
    [a.shopId,competing.id,competing.line]);
  assert.deepEqual(competingCounts.rows[0],{returns:1,refunds:1,physical_returns:1});

  await scopedTx(b.shopId,async tx=>{
    assert.equal((await tx.query('SELECT id FROM invoice_order_returns WHERE shop_id=$1',[a.shopId])).rowCount,0);
    assert.equal((await tx.query('SELECT invoice_line_id FROM invoice_order_return_lines WHERE shop_id=$1',[a.shopId])).rowCount,0);
  });
  await assert.rejects(()=>scopedTx(a.shopId,tx=>tx.query(
    'UPDATE invoice_order_returns SET refund_minor=0 WHERE shop_id=$1',[a.shopId]
  )),(e:unknown)=>(e as {code:string}).code==='42501');
});
