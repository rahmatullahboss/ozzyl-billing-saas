/** CP83 real combined 49-migration Fastify + PostgreSQL18 RLS acceptance.
 * Invoked by the CP83 isolated Docker runner against its **disposable**
 * 127.0.0.1 postgres database only. No live billing/Dealer/PSP access.
 */
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import pg from 'pg';
if(process.env.CP83_RI_LOCAL_ONLY!=='YES'||process.env.NODE_ENV==='production'||
    process.env.CI||process.env.GITHUB_ACTIONS)
  throw Error('CP83 retail intelligence QA requires local-only option');
for(const name of ['DATABASE_URL','DATABASE_OWNER_URL']){
  const url=new URL(process.env[name]??'');
  if(url.protocol!=='postgres:'||url.hostname!=='127.0.0.1'||
     url.pathname!=='/posnext_restore_cp81')
    throw Error('CP83 refuses non-disposable PostgreSQL target');
}
const {buildApp}=await import('../src/app.js');
const {pool}=await import('../src/db.js');
const owner=new pg.Client({connectionString:process.env.DATABASE_OWNER_URL});
await owner.connect();
const id=()=>randomUUID();
const hashes=t=>createHash('sha256').update(t).digest('hex');
const [ownerA,ownerB,cashierA,shopA,shopB,customerA,customerB,productA,productB,invoiceA]=
  Array.from({length:10},id);
const users=[ownerA,ownerB,cashierA],tokens=users.map(()=>randomBytes(32).toString('base64url'));
const cookie=i=>({cookie:'ozzyl_session='+tokens[i],'x-ozzyl-client':'1'});
const stats={checks:0};
function pass(msg){stats.checks++;console.log('[CP83 RI PG18] PASS '+msg);}
let app;
try{
  // All rows are synthetic and exist only on the disposable restored CP83 DB.
  for(let i=0;i<users.length;i++){
    await owner.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
      VALUES($1,$2,$3,'QA-NO-PASSWORD',now())`,
      [users[i],'cp83-user-'+users[i]+'@example.invalid','CP83 '+i]);
    await owner.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
      VALUES($1,$2,now()+interval '1 day')`,[hashes(tokens[i]),users[i]]);
  }
  for(const [shop,person,letter] of [[shopA,ownerA,'a'],[shopB,ownerB,'b']]){
    await owner.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until)
      VALUES($1,$2,$3,$4,now()+interval '90 days')`,
      [shop,'cp83-ri-'+letter+'-'+shop.slice(0,8),'CP83 synthetic '+letter,person]);
    await owner.query(`INSERT INTO memberships(shop_id,user_id,role,active)
      VALUES($1,$2,'OWNER',true)`,[shop,person]);
  }
  await owner.query(`INSERT INTO memberships(shop_id,user_id,role,active)
    VALUES($1,$2,'CASHIER',true)`,[shopA,cashierA]);
  await owner.query(`INSERT INTO customers(id,shop_id,name,phone,active)
    VALUES($1,$2,'RI-A Synthetic Buyer','+8801711110001',true),
          ($3,$4,'RI-B Private Buyer','+8801711110002',true)`,
    [customerA,shopA,customerB,shopB]);
  for(const [product,shop,name,sku] of [
    [productA,shopA,'CP83 A unsold apples','CP83_A_APPLES'],
    [productB,shopB,'CP83 B PRIVATE potatoes','CP83_B_PRIVATE']]){
    await owner.query(`INSERT INTO catalog_products(
      id,shop_id,name,sku,unit_price_minor,active,track_stock,
      stock_on_hand,reserved_pieces,created_at)
      VALUES($1,$2,$3,$4,100,true,true,8,2,now()-interval '45 days')`,
      [product,shop,name,sku]);
  }
  await owner.query(`INSERT INTO invoices(
    id,shop_id,invoice_no,cashier_user_id,status,total_minor,
    paid_minor,customer_id,created_at)
    VALUES($1,$2,1,$3,'POSTED',10000,10000,$4,now()-interval '1 day')`,
    [invoiceA,shopA,cashierA,customerA]);
  const invoiceB=id();
  await owner.query(`INSERT INTO invoices(
    id,shop_id,invoice_no,cashier_user_id,status,total_minor,
    paid_minor,customer_id,created_at)
    VALUES($1,$2,1,$3,'POSTED',99000,99000,$4,now()-interval '1 day')`,
    [invoiceB,shopB,ownerB,customerB]);
  app=await buildApp();
  const paths={
    product:shop=>'/api/shops/'+shop+'/retail/product-intelligence',
    customer:shop=>'/api/shops/'+shop+'/customers/intelligence'
  };
  const request=(url,index)=>app.inject({method:'GET',url,
    headers:index===null?{}:cookie(index)});
  // Product Intelligence permission checks must be on real default buildApp.
  const unauthProduct=await request(paths.product(shopA),null);
  const cashierProduct=await request(paths.product(shopA),2);
  const crossProduct=await request(paths.product(shopB),0);
  assert.equal(unauthProduct.statusCode,401,unauthProduct.body);
  assert.equal(cashierProduct.statusCode,403,cashierProduct.body);
  assert.equal(crossProduct.statusCode,403,crossProduct.body);
  pass('Product Intelligence: anonymous 401, cashier/cross-Shop 403');
  const pA=await request(paths.product(shopA),0);
  const pB=await request(paths.product(shopB),1);
  assert.equal(pA.statusCode,200,pA.body);
  assert.equal(pB.statusCode,200,pB.body);
  assert.equal(pA.json().total,1);
  assert.equal(pB.json().total,1);
  assert.equal(pA.json().products[0].productId,productA);
  assert.equal(pB.json().products[0].productId,productB);
  assert.equal(pA.body.includes('PRIVATE'),false);
  assert.equal(pB.body.includes('apples'),false);
  assert.equal(pA.json().scope,'ACTIVE_TRACKED_ONLY');
  assert.equal(pA.json().products[0].classification,'UNSOLD');
  pass('Product Intelligence: two Shop-only unsold lists, reserved stock not a sale');
  const invalidWindow=await request(paths.product(shopA)+'?windowDays=7',0);
  const foreignSelector=await request(paths.product(shopA)+'?dealerId='+ownerB,0);
  assert.equal(invalidWindow.statusCode,422,invalidWindow.body);
  assert.equal(foreignSelector.statusCode,422,foreignSelector.body);
  pass('Product Intelligence: invalid window and arbitrary foreign context denied');
  const unauthCustomer=await request(paths.customer(shopA),null);
  const cashierCustomer=await request(paths.customer(shopA),2);
  const crossCustomer=await request(paths.customer(shopB),0);
  assert.equal(unauthCustomer.statusCode,401,unauthCustomer.body);
  assert.equal(cashierCustomer.statusCode,403,cashierCustomer.body);
  assert.equal(crossCustomer.statusCode,403,crossCustomer.body);
  pass('Customer Intelligence: anonymous 401, cashier/cross-Shop 403');
  const cA=await request(paths.customer(shopA),0);
  const cB=await request(paths.customer(shopB),1);
  assert.equal(cA.statusCode,200,cA.body);
  assert.equal(cB.statusCode,200,cB.body);
  assert.equal(cA.json().total,'1');
  assert.equal(cB.json().total,'1');
  assert.equal(cA.json().customers[0].id,customerA);
  assert.equal(cB.json().customers[0].id,customerB);
  assert.equal(cA.json().customers[0].adjustedBilledMinor,'10000');
  assert.equal(cB.json().customers[0].adjustedBilledMinor,'99000');
  assert.equal(cA.body.includes('RI-B Private Buyer'),false);
  assert.equal(cB.body.includes('RI-A Synthetic Buyer'),false);
  pass('Customer Intelligence: real linked POSTED invoices, correct per-Shop billed totals');
  const repeat=await request(paths.customer(shopA)+'?segment=repeat',0);
  const badFilter=await request(paths.customer(shopA)+'?windowDays=12',0);
  assert.equal(repeat.statusCode,200,repeat.body);
  assert.equal(repeat.json().total,'0');
  assert.equal(badFilter.statusCode,422,badFilter.body);
  pass('Customer Intelligence: cohort repeat vs one-time and invalid query bounded');
  const sql=await owner.query(`SELECT
    (SELECT count(*)::integer FROM invoice_order_partial_returns) AS returns_count,
    (SELECT count(*)::integer FROM dealer_command_requests) AS dealer_command_count`);
  assert.equal(sql.rows[0].returns_count,0);
  assert.equal(sql.rows[0].dealer_command_count,0);
  pass('Analytics read-only: no partial returns, Dealer commands or money writes');
  await owner.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',
    [shopA,ownerA]);
  const revokedCustomer=await request(paths.customer(shopA),0);
  const revokedProduct=await request(paths.product(shopA),0);
  assert.equal(revokedCustomer.statusCode,403,revokedCustomer.body);
  assert.equal(revokedProduct.statusCode,403,revokedProduct.body);
  pass('Mid-session Owner grant revocation immediately denies both intelligence endpoints');
  console.log(JSON.stringify({
    status:'CP83_RETAIL_INTELLIGENCE_PG18_PASS',checks:stats.checks,
    twoShopIsolation:true,restrictedAppRole:true,ownerOnly:true,
    realFundsMoved:false,providerVerified:false,productionGO:false
  }));
}finally{
  if(app)await app.close().catch(()=>{});
  await pool.end().catch(()=>{});
  await owner.end().catch(()=>{});
}
