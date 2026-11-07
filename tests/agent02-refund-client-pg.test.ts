import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {getTrackedOrder,returnTrackedOrder,trackedReturnAvailability,type TrackedReturnInput} from '../web/order-delivery-api.js';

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
});
