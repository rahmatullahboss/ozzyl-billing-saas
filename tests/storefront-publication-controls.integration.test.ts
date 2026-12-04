import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import pg from 'pg';
import {buildApp} from '../src/app.js';
import {pool} from '../src/db.js';
import {config} from '../src/config.js';

test('storefront owner publication controls: opt-in, bulk, manual override, tenant and role isolation',async t=>{
  const appUrl=new URL(config.databaseUrl),ownerUrl=new URL(config.ownerUrl);
  if(process.env.NODE_ENV==='production'||!/^\/ozzyl_billing_storefront_[a-f0-9]{24}$/.test(appUrl.pathname)||
    [appUrl,ownerUrl].some(url=>url.hostname!=='127.0.0.1'||url.port!==(process.env.OZZYL_STOREFRONT_FRESH_CLUSTER==='YES'?'55998':'55492')||url.pathname!==appUrl.pathname)){
    t.skip('Requires guarded disposable local storefront PostgreSQL database');
    return;
  }
  const db=new pg.Client({connectionString:config.ownerUrl});
  await db.connect();
  const app=await buildApp();
  t.after(async()=>{await app.close();await pool.end();await db.end();});
  const merchants=await Promise.all([0,1].map(async index=>{
    const user=randomUUID(),shop=randomUUID(),slug='qa-publish-'+randomUUID().slice(0,8);
    const session=randomUUID();
    await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'QA Merchant','!QA_ONLY!',now())",[user,user+'@example.invalid']);
    await db.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'QA Store',$3,now()+interval '30 days')",[shop,slug,user]);
    await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,user]);
    await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",[createHash('sha256').update(session).digest('hex'),user]);
    return {user,shop,slug,session,index};
  }));
  const [a,b]=merchants;
  const prefix='/api/shops/'+a.shop,publicUrl='/api/storefront/'+a.slug;
  const send=(method:'GET'|'POST'|'PUT'|'PATCH',url:string,payload?:object,session?:string)=>app.inject({method,url,payload,headers:{'x-ozzyl-client':'1','content-type':'application/json',...(session?{cookie:'ozzyl_session='+session}:{})}});
  const owner=(method:'GET'|'POST'|'PUT'|'PATCH',url:string,payload?:object)=>send(method,prefix+url,payload,a.session);
  const product=(name:string,extra:object={})=>({name,unitPriceMinor:1000,active:true,trackStock:false,...extra});
  const create=async(name:string,extra:object={})=>{
    const r=await owner('POST','/products',product(name,extra));assert.equal(r.statusCode,201,r.body);return r.json().id as string;
  };
  const listed=async()=>{
    const r=await send('GET',publicUrl);assert.equal(r.statusCode,200,r.body);
    return (r.json().products as {id:string}[]).map(x=>x.id).sort();
  };
  const configBefore=await owner('GET','/storefront/settings');
  assert.equal(configBefore.statusCode,200,configBefore.body);
  assert.equal(configBefore.json().autoPublish,true);
  assert.equal(configBefore.json().enabled,false);
  const before=await create('Before storefront');
  const disabled=await send('GET',publicUrl);assert.equal(disabled.statusCode,404,disabled.body);
  const saved=await owner('PUT','/storefront/settings',{enabled:true,tagline:'QA',autoPublish:true});assert.equal(saved.statusCode,200,saved.body);
  assert.deepEqual(await listed(),[]);
  const automatic=await create('Automatically published');
  const manualOff=await create('Manual off',{storefrontPublished:false});
  await create('Weight based',{unitCode:'KG'});
  await create('Inactive',{active:false});
  assert.deepEqual(await listed(),[automatic]);
  const rejected=await owner('POST','/products',product('Invalid publication',{unitCode:'KG',storefrontPublished:true}));
  assert.equal(rejected.statusCode,422,rejected.body);
  const other=await send('POST','/api/shops/'+b.shop+'/products',product('Other merchant'),b.session);
  assert.equal(other.statusCode,201,other.body);
  const bulkUrl=prefix+'/storefront/products/publish-all';
  const unauthorized=await send('POST',bulkUrl,{},b.session);
  assert.equal(unauthorized.statusCode,403,unauthorized.body);
  const anonymous=await send('POST',bulkUrl,{});
  assert.equal(anonymous.statusCode,401,anonymous.body);
  const cashier=randomUUID(),cashierSession=randomUUID();
  await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'QA Cashier','!QA_ONLY!',now())",[cashier,cashier+'@example.invalid']);
  await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[a.shop,cashier]);
  await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",[createHash('sha256').update(cashierSession).digest('hex'),cashier]);
  const denied=await send('POST',bulkUrl,{},cashierSession);assert.equal(denied.statusCode,403,denied.body);
  const bulk=await owner('POST','/storefront/products/publish-all',{});
  assert.equal(bulk.statusCode,200,bulk.body);assert.equal(bulk.json().publishedCount,2);
  assert.deepEqual(await listed(),[automatic,before,manualOff].sort());
  const replay=await owner('POST','/storefront/products/publish-all',{});
  assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().publishedCount,0);
  const off=await owner('PATCH','/products/'+automatic,product('Automatically published',{storefrontPublished:false}));
  assert.equal(off.statusCode,200,off.body);
  const edit=await owner('PATCH','/products/'+automatic,product('Still private'));
  assert.equal(edit.statusCode,200,edit.body);
  assert.deepEqual(await listed(),[before,manualOff].sort());
  const toggle=await owner('PUT','/storefront/settings',{enabled:true,tagline:'QA',autoPublish:false});
  assert.equal(toggle.statusCode,200,toggle.body);
  const read=await owner('GET','/storefront/settings');assert.equal(read.json().autoPublish,false);
  await create('After auto disabled');
  assert.deepEqual(await listed(),[before,manualOff].sort());
  const explicit=await create('Manual on',{storefrontPublished:true});
  assert.deepEqual(await listed(),[before,manualOff,explicit].sort());

  // V11-05 connected buyer -> Owner -> canonical tracked invoice/stock:
  // a public request alone must NEVER create paid money or reserve stock.
  const stockId=await create('Tracked delivery item',{
    trackStock:true,initialStockPieces:3,storefrontPublished:true
  });
  const orderBody={
    customer:{name:'Synthetic Buyer',phone:'01712345678',address:'QA local-only'},
    items:[{productId:stockId,quantity:2}],note:null
  };
  const orderKey='v11-order-'+randomUUID();
  const requestOrder=(key:string,body:object)=>app.inject({
    method:'POST',url:publicUrl+'/orders',payload:body,
    headers:{'x-ozzyl-client':'1','content-type':'application/json','idempotency-key':key}
  });
  const pending=await requestOrder(orderKey,orderBody);
  assert.equal(pending.statusCode,202,pending.body);
  assert.equal(pending.json().status,'REQUESTED');
  assert.equal(pending.json().replayed,false);
  const requestId=pending.json().reference as string;
  const repeated=await requestOrder(orderKey,orderBody);
  assert.equal(repeated.statusCode,200,repeated.body);
  assert.equal(repeated.json().reference,requestId);
  assert.equal(repeated.json().replayed,true);
  const changed=await requestOrder(orderKey,{
    ...orderBody,customer:{...orderBody.customer,name:'Different buyer'}
  });
  assert.equal(changed.statusCode,409,changed.body);
  const beforeAcceptance=await db.query(
    'SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [a.shop,stockId]);
  assert.equal(Number(beforeAcceptance.rows[0].stock_on_hand),3);
  assert.equal(Number(beforeAcceptance.rows[0].reserved_pieces),0);
  const acceptance={expectedDeliveryOn:new Date(Date.now()+2*86400000).toISOString().slice(0,10)};
  const foreignAccept=await send('POST',prefix+'/storefront/requests/'+requestId+'/accept',
    acceptance,b.session);
  assert.equal(foreignAccept.statusCode,403,foreignAccept.body);
  const accepted=await owner('POST','/storefront/requests/'+requestId+'/accept',acceptance);
  assert.equal(accepted.statusCode,200,accepted.body);
  assert.equal(accepted.json().status,'ACCEPTED');
  assert.ok(accepted.json().invoiceId,'Only the canonical backend creates an invoice');
  const invoiceId=accepted.json().invoiceId as string;
  const replayAccepted=await owner('POST','/storefront/requests/'+requestId+'/accept',acceptance);
  assert.equal(replayAccepted.statusCode,200,replayAccepted.body);
  assert.equal(replayAccepted.json().invoiceId,invoiceId);
  assert.equal(replayAccepted.json().replayed,true);
  const canonical=await db.query(
    'SELECT total_minor,paid_minor,tracked_order,shop_id FROM invoices WHERE shop_id=$1 AND id=$2',
    [a.shop,invoiceId]);
  assert.equal(canonical.rowCount,1);
  assert.equal(Number(canonical.rows[0].total_minor),2000);
  assert.equal(Number(canonical.rows[0].paid_minor),0);
  assert.equal(canonical.rows[0].tracked_order,true);
  const afterAcceptance=await db.query(
    'SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [a.shop,stockId]);
  assert.equal(Number(afterAcceptance.rows[0].stock_on_hand),3);
  assert.equal(Number(afterAcceptance.rows[0].reserved_pieces),2);
  const oversold=await requestOrder('v11-order-'+randomUUID(),{
    ...orderBody,items:[{productId:stockId,quantity:2}]
  });
  assert.equal(oversold.statusCode,409,oversold.body);

  // Owner partially hands over one of the two reserved physical pieces.
  // Delivery must decrease physical stock and reservations separately.
  const lines=await db.query(
    'SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',[a.shop,invoiceId]);
  assert.equal(lines.rowCount,1);
  const handKey='v11-handover-'+randomUUID();
  const handover=()=>app.inject({
    method:'POST',url:prefix+'/orders/'+invoiceId+'/handovers',
    payload:{
      items:[{invoiceLineId:lines.rows[0].id,quantity:'1'}],
      handedOverOn:new Date(Date.now()+21600000).toISOString().slice(0,10),
      recipientName:'Synthetic Buyer',recipientPhone:null,note:null
    },
    headers:{'x-ozzyl-client':'1','content-type':'application/json',
      'idempotency-key':handKey,cookie:'ozzyl_session='+a.session}
  });
  const delivered=await handover();
  assert.equal(delivered.statusCode,200,delivered.body);
  assert.ok(delivered.json().newHandoverId);
  const deliveredReplay=await handover();
  assert.equal(deliveredReplay.statusCode,200,deliveredReplay.body);
  const handoverRows=await db.query(
    'SELECT count(*)::int AS n FROM invoice_handovers WHERE shop_id=$1 AND invoice_id=$2',
    [a.shop,invoiceId]);
  assert.equal(handoverRows.rows[0].n,1,'Handover idempotency must preserve one physical movement');
  const afterDelivery=await db.query(
    'SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [a.shop,stockId]);
  assert.equal(Number(afterDelivery.rows[0].stock_on_hand),2);
  assert.equal(Number(afterDelivery.rows[0].reserved_pieces),1);

  // Return the delivered piece with inspection and cancel the outstanding
  // reservation in the SAME canonical adjustment. No money was ever paid;
  // this must create credit, not a fabricated cash refund.
  const returnItems=[{
    invoiceLineId:lines.rows[0].id,quantity:'2',receivedQuantity:'1',
    inspected:true,restockable:true
  }];
  const returnUrl=prefix+'/orders/'+invoiceId+'/returns';
  const preview=await owner('POST','/orders/'+invoiceId+'/returns/preview',{
    scope:'PARTIAL_ITEMS',refundAmountMinor:0,items:returnItems
  });
  assert.equal(preview.statusCode,200,preview.body);
  const quote=preview.json();
  assert.equal(quote.expectedCreditMinor,2000);
  const returnKey='v11-return-'+randomUUID();
  const adjust=()=>app.inject({
    method:'POST',url:returnUrl,
    payload:{
      confirmed:true,scope:'PARTIAL_ITEMS',
      reason:'Synthetic buyer cancels delivered and reserved pieces',
      expectedCreditBeforeMinor:quote.expectedCreditBeforeMinor,
      expectedCreditMinor:quote.expectedCreditMinor,refundAmountMinor:0,
      items:returnItems
    },
    headers:{'x-ozzyl-client':'1','content-type':'application/json',
      'idempotency-key':returnKey,cookie:'ozzyl_session='+a.session}
  });
  const returned=await adjust();
  assert.equal(returned.statusCode,201,returned.body);
  assert.equal(returned.json().scope,'PARTIAL_ITEMS');
  const returnedAgain=await adjust();
  assert.equal(returnedAgain.statusCode,200,returnedAgain.body);
  const afterReturn=await db.query(
    'SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [a.shop,stockId]);
  assert.equal(Number(afterReturn.rows[0].stock_on_hand),3);
  assert.equal(Number(afterReturn.rows[0].reserved_pieces),0);
  const fakeRefunds=await db.query(
    'SELECT count(*)::int AS n FROM refund_records WHERE shop_id=$1 AND invoice_id=$2',
    [a.shop,invoiceId]);
  assert.equal(fakeRefunds.rows[0].n,0,
    'Zero-payment return must not manufacture a payment refund');

  // Two outstanding requests can be recorded for the same last unit;
  // canonical acceptance must serialize their stock reservations.
  const lastPiece=await create('Last physical unit',{
    trackStock:true,initialStockPieces:1,storefrontPublished:true
  });
  const races=await Promise.all(['Race A','Race B'].map(name=>
    requestOrder('v11-order-'+randomUUID(),{
      ...orderBody,customer:{...orderBody.customer,name},
      items:[{productId:lastPiece,quantity:1}]
    })));
  assert.deepEqual(races.map(x=>x.statusCode),[202,202],
    races.map(x=>x.body).join(' | '));
  const racedAccepts=await Promise.all(races.map(x=>
    owner('POST','/storefront/requests/'+x.json().reference+'/accept',acceptance)));
  assert.deepEqual(racedAccepts.map(x=>x.statusCode).sort((x,y)=>x-y),[200,409],
    racedAccepts.map(x=>x.body).join(' | '));
  const raceStock=await db.query(
    'SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [a.shop,lastPiece]);
  assert.equal(Number(raceStock.rows[0].stock_on_hand),1);
  assert.equal(Number(raceStock.rows[0].reserved_pieces),1);
  const raceInvoices=await db.query(
    'SELECT count(*)::int AS n FROM invoice_lines WHERE shop_id=$1 AND product_id=$2',
    [a.shop,lastPiece]);
  assert.equal(raceInvoices.rows[0].n,1,'Only one accepted request may reserve and invoice last unit');

  // A buyer's old quoted price cannot be silently changed at Owner acceptance.
  const reprice=await create('Price locked pending request',{
    trackStock:true,initialStockPieces:2,storefrontPublished:true
  });
  const quoteRequest=await requestOrder('v11-order-'+randomUUID(),{
    ...orderBody,items:[{productId:reprice,quantity:1}]
  });
  assert.equal(quoteRequest.statusCode,202,quoteRequest.body);
  const priceChanged=await owner('PATCH','/products/'+reprice,product('Price locked pending request',{
    unitPriceMinor:2700,trackStock:true,storefrontPublished:true
  }));
  assert.equal(priceChanged.statusCode,200,priceChanged.body);
  const staleAcceptance=await owner('POST',
    '/storefront/requests/'+quoteRequest.json().reference+'/accept',acceptance);
  assert.equal(staleAcceptance.statusCode,409,staleAcceptance.body);
  const notReserved=await db.query(
    'SELECT reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [a.shop,reprice]);
  assert.equal(Number(notReserved.rows[0].reserved_pieces),0);
  const noInvoice=await db.query(
    'SELECT count(*)::int AS n FROM invoice_lines WHERE shop_id=$1 AND product_id=$2',
    [a.shop,reprice]);
  assert.equal(noInvoice.rows[0].n,0,'Stale price must not leave an invoice');

  const posted=await db.query('SELECT count(*)::int AS n FROM invoices WHERE shop_id=$1 AND id=$2',
    [a.shop,invoiceId]);
  assert.equal(posted.rows[0].n,1,'Duplicate ACK must never create a second posted invoice');
  const foreignInvoice=await db.query(
    'SELECT count(*)::int AS n FROM invoices WHERE shop_id=$1 AND id=$2',[b.shop,invoiceId]);
  assert.equal(foreignInvoice.rows[0].n,0,'Invoice never leaks into another merchant');

  const otherFlag=await db.query('SELECT storefront_published FROM catalog_products WHERE shop_id=$1 AND id=$2',[b.shop,other.json().id]);
  assert.equal(otherFlag.rows[0].storefront_published,false);
  const audit=await db.query("SELECT count(*)::int AS n FROM audit_events WHERE shop_id=$1 AND action='STOREFRONT_PRODUCTS_BULK_PUBLISHED'",[a.shop]);
  assert.equal(audit.rows[0].n,1);
});
