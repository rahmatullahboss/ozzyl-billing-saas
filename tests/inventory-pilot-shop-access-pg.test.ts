import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {seedDisposableInventoryOwnerPrefs} from './helpers/inventory-owner-prefs.js';

/** Shop-scoped, authenticated G07/G08 pilot access on an isolated fresh PG18.
 * Never run this test on a persistent or Production database. */
test('G07/G08 per-shop pilot readback, cross-tenant/role denial, and allowed stock+variant writer',{
  skip:process.env.AGENT05_COMBINED_PG!=='1',timeout:70_000
},async()=>{
  const {config}=await import('../src/config.js');
  const ownerUri=new URL(config.ownerUrl),appUri=new URL(config.databaseUrl);
  for(const uri of [ownerUri,appUri]){
    assert.equal(uri.hostname,'127.0.0.1');
    assert.equal(uri.port,'55498');
    assert.match(uri.pathname,/^\/ozzyl_r08_qa_[0-9a-f]{16}$/);
  }
  assert.equal(process.env.AGENT05_DISPOSABLE_PG18,'YES');
  assert.equal(process.env.OZZYL_INTEGRATION_QA,'1');
  assert.equal(config.production,false);
  const {buildApp}=await import('../src/app.js');
  const {cookieName,sessionTokenHash}=await import('../src/auth.js');
  const {pool}=await import('../src/db.js');
  const db=new pg.Client({connectionString:ownerUri.toString()});
  await db.connect();
  const app=await buildApp();await app.ready();
  const previousG07=process.env.OZZYL_G07_PILOT_SHOPS;
  const previousG08=process.env.OZZYL_G08_PILOT_SHOPS;
  try{
    const tag=randomUUID().slice(0,7);
    async function addUser(role:string){
      const id=randomUUID(),token=randomUUID()+randomUUID();
      await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!QA!',now())",
        [id,'pilot-'+role+'-'+tag+'@example.invalid',role]);
      await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",
        [sessionTokenHash(token),id]);
      return {id,cookie:cookieName+'='+token};
    }
    async function addShop(label:string,ownerId:string){
      const id=randomUUID();
      await db.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
        [id,'pilot-'+label+'-'+tag,'Pilot '+label,ownerId]);
      await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[id,ownerId]);
      return id;
    }
    const alice=await addUser('alice'),bob=await addUser('bob'),
      cashier=await addUser('cashier');
    const shopA=await addShop('a',alice.id),shopB=await addShop('b',bob.id);
    await seedDisposableInventoryOwnerPrefs(db,shopA,alice.id);
    await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",
      [shopA,cashier.id]);
    const product=(await db.query(
      "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,unit_code) VALUES($1,$2,$3,1000,true,true,4,'PCS') RETURNING id",
      [shopA,'Pilot Stock '+tag,'PILOT-'+tag])).rows[0].id as string;
    // Explicit per-shop rollout. Another real tenant has its own valid Owner
    // session but no G07/G08 grant.
    process.env.OZZYL_G07_PILOT_SHOPS=shopA;
    process.env.OZZYL_G08_PILOT_SHOPS=shopA;
    const send=(who:{cookie:string}|null,shopId:string,path:string,
      method:'GET'|'POST'='GET',payload?:object)=>app.inject({
      method,url:'/api/shops/'+shopId+path,
      headers:{...(who?{cookie:who.cookie}:{}),'x-ozzyl-client':'1',
        ...(method==='POST'?{'idempotency-key':randomUUID()}:{})},
      ...(payload?{payload}:{})
    });
    const availability='/inventory/pilot-modules';
    const allowed=await send(alice,shopA,availability);
    assert.equal(allowed.statusCode,200,allowed.body);
    assert.deepEqual(allowed.json(),{g07:true,g08:true});
    assert.equal(allowed.headers['cache-control'],'private, no-store');
    assert.deepEqual((await send(bob,shopB,availability)).json(),{g07:false,g08:false});
    assert.deepEqual((await send(cashier,shopA,availability)).json(),{g07:false,g08:false});
    assert.equal((await send(null,shopA,availability)).statusCode,401);
    assert.equal((await send(alice,shopB,availability)).statusCode,403);
    const count='/stock-counts/products/'+product+'/snapshot';
    assert.equal((await send(alice,shopA,count)).statusCode,200);
    const list='/variant-groups';
    const created=await send(alice,shopA,list,'POST',
      {name:'Pilot Variants '+tag,unitCode:'PCS',categoryId:null});
    assert.equal(created.statusCode,201,created.body);
    const productsBefore=(await db.query(
      'SELECT count(*)::int AS n FROM catalog_products WHERE shop_id=$1',[shopB])).rows[0].n;
    assert.equal((await send(bob,shopB,'/stock-counts')).statusCode,404);
    assert.equal((await send(bob,shopB,'/variant-groups')).statusCode,404);
    assert.equal((await send(bob,shopB,'/variant-groups','POST',
      {name:'Disallowed variants',unitCode:'PCS',categoryId:null})).statusCode,404);
    const productsAfter=(await db.query(
      'SELECT count(*)::int AS n FROM catalog_products WHERE shop_id=$1',[shopB])).rows[0].n;
    assert.equal(productsAfter,productsBefore);
    // Valid ownership of one shop never authorizes another shop's routes.
    assert.equal((await send(alice,shopB,'/stock-counts')).statusCode,403);
    assert.equal((await send(cashier,shopA,'/stock-counts')).statusCode,403);
    // Flag OR allowlist removal revokes visibility and access independently.
    process.env.OZZYL_G07_PILOT_SHOPS='';
    assert.deepEqual((await send(alice,shopA,availability)).json(),{g07:false,g08:true});
    assert.equal((await send(alice,shopA,count)).statusCode,404);
    process.env.OZZYL_G07_PILOT_SHOPS=shopA;
    process.env.OZZYL_G08_PILOT_SHOPS='';
    assert.deepEqual((await send(alice,shopA,availability)).json(),{g07:true,g08:false});
    assert.equal((await send(alice,shopA,list)).statusCode,404);
  }finally{
    if(previousG07===undefined)delete process.env.OZZYL_G07_PILOT_SHOPS;
    else process.env.OZZYL_G07_PILOT_SHOPS=previousG07;
    if(previousG08===undefined)delete process.env.OZZYL_G08_PILOT_SHOPS;
    else process.env.OZZYL_G08_PILOT_SHOPS=previousG08;
    await app.close();await pool.end();await db.end();
  }
});
