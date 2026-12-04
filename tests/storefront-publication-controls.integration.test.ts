import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import pg from 'pg';
import {buildApp} from '../src/app.js';
import {pool} from '../src/db.js';
import {config} from '../src/config.js';

test('storefront owner publication controls: opt-in, bulk, manual override, tenant and role isolation',async t=>{
  const appUrl=new URL(config.databaseUrl),ownerUrl=new URL(config.ownerUrl);
  if(process.env.NODE_ENV==='production'||!/^\/ozzyl_billing_storefront_[a-f0-9]{24}$/.test(appUrl.pathname)||
    [appUrl,ownerUrl].some(url=>url.hostname!=='127.0.0.1'||url.port!==(process.env.OZZYL_STOREFRONT_FRESH_CLUSTER==='YES'?'55998':'55492')||url.pathname!==appUrl.pathname)){
    t.skip('Requires guarded disposable local storefront PostgreSQL database');
    return;
  }
  const db=new pg.Client({connectionString:config.ownerUrl});
  await db.connect();
  const app=await buildApp();
  t.after(async()=>{await app.close();await pool.end();await db.end();});
  const merchants=await Promise.all([0,1].map(async index=>{
    const user=randomUUID(),shop=randomUUID(),slug='qa-publish-'+randomUUID().slice(0,8);
    const session=randomUUID();
    await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'QA Merchant','!QA_ONLY!',now())",[user,user+'@example.invalid']);
    await db.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'QA Store',$3,now()+interval '30 days')",[shop,slug,user]);
    await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,user]);
    await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",[createHash('sha256').update(session).digest('hex'),user]);
    return {user,shop,slug,session,index};
  }));
  const [a,b]=merchants;
  const prefix='/api/shops/'+a.shop,publicUrl='/api/storefront/'+a.slug;
  const send=(method:'GET'|'POST'|'PUT'|'PATCH',url:string,payload?:object,session?:string)=>app.inject({method,url,payload,headers:{'x-ozzyl-client':'1','content-type':'application/json',...(session?{cookie:'ozzyl_session='+session}:{})}});
  const owner=(method:'GET'|'POST'|'PUT'|'PATCH',url:string,payload?:object)=>send(method,prefix+url,payload,a.session);
  const product=(name:string,extra:object={})=>({name,unitPriceMinor:1000,active:true,trackStock:false,...extra});
  const create=async(name:string,extra:object={})=>{
    const r=await owner('POST','/products',product(name,extra));assert.equal(r.statusCode,201,r.body);return r.json().id as string;
  };
  const listed=async()=>{
    const r=await send('GET',publicUrl);assert.equal(r.statusCode,200,r.body);
    return (r.json().products as {id:string}[]).map(x=>x.id).sort();
  };
  const configBefore=await owner('GET','/storefront/settings');
  assert.equal(configBefore.statusCode,200,configBefore.body);
  assert.equal(configBefore.json().autoPublish,true);
  assert.equal(configBefore.json().enabled,false);
  const before=await create('Before storefront');
  const disabled=await send('GET',publicUrl);assert.equal(disabled.statusCode,404,disabled.body);
  const saved=await owner('PUT','/storefront/settings',{enabled:true,tagline:'QA',autoPublish:true});assert.equal(saved.statusCode,200,saved.body);
  assert.deepEqual(await listed(),[]);
  const automatic=await create('Automatically published');
  const manualOff=await create('Manual off',{storefrontPublished:false});
  await create('Weight based',{unitCode:'KG'});
  await create('Inactive',{active:false});
  assert.deepEqual(await listed(),[automatic]);
  const rejected=await owner('POST','/products',product('Invalid publication',{unitCode:'KG',storefrontPublished:true}));
  assert.equal(rejected.statusCode,422,rejected.body);
  const other=await send('POST','/api/shops/'+b.shop+'/products',product('Other merchant'),b.session);
  assert.equal(other.statusCode,201,other.body);
  const bulkUrl=prefix+'/storefront/products/publish-all';
  const unauthorized=await send('POST',bulkUrl,{},b.session);
  assert.equal(unauthorized.statusCode,403,unauthorized.body);
  const anonymous=await send('POST',bulkUrl,{});
  assert.equal(anonymous.statusCode,401,anonymous.body);
  const cashier=randomUUID(),cashierSession=randomUUID();
  await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'QA Cashier','!QA_ONLY!',now())",[cashier,cashier+'@example.invalid']);
  await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[a.shop,cashier]);
  await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",[createHash('sha256').update(cashierSession).digest('hex'),cashier]);
  const denied=await send('POST',bulkUrl,{},cashierSession);assert.equal(denied.statusCode,403,denied.body);
  const bulk=await owner('POST','/storefront/products/publish-all',{});
  assert.equal(bulk.statusCode,200,bulk.body);assert.equal(bulk.json().publishedCount,2);
  assert.deepEqual(await listed(),[automatic,before,manualOff].sort());
  const replay=await owner('POST','/storefront/products/publish-all',{});
  assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().publishedCount,0);
  const off=await owner('PATCH','/products/'+automatic,product('Automatically published',{storefrontPublished:false}));
  assert.equal(off.statusCode,200,off.body);
  const edit=await owner('PATCH','/products/'+automatic,product('Still private'));
  assert.equal(edit.statusCode,200,edit.body);
  assert.deepEqual(await listed(),[before,manualOff].sort());
  const toggle=await owner('PUT','/storefront/settings',{enabled:true,tagline:'QA',autoPublish:false});
  assert.equal(toggle.statusCode,200,toggle.body);
  const read=await owner('GET','/storefront/settings');assert.equal(read.json().autoPublish,false);
  await create('After auto disabled');
  assert.deepEqual(await listed(),[before,manualOff].sort());
  const explicit=await create('Manual on',{storefrontPublished:true});
  assert.deepEqual(await listed(),[before,manualOff,explicit].sort());
  const otherFlag=await db.query('SELECT storefront_published FROM catalog_products WHERE shop_id=$1 AND id=$2',[b.shop,other.json().id]);
  assert.equal(otherFlag.rows[0].storefront_published,false);
  const audit=await db.query("SELECT count(*)::int AS n FROM audit_events WHERE shop_id=$1 AND action='STOREFRONT_PRODUCTS_BULK_PUBLISHED'",[a.shop]);
  assert.equal(audit.rows[0].n,1);
});
