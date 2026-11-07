import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';

// verify-retail-qa.ts creates and removes this random disposable database.
test('tracked prepaid unhanded return: owner, RLS, immutable money, once-only reservation release and reports',async t=>{
  const {config}=await import('../src/config.js');
  const appUrl=new URL(config.databaseUrl),ownerUrl=new URL(config.ownerUrl);
  if(process.env.OZZYL_INTEGRATION_QA!=='1'||config.production||
    !/^ozzyl_r08_qa_[0-9a-f]{16}$/.test(appUrl.pathname.slice(1))||
    appUrl.hostname!=='127.0.0.1'||ownerUrl.hostname!=='127.0.0.1'||
    appUrl.port!=='55492'||ownerUrl.port!=='55492'||ownerUrl.pathname!==appUrl.pathname||
    appUrl.username!=='ozzyl_app'||ownerUrl.username!=='ozzyl_owner'){
    t.skip('A00 disposable integration database required');return;
  }
  const {buildApp}=await import('../src/app.js');
  const {pool,scopedTx}=await import('../src/db.js');
  const app=await buildApp(),owner=new pg.Client({connectionString:config.ownerUrl});
  await owner.connect();
  t.after(async()=>{await app.close();await pool.end();await owner.end();});
  const tag=randomUUID().replaceAll('-','');
  async function identity(role:'OWNER'|'CASHIER',shop?:string){
    const id=randomUUID(),shopId=shop??randomUUID(),token=randomUUID()+randomUUID();
    await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Return QA','!QA!',now())",[id,id+'@example.invalid']);
    if(!shop)await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Return QA',$3,now()+interval '7 days')",[shopId,'return-'+id,id]);
    await owner.query('INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,$3,true)',[shopId,id,role]);
    await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),id]);
    return {id,shopId,cookie:'ozzyl_session='+token};
  }
  const a=await identity('OWNER'),b=await identity('OWNER'),c=await identity('CASHIER',a.shopId);
  const role=(await owner.query("SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname='ozzyl_app'")).rows[0];
  assert.deepEqual(role,{rolsuper:false,rolbypassrls:false});
  const rls=await owner.query("SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname=ANY($1::text[]) AND relkind='r'",[['invoice_order_returns','invoice_order_return_lines']]);
  assert.equal(rls.rowCount,2);
  assert.ok(rls.rows.every(r=>r.relrowsecurity&&r.relforcerowsecurity));
  const root='/api/shops/'+a.shopId;
  const send=(method:'GET'|'POST',suffix:string,body?:object,key?:string,cookie=a.cookie)=>app.inject({method,url:root+suffix,
    payload:body,headers:{cookie,'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})}});
  const product=await send('POST','/products',{name:'Return '+tag,unitPriceMinor:5000,active:true,trackStock:true,initialStockPieces:10});
  assert.equal(product.statusCode,201,product.body);
  const pid=product.json().id;
  const day=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
  async function order(paid=9000,takeNow=false){
    const r=await send('POST','/orders',{
      customer:{name:'Synthetic Return',phone:'01712345678'},
      lines:[{description:'Return '+tag,quantity:'2',unitPriceMinor:5000,productId:pid,requiresDelivery:true}],
      discount:{mode:'FIXED',amountMinor:1000},
      handoverMethod:takeNow?'TAKE_NOW':'PICKUP_LATER',...(takeNow?{}:{expectedDeliveryOn:day}),
      initialPayments:[{amountMinor:paid,method:'CASH',receivedOn:day}]
    },randomUUID());
    assert.equal(r.statusCode,201,r.body); // Native ozzyl_app line-lock privilege regression.
    return r.json().order.invoiceId as string;
  }
  const id=await order(),url='/orders/'+id+'/returns';
  const body={confirmed:true,scope:'FULL_UNDELIVERED',reason:'Synthetic full unhanded return',expectedCreditMinor:9000,refundAmountMinor:9000,method:'MANUAL_BANK',reference:'QA-ONLY'};
  // Ordinary cashier refund permission must never enable tracked returns.
  await owner.query('UPDATE shops SET cashier_refunds_enabled=true WHERE id=$1',[a.shopId]);
  assert.equal((await send('POST',url,body,randomUUID(),c.cookie)).statusCode,403);
  assert.equal((await send('POST',url,body,randomUUID(),b.cookie)).statusCode,403);
  const ordinaryBypass=await send('POST','/bills/'+id+'/refund',{
    confirmed:true,reason:body.reason,expectedAmountMinor:9000,method:'CASH'
  },randomUUID());
  assert.equal(ordinaryBypass.statusCode,409,ordinaryBypass.body);
  assert.equal(ordinaryBypass.json().code,'TRACKED_ORDER_REFUND_NOT_SUPPORTED');
  assert.equal((await send('POST','/orders/'+id+'/cancel',{reason:body.reason},randomUUID())).statusCode,409);
  assert.equal((await send('POST',url,{...body,refundAmountMinor:9001},randomUUID())).statusCode,409);
  assert.equal((await send('POST',url,{...body,expectedCreditMinor:9001},randomUUID())).statusCode,409);
  assert.equal((await send('POST',url,{...body,scope:'PARTIAL',items:[]},randomUUID())).statusCode,422);
  const snapshots=async()=>({
    lines:(await owner.query('SELECT id,quantity::text,delivered_quantity::text,total_minor::text,unit_price_minor::text FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY id',[a.shopId,id])).rows,
    payments:(await owner.query('SELECT * FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2 ORDER BY id',[a.shopId,id])).rows
  });
  const original=await snapshots();
  const key=randomUUID();
  const concurrent=await Promise.all([send('POST',url,body,key),send('POST',url,body,key)]);
  assert.deepEqual(concurrent.map(x=>x.statusCode).sort(),[200,201]);
  const result=concurrent.find(x=>x.statusCode===201)!.json();
  assert.equal(result.creditMinor,9000);assert.equal(result.refundAmountMinor,9000);
  assert.equal(result.physicalRestockedPieces,0);assert.equal(result.externalReversalExecuted,false);
  assert.equal((await send('POST',url,{...body,reason:'Changed request content'},key)).statusCode,409);
  assert.equal((await send('POST',url,body,randomUUID())).statusCode,409);
  assert.deepEqual(await snapshots(),original,'historical line and payment snapshots never change');
  for(const table of ['invoice_order_returns','invoice_order_return_lines','refund_records']){
    const count=await owner.query('SELECT count(*)::int AS n FROM '+table+' WHERE shop_id=$1 AND invoice_id=$2',[a.shopId,id]);
    assert.equal(count.rows[0].n,1,'once-only '+table);
  }
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action='ORDER_RETURNED'",[a.shopId,id])).rows[0].n,1);
  const history=await owner.query('SELECT total_minor,paid_minor,status FROM invoices WHERE shop_id=$1 AND id=$2',[a.shopId,id]);
  assert.deepEqual(history.rows[0],{total_minor:'9000',paid_minor:'9000',status:'REFUNDED'});
  const stock=await owner.query('SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2',[a.shopId,pid]);
  assert.deepEqual(stock.rows[0],{stock_on_hand:'10',reserved_pieces:'0'});
  const movements=await owner.query('SELECT id FROM stock_movements WHERE shop_id=$1 AND invoice_line_id IN (SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2)',[a.shopId,id]);
  assert.equal(movements.rowCount,0);
  const detail=await send('GET','/orders/'+id);
  assert.equal(detail.json().order.creditAdjustmentMinor,9000);
  assert.equal(detail.json().order.refundedMinor,9000);
  assert.equal(detail.json().order.dueMinor,0);
  const report=await send('GET','/order-tracking/report?from='+day+'&to='+day);
  assert.equal(report.json().receivedMinor,9000);
  assert.equal(report.json().refundRecordedMinor,9000);
  assert.equal(report.json().grossIssuedMinor,9000);
  assert.equal(report.json().outstandingMinor,0);
  const priorDay=new Date(Date.parse(day+'T00:00:00Z')-86400000).toISOString().slice(0,10);
  // Synthetic fixture only: verify that refund does not erase earlier receipt-day inflow.
  await owner.query('UPDATE invoice_payments SET received_on=$3::date WHERE shop_id=$1 AND invoice_id=$2',[a.shopId,id,priorDay]);
  const earlier=await send('GET','/order-tracking/report?from='+priorDay+'&to='+priorDay);
  const later=await send('GET','/order-tracking/report?from='+day+'&to='+day);
  assert.equal(earlier.json().receivedMinor,9000);assert.equal(earlier.json().refundRecordedMinor,0);
  assert.equal(later.json().receivedMinor,0);assert.equal(later.json().refundRecordedMinor,9000);
  assert.equal(earlier.json().creditAdjustedMinor,0);assert.equal(later.json().creditAdjustedMinor,9000);
  assert.equal(later.json().recordedNetFlowMinor,-9000);
  const csv=await send('GET','/order-tracking/export.csv');
  assert.ok(csv.body.includes('Manual Recorded Refund Poisha'));
  await scopedTx(b.shopId,async tx=>{
    assert.equal((await tx.query('SELECT id FROM invoice_order_returns WHERE shop_id=$1',[a.shopId])).rowCount,0);
    assert.equal((await tx.query('SELECT invoice_line_id FROM invoice_order_return_lines WHERE shop_id=$1',[a.shopId])).rowCount,0);
  });
  await assert.rejects(()=>scopedTx(a.shopId,tx=>tx.query('UPDATE invoice_order_returns SET credit_minor=1 WHERE shop_id=$1',[a.shopId])),(e:unknown)=>(e as {code:string}).code==='42501');
  await assert.rejects(()=>scopedTx(a.shopId,tx=>tx.query('DELETE FROM invoice_order_return_lines WHERE shop_id=$1',[a.shopId])),(e:unknown)=>(e as {code:string}).code==='42501');
  await assert.rejects(()=>scopedTx(a.shopId,tx=>tx.query("UPDATE invoice_lines SET description='rewritten' WHERE shop_id=$1",[a.shopId])),(e:unknown)=>(e as {code:string}).code==='42501');
  const partial=await order(1000);
  assert.equal((await send('POST','/orders/'+partial+'/returns',body,randomUUID())).statusCode,409);
  const handed=await order(9000,true);
  assert.equal((await send('POST','/orders/'+handed+'/returns',body,randomUUID())).statusCode,409);
  const partlyHanded=await order();
  const partlyDetail=await send('GET','/orders/'+partlyHanded);
  const handover=await send('POST','/orders/'+partlyHanded+'/handovers',{
    handedOverOn:day,items:[{invoiceLineId:partlyDetail.json().order.lineItems[0].id,quantity:'1'}]
  },randomUUID());
  assert.equal(handover.statusCode,200,handover.body);
  assert.equal((await send('POST','/orders/'+partlyHanded+'/returns',body,randomUUID())).statusCode,409);
  // Separate keys race on the invoice lock: either physical handover or full
  // unhanded return wins. They must never both commit.
  const raced=await order();
  const raceLine=(await send('GET','/orders/'+raced)).json().order.lineItems[0].id;
  const beforeRace=(await owner.query('SELECT stock_on_hand::int,reserved_pieces::int FROM catalog_products WHERE shop_id=$1 AND id=$2',[a.shopId,pid])).rows[0];
  const [raceReturn,raceHandover]=await Promise.all([
    send('POST','/orders/'+raced+'/returns',body,randomUUID()),
    send('POST','/orders/'+raced+'/handovers',{handedOverOn:day,items:[{invoiceLineId:raceLine,quantity:'2'}]},randomUUID())
  ]);
  assert.ok(
    (raceReturn.statusCode===201&&raceHandover.statusCode===409)||
    (raceReturn.statusCode===409&&raceHandover.statusCode===200),
    'return/handover must serialize: '+raceReturn.body+' / '+raceHandover.body);
  const afterRace=(await owner.query('SELECT stock_on_hand::int,reserved_pieces::int FROM catalog_products WHERE shop_id=$1 AND id=$2',[a.shopId,pid])).rows[0];
  assert.equal(afterRace.reserved_pieces,beforeRace.reserved_pieces-2);
  assert.equal(afterRace.stock_on_hand,beforeRace.stock_on_hand-(raceHandover.statusCode===200?2:0));
  const raceHistory=(await owner.query(`SELECT
    (SELECT count(*)::int FROM invoice_order_returns WHERE shop_id=$1 AND invoice_id=$2) AS returns,
    (SELECT count(*)::int FROM invoice_handovers WHERE shop_id=$1 AND invoice_id=$2) AS handovers`,[a.shopId,raced])).rows[0];
  assert.equal(raceHistory.returns+raceHistory.handovers,1);

  // Releasing a last-unit reservation races the unchanged ordinary checkout.
  // A checkout that sees the still-reserved product may safely fail and retry.
  const lastName='Last return '+tag;
  const lastProduct=await send('POST','/products',{name:lastName,unitPriceMinor:5000,active:true,trackStock:true,initialStockPieces:1});
  assert.equal(lastProduct.statusCode,201,lastProduct.body);
  const lastPid=lastProduct.json().id;
  const lastOrder=await send('POST','/orders',{
    customer:{name:'Synthetic Return',phone:'01712345678'},
    lines:[{description:lastName,quantity:'1',unitPriceMinor:5000,productId:lastPid,requiresDelivery:true}],
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:day,
    initialPayments:[{amountMinor:5000,method:'CASH',receivedOn:day}]
  },randomUUID());
  assert.equal(lastOrder.statusCode,201,lastOrder.body);
  const checkoutKey=randomUUID();
  const checkout=()=>send('POST','/bills',{
    customer:{name:'Synthetic Checkout',phone:'01712345678'},
    lines:[{description:lastName,quantity:'1',unitPriceMinor:5000,productId:lastPid}],
    payments:[{method:'CASH',amountMinor:5000}]
  },checkoutKey);
  const [released,sale]=await Promise.all([
    send('POST','/orders/'+lastOrder.json().order.invoiceId+'/returns',{
      ...body,expectedCreditMinor:5000,refundAmountMinor:5000
    },randomUUID()),checkout()
  ]);
  assert.equal(released.statusCode,201,released.body);
  assert.ok([201,409].includes(sale.statusCode),sale.body);
  if(sale.statusCode===409){const retry=await checkout();assert.equal(retry.statusCode,201,retry.body);}
  assert.deepEqual((await owner.query('SELECT stock_on_hand::int,reserved_pieces::int FROM catalog_products WHERE shop_id=$1 AND id=$2',[a.shopId,lastPid])).rows[0],{stock_on_hand:0,reserved_pieces:0});
  // Two capped 1e12 installments can lawfully prepay a 2e12 memo.
  // Its full return must not be rejected by a per-installment request limit.
  const highProduct=await send('POST','/products',{
    name:'Synthetic high-value return '+tag,unitPriceMinor:10_000_000_000,
    active:true,trackStock:true,initialStockPieces:200
  });
  assert.equal(highProduct.statusCode,201,highProduct.body);
  const highOrder=await send('POST','/orders',{
    customer:{name:'Synthetic Return',phone:'01712345678'},
    lines:[{description:'Synthetic high-value return '+tag,quantity:'200',unitPriceMinor:10_000_000_000,
      productId:highProduct.json().id,requiresDelivery:true}],
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:day,
    initialPayments:[
      {amountMinor:1_000_000_000_000,method:'CASH',receivedOn:day},
      {amountMinor:1_000_000_000_000,method:'MANUAL_BANK',receivedOn:day}
    ]
  },randomUUID());
  assert.equal(highOrder.statusCode,201,highOrder.body);
  const highId=highOrder.json().order.invoiceId;
  const highReturn=await send('POST','/orders/'+highId+'/returns',{
    ...body,expectedCreditMinor:2_000_000_000_000,refundAmountMinor:2_000_000_000_000
  },randomUUID());
  assert.equal(highReturn.statusCode,201,highReturn.body);
  assert.equal(highReturn.json().creditMinor,2_000_000_000_000);
  assert.equal(highReturn.json().physicalRestockedPieces,0);
  const highStock=await owner.query('SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2',[a.shopId,highProduct.json().id]);
  assert.deepEqual(highStock.rows[0],{stock_on_hand:'200',reserved_pieces:'0'});
  await owner.query("UPDATE memberships SET invite_revoked_at=now() WHERE shop_id=$1 AND user_id=$2",[a.shopId,a.id]);
  assert.equal((await send('POST',url,body,key)).statusCode,403,'revoked invitation cannot replay');
  await owner.query('UPDATE memberships SET invite_revoked_at=NULL WHERE shop_id=$1 AND user_id=$2',[a.shopId,a.id]);
  await owner.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[a.shopId,a.id]);
  assert.equal((await send('POST',url,body,key)).statusCode,403,'revoked owner cannot replay');
});
