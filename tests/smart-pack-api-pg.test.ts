import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';

/** Only executed by the self-cleaning Smart Pack disposable PG18 runner. */
test('Smart Pack authenticated HTTP/PG18: two tenants, roles, idempotency, immutable stock and RLS',{
  skip:process.env.OZZYL_SMART_PACK_PG_QA!=='1',timeout:90_000
},async()=>{
  const {config}=await import('../src/config.js');
  const ownerUrl=new URL(config.ownerUrl),appUrl=new URL(config.databaseUrl);
  assert.equal(config.production,false);
  for(const url of [ownerUrl,appUrl]){
    assert.equal(url.hostname,'127.0.0.1');assert.equal(url.port,'55492');
    assert.match(url.pathname,/^\/ozzyl_r08_qa_[a-f0-9]{16}$/);
  }
  assert.equal(ownerUrl.pathname,appUrl.pathname);
  assert.equal(process.env.OZZYL_SMART_PACK_ENABLED,'true');
  const {buildApp}=await import('../src/app.js');
  const {sessionTokenHash,cookieName}=await import('../src/auth.js');
  const ownerDB=new pg.Client({connectionString:ownerUrl.toString()});
  const runtimeDB=new pg.Client({connectionString:appUrl.toString()});
  await ownerDB.connect();await runtimeDB.connect();
  const app=await buildApp();await app.ready();
  const suffix=randomUUID().replaceAll('-','').slice(0,12);
  try{
    async function mkUser(label:string){
      const id=randomUUID(),token=randomUUID()+randomUUID();
      await ownerDB.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'TEST',now())",
        [id,'smartpack-'+suffix+'-'+label+'@example.invalid',label]);
      await ownerDB.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",
        [sessionTokenHash(token),id]);
      return {id,cookie:cookieName+'='+token};
    }
    async function mkShop(label:string,ownerId:string){
      const id=randomUUID();
      await ownerDB.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
        [id,'smartpack-'+suffix+'-'+label,label,ownerId]);
      await ownerDB.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[id,ownerId]);
      return id;
    }
    async function mkProduct(shopId:string,label:string,stock:number){
      const row=await ownerDB.query(
        "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,unit_code) VALUES($1,$2,$3,5500,true,true,$4,'PCS') RETURNING id",
        [shopId,label+' '+suffix,label.replaceAll(' ','-')+'-'+suffix,stock]);
      return row.rows[0].id as string;
    }
    const aOwner=await mkUser('ownerA'),bOwner=await mkUser('ownerB'),cashier=await mkUser('cashier');
    const a=await mkShop('shopA',aOwner.id),b=await mkShop('shopB',bOwner.id);
    await ownerDB.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[a,cashier.id]);
    const p1=await mkProduct(a,'Socks Blue',12),p2=await mkProduct(a,'Socks Red',10);
    const foreign=await mkProduct(b,'Foreign Socks',20);
    const send=(user:{cookie:string},shopId:string,method:'GET'|'POST',route:string,body?:object,key?:string)=>
      app.inject({method,url:'/api/shops/'+shopId+route,headers:{
        cookie:user.cookie,'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})
      },...(body===undefined?{}:{payload:body})});
    const single={kind:'SINGLE_PACK',label:'12-piece socks carton',items:[{
      productId:p1,suggestedBaseUnits:'12'
    }]};
    assert.equal((await app.inject({method:'GET',url:'/api/shops/'+a+'/scan-groups'})).statusCode,401);
    assert.equal((await send(cashier,a,'GET','/scan-groups')).statusCode,403);
    assert.equal((await send(aOwner,b,'GET','/scan-groups')).statusCode,403);
    assert.equal((await send(cashier,a,'POST','/scan-groups',single,randomUUID())).statusCode,403);
    assert.equal((await send(aOwner,a,'POST','/scan-groups',single)).statusCode,422);
    assert.equal((await send(aOwner,a,'POST','/scan-groups',{
      ...single,items:[{productId:foreign,suggestedBaseUnits:'1'}]
    },randomUUID())).statusCode,409);
    const idempotency=randomUUID();
    const both=await Promise.all([
      send(aOwner,a,'POST','/scan-groups',single,idempotency),
      send(aOwner,a,'POST','/scan-groups',single,idempotency)
    ]);
    assert.deepEqual(both.map(x=>x.statusCode),[201,201],both.map(x=>x.body).join('\n'));
    const g=both[0].json().group as {id:string;code:string};
    assert.equal(g.id,both[1].json().group.id);
    assert.match(g.code,/^B[0-9A-F]{16}$/);
    assert.equal((await send(aOwner,a,'POST','/scan-groups',{
      ...single,label:'Changed carton'
    },idempotency)).statusCode,409);
    assert.equal((await send(aOwner,a,'GET','/scan-groups')).statusCode,200);
    assert.equal((await send(bOwner,b,'GET','/products/scan/'+g.code)).statusCode,404);
    assert.equal((await send(aOwner,b,'GET','/products/scan/'+g.code)).statusCode,403);
    // Coexistence: manufacturer UPC scans the actual SKU; the same shop's
    // B-prefixed box scan remains a separate explicit selection. Other shops
    // may independently map the identical GTIN to their own catalog product.
    const gtin14='00036000291452';
    await ownerDB.query(
      "INSERT INTO product_barcode_aliases(shop_id,product_id,code,gtin14) VALUES($1,$2,'036000291452',$3)",
      [a,p1,gtin14]);
    await ownerDB.query(
      "INSERT INTO product_barcode_aliases(shop_id,product_id,code,gtin14) VALUES($1,$2,'036000291452',$3)",
      [b,foreign,gtin14]);
    const aUpc=await send(cashier,a,'GET','/products/scan/036000291452');
    assert.equal(aUpc.statusCode,200,aUpc.body);
    assert.equal(aUpc.json().matchedCode,gtin14);
    assert.equal(aUpc.json().product.id,p1);
    const bUpc=await send(bOwner,b,'GET','/products/scan/036000291452');
    assert.equal(bUpc.statusCode,200,bUpc.body);
    assert.equal(bUpc.json().product.id,foreign);
    const selected=await send(cashier,a,'GET','/products/scan/'+g.code);
    assert.equal(selected.statusCode,200,selected.body);
    assert.equal(selected.json().scanGroup.items.length,1);
    assert.equal(selected.json().scanGroup.items[0].suggestedBaseUnits,12);
    assert.equal(selected.json().scanGroup.items[0].product.availablePieces,12);
    // The QR is a locator only: repeated read reflects authoritative live price,
    // not a cached group price or a label-defined discount.
    await ownerDB.query('UPDATE catalog_products SET unit_price_minor=6000 WHERE shop_id=$1 AND id=$2',[a,p1]);
    const reprice=await send(cashier,a,'GET','/products/scan/'+g.code);
    assert.equal(reprice.statusCode,200,reprice.body);
    assert.equal(reprice.json().scanGroup.items[0].product.unitPriceMinor,6000);
    await ownerDB.query('UPDATE catalog_products SET unit_price_minor=5500 WHERE shop_id=$1 AND id=$2',[a,p1]);
    assert.equal(JSON.stringify(selected.json()).includes('costPriceMinor'),false,
      'cashier scan response must not expose owner-only purchase cost');
    // Group scan does not post sale, reserve, payment, receipt or any stock event.
    const stock=await ownerDB.query("SELECT stock_on_hand::int AS qty FROM catalog_products WHERE shop_id=$1 AND id=$2",[a,p1]);
    assert.equal(stock.rows[0].qty,12);
    assert.equal((await ownerDB.query("SELECT count(*)::int AS n FROM stock_movements WHERE shop_id=$1",[a])).rows[0].n,0);
    assert.equal((await ownerDB.query("SELECT count(*)::int AS n FROM invoice_payments WHERE shop_id=$1",[a])).rows[0].n,0);
    // A loose two-piece selection must use the original canonical bill/stock engine.
    const saleBody={customer:{name:'Smart Pack QA Customer',phone:'01712345678'},
      lines:[{description:'Socks Blue '+suffix,productId:p1,quantity:'2',unitPriceMinor:5500}],
      payments:[{method:'CASH',amountMinor:11000}]};
    const saleKey=randomUUID();
    const sale=await send(cashier,a,'POST','/bills',saleBody,saleKey);
    assert.equal(sale.statusCode,201,sale.body);
    const saleReplay=await send(cashier,a,'POST','/bills',saleBody,saleKey);
    assert.equal(saleReplay.statusCode,200,saleReplay.body);
    assert.equal(saleReplay.json().id,sale.json().id);
    const postSale=await ownerDB.query(
      "SELECT stock_on_hand::int AS qty FROM catalog_products WHERE shop_id=$1 AND id=$2",[a,p1]);
    assert.equal(postSale.rows[0].qty,10,'12-piece box sold 2 pieces leaves exactly 10');
    const receipt=await send(cashier,a,'GET','/bills/'+sale.json().id+'/receipt');
    assert.equal(receipt.statusCode,200,receipt.body);
    const voided=await send(aOwner,a,'POST','/bills/'+sale.json().id+'/void',
      {reason:'Synthetic Smart Pack QA reversal'});
    assert.equal(voided.statusCode,200,voided.body);
    const postVoid=await ownerDB.query(
      "SELECT stock_on_hand::int AS qty FROM catalog_products WHERE shop_id=$1 AND id=$2",[a,p1]);
    assert.equal(postVoid.rows[0].qty,12,'canonical void restores two pieces once');
    // Two concurrent independent bills cannot both consume the last 12 pieces.
    const raceBody={customer:{name:'Smart Pack Race QA',phone:'01712345678'},
      lines:[{description:'Socks Blue '+suffix,productId:p1,quantity:'8',unitPriceMinor:5500}],
      payments:[{method:'CASH',amountMinor:44000}]};
    const races=await Promise.all([
      send(cashier,a,'POST','/bills',raceBody,randomUUID()),
      send(cashier,a,'POST','/bills',raceBody,randomUUID())
    ]);
    assert.equal(races.filter(x=>x.statusCode===201).length,1,
      'only one concurrent stock-depleting sale may post: '+races.map(x=>x.statusCode).join(','));
    assert.equal(races.filter(x=>x.statusCode===409).length,1,
      'other cashier request must fail closed for insufficient stock');
    const raceStock=await ownerDB.query(
      "SELECT stock_on_hand::int AS qty FROM catalog_products WHERE shop_id=$1 AND id=$2",[a,p1]);
    assert.equal(raceStock.rows[0].qty,4,'only eight of twelve pieces were consumed');
    const winning=races.find(x=>x.statusCode===201);
    assert.ok(winning);
    const raceVoid=await send(aOwner,a,'POST','/bills/'+winning.json().id+'/void',
      {reason:'Synthetic concurrent box stock recovery'});
    assert.equal(raceVoid.statusCode,200,raceVoid.body);
    const raceRestored=await ownerDB.query(
      "SELECT stock_on_hand::int AS qty FROM catalog_products WHERE shop_id=$1 AND id=$2",[a,p1]);
    assert.equal(raceRestored.rows[0].qty,12,'concurrent sale restores exactly eight pieces');
    const mixed=await send(aOwner,a,'POST','/scan-groups',{
      kind:'MIXED_BOX',label:'Mixed baby socks',items:[
        {productId:p1,suggestedBaseUnits:'1'},{productId:p2,suggestedBaseUnits:'2'}
      ]},randomUUID());
    assert.equal(mixed.statusCode,201,mixed.body);
    assert.equal((await send(cashier,a,'GET','/products/scan/'+mixed.json().group.code)).json().scanGroup.items.length,2);
    await ownerDB.query('UPDATE catalog_products SET active=false WHERE shop_id=$1 AND id=$2',[a,p2]);
    assert.equal((await send(cashier,a,'GET','/products/scan/'+mixed.json().group.code)).statusCode,409,
      'disabled child SKU invalidates the mixed-box selection');
    await ownerDB.query('UPDATE catalog_products SET active=true WHERE shop_id=$1 AND id=$2',[a,p2]);
    const shelf=await send(aOwner,a,'POST','/scan-groups',{
      kind:'SHELF_BIN',label:'Shelf A-1',items:[{productId:p1,suggestedBaseUnits:'1'}]
    },randomUUID());
    assert.equal(shelf.statusCode,201,shelf.body);
    assert.equal((await send(aOwner,a,'GET','/scan-groups')).json().groups.length,3);
    await runtimeDB.query('BEGIN');
    try{
      await runtimeDB.query("SELECT set_config('app.shop_id',$1,true)",[b]);
      const hidden=await runtimeDB.query("SELECT count(*)::int AS n FROM retail_scan_groups WHERE id=$1",[g.id]);
      assert.equal(hidden.rows[0].n,0);
      const other=await runtimeDB.query("SELECT count(*)::int AS n FROM retail_scan_group_items WHERE product_id=$1",[p1]);
      assert.equal(other.rows[0].n,0);
      await assert.rejects(runtimeDB.query(
        "UPDATE retail_scan_group_items SET suggested_base_units=500 WHERE shop_id=$1",[b]),/permission denied/i);
    }finally{await runtimeDB.query('ROLLBACK').catch(()=>undefined);}
    await runtimeDB.query('BEGIN');
    try{
      await runtimeDB.query("SELECT set_config('app.shop_id',$1,true)",[a]);
      await assert.rejects(runtimeDB.query(
        'INSERT INTO retail_scan_group_items(shop_id,group_id,product_id,suggested_base_units) VALUES($1,$2,$3,1)',
        [a,mixed.json().group.id,foreign]),/foreign key|violates|permission denied/i);
    }finally{await runtimeDB.query('ROLLBACK').catch(()=>undefined);}
    const disabled=await send(aOwner,a,'POST','/scan-groups/'+g.id+'/disable',{},randomUUID());
    assert.equal(disabled.statusCode,200,disabled.body);
    assert.equal((await send(cashier,a,'GET','/products/scan/'+g.code)).statusCode,404);
    // Revocation is checked on each authenticated request, not cached in the QR.
    await ownerDB.query("UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2",[a,cashier.id]);
    assert.equal((await send(cashier,a,'GET','/products/scan/'+mixed.json().group.code)).statusCode,403);
    await ownerDB.query("UPDATE memberships SET active=true WHERE shop_id=$1 AND user_id=$2",[a,cashier.id]);
    await ownerDB.query("UPDATE shops SET active_until=now()-interval '1 day',subscription_mode='FIXED' WHERE id=$1",[a]);
    assert.equal((await send(cashier,a,'GET','/products/scan/'+mixed.json().group.code)).statusCode,403,
      'expired subscription denies active but unauthorized product scan');
  }finally{
    await app.close();await runtimeDB.end();await ownerDB.end();
  }
});
