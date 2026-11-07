import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';

/** Agent 00: native Fastify/PostgreSQL proof that the quoted money/stock is
 * server-computed and PREVIEW never commits an event. Disposable localhost only.
 */
test('Agent00 preview: authenticated read-only quote, physical stock, noncash credit, stale and tenant fences',async t=>{
  const {config}=await import('../src/config.js');
  const appUrl=new URL(config.databaseUrl),ownerUrl=new URL(config.ownerUrl);
  if(config.production||process.env.OZZYL_INTEGRATION_QA!=='1'||
    !/^ozzyl_r08_qa_[0-9a-f]{16}$/.test(appUrl.pathname.slice(1))||
    appUrl.hostname!=='127.0.0.1'||ownerUrl.hostname!=='127.0.0.1'||
    appUrl.port!=='55492'||ownerUrl.port!=='55492'||
    appUrl.username!=='ozzyl_app'||ownerUrl.username!=='ozzyl_owner'||
    appUrl.pathname!==ownerUrl.pathname){
    t.skip('Approved ephemeral localhost PostgreSQL only');return;
  }
  const {buildApp}=await import('../src/app.js');
  const {pool}=await import('../src/db.js');
  const app=await buildApp(),owner=new pg.Client({connectionString:config.ownerUrl});
  await owner.connect();
  t.after(async()=>{await app.close();await owner.end();await pool.end();});
  async function user(role:'OWNER'|'CASHIER',shopId?:string){
    const uid=randomUUID(),sid=shopId??randomUUID(),token=randomUUID()+randomUUID();
    await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Preview QA','!QA!',now())",
      [uid,uid+'@example.invalid']);
    if(!shopId)await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Preview QA',$3,now()+interval '7 days')",
      [sid,'preview-'+uid,uid]);
    await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,$3,true)",[sid,uid,role]);
    await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
      [createHash('sha256').update(token).digest('hex'),uid]);
    return {id:uid,shopId:sid,cookie:'ozzyl_session='+token};
  }
  const a=await user('OWNER'),cashier=await user('CASHIER',a.shopId),b=await user('OWNER');
  const prefix='/api/shops/'+a.shopId,day=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
  const send=(method:'GET'|'POST',suffix:string,payload?:object,cookie=a.cookie,key?:string)=>
    app.inject({method,url:prefix+suffix,payload,headers:{
      cookie,'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})}});
  const label='Preview stock '+randomUUID();
  const product=await send('POST','/products',{name:label,unitPriceMinor:10000,trackStock:true,active:true,initialStockPieces:10});
  assert.equal(product.statusCode,201,product.body);
  const p=product.json().id as string;
  const created=await send('POST','/orders',{
    customer:{name:'Preview QA Customer',phone:'01712345678'},
    lines:[{description:label,quantity:'5',unitPriceMinor:10000,productId:p,requiresDelivery:true}],
    discount:{mode:'FIXED',amountMinor:2500},
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:day,
    initialPayments:[{amountMinor:20000,method:'CASH',receivedOn:day}]
  },a.cookie,randomUUID());
  assert.equal(created.statusCode,201,created.body);
  const id=created.json().order.invoiceId as string,line=created.json().order.lineItems[0].id as string;
  assert.equal((await send('POST','/orders/'+id+'/handovers',{
    handedOverOn:day,items:[{invoiceLineId:line,quantity:'3'}]
  },a.cookie,randomUUID())).statusCode,200);
  const preview='/orders/'+id+'/returns/preview',post='/orders/'+id+'/returns';
  const draft={scope:'PARTIAL_ITEMS',refundAmountMinor:0,
    items:[{invoiceLineId:line,quantity:'1',receivedQuantity:'0',inspected:false,restockable:false}]};
  const before=await owner.query(
    `SELECT (SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2) part,
      (SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$2) cash,
      (SELECT count(*)::int FROM audit_events WHERE shop_id=$1 AND target_id=$2) audits,
      (SELECT count(*)::int FROM idempotency_keys WHERE shop_id=$1) keys,
      (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1 AND invoice_line_id=$3) moves,
      (SELECT stock_on_hand::int FROM catalog_products WHERE shop_id=$1 AND id=$4) physical,
      (SELECT reserved_pieces::int FROM catalog_products WHERE shop_id=$1 AND id=$4) reserved`,
    [a.shopId,id,line,p]);
  assert.equal((await send('POST',preview,draft,cashier.cookie)).statusCode,403);
  assert.equal((await send('POST',preview,draft,b.cookie)).statusCode,403);
  assert.equal((await send('POST',preview,{...draft,items:[{...draft.items[0],invoiceLineId:randomUUID()}]})).statusCode,422);
  assert.equal((await send('POST',preview,{...draft,refundAmountMinor:10000})).statusCode,409);
  const quote=await send('POST',preview,draft);
  assert.equal(quote.statusCode,200,quote.body);
  const q=quote.json();
  assert.equal(q.verified,true);
  assert.equal(q.expectedCreditMinor,9500);
  assert.equal(q.expectedCreditBeforeMinor,0);
  assert.equal(q.dueMinor,18000);
  assert.equal(q.orderUpdatedAt,(await send('GET','/orders/'+id)).json().order.updatedAt);
  assert.deepEqual(q.effects.map((e:{releasedPieces:number;restockedPieces:number})=>
    [e.releasedPieces,e.restockedPieces]),[[1,0]]);
  const after=await owner.query(
    `SELECT (SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2) part,
      (SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$2) cash,
      (SELECT count(*)::int FROM audit_events WHERE shop_id=$1 AND target_id=$2) audits,
      (SELECT count(*)::int FROM idempotency_keys WHERE shop_id=$1) keys,
      (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1 AND invoice_line_id=$3) moves,
      (SELECT stock_on_hand::int FROM catalog_products WHERE shop_id=$1 AND id=$4) physical,
      (SELECT reserved_pieces::int FROM catalog_products WHERE shop_id=$1 AND id=$4) reserved`,
    [a.shopId,id,line,p]);
  assert.deepEqual(after.rows[0],before.rows[0],'read-only preview must not create events or move stock');
  const body={...draft,confirmed:true,reason:'Synthetic inspected return for quote QA',
    expectedCreditMinor:q.expectedCreditMinor,expectedCreditBeforeMinor:q.expectedCreditBeforeMinor};
  const posted=await send('POST',post,body,a.cookie,randomUUID());
  assert.equal(posted.statusCode,201,posted.body);
  assert.equal(posted.json().dueMinor,q.dueMinor);
  assert.equal((await send('POST',post,body,a.cookie,randomUUID())).statusCode,409);
  const next={scope:'PARTIAL_ITEMS',refundAmountMinor:5000,
    items:[{invoiceLineId:line,quantity:'1',receivedQuantity:'1',inspected:true,restockable:true}]};
  const second=await send('POST',preview,next);
  assert.equal(second.statusCode,200,second.body);
  assert.equal(second.json().expectedCreditBeforeMinor,9500);
  assert.equal(second.json().expectedCreditMinor,9500);
  assert.equal(second.json().dueMinor,13500);
  assert.deepEqual(second.json().effects.map((e:{releasedPieces:number;restockedPieces:number})=>
    [e.releasedPieces,e.restockedPieces]),[[0,1]]);
  // A pre-existing owner session no longer authorizes even a READ ONLY quote.
  await owner.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[a.shopId,a.id]);
  assert.equal((await send('POST',preview,next)).statusCode,403);
});
