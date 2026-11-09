import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';

test('CSV import: native PostgreSQL, exactly-once, roles, RLS, stock, duplicate rollback',{
  skip:process.env.OZZYL_INTEGRATION_QA!=='1'
},async()=>{
  const {config}=await import('../src/config.js');
  const ownerUrl=new URL(config.ownerUrl),appUrl=new URL(config.databaseUrl);
  assert.equal(config.production,false);
  for(const url of [ownerUrl,appUrl]){
    assert.equal(url.hostname,'127.0.0.1');assert.equal(url.port,'55492');
    assert.match(url.pathname,/^\/ozzyl_r08_qa_[a-f0-9]{16}$/);
  }
  assert.equal(ownerUrl.pathname,appUrl.pathname);
  const {sessionTokenHash,cookieName}=await import('../src/auth.js');
  const {buildApp}=await import('../src/app.js');
  const db=new pg.Client({connectionString:ownerUrl.toString()});
  await db.connect();
  const app=await buildApp();
  await app.ready();
  const suffix=randomUUID().slice(0,13);
  try{
    async function user(label:string){
      const id=randomUUID(),token=randomUUID()+randomUUID();
      await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'TEST',now())",
        [id,'csv-'+suffix+'-'+label+'@example.invalid',label]);
      await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",
        [sessionTokenHash(token),id]);
      return {id,cookie:cookieName+'='+token};
    }
    async function shop(label:string,owner:string){
      const id=randomUUID();
      await db.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
        [id,'csv-'+suffix+'-'+label,label,owner]);
      await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[id,owner]);
      return id;
    }
    const a=await user('ownerA'),b=await user('ownerB'),cashier=await user('cashier');
    const shopA=await shop('shopA',a.id),shopB=await shop('shopB',b.id);
    await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shopA,cashier.id]);
    const cat=(await db.query("INSERT INTO catalog_categories(shop_id,name) VALUES($1,'স্টেশনারি') RETURNING id",[shopA])).rows[0].id;
    const mkItem=(name:string,sku:string,initialStockPieces=0)=>({
      name,sku,unitPriceMinor:1500,costPriceMinor:1000,
      trackStock:initialStockPieces>0,initialStockPieces,categoryId:cat
    });
    const data={items:[mkItem('পরীক্ষা খাতা '+suffix,'NOTE-'+suffix,5),mkItem('পরীক্ষা কলম '+suffix,'PEN-'+suffix)]};
    const send=(session:{cookie:string},target:string,body:unknown,key:string)=>app.inject({
      method:'POST',url:'/api/shops/'+target+'/products/import',
      headers:{cookie:session.cookie,'x-ozzyl-client':'1','idempotency-key':key},
      payload:body as object
    });
    const key=()=>randomUUID();
    const firstKey=key();
    const first=await send(a,shopA,data,firstKey);
    assert.equal(first.statusCode,201,first.body);
    assert.equal(first.json().importedCount,2);
    assert.equal(first.json().replayed,false);
    assert.match(first.json().products[0].barcodeCode,/^O\d{6,12}$/);
    const setup=await app.inject({method:'GET',url:'/api/shops/'+shopA+'/onboarding',headers:{cookie:a.cookie}});
    assert.equal(setup.statusCode,200,setup.body);
    assert.equal(setup.json().productsReady,true);
    assert.equal(setup.json().profileReady,false);
    assert.equal(setup.json().cashierReady,true);
    assert.equal(setup.json().firstInvoiceReady,false);
    assert.equal(setup.json().printerVerified,false);
    assert.equal((await app.inject({method:'GET',url:'/api/shops/'+shopA+'/onboarding',
      headers:{cookie:cashier.cookie}})).statusCode,403);
    assert.equal((await app.inject({method:'GET',url:'/api/shops/'+shopB+'/onboarding',
      headers:{cookie:a.cookie}})).statusCode,403);
    const replay=await send(a,shopA,data,firstKey);
    assert.equal(replay.statusCode,200,replay.body);
    assert.equal(replay.json().replayed,true);
    assert.deepEqual(replay.json().products,first.json().products);
    assert.equal((await send(a,shopA,{items:[mkItem('Changed','DIFF')]},firstKey)).statusCode,409);
    const after=await db.query("SELECT count(*)::int AS n FROM catalog_products WHERE shop_id=$1",[shopA]);
    assert.equal(after.rows[0].n,2);
    const stocks=await db.query("SELECT kind,delta_pieces::int,after_pieces::int FROM stock_movements WHERE shop_id=$1",[shopA]);
    assert.equal(stocks.rowCount,1);assert.equal(stocks.rows[0].kind,'INITIAL');
    assert.equal(stocks.rows[0].delta_pieces,5);
    const costs=await db.query("SELECT count(*)::int AS n FROM audit_events WHERE shop_id=$1 AND action='RETAIL_PRODUCT_COST_CHANGED'",[shopA]);
    assert.equal(costs.rows[0].n,2);
    const remaining=await db.query("SELECT count(*)::int AS n FROM idempotency_keys WHERE shop_id=$1 AND action='CATALOG_IMPORT'",[shopA]);
    assert.equal(remaining.rows[0].n,1);

    const duplicates=await send(a,shopA,{items:[
      mkItem('নতুন পণ্য '+suffix,'NEW-'+suffix),
      mkItem('পরীক্ষা খাতা '+suffix,'DIFF-'+suffix)
    ]},key());
    assert.equal(duplicates.statusCode,409,duplicates.body);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM catalog_products WHERE shop_id=$1",[shopA])).rows[0].n,2,
      'a later duplicate must roll back the entire import');
    assert.equal((await send(cashier,shopA,data,key())).statusCode,403);
    assert.equal((await send(a,shopB,data,key())).statusCode,403);
    assert.equal((await send(a,shopA,{items:[{...mkItem('অবৈধ পণ্য','X'),categoryId:randomUUID()}]},key())).statusCode,422);

    // Two simultaneous retries with identical keys cannot generate duplicate products.
    const concurrent={items:[{...mkItem('দ্বিতীয় সেট '+suffix,'SET-'+suffix),categoryId:null}]};
    const concurrentKey=key();
    const results=await Promise.all([send(a,shopA,concurrent,concurrentKey),send(a,shopA,concurrent,concurrentKey)]);
    assert.deepEqual(results.map(x=>x.statusCode).sort(),[200,201]);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM catalog_products WHERE shop_id=$1",[shopA])).rows[0].n,3);
    // A full 250-row batch is atomic, and Owner catalog listing can show all 253.
    const bulk={items:Array.from({length:250},(_,i)=>({
      name:'QA CSV Bulk '+suffix+' '+i,sku:'BULK-'+suffix+'-'+i,
      unitPriceMinor:1000,costPriceMinor:null,trackStock:false,initialStockPieces:0,categoryId:null
    }))};
    const fullBatch=await send(a,shopA,bulk,key());
    assert.equal(fullBatch.statusCode,201,fullBatch.body);
    assert.equal(fullBatch.json().importedCount,250);
    const productList=await app.inject({method:'GET',url:'/api/shops/'+shopA+'/products?limit=500',headers:{cookie:a.cookie}});
    assert.equal(productList.statusCode,200,productList.body);
    assert.equal(productList.json().products.length,253);
    const cashierList=await app.inject({method:'GET',url:'/api/shops/'+shopA+'/products?limit=500',headers:{cookie:cashier.cookie}});
    assert.equal(cashierList.statusCode,200,cashierList.body);
    assert.equal(cashierList.json().products.length,200,'cashier limit remains capped at 200');
    assert.ok(cashierList.json().products.every((p:{costPriceMinor?:number})=>p.costPriceMinor===undefined),
      'cashier still cannot view owner-only cost prices');
    // Regular Add/Edit and CSV must all honor the same normalized per-shop SKU constraint.
    const postProduct=(name:string,code:string)=>app.inject({
      method:'POST',url:'/api/shops/'+shopA+'/products',
      headers:{cookie:a.cookie,'x-ozzyl-client':'1'},
      payload:{name,sku:code,unitPriceMinor:1000,active:true,trackStock:false}
    });
    const dupNormal=await postProduct('Duplicate SKU from normal add '+suffix,'  note-'+suffix.toUpperCase()+'  ');
    assert.equal(dupNormal.statusCode,409,dupNormal.body);
    assert.equal(dupNormal.json().code,'SKU_EXISTS');
    const duplicateEdit=await app.inject({
      method:'PATCH',url:'/api/shops/'+shopA+'/products/'+first.json().products[1].id,
      headers:{cookie:a.cookie,'x-ozzyl-client':'1'},
      payload:{name:'পরীক্ষা কলম '+suffix,sku:' NoTe-'+suffix+' ',unitPriceMinor:1500,active:true,trackStock:false}
    });
    assert.equal(duplicateEdit.statusCode,409,duplicateEdit.body);
    assert.equal(duplicateEdit.json().code,'SKU_EXISTS');
    const dupCsv=await send(a,shopA,{items:[{...mkItem('CSV duplicate SKU '+suffix,' nOtE-'+suffix+' '),categoryId:null}]},key());
    assert.equal(dupCsv.statusCode,409,dupCsv.body);

    // Large-shop catalog is server filtered and paged; never load 650 images/rows at once.
    await db.query(
      "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand)"+
      " SELECT $1,'QA PAGE '||$2::text||' '||g::text,'PAGE-'||$2::text||'-'||g::text,1000,true,false,0 FROM generate_series(1,400) AS g",
      [shopA,suffix]
    );
    const list=(url:string,session=a)=>app.inject({method:'GET',url:'/api/shops/'+shopA+'/products'+url,
      headers:{cookie:session.cookie}});
    const firstPage=await list('?limit=100&offset=0&status=all&summary=1');
    assert.equal(firstPage.statusCode,200,firstPage.body);
    assert.equal(firstPage.json().products.length,100);
    assert.equal(firstPage.json().hasMore,true);
    assert.equal(firstPage.json().nextOffset,100);
    assert.equal(firstPage.json().totalCount,653);
    assert.equal(firstPage.json().matchingCount,653);
    assert.equal(firstPage.json().trackedCount,1);
    const finalPage=await list('?limit=200&offset=600&status=all&summary=1');
    assert.equal(finalPage.statusCode,200,finalPage.body);
    assert.equal(finalPage.json().products.length,53);
    assert.equal(finalPage.json().hasMore,false);
    const found=await list('?search='+encodeURIComponent('PAGE-'+suffix+'-400')+'&status=all&summary=1');
    assert.equal(found.statusCode,200,found.body);
    assert.equal(found.json().matchingCount,1);
    assert.equal(found.json().products[0].sku,'PAGE-'+suffix+'-400');
    await db.query("UPDATE catalog_products SET active=false WHERE shop_id=$1 AND sku=$2",
      [shopA,'PAGE-'+suffix+'-400']);
    const inactive=await list('?status=inactive&summary=1');
    assert.equal(inactive.json().products.length,1);
    assert.equal(inactive.json().totalCount,653);
    assert.equal(inactive.json().activeCount,652);
    const cashierInactive=await list('?status=inactive&limit=500&summary=1',cashier);
    assert.equal(cashierInactive.statusCode,200,cashierInactive.body);
    assert.equal(cashierInactive.json().products.length,200,'cashier always uses active-only catalog');
    assert.equal('totalCount' in cashierInactive.json(),false,'owner summary is private');
    assert.equal(cashierInactive.json().products.some((p:{costPriceMinor?:number})=>p.costPriceMinor!==undefined),false);
    // Text search must find a product outside the cashier's initial 200-row list without returning cost or Owner summary.
    const deepCashier=await list('?search='+encodeURIComponent('PAGE-'+suffix+'-399')+'&limit=8&status=active&summary=1',cashier);
    assert.equal(deepCashier.statusCode,200,deepCashier.body);
    assert.equal(deepCashier.json().products.length,1);
    assert.equal(deepCashier.json().products[0].sku,'PAGE-'+suffix+'-399');
    assert.equal('costPriceMinor' in deepCashier.json().products[0],false);
    assert.equal('totalCount' in deepCashier.json(),false);
    // Another shop can independently use the same name, without seeing the first shop.
    const foreign={items:[{...mkItem('পরীক্ষা খাতা '+suffix,'NOTE-'+suffix),categoryId:null}]};
    assert.equal((await send(b,shopB,foreign,key())).statusCode,201);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM catalog_products WHERE shop_id=$1",[shopB])).rows[0].n,1);

    // Measured CSV: exact base units, per-selling-unit price and cost, immutable stock evidence.
    const weightedCsv={name:'খোলা খেজুর '+suffix,sku:'DATES-'+suffix,unitPriceMinor:80000,
      costPriceMinor:51000,unitCode:'KG',trackStock:true,initialStockPieces:5500,categoryId:null};
    const weightedKey=key();
    const measured=await send(a,shopA,{items:[weightedCsv]},weightedKey);
    assert.equal(measured.statusCode,201,measured.body);
    const measuredId=measured.json().products[0].id as string;
    const loaded=await db.query(
      'SELECT unit_code,stock_on_hand::int,cost_price_minor::int,unit_price_minor::int FROM catalog_products WHERE shop_id=$1 AND id=$2',
      [shopA,measuredId]);
    assert.deepEqual(loaded.rows[0],{unit_code:'KG',stock_on_hand:5500,cost_price_minor:51000,unit_price_minor:80000});
    const initial=await db.query(
      "SELECT kind,delta_pieces::int AS quantity,after_pieces::int AS stock FROM stock_movements WHERE shop_id=$1 AND product_id=$2",
      [shopA,measuredId]);
    assert.equal(initial.rowCount,1);
    assert.deepEqual(initial.rows[0],{kind:'INITIAL',quantity:5500,stock:5500});
    const measuredReplay=await send(a,shopA,{items:[weightedCsv]},weightedKey);
    assert.equal(measuredReplay.statusCode,200,measuredReplay.body);
    assert.equal(measuredReplay.json().replayed,true);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM stock_movements WHERE shop_id=$1 AND product_id=$2',
      [shopA,measuredId])).rows[0].n,1);
    assert.equal((await send(a,shopA,{items:[{...weightedCsv,unitCode:'G'}]},weightedKey)).statusCode,409);
    assert.equal((await send(cashier,shopA,{items:[weightedCsv]},key())).statusCode,403);
    assert.equal((await send(a,shopB,{items:[weightedCsv]},key())).statusCode,403);
    assert.equal((await send(a,shopA,{items:[{...weightedCsv,name:'Wrong Units '+suffix,sku:'WRONG-'+suffix,unitCode:'PACK'}]},key())).statusCode,422);

    await db.query("UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2",[shopA,a.id]);
    assert.equal((await send(a,shopA,{items:[{...mkItem('Denied '+suffix,'DENY-'+suffix),categoryId:null}]},key())).statusCode,403);
  }finally{
    await app.close();
    await db.end();
    // The enclosing runner removes the entire random synthetic database.
  }
});
