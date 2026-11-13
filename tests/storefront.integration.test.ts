import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {buildApp} from '../src/app.js';
import {pool} from '../src/db.js';
import {config} from '../src/config.js';

test('PostgreSQL 18 isolated storefront: tenant, publication, idempotent request and canonical stock reservation',async t=>{
  const appUrl=new URL(config.databaseUrl);
  const ownerUrl=new URL(config.ownerUrl);
  const dbName=decodeURIComponent(appUrl.pathname.slice(1));
  if(process.env.NODE_ENV==='production'||!dbName.startsWith('ozzyl_billing_storefront_')||
    appUrl.hostname!=='127.0.0.1'||appUrl.port!=='55492'||
    ownerUrl.hostname!=='127.0.0.1'||ownerUrl.port!=='55492'||
    appUrl.pathname!==ownerUrl.pathname){
    t.skip('Requires an explicitly provisioned disposable local storefront PostgreSQL database; shared and production DBs are prohibited');
    return;
  }
  const app=await buildApp();
  const db=new pg.Client({connectionString:config.ownerUrl});
  await db.connect();
  t.after(async()=>{await app.close();await pool.end();await db.end();});
  const suffix=randomUUID().replaceAll('-','').slice(0,12);
  const shopA=randomUUID(),shopB=randomUUID();
  const userA=randomUUID(),userB=randomUUID();
  const tokenA='qa-token-'+randomUUID(),tokenB='qa-token-'+randomUUID();
  const slugA='qa-store-'+suffix+'-a',slugB='qa-store-'+suffix+'-b';
  for(const [user,shop,slug,token,part] of [
    [userA,shopA,slugA,tokenA,'a'],[userB,shopB,slugB,tokenB,'b']
  ] as const){
    await db.query(
      "INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!QA_ONLY!',now())",
      [user,'storefront-'+suffix+'-'+part+'@example.invalid','Test Merchant '+part]
    );
    await db.query(
      "INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
      [shop,slug,'QA Store '+part,user]
    );
    await db.query(
      "INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",
      [shop,user]
    );
    const digest=createHash('sha256').update(token).digest('hex');
    await db.query(
      "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",
      [digest,user]
    );
  }
  const cookieA='ozzyl_session='+tokenA,cookieB='ozzyl_session='+tokenB;
  const baseHeaders={'x-ozzyl-client':'1','content-type':'application/json'};
  const send=(method:'GET'|'POST'|'PATCH'|'PUT',url:string,payload?:object,cookie?:string,extra?:Record<string,string>)=>
    app.inject({method,url,payload,headers:{...baseHeaders,...(cookie?{cookie}:{}),...extra}});
  const prefix='/api/shops/'+shopA;
  const publicUrl='/api/storefront/'+slugA;
  const unavailable=await send('GET',publicUrl);
  assert.equal(unavailable.statusCode,404,unavailable.body);
  const otherUpdate=await send('PUT',prefix+'/storefront/settings',{enabled:true,tagline:'Other owner'},cookieB);
  assert.equal(otherUpdate.statusCode,403,otherUpdate.body);
  const categoryCreated=await send('POST',prefix+'/retail/categories',{name:'QA Grocery'},cookieA);
  assert.equal(categoryCreated.statusCode,201,categoryCreated.body);
  const categoryId=categoryCreated.json().category.id as string;
  const product=await send('POST',prefix+'/products',{
    name:'Online QA tea',sku:'STORE-'+suffix,categoryId,
    unitPriceMinor:1599,active:true,trackStock:true,initialStockPieces:4
  },cookieA);
  assert.equal(product.statusCode,201,product.body);
  const productId=product.json().id as string;
  const enable=await send('PUT',prefix+'/storefront/settings',{enabled:true,tagline:'Same local inventory'},cookieA);
  assert.equal(enable.statusCode,200,enable.body);
  const empty=await send('GET',publicUrl);
  assert.equal(empty.statusCode,200,empty.body);
  assert.equal(empty.json().products.length,0,'Products must not be published by default');
  const publish=await send('PATCH',prefix+'/storefront/products/'+productId,{published:true},cookieA);
  assert.equal(publish.statusCode,200,publish.body);
  const listed=await send('GET',publicUrl);
  assert.equal(listed.statusCode,200,listed.body);
  assert.equal(listed.json().products.length,1);
  assert.equal(listed.json().products[0].availablePieces,4);
  assert.deepEqual(listed.json().categories,[{id:categoryId,name:'QA Grocery'}]);
  const categoryListing=await send('GET',publicUrl+'?categoryId='+categoryId);
  assert.equal(categoryListing.statusCode,200,categoryListing.body);
  assert.equal(categoryListing.json().products.length,1);
  const anotherCategoryListing=await send('GET',publicUrl+'?categoryId='+randomUUID());
  assert.equal(anotherCategoryListing.statusCode,200,anotherCategoryListing.body);
  assert.equal(anotherCategoryListing.json().products.length,0);
  assert.equal(anotherCategoryListing.json().categories.length,1);
  assert.equal(JSON.stringify(listed.json()).includes('costPriceMinor'),false);
  const body={
    customer:{name:'QA Buyer',phone:'01712345678',address:'QA Barguna'},
    items:[{productId,quantity:2}],note:null
  };
  const requestKey='storefront-'+randomUUID();
  const created=await send('POST',publicUrl+'/orders',body,undefined,{'idempotency-key':requestKey});
  assert.equal(created.statusCode,202,created.body);
  const requestId=created.json().reference as string;
  assert.equal(created.json().status,'REQUESTED');
  const repeat=await send('POST',publicUrl+'/orders',body,undefined,{'idempotency-key':requestKey});
  assert.equal(repeat.statusCode,200,repeat.body);
  assert.equal(repeat.json().reference,requestId);
  assert.equal(repeat.json().replayed,true);
  const mismatch=await send('POST',publicUrl+'/orders',
    {...body,customer:{...body.customer,name:'Another buyer'}},undefined,{'idempotency-key':requestKey});
  assert.equal(mismatch.statusCode,409,mismatch.body);
  const before=await db.query('SELECT reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2',[shopA,productId]);
  assert.equal(Number(before.rows[0].reserved_pieces),0,'Buyer request must not reserve stock');
  const acceptance={expectedDeliveryOn:new Date(Date.now()+21600000+86400000).toISOString().slice(0,10)};
  const noDeliveryDate=await send('POST',prefix+'/storefront/requests/'+requestId+'/accept',{},cookieA);
  assert.equal(noDeliveryDate.statusCode,422,'Owner must choose a delivery date');
  const foreignAccept=await send('POST',prefix+'/storefront/requests/'+requestId+'/accept',acceptance,cookieB);
  assert.equal(foreignAccept.statusCode,403,foreignAccept.body);
  const accepted=await send('POST',prefix+'/storefront/requests/'+requestId+'/accept',acceptance,cookieA);
  assert.equal(accepted.statusCode,200,accepted.body);
  assert.equal(accepted.json().status,'ACCEPTED');
  const invoiceId=accepted.json().invoiceId as string;
  assert.ok(invoiceId);
  const replayAcceptance=await send('POST',prefix+'/storefront/requests/'+requestId+'/accept',acceptance,cookieA);
  assert.equal(replayAcceptance.statusCode,200,replayAcceptance.body);
  assert.equal(replayAcceptance.json().invoiceId,invoiceId);
  assert.equal(replayAcceptance.json().replayed,true);
  const inv=await db.query('SELECT total_minor,paid_minor,tracked_order,shop_id FROM invoices WHERE id=$1',[invoiceId]);
  assert.equal(Number(inv.rows[0].total_minor),3198);
  assert.equal(Number(inv.rows[0].paid_minor),0);
  assert.equal(inv.rows[0].tracked_order,true);
  assert.equal(inv.rows[0].shop_id,shopA);
  const stock=await db.query('SELECT stock_on_hand,reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2',[shopA,productId]);
  assert.equal(Number(stock.rows[0].stock_on_hand),4);
  assert.equal(Number(stock.rows[0].reserved_pieces),2);
  const unavailableStock=await send('POST',publicUrl+'/orders',
    {...body,items:[{productId,quantity:3}]},undefined,{'idempotency-key':'storefront-'+randomUUID()});
  assert.equal(unavailableStock.statusCode,409,unavailableStock.body);
  // Two distinct buyer requests may both exist before stock reservation.
  // Accepting both at the same instant must allow exactly one last-stock
  // reservation. Neither the second invoice nor a partial stock mutation may survive.
  const simultaneous=await Promise.all(['Buyer Two','Buyer Three'].map(name=>
    send('POST',publicUrl+'/orders',{...body,customer:{...body.customer,name}},
      undefined,{'idempotency-key':'storefront-'+randomUUID()})));
  assert.deepEqual(simultaneous.map(r=>r.statusCode),[202,202],simultaneous.map(r=>r.body).join(' '));
  const [acceptedTwo,acceptedThree]=await Promise.all(simultaneous.map(r=>
    send('POST',prefix+'/storefront/requests/'+r.json().reference+'/accept',acceptance,cookieA)));
  assert.deepEqual([acceptedTwo.statusCode,acceptedThree.statusCode].sort((a,b)=>a-b),[200,409],
    acceptedTwo.body+' | '+acceptedThree.body);
  const finalStock=await db.query('SELECT reserved_pieces FROM catalog_products WHERE shop_id=$1 AND id=$2',[shopA,productId]);
  assert.equal(Number(finalStock.rows[0].reserved_pieces),4);
  const finalInvoices=await db.query('SELECT count(*)::int AS count FROM invoices WHERE shop_id=$1 AND tracked_order=true',[shopA]);
  assert.equal(finalInvoices.rows[0].count,2);
  const outsideScope=await pool.query('SELECT id FROM storefront_order_requests WHERE shop_id=$1',[shopA]);
  assert.equal(outsideScope.rowCount,0,'Forced RLS must hide buyer requests outside scoped transaction');
  const otherShop=await send('GET','/api/storefront/'+slugB);
  assert.equal(otherShop.statusCode,404,otherShop.body);
});
