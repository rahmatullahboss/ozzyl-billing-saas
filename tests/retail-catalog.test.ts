import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

// R01 creates and destroys its OWN database; never migrates shared billing DB.
test('retail R01 on dedicated PostgreSQL: tenant, privacy and historical integrity', { timeout: 120_000 }, async t => {
  const { config } = await import('../src/config.js');
  const ownerAdmin=new URL(config.ownerUrl);
  const disposable=process.env.AUTH063_FULL_REGRESSION==='YES'&&
    process.env.CONSENT063_LOCAL_ONLY==='YES'&&
    ownerAdmin.hostname==='127.0.0.1'&&
    ownerAdmin.port!==''&&ownerAdmin.port!=='55492'&&
    new URL(config.databaseUrl).port===ownerAdmin.port;
  if (ownerAdmin.hostname!=='127.0.0.1'||
      (ownerAdmin.port!=='55492'&&!disposable)||
      ownerAdmin.username!=='ozzyl_owner') {
    throw Error('R01 QA blocked: requires the approved local-only PostgreSQL service');
  }
  const name='ozzyl_r01_qa_'+randomUUID().replaceAll('-','').slice(0,20);
  ownerAdmin.pathname='/postgres';
  const ownUrl=new URL(ownerAdmin);ownUrl.pathname='/'+name;
  const appUrl=new URL(ownUrl);appUrl.username='ozzyl_app';
  // Reuse the password already configured for the local app, never serialize secrets in fixtures.
  appUrl.password=new URL(config.databaseUrl).password;

  const admin=new pg.Client({connectionString:ownerAdmin.toString()});
  let owner:pg.Client|undefined;
  let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
  let pool:typeof import('../src/db.js')['pool']|undefined;
  let created=false;
  await admin.connect();
  t.after(async()=>{
    await app?.close().catch(()=>undefined);
    await pool?.end().catch(()=>undefined);
    await owner?.end().catch(()=>undefined);
    if (created) await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
    await admin.end();
  });
  const role=await admin.query("SELECT 1 FROM pg_roles WHERE rolname='ozzyl_app' AND rolcanlogin AND NOT rolbypassrls");
  assert.equal(role.rowCount,1,'Existing non-bypass app role is required');
  await admin.query('CREATE DATABASE "'+name+'"');
  created=true;
  owner=new pg.Client({connectionString:ownUrl.toString()});
  await owner.connect();

  // Migrate a CLEAN dedicated database to the current existing baseline.
  await owner.query('BEGIN');
  for (const filename of [
    '001_init.sql','002_platform.sql','003_identity.sql','005_catalog_receipts.sql',
    '006_stock_barcodes.sql','007_invoice_templates.sql','008_subscription_control.sql',
    '009_google_identity.sql'
  ]) await owner.query(await readFile(new URL('../sql/'+filename,import.meta.url),'utf8'));
  await owner.query('COMMIT');

  const ids={
    ownerA:randomUUID(),ownerB:randomUUID(),cashier:randomUUID(),
    shopA:randomUUID(),shopB:randomUUID(),productA:randomUUID(),invoice:randomUUID()
  };
  const tag=randomUUID().slice(0,10);
  const sessions=new Map<string,string>();
  for (const [id,label] of [[ids.ownerA,'a'],[ids.ownerB,'b'],[ids.cashier,'cashier']] as const) {
    await owner.query(
      'INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,$4,now())',
      [id,'r01-'+label+'-'+tag+'@example.invalid',label,'local-test-hash']
    );
    const token=randomUUID()+'-qa';
    sessions.set(label,'ozzyl_session='+token);
    await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
      [createHash('sha256').update(token).digest('hex'),id]);
  }
  for (const [shopId,userId,label] of [
    [ids.shopA,ids.ownerA,'a'],[ids.shopB,ids.ownerB,'b']
  ] as const) {
    await owner.query(
      "INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '365 days')",
      [shopId,'r01-shop-'+label+'-'+tag,'QA Shop '+label,userId]);
    await owner.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER')",
      [shopId,userId]);
  }
  await owner.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'CASHIER')",
    [ids.shopA,ids.cashier]);

  // Product + paid invoice BEFORE applying R01 migration: existing data must survive.
  await owner.query(
    'INSERT INTO catalog_products(id,shop_id,name,sku,unit_price_minor,track_stock,stock_on_hand) VALUES($1,$2,$3,$4,3500,true,12)',
    [ids.productA,ids.shopA,'Existing QA Water','R01-WATER']
  );
  const barcode=(await owner.query('SELECT barcode_code FROM catalog_products WHERE id=$1',[ids.productA])).rows[0].barcode_code;
  await owner.query(
    "INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor) VALUES($1,$2,1,$3,'POSTED',7000,7000)",
    [ids.invoice,ids.shopA,ids.cashier]
  );
  await owner.query(
    'INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id) VALUES($1,$2,1,$3,2,3500,7000,$4)',
    [ids.shopA,ids.invoice,'Existing QA Water',ids.productA]
  );
  await owner.query(
    "INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor) VALUES($1,$2,'CASH',7000)",
    [ids.shopA,ids.invoice]
  );

  const migration=await readFile(new URL('../sql/011_retail_catalog.sql',import.meta.url),'utf8');
  await owner.query(migration);
  await owner.query(migration); // Idempotent on pre-existing data.
  const previous=await owner.query(
    'SELECT category_id,cost_price_minor,stock_on_hand,barcode_code FROM catalog_products WHERE id=$1',
    [ids.productA]);
  assert.equal(previous.rows[0].category_id,null);
  assert.equal(previous.rows[0].cost_price_minor,null);
  assert.equal(Number(previous.rows[0].stock_on_hand),12);
  assert.equal(previous.rows[0].barcode_code,barcode);
  const rls=await owner.query(
    "SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='public.catalog_categories'::regclass"
  );
  assert.equal(rls.rows[0].relrowsecurity,true);
  assert.equal(rls.rows[0].relforcerowsecurity,true);

  // R01's original legacy baseline is checked above. The integrated application
  // also exposes the newer reservation-aware scanner, which requires this additive
  // stock column even when this standalone fixture deliberately skips order migrations.
  await owner.query('ALTER TABLE catalog_products ADD COLUMN IF NOT EXISTS reserved_pieces BIGINT NOT NULL DEFAULT 0');
  // Runtime catalog now reads an additive unit column; this legacy fixture remains
  // pre-Retail for its historical assertions but must satisfy the modern API schema.
  await owner.query(await readFile(new URL('../sql/029_catalog_measured_units.sql',import.meta.url),'utf8'));
  // The current runtime reads manufacturer GTIN aliases. Layer only this new
  // additive table AFTER verifying the original R01 legacy migration.
  await owner.query(await readFile(new URL('../sql/080_product_manufacturer_barcode_aliases.sql',import.meta.url),'utf8'));
  config.databaseUrl=appUrl.toString();
  config.ownerUrl=ownUrl.toString();
  const [{buildApp},database]=await Promise.all([
    import('../src/app.js'),import('../src/db.js')
  ]);
  pool=database.pool;
  app=await buildApp(); // Routes are mounted by Agent 00 in the integrated app.
  const url='/api/shops/';
  const send=async(method:'GET'|'POST'|'PATCH',path:string,payload?:object,actor='a')=>
    app!.inject({method,url:path,payload,
      headers:{cookie:sessions.get(actor)??'','x-ozzyl-client':'1',...(payload===undefined?{}:{'content-type':'application/json'})}});
  const catA=url+ids.shopA+'/retail/categories';
  const catB=url+ids.shopB+'/retail/categories';
  const prodA=url+ids.shopA+'/retail/products';
  const prodB=url+ids.shopB+'/retail/products';

  const ca=await send('POST',catA,{name:'Dairy'});
  assert.equal(ca.statusCode,201,ca.body);
  const catId=ca.json().category.id;
  const cb=await send('POST',catB,{name:'Dairy'},'b');
  assert.equal(cb.statusCode,201,cb.body);
  assert.notEqual(catId,cb.json().category.id);
  assert.equal((await send('POST',catA,{name:'dAiRy'})).statusCode,409);
  assert.equal((await send('PATCH',catA+'/'+catId,{name:'Beverages'})).statusCode,200);
  assert.equal((await send('GET',catA,undefined,'b')).statusCode,403);
  assert.equal((await send('POST',catA,{name:'Forged'},'cashier')).statusCode,403);
  assert.equal((await send('PATCH',catA+'/'+catId,{name:'Forged'},'cashier')).statusCode,403);
  assert.equal((await send('POST',catA+'/'+catId+'/archive',undefined,'cashier')).statusCode,403);

  assert.equal((await send('PATCH',prodA+'/'+ids.productA+'/category',{categoryId:catId})).statusCode,200);
  assert.equal((await send('PATCH',prodA+'/'+ids.productA+'/category',{categoryId:cb.json().category.id})).statusCode,422);
  // The composite FK protects cross-shop assignment independently of route validation.
  await assert.rejects(database.scopedTx(ids.shopA,async tx=>tx.query(
    'UPDATE catalog_products SET category_id=$3 WHERE shop_id=$1 AND id=$2',
    [ids.shopA,ids.productA,cb.json().category.id]
  )),(e:unknown)=>!!e&&typeof e==='object'&&'code' in e&&e.code==='23503');
  assert.equal((await database.pool.query('SELECT id FROM catalog_categories')).rowCount,0);
  assert.equal((await database.scopedTx(ids.shopB,tx=>tx.query(
    'SELECT id FROM catalog_categories WHERE shop_id=$1',[ids.shopA]))).rowCount,0);

  assert.equal((await send('GET',prodA)).json().products[0].costPriceMinor,null);
  const publicResult=await send('GET',prodA,undefined,'cashier');
  assert.equal(publicResult.statusCode,200);
  assert.equal(JSON.stringify(publicResult.json()).includes('costPriceMinor'),false);
  assert.equal(JSON.stringify(publicResult.json()).includes('cost_price_minor'),false);
  assert.equal((await send('PATCH',prodA+'/'+ids.productA+'/cost',{costPriceMinor:10},'cashier')).statusCode,403);
  assert.equal((await send('PATCH',prodA+'/'+ids.productA+'/category',{categoryId:null},'cashier')).statusCode,403);
  assert.equal((await send('GET',prodB,undefined,'a')).statusCode,403);
  assert.equal((await send('PATCH',prodA+'/'+ids.productA+'/cost',{costPriceMinor:0})).statusCode,200);
  assert.equal((await send('GET',prodA)).json().products[0].costPriceMinor,0);
  assert.equal((await send('PATCH',prodA+'/'+ids.productA+'/cost',{costPriceMinor:-1})).statusCode,422);
  assert.equal((await send('PATCH',prodA+'/'+ids.productA+'/cost',{costPriceMinor:null})).statusCode,200);
  assert.equal((await send('GET',prodA)).json().products[0].costPriceMinor,null);

  // Atomic owner-only product setup: sell price + exact unit cost + opening stock,
  // with one scoped transaction (not a second browser PATCH).
  const productPath=url+ids.shopA+'/products';
  const stockCost={
    name:'Cost Entry QA Product',sku:'COST-ATOMIC-'+tag,unitPriceMinor:12000,
    costPriceMinor:8550,active:true,trackStock:true,initialStockPieces:8
  };
  const createdCost=await send('POST',productPath,stockCost);
  assert.equal(createdCost.statusCode,201,createdCost.body);
  const costId=createdCost.json().id as string;
  const costRow=(await owner.query('SELECT cost_price_minor,stock_on_hand FROM catalog_products WHERE shop_id=$1 AND id=$2',
    [ids.shopA,costId])).rows[0];
  assert.equal(Number(costRow.cost_price_minor),8550);
  assert.equal(Number(costRow.stock_on_hand),8);
  const initialMovement=await owner.query(
    "SELECT delta_pieces FROM stock_movements WHERE shop_id=$1 AND product_id=$2 AND kind='INITIAL'",[ids.shopA,costId]);
  assert.equal(initialMovement.rowCount,1);
  assert.equal(Number(initialMovement.rows[0].delta_pieces),8);
  const costAudit=await owner.query(
    "SELECT detail FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action='RETAIL_PRODUCT_COST_CHANGED'",
    [ids.shopA,costId]);
  assert.equal(costAudit.rowCount,1);
  assert.equal(costAudit.rows[0].detail.to,8550);
  const cashierCostList=await send('GET',productPath,undefined,'cashier');
  assert.equal(cashierCostList.statusCode,200);
  assert.equal(JSON.stringify(cashierCostList.json()).includes('costPriceMinor'),false);
  assert.equal((await send('POST',productPath,{...stockCost,sku:'CASHIER-COST'},'cashier')).statusCode,403);
  const editCost=async(fields:Record<string,unknown>)=>send('PATCH',productPath+'/'+costId,{
    name:stockCost.name,sku:stockCost.sku,unitPriceMinor:stockCost.unitPriceMinor,active:true,trackStock:true,...fields
  });
  assert.equal((await editCost({costPriceMinor:7300})).statusCode,200);
  assert.equal((await editCost({})).statusCode,200); // omission must preserve existing cost
  assert.equal(Number((await owner.query('SELECT cost_price_minor FROM catalog_products WHERE id=$1',[costId])).rows[0].cost_price_minor),7300);
  assert.equal((await editCost({costPriceMinor:null})).statusCode,200); // explicit clearing means unknown
  assert.equal((await owner.query('SELECT cost_price_minor FROM catalog_products WHERE id=$1',[costId])).rows[0].cost_price_minor,null);
  const badCost=await send('POST',productPath,{...stockCost,sku:'INVALID-COST',costPriceMinor:-1});
  assert.ok(badCost.statusCode>=400,badCost.body);
  assert.equal((await owner.query('SELECT 1 FROM catalog_products WHERE shop_id=$1 AND sku=$2',[ids.shopA,'INVALID-COST'])).rowCount,0);
  assert.equal((await owner.query('SELECT total_minor FROM invoices WHERE id=$1',[ids.invoice])).rows[0].total_minor, '7000');

  const scan=await send('GET',url+ids.shopA+'/products/scan/'+barcode,undefined,'cashier');
  assert.equal(scan.statusCode,200,scan.body);
  assert.equal(JSON.stringify(scan.json()).includes('cost'),false);
  const oldProductList=await send('GET',url+ids.shopA+'/products',undefined,'cashier');
  assert.equal(oldProductList.statusCode,200);
  assert.equal(JSON.stringify(oldProductList.json()).includes('cost'),false);

  const archived=await send('POST',catA+'/'+catId+'/archive');
  assert.equal(archived.statusCode,200,archived.body);
  const archivedRows=(await send('GET',catA+'?includeArchived=true')).json().categories;
  assert.equal(archivedRows.find((c:{id:string})=>c.id===catId).productCount,1);
  assert.ok(archivedRows.find((c:{id:string})=>c.id===catId).archivedAt);
  assert.equal((await send('POST',catA+'/'+catId+'/archive')).statusCode,200);
  assert.equal((await send('PATCH',catA+'/'+catId,{name:'Renaming archived'})).statusCode,404);
  assert.equal((await send('POST',catA,{name:'BEVERAGES'})).statusCode,409);
  const activeCategory=await send('POST',catA,{name:'Personal Care'});
  assert.equal(activeCategory.statusCode,201,activeCategory.body);
  const personalCareId=activeCategory.json().category.id as string;
  // Category and purchase-cost must be captured in the same atomic product INSERT.
  assert.equal((await send('POST',url+ids.shopA+'/products',{
    name:'Foreign Category Rejected',sku:'QA-FOREIGN',unitPriceMinor:200,active:true,categoryId:cb.json().category.id
  })).statusCode,422);
  assert.equal((await send('POST',url+ids.shopA+'/products',{
    name:'Archived Category Rejected',sku:'QA-ARCHIVED',unitPriceMinor:200,active:true,categoryId:catId
  })).statusCode,422);
  assert.equal((await owner.query("SELECT 1 FROM catalog_products WHERE shop_id=$1 AND sku IN ('QA-FOREIGN','QA-ARCHIVED')",[ids.shopA])).rowCount,0);

  const newer=await send('POST',url+ids.shopA+'/products',{
    name:'Fresh QA Soap',sku:'QA-SOAP',unitPriceMinor:2500,costPriceMinor:1400,categoryId:personalCareId,active:true
  });
  assert.equal(newer.statusCode,201,newer.body);
  const freshId=newer.json().id as string;
  const simpleProductUrl=url+ids.shopA+'/products';
  const ownerProducts=(await send('GET',simpleProductUrl)).json().products;
  assert.equal(ownerProducts.find((p:{id:string})=>p.id===freshId).costPriceMinor,1400,
    'Owner sees cost entered alongside new product and initial stock');
  assert.equal(ownerProducts.find((p:{id:string})=>p.id===freshId).categoryId,personalCareId,
    'Owner sees category assigned atomically on product creation');
  const cashierProducts=(await send('GET',simpleProductUrl,undefined,'cashier')).json().products;
  assert.equal(JSON.stringify(cashierProducts).includes('costPriceMinor'),false,
    'Cashier must never receive purchasing cost in ordinary product response');
  assert.equal((await send('PATCH',simpleProductUrl+'/'+freshId,{
    name:'Fresh QA Soap',sku:'QA-SOAP',unitPriceMinor:2600,active:true
  })).statusCode,200,'Older clients may update sale price without losing saved cost');
  assert.equal((await send('GET',simpleProductUrl)).json().products.find((p:{id:string})=>p.id===freshId).costPriceMinor,1400);
  assert.equal((await send('GET',simpleProductUrl)).json().products.find((p:{id:string})=>p.id===freshId).categoryId,personalCareId,
    'Older product edit without categoryId preserves assignment');
  assert.equal((await send('PATCH',simpleProductUrl+'/'+freshId,{
    name:'Fresh QA Soap',sku:'QA-SOAP',unitPriceMinor:2600,active:true,costPriceMinor:1200
  })).statusCode,200);
  assert.equal((await send('GET',simpleProductUrl)).json().products.find((p:{id:string})=>p.id===freshId).costPriceMinor,1200);
  assert.equal((await send('PATCH',simpleProductUrl+'/'+freshId,{
    name:'Fresh QA Soap',sku:'QA-SOAP',unitPriceMinor:2600,active:true,costPriceMinor:-1
  })).statusCode,422);
  assert.equal((await send('PATCH',simpleProductUrl+'/'+freshId,{
    name:'Fresh QA Soap',sku:'QA-SOAP',unitPriceMinor:2600,active:true,costPriceMinor:100
  },'cashier')).statusCode,403);
  const costAudits=await owner.query(
    "SELECT detail FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action='RETAIL_PRODUCT_COST_CHANGED' ORDER BY created_at,id",
    [ids.shopA,freshId]);
  assert.equal(costAudits.rowCount,2,'Cost creation and change must be audited once each');
  assert.equal((await send('PATCH',simpleProductUrl+'/'+freshId,{
    name:'Fresh QA Soap',sku:'QA-SOAP',unitPriceMinor:2600,active:true,costPriceMinor:null
  })).statusCode,200);
  assert.equal((await send('GET',simpleProductUrl)).json().products.find((p:{id:string})=>p.id===freshId).costPriceMinor,null,
    'Explicit clearing is different from an omitted cost field');
  assert.equal((await send('PATCH',simpleProductUrl+'/'+freshId,{
    name:'Fresh QA Soap',sku:'QA-SOAP',unitPriceMinor:2600,active:true,categoryId:cb.json().category.id
  })).statusCode,422,'Other shop category must not be accepted');
  assert.equal((await send('PATCH',simpleProductUrl+'/'+freshId,{
    name:'Fresh QA Soap',sku:'QA-SOAP',unitPriceMinor:2600,active:true,categoryId:catId
  })).statusCode,422,'Archived category must not be newly selected');
  assert.equal((await send('PATCH',simpleProductUrl+'/'+freshId,{
    name:'Fresh QA Soap',sku:'QA-SOAP',unitPriceMinor:2600,active:true,categoryId:null
  })).statusCode,200,'Explicit null clears category');
  assert.equal((await send('GET',simpleProductUrl)).json().products.find((p:{id:string})=>p.id===freshId).categoryId,null);
  const changedCategory=await owner.query(
    "SELECT count(*)::int AS total FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action='RETAIL_PRODUCT_CATEGORY_CHANGED'",
    [ids.shopA,freshId]);
  assert.equal(changedCategory.rows[0].total,1,'Inline category change is audited once');
  assert.equal((await send('PATCH',prodA+'/'+newer.json().id+'/category',{categoryId:catId})).statusCode,422);
  assert.equal((await send('PATCH',prodA+'/'+newer.json().id+'/category',{categoryId:null})).statusCode,200);
  assert.ok((await send('GET',prodA+'?categoryId=uncategorized')).json().products.some(
    (p:{id:string})=>p.id===newer.json().id));

  const invoice=await owner.query(
    'SELECT i.total_minor,i.paid_minor,l.unit_price_minor,l.product_id FROM invoices i JOIN invoice_lines l ON l.shop_id=i.shop_id AND l.invoice_id=i.id WHERE i.id=$1',
    [ids.invoice]
  );
  assert.equal(Number(invoice.rows[0].total_minor),7000);
  assert.equal(Number(invoice.rows[0].paid_minor),7000);
  assert.equal(Number(invoice.rows[0].unit_price_minor),3500);
  assert.equal(invoice.rows[0].product_id,ids.productA);
  const product=(await owner.query(
    'SELECT stock_on_hand,barcode_code,category_id FROM catalog_products WHERE id=$1',
    [ids.productA])).rows[0];
  assert.equal(Number(product.stock_on_hand),12);
  assert.equal(product.barcode_code,barcode);
  assert.equal(product.category_id,catId);
});
