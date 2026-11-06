import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import pg from 'pg';

/** R10 independent security gate. Only run inside Agent 00's throwaway DB harness. */
test('R10 independently denies foreign-shop, cashier and revoked-session access under FORCE RLS',
  {timeout:50_000},async t=>{
    const {config}=await import('../src/config.js');
    const dbName=new URL(config.databaseUrl).pathname.slice(1);
    if(process.env.OZZYL_INTEGRATION_QA!=='1'||config.production||
       !/^ozzyl_r08_qa_[0-9a-f]{16}$/.test(dbName)||
       new URL(config.databaseUrl).hostname!=='127.0.0.1'||
       new URL(config.ownerUrl).hostname!=='127.0.0.1'){
      t.skip('R10 refuses non-disposable PostgreSQL; use verify-retail-qa.ts');return;
    }
    const {buildApp}=await import('../src/app.js');
    const {pool,scopedTx}=await import('../src/db.js');
    const app=await buildApp();
    const admin=new pg.Client({connectionString:config.ownerUrl});
    await admin.connect();
    t.after(async()=>{await app.close();await pool.end();await admin.end();});
    const tag=randomUUID().replaceAll('-','').slice(0,12);
    async function user(label:string){
      const id=randomUUID(),raw=randomUUID()+randomUUID();
      await admin.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!QA_TEST_ONLY!',now())",
        [id,'r10-'+label+'-'+tag+'@example.invalid',label]);
      await admin.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
        [createHash('sha256').update(raw).digest('hex'),id]);
      return {id,cookie:'ozzyl_session='+raw};
    }
    async function shop(label:string,ownerId:string){
      const id=randomUUID();
      await admin.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '7 days')",
        [id,'r10-'+label+'-'+tag,'R10 '+label,ownerId]);
      await admin.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[id,ownerId]);
      return id;
    }
    const a=await user('owner-a'),b=await user('owner-b'),cashier=await user('cashier');
    const sa=await shop('a',a.id),sb=await shop('b',b.id);
    await admin.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[sa,cashier.id]);
    const url=(shopId:string,path:string)=>'/api/shops/'+shopId+path;
    const send=(method:'GET'|'POST'|'PATCH',target:string,cookie?:string,payload?:object)=>
      app.inject({method,url:target,payload,headers:{'x-ozzyl-client':'1','content-type':'application/json',
        ...(cookie?{cookie}:{})}});
    const product=await send('POST',url(sa,'/products'),a.cookie,
      {name:'R10 Security Tea',sku:'R10-'+tag,unitPriceMinor:2500,active:true,trackStock:true,initialStockPieces:5});
    assert.equal(product.statusCode,201,product.body);
    const productId=product.json().id as string;
    const category=await send('POST',url(sa,'/retail/categories'),a.cookie,{name:'R10 Dairy'});
    assert.equal(category.statusCode,201,category.body);
    const categoryId=category.json().category.id as string;
    assert.equal((await send('PATCH',url(sa,'/retail/products/'+productId+'/cost'),a.cookie,{costPriceMinor:800})).statusCode,200);
    assert.equal((await send('PATCH',url(sa,'/retail/products/'+productId+'/category'),a.cookie,{categoryId})).statusCode,200);

    for(const target of [
      url(sa,'/retail/categories'),url(sa,'/retail/products'),
      url(sa,'/audit-events'),url(sa,'/retail/analytics/insights?from=2026-11-01&to=2026-11-30')
    ]){
      assert.equal((await send('GET',target,b.cookie)).statusCode,403,'Foreign owner should be denied '+target);
      assert.equal((await send('GET',target)).statusCode,401,'Anonymous should be denied '+target);
    }
    for(const target of [
      url(sa,'/audit-events'),url(sa,'/retail/analytics/insights?from=2026-11-01&to=2026-11-30'),
      url(sa,'/refund-policy')
    ])assert.equal((await send('GET',target,cashier.cookie)).statusCode,403,'Cashier denied '+target);
    assert.equal((await send('GET','/api/platform/shops',a.cookie)).statusCode,403);
    assert.equal((await send('GET','/api/platform/shops',cashier.cookie)).statusCode,403);
    assert.equal((await send('GET',url(sa,'/products/'+productId+'/image/meta'),b.cookie)).statusCode,403);
    assert.equal((await send('GET',url(sb,'/products/'+productId+'/image/meta'),b.cookie)).statusCode,404);
    assert.equal((await send('PATCH',url(sa,'/retail/products/'+productId+'/cost'),cashier.cookie,{costPriceMinor:1})).statusCode,403);
    assert.equal((await send('POST',url(sa,'/retail/categories'),cashier.cookie,{name:'Forbidden'})).statusCode,403);
    const publicProducts=await send('GET',url(sa,'/retail/products'),cashier.cookie);
    assert.equal(publicProducts.statusCode,200,publicProducts.body);
    assert.equal(JSON.stringify(publicProducts.json()).includes('costPriceMinor'),false);
    assert.equal(JSON.stringify(publicProducts.json()).includes('cost_price_minor'),false);
    assert.equal((await send('GET',url(sa,'/retail/products'),a.cookie)).json().products[0].costPriceMinor,800);

    const tables=['invoices','invoice_lines','invoice_payments','catalog_products','catalog_categories',
      'product_media','stock_movements','refund_records','audit_events','shop_tax_policies'];
    for(const table of tables){
      const r=await admin.query('SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid=$1::regclass',
        ['public.'+table]);
      assert.equal(r.rows[0]?.relrowsecurity,true,table+' row security');
      assert.equal(r.rows[0]?.relforcerowsecurity,true,table+' FORCE RLS');
    }
    assert.equal((await pool.query('SELECT id FROM catalog_categories')).rowCount,0,'Unscoped app connection must see no category');
    assert.equal((await scopedTx(sb,tx=>tx.query('SELECT id FROM catalog_categories WHERE shop_id=$1',[sa]))).rowCount,0);
    await admin.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[sa,cashier.id]);
    assert.equal((await send('GET',url(sa,'/retail/products'),cashier.cookie)).statusCode,403,
      'Revocation must affect a previously issued session');
    await admin.query("UPDATE shops SET active_until=now()-interval '1 day' WHERE id=$1",[sa]);
    assert.equal((await send('GET',url(sa,'/refund-policy'),a.cookie)).statusCode,403,'Expired refund access must fail');
    assert.equal((await send('POST',url(sa,'/products'),a.cookie,
      {name:'Disallowed',unitPriceMinor:100,active:true})).statusCode,403,'Expired write must fail');
  });
