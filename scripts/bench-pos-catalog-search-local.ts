/**
 * Disposable, read-only-to-production catalog-search baseline.
 * Invocation: POS_RELEASE_STAGE=benchmark npx tsx scripts/verify-pos-isolated-release.ts
 * This script is authorized ONLY inside a randomly named 127.0.0.1:55492 QA DB.
 */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {Client} from 'pg';
import {config} from '../src/config.js';
import {sessionTokenHash,cookieName} from '../src/auth.js';
import {buildApp} from '../src/app.js';

const owner=new URL(config.ownerUrl),appDb=new URL(config.databaseUrl);
for(const url of [owner,appDb]){
  assert.equal(url.hostname,'127.0.0.1');
  assert.equal(url.port,'55492');
  assert.match(url.pathname,/^\/ozzyl_r08_qa_[a-f0-9]{16}$/);
}
assert.equal(owner.pathname,appDb.pathname);
assert.equal(owner.username,'ozzyl_owner');
assert.equal(appDb.username,'ozzyl_app');
assert.equal(config.production,false);
assert.notEqual(process.env.NODE_ENV,'production');

const db=new Client({connectionString:owner.toString()});
await db.connect();
const api=await buildApp();
try{
  await api.ready();
  const shopId=randomUUID(),otherShop=randomUUID(),ownerId=randomUUID(),cashierId=randomUUID();
  const otherOwner=randomUUID(),token=randomUUID()+randomUUID();
  const seed=Number(process.env.POS_BENCH_PRODUCTS||'10000');
  if(!Number.isInteger(seed)||seed<1000||seed>20000)throw Error('POS_BENCH_PRODUCTS must be 1000..20000');
  await db.query(
    "INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Local QA Owner','QA',now()),($3,$4,'Local QA Cashier','QA',now()),($5,$6,'Local QA Other','QA',now())",
    [ownerId,'bench-owner-'+randomUUID()+'@example.invalid',cashierId,'bench-cashier-'+randomUUID()+'@example.invalid',
      otherOwner,'bench-other-'+randomUUID()+'@example.invalid']
  );
  await db.query(
    "INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Synthetic Bench Shop',$3,now()+interval '1 year'),($4,$5,'Other Shop',$6,now()+interval '1 year')",
    [shopId,'bench-'+randomUUID(),ownerId,otherShop,'other-'+randomUUID(),otherOwner]
  );
  await db.query(
    "INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true),($4,$5,'OWNER',true)",
    [shopId,ownerId,cashierId,otherShop,otherOwner]
  );
  await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
    [sessionTokenHash(token),cashierId]);

  // Explicitly synthetic, no names, phone, address, real invoices or external writes.
  await db.query(
    "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand)"+
    " SELECT $1,'Synthetic Product '||lpad(g::text,5,'0'),'SYN-'||g::text,1000,true,false,0"+
    " FROM generate_series(1,$2::int) g",
    [shopId,seed]
  );
  await db.query(
    "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand)"+
    " VALUES($1,'OTHER SHOP SECRET SKU','FOREIGN-SKU-1',1000,true,false,0)",
    [otherShop]
  );

  const cookie=cookieName+'='+token;
  const request=async(query:string)=>{
    const response=await api.inject({
      method:'GET',
      url:'/api/shops/'+shopId+'/products?limit=8&status=active&summary=1&search='+encodeURIComponent(query),
      headers:{cookie,'x-ozzyl-client':'1'}
    });
    assert.equal(response.statusCode,200,response.body.slice(0,400));
    const result=response.json() as {products:Array<{sku:string;costPriceMinor?:number}>;totalCount?:number;hasMore:boolean};
    assert.ok(result.products.length<=8,'bounded results');
    assert.equal(result.totalCount,undefined,'cashier summary must be hidden');
    assert.ok(result.products.every(p=>p.costPriceMinor===undefined),'cashier cost price must be hidden');
    return result;
  };
  const deep=await request('SYN-'+seed);
  assert.equal(deep.products.length,1,'deep catalog search returns last SKU');
  assert.equal(deep.products[0].sku,'SYN-'+seed);
  assert.equal((await request('FOREIGN-SKU-1')).products.length,0,'foreign shop not returned');

  const runs=[{name:'deep_sku',term:'SYN-'+seed},{name:'common_name',term:'Synthetic Product'},
    {name:'missing',term:'NEVER-EXISTS-999999'}];
  const summary:Array<{scenario:string;count:number;p50Ms:number;p95Ms:number;maxMs:number}>=[];

  for(const run of runs){
    for(let i=0;i<5;i++)await request(run.term);
    const durations:number[]=[];
    for(let i=0;i<40;i++){
      const start=performance.now();
      await request(run.term);
      durations.push(performance.now()-start);
    }
    durations.sort((a,b)=>a-b);
    const percentile=(p:number)=>Math.round(durations[Math.ceil(durations.length*p)-1]*100)/100;
    summary.push({scenario:run.name,count:durations.length,p50Ms:percentile(0.5),p95Ms:percentile(0.95),
      maxMs:Math.round(durations[durations.length-1]*100)/100});
  }

  process.stdout.write('LOCAL_SYNTHETIC_CATALOG_BENCHMARK '+JSON.stringify({
    status:'PASS',source:'Fastify app.inject with synthetic disposable PostgreSQL; NOT network or production p95',
    products:seed,queryLimit:8,shopIsolation:true,cashierCostPrivacy:true,
    results:summary
  })+'\n');
}finally{
  await api.close();
  await db.end();
}
