import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';

test('R04: isolated PostgreSQL owner analytics, tenant boundaries, historical prices and valuation', {timeout:120_000},async t=>{
  const {config}=await import('../src/config.js');
  const ownerUrl=new URL(config.ownerUrl),configuredApp=new URL(config.databaseUrl);
  if(ownerUrl.hostname!=='127.0.0.1'||ownerUrl.port!=='55492'||
      ownerUrl.username!=='ozzyl_owner'||configuredApp.hostname!=='127.0.0.1'||
      configuredApp.port!=='55492'||configuredApp.username!=='ozzyl_app'){
    t.skip('R04 requires the approved localhost-only PostgreSQL QA service');return;
  }
  const dbName='ozzyl_r04_qa_'+randomUUID().replaceAll('-','').slice(0,20);
  ownerUrl.pathname='/postgres';
  const admin=new pg.Client({connectionString:ownerUrl.toString()});
  const dbOwnerUrl=new URL(ownerUrl);dbOwnerUrl.pathname='/'+dbName;
  const dbAppUrl=new URL(configuredApp);dbAppUrl.pathname='/'+dbName;
  let owner:pg.Client|undefined;
  let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
  let db:typeof import('../src/db.js')|undefined;
  let created=false;
  await admin.connect();
  t.after(async()=>{
    await app?.close().catch(()=>undefined);
    await db?.pool.end().catch(()=>undefined);
    await owner?.end().catch(()=>undefined);
    if(created)await admin.query('DROP DATABASE "'+dbName+'" WITH (FORCE)');
    await admin.end();
  });
  const role=await admin.query("SELECT rolcanlogin,rolbypassrls FROM pg_roles WHERE rolname='ozzyl_app'");
  assert.equal(role.rows[0]?.rolbypassrls,false,'App must not bypass RLS');
  await admin.query('CREATE DATABASE "'+dbName+'"');
  created=true;
  owner=new pg.Client({connectionString:dbOwnerUrl.toString()});
  await owner.connect();
  for(const filename of [
    '001_init.sql','002_platform.sql','003_identity.sql','005_catalog_receipts.sql',
    '006_stock_barcodes.sql','007_invoice_templates.sql','008_subscription_control.sql',
    '009_google_identity.sql','010_expense_management.sql','011_retail_catalog.sql',
    '012_product_media.sql','013_stock_intelligence.sql','014_audit_ip.sql','016_tax_policy.sql'
  ])await owner.query(await readFile(new URL('../sql/'+filename,import.meta.url),'utf8'));

  const ids={
    ownerA:randomUUID(),ownerB:randomUUID(),cashierA:randomUUID(),cashierA2:randomUUID(),
    shopA:randomUUID(),shopB:randomUUID(),catA:randomUUID(),
    productA:randomUUID(),productNoCost:randomUUID(),productZero:randomUUID(),productB:randomUUID()
  };
  const tag=randomUUID().slice(0,10);
  const cookies=new Map<string,string>();
  async function person(key:'ownerA'|'ownerB'|'cashierA'|'cashierA2'){
    const id=ids[key],token=randomUUID()+randomUUID();
    cookies.set(key,'ozzyl_session='+token);
    await owner!.query(
      'INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,$4,now())',
      [id,'r04-'+key+'-'+tag+'@example.invalid',key,'synthetic-hash']
    );
    await owner!.query(
      "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
      [createHash('sha256').update(token).digest('hex'),id]
    );
  }
  for(const key of ['ownerA','ownerB','cashierA','cashierA2'] as const)await person(key);
  for(const [shopId,ownerId,label] of [[ids.shopA,ids.ownerA,'a'],[ids.shopB,ids.ownerB,'b']] as const){
    await owner.query(
      "INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '365 days')",
      [shopId,'r04-'+label+'-'+tag,'QA Shop '+label,ownerId]
    );
    await owner.query(
      "INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER')",
      [shopId,ownerId]
    );
  }
  for(const cashier of [ids.cashierA,ids.cashierA2])await owner.query(
    "INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'CASHIER')",
    [ids.shopA,cashier]
  );
  await owner.query('INSERT INTO catalog_categories(id,shop_id,name) VALUES($1,$2,$3)',[ids.catA,ids.shopA,'Beverages']);

  async function product(id:string,shopId:string,name:string,sku:string,cost:number|null,stock:number,category:string|null){
    await owner!.query(
      'INSERT INTO catalog_products(id,shop_id,name,sku,unit_price_minor,track_stock,stock_on_hand,cost_price_minor,category_id) VALUES($1,$2,$3,$4,2500,true,$5,$6,$7)',
      [id,shopId,name,sku,stock,cost,category]
    );
  }
  await product(ids.productA,ids.shopA,'Fresh Milk','MILK-01',400,7,ids.catA);
  await product(ids.productNoCost,ids.shopA,'Unpriced Cookies','COOKIE-01',null,9,null);
  await product(ids.productZero,ids.shopA,'Empty Shelf','ZERO-01',200,0,null);
  await product(ids.productB,ids.shopB,'Other Shop Milk','B-SECRET',700,50,null);

  let sequence=0;
  async function invoice(shopId:string,cashierId:string,issuedAt:string,status:'POSTED'|'VOIDED'|'REFUNDED',
    lines:Array<{id?:string;name:string;quantity:string;unitMinor:number;totalMinor:number}>){
    const id=randomUUID();
    const total=lines.reduce((n,line)=>n+line.totalMinor,0);
    await owner!.query(
      'INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor,created_at) VALUES($1,$2,$3,$4,$5,$6,$6,$7)',
      [id,shopId,++sequence,cashierId,status,total,issuedAt]
    );
    for(const [index,line] of lines.entries())await owner!.query(
      'INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [shopId,id,index+1,line.name,line.quantity,line.unitMinor,line.totalMinor,line.id??null]
    );
    return id;
  }
  // UTC 18:00 is Dhaka midnight. The two edge invoices are intentionally outside Nov 6.
  await invoice(ids.shopA,ids.cashierA,'2026-11-05T18:30:00Z','POSTED',[
    {id:ids.productA,name:'Historical Milk Label',quantity:'2',unitMinor:2500,totalMinor:5000},
    {id:ids.productNoCost,name:'Historical Cookie Label',quantity:'1',unitMinor:1500,totalMinor:1500},
    {name:'Free-text diagnostic service',quantity:'1',unitMinor:10000,totalMinor:10000}
  ]);
  await invoice(ids.shopA,ids.cashierA2,'2026-11-06T17:59:59Z','POSTED',[
    {id:ids.productA,name:'Changed Price Milk',quantity:'3',unitMinor:3000,totalMinor:9000},
    {id:ids.productNoCost,name:'Cookie Old Price',quantity:'1.5',unitMinor:1500,totalMinor:2250}
  ]);
  await invoice(ids.shopA,ids.cashierA,'2026-11-05T17:59:59Z','POSTED',[
    {id:ids.productA,name:'Previous Day',quantity:'4',unitMinor:2500,totalMinor:10000}
  ]);
  await invoice(ids.shopA,ids.cashierA,'2026-11-06T18:00:00Z','POSTED',[
    {id:ids.productA,name:'Next Day',quantity:'6',unitMinor:2500,totalMinor:15000}
  ]);
  await invoice(ids.shopA,ids.cashierA,'2026-11-05T19:00:00Z','VOIDED',[
    {id:ids.productA,name:'Voided',quantity:'100',unitMinor:3000,totalMinor:300000}
  ]);
  // Forward-compatibility simulation in disposable QA database only: R08 is NOT integrated.
  await owner.query('ALTER TABLE invoices DROP CONSTRAINT invoices_status_check');
  await owner.query("ALTER TABLE invoices ADD CONSTRAINT invoices_status_check CHECK(status IN ('POSTED','VOIDED','REFUNDED'))");
  await invoice(ids.shopA,ids.cashierA,'2026-11-05T20:00:00Z','REFUNDED',[
    {id:ids.productA,name:'Refunded',quantity:'50',unitMinor:4000,totalMinor:200000}
  ]);
  await invoice(ids.shopB,ids.ownerB,'2026-11-05T19:00:00Z','POSTED',[
    {id:ids.productB,name:'Other Shop Secret',quantity:'999',unitMinor:2000,totalMinor:1998000}
  ]);
  // The post-sale price/cost may change without changing historical invoice lines.
  await owner.query('UPDATE catalog_products SET unit_price_minor=9999 WHERE id=$1',[ids.productA]);

  config.databaseUrl=dbAppUrl.toString();
  config.ownerUrl=dbOwnerUrl.toString();
  const [{buildApp},database,{registerRetailAnalyticsRoutes}]=await Promise.all([
    import('../src/app.js'),import('../src/db.js'),import('../src/retail/analytics-routes.js')
  ]);
  db=database;
  app=await buildApp();
  registerRetailAnalyticsRoutes(app);
  const url=(shopId:string,q='from=2026-11-06&to=2026-11-06')=>
    '/api/shops/'+shopId+'/retail/analytics/insights?'+q;
  async function get(shopId:string,key:string,q?:string){
    return app!.inject({method:'GET',url:url(shopId,q),headers:{
      ...(cookies.has(key)?{cookie:cookies.get(key)!}:{})
    }});
  }

  const deniedCashier=await get(ids.shopA,'cashierA');
  assert.equal(deniedCashier.statusCode,403,deniedCashier.body);
  const crossShop=await get(ids.shopB,'ownerA');
  assert.equal(crossShop.statusCode,403,crossShop.body);
  const unauthenticated=await get(ids.shopA,'anonymous');
  assert.equal(unauthenticated.statusCode,401,unauthenticated.body);
  const first=await get(ids.shopA,'ownerA');
  assert.equal(first.statusCode,200,first.body);
  const report=first.json();
  assert.equal(report.timezone,'Asia/Dhaka');
  assert.equal(report.statusContract,'POSTED_ONLY');
  assert.equal(report.partialRefundSupport,'PENDING_R08');
  assert.equal(report.topProducts.length,2,'Service and void/refunded invoices excluded');
  assert.equal(report.topProducts[0].productId,ids.productA);
  assert.equal(report.topProducts[0].sku,'MILK-01');
  assert.equal(report.topProducts[0].quantitySold,'5.000');
  assert.equal(report.topProducts[0].salesMinor,'14000','Never use new catalog unit price');
  assert.equal(report.topProducts[1].productId,ids.productNoCost);
  assert.equal(report.topProducts[1].quantitySold,'2.500');
  assert.equal(report.topProducts[1].salesMinor,'3750');
  assert.deepEqual(report.dailySales,[{date:'2026-11-06',quantitySold:'7.500',salesMinor:'17750'}]);
  assert.equal(report.valuation.knownCostValueMinor,'2800');
  assert.equal(report.valuation.unknownCostProducts,1);
  assert.equal(report.valuation.unknownCostPieces,'9');
  assert.equal(report.valuation.trackedProducts,3);
  assert.equal(report.valuation.trackedPieces,'16');

  const withCategory=await get(ids.shopA,'ownerA','from=2026-11-06&to=2026-11-06&categoryId='+ids.catA);
  assert.equal(withCategory.statusCode,200,withCategory.body);
  assert.equal(withCategory.json().topProducts.length,1);
  assert.equal(withCategory.json().dailySales[0].salesMinor,'14000');
  const unclassified=await get(ids.shopA,'ownerA','from=2026-11-06&to=2026-11-06&categoryId=uncategorized');
  assert.equal(unclassified.statusCode,200,unclassified.body);
  assert.equal(unclassified.json().topProducts.length,1);
  assert.equal(unclassified.json().topProducts[0].salesMinor,'3750');
  const previousDay=await get(ids.shopA,'ownerA','from=2026-11-05&to=2026-11-05');
  assert.equal(previousDay.statusCode,200);
  assert.equal(previousDay.json().topProducts[0].salesMinor,'10000');
  assert.equal(previousDay.json().dailySales[0].date,'2026-11-05');

  await owner.query('UPDATE catalog_products SET cost_price_minor=600 WHERE id=$1',[ids.productA]);
  const repriced=await get(ids.shopA,'ownerA');
  assert.equal(repriced.statusCode,200,repriced.body);
  assert.equal(repriced.json().valuation.knownCostValueMinor,'4200','Current cost x current stock');
  assert.equal(repriced.json().topProducts[0].salesMinor,'14000','Cost changes cannot rewrite sales');
  const zeroSales=await get(ids.shopA,'ownerA','from=2026-11-08&to=2026-11-08');
  assert.equal(zeroSales.statusCode,200);
  assert.deepEqual(zeroSales.json().topProducts,[]);
  assert.deepEqual(zeroSales.json().dailySales,[]);
  assert.equal(zeroSales.json().valuation.knownCostValueMinor,'4200');

  const otherShop=await get(ids.shopB,'ownerB');
  assert.equal(otherShop.statusCode,200,otherShop.body);
  assert.equal(otherShop.json().topProducts[0].sku,'B-SECRET');
  assert.equal(otherShop.json().topProducts.length,1);
  assert.equal(otherShop.json().valuation.unknownCostProducts,0);
  assert.equal(otherShop.json().valuation.knownCostValueMinor,'35000');
  for(const q of [
    'from=2026-02-30&to=2026-11-06',
    'from=2026-11-07&to=2026-11-06',
    'from=2024-01-01&to=2026-11-06',
    'from=2026-11-06&to=2026-11-06&categoryId=invalid'
  ]){
    const rejected=await get(ids.shopA,'ownerA',q);
    assert.equal(rejected.statusCode,422,q+' '+rejected.body);
  }

  // Verify retained invoice snapshots after updating the catalog's current price.
  const preserved=await owner.query(
    'SELECT DISTINCT unit_price_minor::text AS price FROM invoice_lines WHERE shop_id=$1 AND product_id=$2 ORDER BY price',
    [ids.shopA,ids.productA]
  );
  assert.deepEqual(preserved.rows.map(x=>x.price),['2500','3000','4000']);

  // Numeric multiplication exceeds JS safe integers; valuation must stay exact text.
  await owner.query(
    'UPDATE catalog_products SET stock_on_hand=1000000000,cost_price_minor=10000000000 WHERE id=$1',
    [ids.productA]
  );
  const huge=await get(ids.shopA,'ownerA');
  assert.equal(huge.statusCode,200,huge.body);
  assert.equal(huge.json().valuation.knownCostValueMinor,'10000000000000000000');
  assert.equal(huge.json().valuation.unknownCostPieces,'9');

  // RLS is also verified below the HTTP layer, using the unprivileged app role.
  const outside=await db!.scopedTx(ids.shopB,tx=>tx.query(
    'SELECT id FROM catalog_products WHERE shop_id=$1 AND id=$2',[ids.shopA,ids.productA]
  ));
  assert.equal(outside.rowCount,0);
});
