import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {getTrackedOrder,returnTrackedOrder,trackedReturnAvailability,trackedPartialAvailability,
  requestPartialQuote,OrderRequestError,type TrackedReturnInput} from '../web/order-delivery-api.js';

/**
 * Native PostgreSQL + real Fastify handlers + frontend API adapter.
 * Must run only within the A01 disposable local QA DB created by verify-a01-refund-qa.ts.
 * Unlike Chrome synthetic routes this checks the actual JSON contract emitted by backend 026.
 */
test('Agent02 UI client matches real FULL_RETURN and FULL_UNDELIVERED PostgreSQL responses',async t=>{
  const {config}=await import('../src/config.js');
  const appUrl=new URL(config.databaseUrl),ownerUrl=new URL(config.ownerUrl);
  if(process.env.OZZYL_INTEGRATION_QA!=='1'||config.production||
    !/^ozzyl_r08_qa_[0-9a-f]{16}$/.test(appUrl.pathname.slice(1))||
    appUrl.hostname!=='127.0.0.1'||ownerUrl.hostname!=='127.0.0.1'||
    appUrl.port!=='55492'||ownerUrl.port!=='55492'||ownerUrl.pathname!==appUrl.pathname||
    appUrl.username!=='ozzyl_app'||ownerUrl.username!=='ozzyl_owner'){
    t.skip('Safe disposable native PostgreSQL only');return;
  }
  const {buildApp}=await import('../src/app.js');
  const {pool}=await import('../src/db.js');
  const app=await buildApp();
  const owner=new pg.Client({connectionString:config.ownerUrl});
  await owner.connect();
  const originalFetch=globalThis.fetch;
  t.after(async()=>{globalThis.fetch=originalFetch;await app.close();await pool.end();await owner.end();});
  const userId=randomUUID(),shopId=randomUUID(),token=randomUUID()+randomUUID();
  const day=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
  await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'UI Adapter QA','!QA!',now())",
    [userId,userId+'@example.invalid']);
  await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Agent02 QA',$3,now()+interval '7 days')",
    [shopId,'agent02-refund-'+userId,userId]);
  await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shopId,userId]);
  await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
    [createHash('sha256').update(token).digest('hex'),userId]);
  const cookie='ozzyl_session='+token;
  async function inject(method:'GET'|'POST',suffix:string,payload?:object,key?:string){
    return app.inject({method,url:'/api/shops/'+shopId+suffix,payload,
      headers:{cookie,'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})}});
  }
  globalThis.fetch=async(input,init)=>{
    const reply=await app.inject({method:(init?.method??'GET') as 'GET'|'POST',
      url:String(input),payload:init?.body?JSON.parse(String(init.body)):undefined,
      headers:{cookie,'x-ozzyl-client':'1',...(init?.headers as Record<string,string>??{})}});
    return new Response(reply.body,{status:reply.statusCode,headers:{'content-type':'application/json'}});
  };
  async function makeOrder(qty=2,paid=3000){
    const name='Agent02 physical stock '+randomUUID();
    const p=await inject('POST','/products',{name,unitPriceMinor:5000,active:true,trackStock:true,initialStockPieces:10});
    assert.equal(p.statusCode,201,p.body);
    const productId=p.json().id as string;
    const created=await inject('POST','/orders',{customer:{name:'Synthetic UI Return',phone:'01712345678'},
      lines:[{description:name,quantity:String(qty),unitPriceMinor:5000,productId,requiresDelivery:true}],
      handoverMethod:'PICKUP_LATER',expectedDeliveryOn:day,
      initialPayments:paid?[{amountMinor:paid,method:'CASH',receivedOn:day}]:[]},randomUUID());
    assert.equal(created.statusCode,201,created.body);
    return {id:created.json().order.invoiceId as string,lineId:created.json().order.lineItems[0].id as string,
      productId,totalMinor:qty*5000,paid};
  }
  // Native partial-pay/partial-delivery: frontend response validation must accept real
  // restock + reservation-release arrays and exact 0-due immutable credit ledger.
  const partial=await makeOrder();
  const handover=await inject('POST','/orders/'+partial.id+'/handovers',{
    handedOverOn:day,items:[{invoiceLineId:partial.lineId,quantity:'1'}]},randomUUID());
  assert.equal(handover.statusCode,200,handover.body);
  const detail=await getTrackedOrder(shopId,partial.id);
  assert.deepEqual(trackedReturnAvailability(detail,'OWNER',true),{enabled:true,reason:'',mode:'FULL_RETURN'});
  assert.equal(trackedReturnAvailability(detail,'CASHIER',true).enabled,false);
  const body:TrackedReturnInput={confirmed:true,scope:'FULL_RETURN',reason:'Inspected physical return, test only',
    expectedCreditMinor:partial.totalMinor,refundAmountMinor:partial.paid,method:'CASH',
    receivedItems:[{invoiceLineId:partial.lineId,quantity:'1.000',inspected:true}]};
  const sameKey=randomUUID();
  const first=await returnTrackedOrder(shopId,partial.id,body,sameKey);
  assert.equal(first.scope,'FULL_RETURN');assert.equal(first.creditMinor,10000);
  assert.equal(first.refundAmountMinor,3000);assert.equal(first.dueMinor,0);
  assert.equal(first.physicalRestockedPieces,1);assert.equal(first.recordedOnly,true);
  assert.equal(first.replayed,false);
  assert.equal((await returnTrackedOrder(shopId,partial.id,body,sameKey)).replayed,true);
  assert.equal(trackedReturnAvailability(await getTrackedOrder(shopId,partial.id),'OWNER',true).enabled,false);
  const counts=await owner.query("SELECT (SELECT count(*)::int FROM invoice_order_returns WHERE shop_id=$1 AND invoice_id=$2) AS returns,(SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$2) AS refunds,(SELECT count(*)::int FROM stock_movements WHERE shop_id=$1 AND invoice_line_id=$3 AND kind='RETURN') AS restocks",
    [shopId,partial.id,partial.lineId]);
  assert.deepEqual(counts.rows[0],{returns:1,refunds:1,restocks:1});
  const stock=await owner.query('SELECT stock_on_hand::int AS physical,reserved_pieces::int AS reserved FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [shopId,partial.productId]);
  assert.deepEqual(stock.rows[0],{physical:10,reserved:0});

  // Native paid-undelivered flow remains backward-compatible: old scope, no restock.
  const legacy=await makeOrder(2,10000);
  const legacyDetail=await getTrackedOrder(shopId,legacy.id);
  assert.equal(trackedReturnAvailability(legacyDetail,'OWNER',true).mode,'FULL_UNDELIVERED');
  const legacyResponse=await returnTrackedOrder(shopId,legacy.id,{confirmed:true,scope:'FULL_UNDELIVERED',
    reason:'Full prepaid undelivered return test',expectedCreditMinor:10000,refundAmountMinor:10000,method:'CASH'},randomUUID());
  assert.equal(legacyResponse.scope,'FULL_UNDELIVERED');
  assert.equal(legacyResponse.physicalRestockedPieces,0);

  // Unpaid but already delivered means credit-only and inspected stock return;
  // no phantom monetary refund entry or unsupported bank reversal.
  const unpaid=await makeOrder(1,0);
  assert.equal((await inject('POST','/orders/'+unpaid.id+'/handovers',
    {handedOverOn:day,items:[{invoiceLineId:unpaid.lineId,quantity:'1'}]},randomUUID())).statusCode,200);
  assert.equal(trackedReturnAvailability(await getTrackedOrder(shopId,unpaid.id),'OWNER',true).mode,'FULL_RETURN');
  const zero=await returnTrackedOrder(shopId,unpaid.id,{confirmed:true,scope:'FULL_RETURN',
    reason:'Inspected unpaid goods returned test',expectedCreditMinor:5000,refundAmountMinor:0,
    receivedItems:[{invoiceLineId:unpaid.lineId,quantity:'1.000',inspected:true}]},randomUUID());
  assert.equal(zero.scope,'FULL_RETURN');assert.equal(zero.refundAmountMinor,0);
  assert.equal(zero.refundId,null);assert.equal(zero.method,null);
  assert.equal(zero.recordedOnly,false);assert.equal(zero.physicalRestockedPieces,1);
  assert.equal((await owner.query('SELECT count(*)::int AS c FROM refund_records WHERE shop_id=$1 AND invoice_id=$2',
    [shopId,unpaid.id])).rows[0].c,0);

  // 027 client integration: repeat PARTIAL_ITEMS events and no fabricated quote.
  const selected=await makeOrder(5,10000);
  assert.equal((await inject('POST','/orders/'+selected.id+'/handovers',{
    handedOverOn:day,items:[{invoiceLineId:selected.lineId,quantity:'3'}]},randomUUID())).statusCode,200);
  let current=await getTrackedOrder(shopId,selected.id);
  assert.equal(trackedPartialAvailability(current,'OWNER',true).enabled,true);
  assert.equal(trackedPartialAvailability(current,'CASHIER',true).enabled,false);
  const candidate={scope:'PARTIAL_ITEMS' as const,refundAmountMinor:0,
    items:[{invoiceLineId:selected.lineId,quantity:'1',receivedQuantity:'0',
      inspected:false,restockable:false}]};
  const verified=await requestPartialQuote(shopId,selected.id,current,candidate);
  assert.equal(verified.verified,true);
  assert.equal(verified.expectedCreditMinor,5000);
  assert.equal(verified.expectedCreditBeforeMinor,0);
  assert.equal(verified.refundAmountMinor,0);
  assert.equal(verified.dueMinor,10000);
  assert.deepEqual(verified.effects.map(e=>[e.releasedPieces,e.restockedPieces]),[[1,0]]);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2',
    [shopId,selected.id])).rows[0].n,0,'no money/stock POST without server quote');
  // Adapter response shape only; the UI itself never bypasses quote gating.
  const unhanded=await returnTrackedOrder(shopId,selected.id,{confirmed:true,scope:'PARTIAL_ITEMS',
    reason:'Synthetic native client adapter returned unhanded piece',
    expectedCreditBeforeMinor:0,expectedCreditMinor:5000,refundAmountMinor:0,
    items:candidate.items},randomUUID());
  assert.equal(unhanded.scope,'PARTIAL_ITEMS');
  assert.equal(unhanded.status,'POSTED');assert.equal(unhanded.dueMinor,10000);
  assert.equal(unhanded.refundId,null);
  current=await getTrackedOrder(shopId,selected.id);
  assert.equal(current.order.creditAdjustmentMinor,5000);
  assert.equal(current.order.lineItems[0].returnedUnhandedQuantity,'1');
  assert.equal(trackedPartialAvailability(current,'OWNER',true).enabled,true);
  const damaged=await returnTrackedOrder(shopId,selected.id,{confirmed:true,scope:'PARTIAL_ITEMS',
    reason:'Synthetic damaged inspected return for adapter',
    expectedCreditBeforeMinor:5000,expectedCreditMinor:5000,refundAmountMinor:3000,
    method:'MANUAL_BANK',reference:'QA-NATIVE',
    items:[{invoiceLineId:selected.lineId,quantity:'1',receivedQuantity:'1',
      inspected:true,restockable:false}]},randomUUID());
  assert.equal(damaged.scope,'PARTIAL_ITEMS');
  assert.equal(damaged.cumulativeCreditMinor,10000);
  assert.equal(damaged.cumulativeRefundMinor,3000);
  assert.equal(damaged.dueMinor,8000);assert.equal(damaged.effects[0].restockedPieces,0);
  current=await getTrackedOrder(shopId,selected.id);
  assert.equal(current.order.lineItems[0].returnedReceivedQuantity,'1');
  const restock=await returnTrackedOrder(shopId,selected.id,{confirmed:true,scope:'PARTIAL_ITEMS',
    reason:'Synthetic inspected sale restock after two prior events',
    expectedCreditBeforeMinor:10000,expectedCreditMinor:5000,refundAmountMinor:0,
    items:[{invoiceLineId:selected.lineId,quantity:'1',receivedQuantity:'1',
      inspected:true,restockable:true}]},randomUUID());
  assert.equal(restock.scope,'PARTIAL_ITEMS');
  assert.equal(restock.effects[0].restockedPieces,1);
  assert.equal(restock.status,'POSTED');
  assert.equal(restock.dueMinor,3000);
  const events=await owner.query(
    'SELECT count(*)::int AS n,COALESCE(SUM(credit_minor),0)::text AS credit FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2',
    [shopId,selected.id]);
  assert.deepEqual(events.rows[0],{n:3,credit:'15000'});
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM refund_records WHERE shop_id=$1 AND invoice_id=$2',
    [shopId,selected.id])).rows[0].n,1);
  const stock2=await owner.query('SELECT stock_on_hand::int AS physical,reserved_pieces::int AS reserved FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [shopId,selected.productId]);
  assert.deepEqual(stock2.rows[0],{physical:8,reserved:1});

  // Two different keys quoting the same old credit version compete; only one
  // can commit (native PostgreSQL invoice lock), not two refund/stock entries.
  const raced=await makeOrder(3,5000);
  const racedBody:TrackedReturnInput={confirmed:true,scope:'PARTIAL_ITEMS',
    reason:'Concurrent UI client guard native PostgreSQL',expectedCreditBeforeMinor:0,
    expectedCreditMinor:5000,refundAmountMinor:0,
    items:[{invoiceLineId:raced.lineId,quantity:'1',receivedQuantity:'0',
      inspected:false,restockable:false}]};
  const settled=await Promise.allSettled([
    returnTrackedOrder(shopId,raced.id,racedBody,randomUUID()),
    returnTrackedOrder(shopId,raced.id,racedBody,randomUUID())
  ]);
  assert.equal(settled.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(settled.filter(x=>x.status==='rejected'&&x.reason instanceof OrderRequestError&&x.reason.status===409).length,1);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2',
    [shopId,raced.id])).rows[0].n,1);
});
