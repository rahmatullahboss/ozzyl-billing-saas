import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {seedDisposableInventoryOwnerPrefs} from './helpers/inventory-owner-prefs.js';

test('G07+G08 PG18 combined: counted variant stock and ordinary checkout share revision', {
  skip:process.env.AGENT05_COMBINED_PG!=='1',timeout:60_000
},async()=>{
  const {config}=await import('../src/config.js');
  for(const value of [config.databaseUrl,config.ownerUrl]){
    const u=new URL(value);
    assert.equal(u.hostname,'127.0.0.1');assert.equal(u.port,process.env.AGENT05_DISPOSABLE_PG18==='YES'?'55498':'55492');
    assert.match(u.pathname,/^\/ozzyl_r08_qa_[0-9a-f]{16}$/);
  }
  assert.equal(config.production,false);
  const {cookieName,sessionTokenHash}=await import('../src/auth.js');
  const {buildApp}=await import('../src/app.js');
  const {pool}=await import('../src/db.js');
  const db=new pg.Client({connectionString:config.ownerUrl});
  await db.connect();
  const app=await buildApp();await app.ready();
  try{
    const who=randomUUID(),shop=randomUUID(),token=randomUUID()+randomUUID(),tag=randomUUID().slice(0,8);
    await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'G07 G08 QA','!QA!',now())",
      [who,'g07-g08-'+tag+'@example.invalid']);
    await db.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'G07 G08 QA',$3,now()+interval '7 days')",
      [shop,'g07-g08-'+tag,who]);
    await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",
      [shop,who]);
    await seedDisposableInventoryOwnerPrefs(db,shop,who);
    await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
      [sessionTokenHash(token),who]);
    const send=(method:'GET'|'POST',route:string,body?:unknown,id?:string)=>app.inject({
      method,url:'/api/shops/'+shop+route,payload:body as object|undefined,
      headers:{cookie:cookieName+'='+token,'x-ozzyl-client':'1',
        ...(id?{'idempotency-key':id}:{})}
    });
    const group=await send('POST','/variant-groups',
      {name:'Combined Shirt '+tag,unitCode:'PCS',categoryId:null},randomUUID());
    assert.equal(group.statusCode,201,group.body);
    const child=await send('POST','/variant-groups/'+group.json().parentId+'/variants',{
      size:'M',color:'Blue',sku:'QA-'+tag+'-M',unitPriceMinor:12000,
      costPriceMinor:5000,initialStockQuantity:'10',active:true
    },randomUUID());
    assert.equal(child.statusCode,201,child.body);
    const pid=child.json().productId as string;
    const snap=await send('GET','/stock-counts/products/'+pid+'/snapshot');
    assert.equal(snap.statusCode,200,snap.body);
    assert.equal(snap.json().physicalBaseUnits,'10');
    assert.equal(snap.json().stockRevision,'0');
    const count=await send('POST','/stock-counts',{
      productId:pid,countedQuantity:'8',observedBaseUnits:'10',
      observedStockRevision:'0',reservedBaseUnits:'0',varianceReason:'Two damaged items'
    },randomUUID());
    assert.equal(count.statusCode,201,count.body);
    const afterSubmit=await db.query("SELECT stock_on_hand::text FROM catalog_products WHERE id=$1",[pid]);
    assert.equal(afterSubmit.rows[0].stock_on_hand,'10');
    const approve=await send('POST','/stock-counts/'+count.json().countId+'/approve',{},randomUUID());
    assert.equal(approve.statusCode,200,approve.body);
    assert.equal(approve.json().stockOnHandBaseUnits,'8');
    const revised=await db.query("SELECT stock_on_hand::text,stock_revision::text FROM catalog_products WHERE id=$1",[pid]);
    assert.deepEqual(revised.rows[0],{stock_on_hand:'8',stock_revision:'1'});
    const bill=await send('POST','/bills',{
      customer:{name:'Combined Buyer',phone:'01712345678'},
      lines:[{description:child.json().name,quantity:'2',unitPriceMinor:12000,productId:pid}],
      payments:[{method:'CASH',amountMinor:24000}]
    },randomUUID());
    assert.equal(bill.statusCode,201,bill.body);
    const afterSale=await db.query("SELECT stock_on_hand::text,stock_revision::text FROM catalog_products WHERE id=$1",[pid]);
    assert.deepEqual(afterSale.rows[0],{stock_on_hand:'6',stock_revision:'2'});
    const stale=await send('POST','/stock-counts',{
      productId:pid,countedQuantity:'5',observedBaseUnits:'6',
      observedStockRevision:'2',reservedBaseUnits:'0',varianceReason:'Physical count discrepancy'
    },randomUUID());
    assert.equal(stale.statusCode,201,stale.body);
    const returnVoid=await send('POST','/bills/'+bill.json().id+'/void',
      {reason:'Combined test return'});
    assert.equal(returnVoid.statusCode,200,returnVoid.body);
    const afterVoid=await db.query("SELECT stock_on_hand::text,stock_revision::text FROM catalog_products WHERE id=$1",[pid]);
    assert.deepEqual(afterVoid.rows[0],{stock_on_hand:'8',stock_revision:'3'});
    const staleApprove=await send('POST','/stock-counts/'+stale.json().countId+'/approve',
      {},randomUUID());
    assert.equal(staleApprove.statusCode,409,staleApprove.body);
    const movements=await db.query("SELECT kind FROM stock_movements WHERE shop_id=$1 AND product_id=$2",
      [shop,pid]);
    assert.deepEqual(movements.rows.map((r:{kind:string})=>r.kind).sort(),
      ['CORRECTION','INITIAL','SALE','VOID']);
    const parent=await db.query("SELECT variant_parent,stock_on_hand::text,active FROM catalog_products WHERE id=$1",
      [group.json().parentId]);
    assert.deepEqual(parent.rows[0],{variant_parent:true,stock_on_hand:'0',active:false});
  }finally{await app.close();await pool.end();await db.end();}
});
