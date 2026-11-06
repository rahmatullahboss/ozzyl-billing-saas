import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {buildApp} from '../src/app.js';
import {config} from '../src/config.js';
import {pool,scopedTx} from '../src/db.js';

const allowedDb='ozzyl_billing_r03_20261106';
const qaDatabaseAllowed=(name:string)=>name===allowedDb || (process.env.OZZYL_INTEGRATION_QA==='1' && /^ozzyl_r08_qa_[0-9a-f]{16}$/.test(name));
function isolatedDatabaseGuard(){
  for(const source of [config.databaseUrl,config.ownerUrl]){
    const url=new URL(source);
    assert.equal(url.hostname,'127.0.0.1','No remote/prod database');
    assert.equal(url.port,'55492','Only local QA instance');
    assert.ok(qaDatabaseAllowed(decodeURIComponent(url.pathname.slice(1))),'Only approved isolated R03 or integration QA database');
  }
}
type Fixture={shopId:string;ownerId:string;ownerCookie:string;cashierId:string;cashierCookie:string};
const headers={'x-ozzyl-client':'1','content-type':'application/json'};
test('R03: migration twice, owner-only smart alerts, audited damage, idempotency, sale/void, concurrency and isolation',async t=>{
  // This adversarial suite is intentionally restricted to its own pre-provisioned QA DB.
  // Ordinary full-suite runs skip it; run with R03's isolated DB to execute.
  if(![config.databaseUrl,config.ownerUrl].every(value=>{
    const u=new URL(value);return u.hostname==='127.0.0.1'&&u.port==='55492'&&qaDatabaseAllowed(decodeURIComponent(u.pathname.slice(1)));
  })){t.skip('Requires the dedicated isolated R03 QA database');return;}
  isolatedDatabaseGuard();
  const ownerDb=new pg.Client({connectionString:config.ownerUrl});
  await ownerDb.connect();
  const app=await buildApp();
  t.after(async()=>{await app.close();await pool.end();await ownerDb.end();});
  const upgrade=await readFile(new URL('../sql/013_stock_intelligence.sql',import.meta.url),'utf8');
  await ownerDb.query(upgrade);
  await ownerDb.query(upgrade); // proof repeatable
  const constraints=await ownerDb.query(
    "SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='stock_movements'::regclass AND conname IN ('stock_movements_kind_check','stock_movements_refund_kind_check') ORDER BY (conname='stock_movements_refund_kind_check') DESC LIMIT 1"
  );
  assert.match(constraints.rows[0].definition,/DAMAGE/);
  const rel=await ownerDb.query(
    "SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname='stock_movements'"
  );
  assert.equal(rel.rows[0].relrowsecurity,true);
  assert.equal(rel.rows[0].relforcerowsecurity,true);
  const priv=await ownerDb.query(
    "SELECT has_column_privilege('ozzyl_app','catalog_products','min_stock_pieces','UPDATE') AS threshold_update,has_table_privilege('ozzyl_app','stock_movements','UPDATE') AS ledger_update"
  );
  assert.equal(priv.rows[0].threshold_update,true);
  assert.equal(priv.rows[0].ledger_update,false);

  async function fixture():Promise<Fixture>{
    const tag=randomUUID().slice(0,10);
    async function user(kind:string){
      const r=await ownerDb.query<{id:string}>(
        "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,now()) RETURNING id",
        [`r03-${kind}-${tag}@example.invalid`,kind,'synthetic-not-a-valid-login-hash']
      );
      const token=randomUUID()+randomUUID();
      await ownerDb.query(
        "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
        [createHash('sha256').update(token).digest('hex'),r.rows[0].id]
      );
      return {id:r.rows[0].id,cookie:'ozzyl_session='+token};
    }
    const owner=await user('owner'),cashier=await user('cashier');
    const s=await ownerDb.query<{id:string}>(
      "INSERT INTO shops(slug,name,owner_user_id,active_until) VALUES($1,$2,$3,now()+interval '30 days') RETURNING id",
      ['r03-'+tag,'R03 Synthetic Shop',owner.id]
    );
    await ownerDb.query(
      "INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true)",
      [s.rows[0].id,owner.id,cashier.id]
    );
    return {shopId:s.rows[0].id,ownerId:owner.id,ownerCookie:owner.cookie,cashierId:cashier.id,cashierCookie:cashier.cookie};
  }
  async function send(method:'GET'|'PATCH'|'POST',url:string,payload?:unknown,cookie?:string,key?:string){
    return app.inject({
      method,url,payload:payload as object|undefined,
      headers:{...headers,...(cookie?{cookie}:{}),...(key?{'idempotency-key':key}:{})}
    });
  }
  const a=await fixture(),b=await fixture();
  const base='/api/shops/'+a.shopId;
  const products=base+'/products';
  async function makeProduct(name:string,quantity:number){
    const r=await send('POST',products,
      {name,sku:name.toUpperCase().replace(/\s/g,''),unitPriceMinor:200,active:true,trackStock:true,initialStockPieces:quantity},
      a.ownerCookie
    );
    assert.equal(r.statusCode,201,r.body);
    return r.json().id as string;
  }
  const productId=await makeProduct('R03 Test A',10);
  const alerts=base+'/stock-alerts',settings=base+'/stock-alert-settings';
  const threshold=products+'/'+productId+'/stock-alert',damage=products+'/'+productId+'/damage';
  const zero=await send('GET',alerts,undefined,a.ownerCookie);
  assert.equal(zero.statusCode,200,zero.body);
  assert.equal(zero.json().count,0);
  assert.equal((await send('GET',settings,undefined,a.cashierCookie)).statusCode,403);
  assert.equal((await send('GET',alerts,undefined,a.cashierCookie)).statusCode,403);
  assert.equal((await send('GET',alerts)).statusCode,401);
  assert.equal((await send('GET',alerts,undefined,b.ownerCookie)).statusCode,403);
  assert.equal((await send('PATCH',threshold,{minStockPieces:4,lowStockEnabled:true},a.cashierCookie)).statusCode,403);
  assert.equal((await send('PATCH',threshold,{minStockPieces:4.5,lowStockEnabled:true},a.ownerCookie)).statusCode,422);
  assert.equal((await send('PATCH',threshold,{minStockPieces:-1,lowStockEnabled:true},a.ownerCookie)).statusCode,422);
  let updated=await send('PATCH',threshold,{minStockPieces:3,lowStockEnabled:true},a.ownerCookie);
  assert.equal(updated.statusCode,200,updated.body);
  assert.equal(updated.json().product.minStockPieces,3);
  assert.equal((await send('GET',alerts,undefined,a.ownerCookie)).json().count,0);
  assert.equal((await send('GET',settings,undefined,a.ownerCookie)).json().products.find((x:{id:string})=>x.id===productId).lowStockEnabled,true);
  const countBefore=(await scopedTx(a.shopId,tx=>tx.query(
    'SELECT count(*)::int AS n FROM stock_movements WHERE shop_id=$1 AND product_id=$2',[a.shopId,productId]
  ))).rows[0].n;
  await send('GET',alerts,undefined,a.ownerCookie);
  await send('GET',settings,undefined,a.ownerCookie);
  const countAfter=(await scopedTx(a.shopId,tx=>tx.query(
    'SELECT count(*)::int AS n FROM stock_movements WHERE shop_id=$1 AND product_id=$2',[a.shopId,productId]
  ))).rows[0].n;
  assert.equal(countAfter,countBefore,'GET must not mutate stock');

  assert.equal((await send('POST',damage,{quantity:1,reason:'প্যাকেট ছিঁড়েছে'},a.cashierCookie,randomUUID())).statusCode,403);
  assert.equal((await send('POST',damage,{quantity:1,reason:'প্যাকেট ছিঁড়েছে'},a.ownerCookie)).statusCode,422);
  assert.equal((await send('POST',damage,{quantity:0,reason:'প্যাকেট ছিঁড়েছে'},a.ownerCookie,randomUUID())).statusCode,422);
  assert.equal((await send('POST',damage,{quantity:1.5,reason:'প্যাকেট ছিঁড়েছে'},a.ownerCookie,randomUUID())).statusCode,422);
  assert.equal((await send('POST',damage,{quantity:1,reason:'bad'},b.ownerCookie,randomUUID())).statusCode,403);

  const key=randomUUID();
  const body={quantity:7,reason:'প্যাকেটের ক্ষতি হয়েছে'};
  const damaged=await send('POST',damage,body,a.ownerCookie,key);
  assert.equal(damaged.statusCode,200,damaged.body);
  assert.equal(damaged.json().stockOnHand,3);
  assert.equal(damaged.json().beforePieces,10);
  assert.equal((await send('GET',alerts,undefined,a.ownerCookie)).json().count,1,'threshold crossing at exactly minimum');
  const concurrentReplay=await Promise.all(Array.from({length:4},()=>send('POST',damage,body,a.ownerCookie,key)));
  assert.ok(concurrentReplay.every(x=>x.statusCode===200&&x.json().replayed===true));
  assert.equal((await send('POST',damage,{...body,quantity:6},a.ownerCookie,key)).statusCode,409);
  let stock=(await send('GET',settings,undefined,a.ownerCookie)).json().products.find((x:{id:string})=>x.id===productId);
  assert.equal(stock.stockOnHand,3,'same-key retries must not double deduct');
  const movement=await scopedTx(a.shopId,async tx=>tx.query(
    "SELECT id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,created_at FROM stock_movements WHERE shop_id=$1 AND product_id=$2 AND kind='DAMAGE'",
    [a.shopId,productId]
  ));
  assert.equal(movement.rowCount,1);
  assert.equal(movement.rows[0].actor_user_id,a.ownerId);
  assert.equal(Number(movement.rows[0].delta_pieces),-7);
  assert.equal(Number(movement.rows[0].before_pieces),10);
  assert.equal(Number(movement.rows[0].after_pieces),3);
  assert.ok(movement.rows[0].created_at);
  assert.equal(movement.rows[0].reason,body.reason);
  const audit=await scopedTx(a.shopId,tx=>tx.query(
    "SELECT detail FROM audit_events WHERE shop_id=$1 AND action='STOCK_DAMAGED' AND target_id=$2",
    [a.shopId,productId]
  ));
  assert.equal(audit.rowCount,1);
  assert.equal(audit.rows[0].detail.movementId,movement.rows[0].id);

  const toZero=await send('POST',damage,{quantity:3,reason:'বাকি তিনটি নষ্ট'},a.ownerCookie,randomUUID());
  assert.equal(toZero.statusCode,200,toZero.body);
  assert.equal(toZero.json().stockOnHand,0);
  assert.equal((await send('GET',alerts,undefined,a.ownerCookie)).json().count,1,'zero stock must warn');
  assert.equal((await send('POST',damage,{quantity:1,reason:'অতিরিক্ত ক্ষতি'},a.ownerCookie,randomUUID())).statusCode,409);
  assert.equal((await send('PATCH',threshold,{minStockPieces:0,lowStockEnabled:true},a.ownerCookie)).statusCode,200);
  assert.equal((await send('GET',alerts,undefined,a.ownerCookie)).json().count,1,'threshold 0 includes zero');

  const productPatch={name:'R03 Test A',sku:'R03TESTA',unitPriceMinor:200,active:true,trackStock:false};
  assert.equal((await send('PATCH',products+'/'+productId,productPatch,a.ownerCookie)).statusCode,200);
  assert.equal((await send('GET',alerts,undefined,a.ownerCookie)).json().count,0,'tracking OFF hides alert');
  assert.equal((await send('POST',damage,{quantity:1,reason:'tracking off'},a.ownerCookie,randomUUID())).statusCode,409);
  assert.equal((await send('PATCH',products+'/'+productId,{...productPatch,trackStock:true},a.ownerCookie)).statusCode,200);
  assert.equal((await send('GET',alerts,undefined,a.ownerCookie)).json().count,1,'tracking ON restores alert');
  assert.equal((await send('PATCH',threshold,{minStockPieces:0,lowStockEnabled:false},a.ownerCookie)).statusCode,200);
  assert.equal((await send('GET',alerts,undefined,a.ownerCookie)).json().count,0,'alert disabled excludes product');

  const foreign=await scopedTx(b.shopId,tx=>tx.query('SELECT id FROM catalog_products WHERE shop_id=$1 AND id=$2',[a.shopId,productId]));
  assert.equal(foreign.rowCount,0);
  assert.equal((await send('PATCH',base+'/products/'+randomUUID()+'/stock-alert',{minStockPieces:1,lowStockEnabled:true},a.ownerCookie)).statusCode,404);
  assert.equal((await send('POST',base+'/products/'+randomUUID()+'/damage',{quantity:1,reason:'foreign product'},a.ownerCookie,randomUUID())).statusCode,404);
  const otherProduct=await send('POST','/api/shops/'+b.shopId+'/products',
    {name:'Other shop',sku:'OTH',unitPriceMinor:100,active:true,trackStock:true,initialStockPieces:4},b.ownerCookie);
  assert.equal(otherProduct.statusCode,201,otherProduct.body);
  assert.equal((await send('POST',products+'/'+otherProduct.json().id+'/damage',{quantity:1,reason:'cross-shop block'},a.ownerCookie,randomUUID())).statusCode,404);

  const saleProduct=await makeProduct('R03 Test Sale',5);
  const saleThreshold=products+'/'+saleProduct+'/stock-alert';
  await send('PATCH',saleThreshold,{minStockPieces:3,lowStockEnabled:true},a.ownerCookie);
  const bill=(p:string,name:string,q:number)=>({
    customer:{name:'Stock Alert QA Customer',phone:'01712345678'},
    lines:[{productId:p,description:name,quantity:String(q),unitPriceMinor:200}],
    payments:[{method:'CASH',amountMinor:q*200}]
  });
  const posted=await send('POST',base+'/bills',bill(saleProduct,'R03 Test Sale',3),a.cashierCookie,randomUUID());
  assert.equal(posted.statusCode,201,posted.body);
  assert.equal((await send('GET',alerts,undefined,a.ownerCookie)).json().count,1,'SALE crosses alert');
  const voided=await send('POST',base+'/bills/'+posted.json().id+'/void',{reason:'সংশোধনের জন্য বাতিল'},a.ownerCookie);
  assert.equal(voided.statusCode,200,voided.body);
  assert.equal((await send('GET',alerts,undefined,a.ownerCookie)).json().count,0,'VOID returns stock above minimum');

  const competing=await makeProduct('R03 Test Race',7);
  const race=await Promise.all([
    send('POST',products+'/'+competing+'/damage',{quantity:4,reason:'দুটি কার্টন নষ্ট'},a.ownerCookie,randomUUID()),
    send('POST',base+'/bills',bill(competing,'R03 Test Race',4),a.cashierCookie,randomUUID())
  ]);
  assert.equal(race.filter(r=>r.statusCode===409).length,1,JSON.stringify(race.map(x=>({code:x.statusCode,body:x.body}))));
  assert.equal(race.filter(r=>[200,201].includes(r.statusCode)).length,1);
  const current=await scopedTx(a.shopId,tx=>tx.query(
    'SELECT stock_on_hand::text AS n FROM catalog_products WHERE shop_id=$1 AND id=$2',[a.shopId,competing]
  ));
  assert.equal(Number(current.rows[0].n),3,'DAMAGE and cashier sale must share stock row lock');
  // Two distinct CASHIER accounts must serialize against the same product row.
  const extra=await ownerDb.query<{id:string}>(
    "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,now()) RETURNING id",
    ['r03-cashier-two-'+randomUUID()+'@example.invalid','Cashier Two','synthetic-not-a-valid-login-hash']
  );
  const extraToken=randomUUID()+randomUUID();
  await ownerDb.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
    [createHash('sha256').update(extraToken).digest('hex'),extra.rows[0].id]);
  await ownerDb.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",
    [a.shopId,extra.rows[0].id]);
  const cashierRaceId=await makeProduct('R03 Two Cashiers',5);
  const twoSales=await Promise.all([
    send('POST',base+'/bills',bill(cashierRaceId,'R03 Two Cashiers',4),a.cashierCookie,randomUUID()),
    send('POST',base+'/bills',bill(cashierRaceId,'R03 Two Cashiers',4),'ozzyl_session='+extraToken,randomUUID())
  ]);
  assert.deepEqual(twoSales.map(x=>x.statusCode).sort(),[201,409]);
  const cashierCount=await scopedTx(a.shopId,tx=>tx.query(
    'SELECT stock_on_hand::text AS n FROM catalog_products WHERE shop_id=$1 AND id=$2',[a.shopId,cashierRaceId]
  ));
  assert.equal(Number(cashierCount.rows[0].n),1);
  console.log('R03 PASS: two SQL upgrades, RLS + grants, alerts 0/3, tracking off/on, DAMAGE audit, concurrent retries, insufficient stock, cross-shop, sale/void, two cashiers');
});
