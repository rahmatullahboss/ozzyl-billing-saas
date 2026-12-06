import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {seedDisposableInventoryOwnerPrefs} from './helpers/inventory-owner-prefs.js';

test('G08 PG18: variant parent, child SKU/barcode/stock, checkout+void, RLS and concurrent conflicts',{
  skip:process.env.AGENT05_VARIANT_PG!=='1',timeout:90_000
},async()=>{
  const {config}=await import('../src/config.js');
  for(const value of [config.databaseUrl,config.ownerUrl]){
    const url=new URL(value);
    assert.equal(url.hostname,'127.0.0.1');assert.equal(url.port,process.env.AGENT05_DISPOSABLE_PG18==='YES'?'55498':'55492');
    assert.match(url.pathname,/^\/ozzyl_r08_qa_[0-9a-f]{16}$/);
  }
  assert.equal(config.production,false);
  const {sessionTokenHash,cookieName}=await import('../src/auth.js');
  const {buildApp}=await import('../src/app.js');
  const {pool}=await import('../src/db.js');
  const ownerDB=new pg.Client({connectionString:config.ownerUrl});
  const appDB=new pg.Client({connectionString:config.databaseUrl});
  await ownerDB.connect();await appDB.connect();
  const api=await buildApp();await api.ready();
  const tag=randomUUID().slice(0,8);
  const send=(person:{cookie:string}|null,shopId:string,method:'GET'|'POST'|'PATCH',path:string,body?:unknown,idem?:string)=>api.inject({
    method,url:'/api/shops/'+shopId+path,payload:body as object|undefined,
    headers:{'x-ozzyl-client':'1',...(person?{cookie:person.cookie}:{}),
      ...(idem?{'idempotency-key':idem}:{})}
  });
  try{
    async function user(name:string){
      const id=randomUUID(),token=randomUUID()+randomUUID();
      await ownerDB.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!QA!',now())",
        [id,'variant-'+name+'-'+tag+'@example.invalid',name]);
      await ownerDB.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",
        [sessionTokenHash(token),id]);
      return {id,cookie:cookieName+'='+token};
    }
    async function shop(name:string,owner:string){
      const id=randomUUID();
      await ownerDB.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
        [id,'variant-'+name+'-'+tag,name,owner]);
      await ownerDB.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[id,owner]);
      await seedDisposableInventoryOwnerPrefs(ownerDB,id,owner);
      return id;
    }
    const a=await user('ownerA'),b=await user('ownerB'),cashier=await user('cashier');
    const sa=await shop('shopA',a.id),sb=await shop('shopB',b.id);
    await ownerDB.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[sa,cashier.id]);
    const group={name:'Shirt '+tag,unitCode:'PCS',categoryId:null};
    assert.equal((await send(null,sa,'GET','/variant-groups')).statusCode,401);
    assert.equal((await send(cashier,sa,'POST','/variant-groups',group,randomUUID())).statusCode,403);
    assert.equal((await send(a,sb,'POST','/variant-groups',group,randomUUID())).statusCode,403);
    const gKey=randomUUID();
    const groupCreated=await send(a,sa,'POST','/variant-groups',group,gKey);
    assert.equal(groupCreated.statusCode,201,groupCreated.body);
    const parent=groupCreated.json().parentId as string;
    const gReplay=await send(a,sa,'POST','/variant-groups',group,gKey);
    assert.equal(gReplay.statusCode,200);assert.equal(gReplay.json().parentId,parent);
    assert.equal((await send(a,sa,'POST','/variant-groups',{...group,name:'Different'},gKey)).statusCode,409);
    const gB=await send(b,sb,'POST','/variant-groups',group,randomUUID());
    assert.equal(gB.statusCode,201,gB.body);
    assert.notEqual(gB.json().parentId,parent);
    const body={size:'M',color:'Red',sku:'SHIRT-'+tag+'-M-RED',unitPriceMinor:15000,
      costPriceMinor:7000,initialStockQuantity:'10',active:true};
    const vKey=randomUUID();
    const created=await send(a,sa,'POST','/variant-groups/'+parent+'/variants',body,vKey);
    assert.equal(created.statusCode,201,created.body);
    const pid=created.json().productId as string;
    assert.match(created.json().barcodeCode,/^O\d{6,12}$/);
    assert.equal(created.json().stockBaseUnits,'10');
    assert.equal((await send(a,sa,'POST','/variant-groups/'+parent+'/variants',body,vKey)).json().replayed,true);
    assert.equal((await send(a,sa,'POST','/variant-groups/'+parent+'/variants',{...body,size:'L'},vKey)).statusCode,409);
    const badBody={...body,sku:'SHIRT-'+tag+'-WRONG'};
    assert.equal((await send(a,sa,'POST','/variant-groups/'+parent+'/variants',badBody,randomUUID())).statusCode,409);
    const blue={...body,color:'Blue',sku:'SHIRT-'+tag+'-M-BLUE',initialStockQuantity:'4'};
    const newColor=await send(a,sa,'POST','/variant-groups/'+parent+'/variants',blue,randomUUID());
    assert.equal(newColor.statusCode,201,newColor.body);
    assert.notEqual(newColor.json().barcodeCode,created.json().barcodeCode);
    assert.equal((await send(cashier,sa,'POST','/variant-groups/'+parent+'/variants',blue,randomUUID())).statusCode,403);
    assert.equal((await send(a,sa,'POST','/variant-groups/'+gB.json().parentId+'/variants',blue,randomUUID())).statusCode,404);
    const byShop=await send(cashier,sa,'GET','/variant-groups');
    assert.equal(byShop.statusCode,200,byShop.body);
    assert.equal(byShop.json().groups.length,1);
    assert.equal(byShop.json().groups[0].variants.length,2);
    assert.equal(byShop.json().groups[0].variants[0].barcodeCode.length>0,true);
    const disabled=await send(a,sa,'PATCH','/products/'+newColor.json().productId,{
      name:newColor.json().name,sku:blue.sku,unitPriceMinor:blue.unitPriceMinor,
      active:false,trackStock:true
    });
    assert.equal(disabled.statusCode,200,disabled.body);
    const cashierFiltered=await send(cashier,sa,'GET','/variant-groups');
    assert.equal(cashierFiltered.statusCode,200,cashierFiltered.body);
    assert.equal(cashierFiltered.json().groups[0].variants.length,1);
    const ownerStillSees=await send(a,sa,'GET','/variant-groups');
    assert.equal(ownerStillSees.json().groups[0].variants.length,2);
    assert.equal((await send(a,sa,'PATCH','/products/'+newColor.json().productId,{
      name:newColor.json().name,sku:blue.sku,unitPriceMinor:blue.unitPriceMinor,
      active:true,trackStock:true
    })).statusCode,200);
        assert.equal((await send(a,sa,'GET','/products/scan/'+created.json().barcodeCode)).json().product.id,pid);
    assert.equal((await send(b,sb,'GET','/products/scan/'+created.json().barcodeCode)).statusCode,404);
    assert.equal((await send(a,sa,'GET','/products/scan/'+newColor.json().barcodeCode)).json().product.stockOnHand,4);
    const listed=await send(cashier,sa,'GET','/products');
    assert.equal(listed.statusCode,200,listed.body);
    assert.equal(listed.json().products.find((p:{id:string})=>p.id===pid).stockOnHand,10);
    assert.ok(!listed.json().products.some((p:{id:string})=>p.id===parent)); // parent inactive
    // Variant child reuses existing checkout, invoice immutable lines, and stock engine.
    const invoice={customer:{name:'QA Variant Buyer',phone:'01798345726'},
      lines:[{description:created.json().name,quantity:'2',unitPriceMinor:15000,productId:pid}],
      payments:[{method:'CASH',amountMinor:30000}]};
    const sale=await send(cashier,sa,'POST','/bills',invoice,randomUUID());
    assert.equal(sale.statusCode,201,sale.body);
    const afterSale=await ownerDB.query("SELECT stock_on_hand::text AS qty FROM catalog_products WHERE shop_id=$1 AND id=$2",
      [sa,pid]);
    assert.equal(afterSale.rows[0].qty,'8');
    const otherChild=await ownerDB.query("SELECT stock_on_hand::text AS qty FROM catalog_products WHERE shop_id=$1 AND id=$2",
      [sa,newColor.json().productId]);
    assert.equal(otherChild.rows[0].qty,'4');
    const receipt=await send(a,sa,'GET','/bills/'+sale.json().id+'/receipt');
    assert.equal(receipt.statusCode,200,receipt.body);
    assert.equal(receipt.json().lines[0].description,created.json().name);
    const voided=await send(a,sa,'POST','/bills/'+sale.json().id+'/void',{reason:'Test variant refund return'});
    assert.equal(voided.statusCode,200,voided.body);
    const restored=await ownerDB.query("SELECT stock_on_hand::text AS qty FROM catalog_products WHERE shop_id=$1 AND id=$2",[sa,pid]);
    assert.equal(restored.rows[0].qty,'10');
    const ledger=await ownerDB.query("SELECT kind,delta_pieces::text AS delta FROM stock_movements WHERE shop_id=$1 AND product_id=$2 ORDER BY created_at,id",[sa,pid]);
    assert.equal(ledger.rows.filter((r:{kind:string})=>r.kind==='INITIAL').length,1);
    assert.equal(ledger.rows.filter((r:{kind:string})=>r.kind==='SALE').length,1);
    assert.equal(ledger.rows.filter((r:{kind:string})=>r.kind==='VOID').length,1);
    // G08 variant child must reuse tracked delivery/partial return stock engine.
    const day=new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
    const tracked=await send(a,sa,'POST','/orders',{
      customer:{name:'Variant Delivery Buyer',phone:'01712345678'},
      lines:[{description:created.json().name,quantity:'3',unitPriceMinor:15000,
        productId:pid,requiresDelivery:true}],
      handoverMethod:'PICKUP_LATER',expectedDeliveryOn:day,
      paymentDueOn:day,initialPayments:[]
    },randomUUID());
    assert.equal(tracked.statusCode,201,tracked.body);
    const orderId=tracked.json().order.invoiceId as string;
    const lineId=tracked.json().order.lineItems[0].id as string;
    const beforeHandover=await ownerDB.query(
      "SELECT stock_on_hand::int AS physical,reserved_pieces::int AS reserved FROM catalog_products WHERE id=$1",[pid]);
    assert.deepEqual(beforeHandover.rows[0],{physical:10,reserved:3});
    const handover=await send(a,sa,'POST','/orders/'+orderId+'/handovers',{
      handedOverOn:day,items:[{invoiceLineId:lineId,quantity:'2'}]},randomUUID());
    assert.equal(handover.statusCode,200,handover.body);
    const afterHandover=await ownerDB.query(
      "SELECT stock_on_hand::int AS physical,reserved_pieces::int AS reserved FROM catalog_products WHERE id=$1",[pid]);
    assert.deepEqual(afterHandover.rows[0],{physical:8,reserved:1});
    const partial=await send(a,sa,'POST','/orders/'+orderId+'/returns',{
      confirmed:true,scope:'PARTIAL_ITEMS',reason:'Variant inspected one unit return',
      expectedCreditMinor:15000,expectedCreditBeforeMinor:0,refundAmountMinor:0,
      items:[{invoiceLineId:lineId,quantity:'1',receivedQuantity:'1',
        inspected:true,restockable:true}]
    },randomUUID());
    assert.equal(partial.statusCode,201,partial.body);
    const afterReturn=await ownerDB.query(
      "SELECT stock_on_hand::int AS physical,reserved_pieces::int AS reserved FROM catalog_products WHERE id=$1",[pid]);
    assert.deepEqual(afterReturn.rows[0],{physical:9,reserved:1});
    const siblingStill=await ownerDB.query(
      "SELECT stock_on_hand::int AS physical,reserved_pieces::int AS reserved FROM catalog_products WHERE id=$1",
      [newColor.json().productId]);
    assert.deepEqual(siblingStill.rows[0],{physical:4,reserved:0});
        const parentRow=await ownerDB.query("SELECT variant_parent,active,track_stock,stock_on_hand::text AS stock FROM catalog_products WHERE shop_id=$1 AND id=$2",[sa,parent]);
    assert.deepEqual(parentRow.rows[0],{variant_parent:true,active:false,track_stock:false,stock:'0'});
    // A group is only a metadata container, never another saleable item.
    const forbiddenParentSale=await send(cashier,sa,'POST','/bills',{
      customer:{name:'Should Reject Parent',phone:'01798345726'},
      lines:[{description:group.name,quantity:'1',unitPriceMinor:1000,productId:parent}],
      payments:[{method:'CASH',amountMinor:1000}]
    },randomUUID());
    assert.notEqual(forbiddenParentSale.statusCode,201,forbiddenParentSale.body);
    // A normal catalog PATCH cannot silently re-enable group or rewrite variant SKU.
    const patch=await send(a,sa,'PATCH','/products/'+pid,{
      name:created.json().name,sku:'RE-SKU-'+tag,unitPriceMinor:15000,active:true,trackStock:true
    });
    assert.equal(patch.statusCode,409,patch.body);
    const parentPatch=await send(a,sa,'PATCH','/products/'+parent,{
      name:group.name,sku:'',unitPriceMinor:0,active:true,trackStock:false
    });
    assert.equal(parentPatch.statusCode,409,parentPatch.body);
    // Concurrent equivalent normalized dimensions yield only one committed child.
    const raceBase={...body,size:'XL',color:'Gold',sku:'SHIRT-'+tag+'-XL-GOLD',initialStockQuantity:'1'};
    const [r1,r2]=await Promise.all([
      send(a,sa,'POST','/variant-groups/'+parent+'/variants',raceBase,randomUUID()),
      send(a,sa,'POST','/variant-groups/'+parent+'/variants',{...raceBase,size:'xl',color:'gold',
        sku:'SHIRT-'+tag+'-XL-GOLD-2'},randomUUID())
    ]);
    assert.deepEqual([r1.statusCode,r2.statusCode].sort(),[201,409]);
    const raceRows=await ownerDB.query("SELECT count(*)::int AS n FROM catalog_product_variants WHERE shop_id=$1 AND parent_product_id=$2 AND lower(size)='xl' AND lower(color)='gold'",[sa,parent]);
    assert.equal(raceRows.rows[0].n,1);
    // Another tenant may use the same normalized SKU and options independently.
    const other=await send(b,sb,'POST','/variant-groups/'+gB.json().parentId+'/variants',body,randomUUID());
    assert.equal(other.statusCode,201,other.body);
    assert.notEqual(other.json().barcodeCode,created.json().barcodeCode);
    // Large catalog: 100+ parents must be traversable without a silent limit.
    const bulkParents=await ownerDB.query(
      "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,unit_code,variant_parent) "+
      "SELECT $1,'ZZZ Variant Group '||$2||' '||lpad(n::text,4,'0'),NULL,0,false,false,0,'PCS',true "+
      "FROM generate_series(1,105) n RETURNING id",[sa,tag]);
    assert.equal(bulkParents.rowCount,105);
    const unicodeParents=await ownerDB.query(
      "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,unit_code,variant_parent) "+
      "SELECT $1,$2||lpad(n::text,2,'0'),NULL,0,false,false,0,'PCS',true "+
      "FROM generate_series(1,15) n RETURNING id",[sa,'আ'.repeat(118)]);
    assert.equal(unicodeParents.rowCount,15);
    let groupCursor:string|null=null,longUnicodeCursor=false;
    const groupIds=new Set<string>();
    for(let page=0;page<15;page++){
      const response=await send(a,sa,'GET','/variant-groups?limit=10'+
        (groupCursor?'&cursor='+encodeURIComponent(groupCursor):''));
      assert.equal(response.statusCode,200,response.body);
      const result=response.json();
      assert.ok(result.groups.length<=10);
      for(const g of result.groups as {id:string}[]){
        assert.ok(!groupIds.has(g.id),'group cursor must never repeat a group');
        groupIds.add(g.id);
      }
      groupCursor=result.nextCursor;
      if(groupCursor&&groupCursor.length>512)longUnicodeCursor=true;
      if(!groupCursor)break;
    }
    assert.equal(groupIds.size,121,'all 105 bulk + 15 unicode + existing parent must be visible');
    assert.equal(groupCursor,null);
    assert.equal(longUnicodeCursor,true,'120-character Bengali names must survive page cursor encoding');
    assert.equal((await send(a,sa,'GET','/variant-groups?cursor=bad!!')).statusCode,422);
    assert.equal((await send(a,sa,'GET','/variant-groups?limit=51')).statusCode,422);
    assert.equal((await send(a,sa,'GET','/variant-groups?limit=0')).statusCode,422);
    const deep=await send(a,sa,'GET','/variant-groups/'+parent);
    assert.equal(deep.statusCode,200,deep.body);
    assert.equal(deep.json().group.id,parent);
    assert.equal((await send(a,sa,'GET','/variant-groups/'+gB.json().parentId)).statusCode,404);

    // 1,500+ variant child rows; synthetic fixtures are isolated to PG18 QA.
    // Real application-created variants above retain their normal audit/ledger.
    const bulk=await ownerDB.query(
      "WITH added AS ("+
      "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,unit_code) "+
      "SELECT $1,'Bulk '||$2||' · Q'||lpad(n::text,4,'0'),'BULK-'||$2||'-'||n,100,true,true,1,'PCS' "+
      "FROM generate_series(1,1505) n RETURNING id,name,sku) "+
      "INSERT INTO catalog_product_variants(shop_id,parent_product_id,product_id,size,color,combination_key,normalized_sku,created_by) "+
      "SELECT $1,$3,id,split_part(name,' · ',2),NULL, "+
      "length(lower(split_part(name,' · ',2)))::text||':'||lower(split_part(name,' · ',2))||'0:', "+
      "lower(btrim(sku)),$4 FROM added RETURNING product_id",
      [sa,tag,parent,a.id]);
    assert.equal(bulk.rowCount,1505);
    let variantCursor:string|null=null;
    const variantIds=new Set<string>();
    for(let page=0;page<80;page++){
      const response=await send(a,sa,'GET','/variant-groups/'+parent+'/variants?limit=25'+
        (variantCursor?'&cursor='+encodeURIComponent(variantCursor):''));
      assert.equal(response.statusCode,200,response.body);
      const result=response.json();
      assert.ok(result.variants.length<=25);
      for(const v of result.variants as {productId:string}[]){
        assert.ok(!variantIds.has(v.productId),'variant cursor must never repeat a SKU');
        variantIds.add(v.productId);
      }
      variantCursor=result.nextCursor;
      if(!variantCursor)break;
    }
    assert.equal(variantIds.size,1508,'1505 fixture + 3 real variants must all page through');
    assert.equal(variantCursor,null);
    assert.ok(variantIds.has(pid));
    assert.equal((await send(a,sa,'GET','/variant-groups/'+parent+'/variants?cursor=bad!!')).statusCode,422);
    assert.equal((await send(a,sa,'GET','/variant-groups/'+gB.json().parentId+'/variants')).statusCode,404);
    const cashierLarge=await send(cashier,sa,'GET','/variant-groups/'+parent+'/variants?limit=25');
    assert.equal(cashierLarge.statusCode,200,cashierLarge.body);
    assert.ok(cashierLarge.json().variants.every((v:{active:boolean})=>v.active));
    await appDB.query('BEGIN');
    try{
      await appDB.query('SELECT set_config($1,$2,true)',['app.shop_id',sa]);
      const own=await appDB.query("SELECT count(*)::int AS n FROM catalog_product_variants WHERE shop_id=$1",[sa]);
      const foreign=await appDB.query("SELECT count(*)::int AS n FROM catalog_product_variants WHERE shop_id=$1",[sb]);
      assert.ok(own.rows[0].n>=3);assert.equal(foreign.rows[0].n,0);
      const forbidden=await appDB.query("SELECT has_table_privilege('ozzyl_app','catalog_product_variants','DELETE') AS deleted,has_table_privilege('ozzyl_app','catalog_product_variants','UPDATE') AS updated");
      assert.deepEqual(forbidden.rows[0],{deleted:false,updated:false});
    }finally{await appDB.query('ROLLBACK');}
  }finally{await api.close();await pool.end();await appDB.end();await ownerDB.end();}
});
