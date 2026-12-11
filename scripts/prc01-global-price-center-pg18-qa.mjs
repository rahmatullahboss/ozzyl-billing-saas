/** PRC-01 local-only real PostgreSQL 18/Fastify acceptance; synthetic data only. */
import './require-local-qa-host.mjs';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import pg from 'pg';
if(process.env.NODE_ENV!=='test')throw Error('LOCAL_PG18_QA_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','DEALER_DATABASE_URL'])
 if(process.env[k])throw Error('EXTERNAL_DATABASE_TARGET_FORBIDDEN_'+k);
const name='ozzyl-global-price-qa-'+randomUUID().slice(0,12);
const pw=()=>randomBytes(24).toString('hex');
const ownerPassword=pw(),appPassword=pw();
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000}).trim();
let started=false,db,app,dbModule,passed=0;
const pass=label=>{passed++;console.log('PASS '+label);};
try{
 docker('run','-d','--pull=never','--name',name,'-e','POSTGRES_PASSWORD='+ownerPassword,
  '-e','POSTGRES_DB=global_price_qa','-p','127.0.0.1::5432','postgres:18');started=true;
 const port=Number(docker('port',name,'5432/tcp').match(/^127\.0\.0\.1:(\d+)$/)?.[1]);
 assert.ok(port);
 const url=(user,pw)=>'postgres://'+user+':'+pw+'@127.0.0.1:'+port+'/global_price_qa';
 for(let i=0;i<100;i++){
  const c=new pg.Client({connectionString:url('postgres',ownerPassword),connectionTimeoutMillis:1500});
  try{await c.connect();db=c;break;}catch{await c.end().catch(()=>{});await new Promise(r=>setTimeout(r,400));}
 }
 assert.ok(db);assert.match((await db.query('SHOW server_version_num')).rows[0].server_version_num,/^18/);
 await db.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{DATABASE_OWNER_URL:url('postgres',ownerPassword),DATABASE_URL:url('ozzyl_app',appPassword),
  DATABASE_APP_PASSWORD:appPassword,AUTH062_LOCAL_ONLY:'YES'});
 const {migrate}=await import('../src/migrate.ts');const {MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 await migrate();
 const before=(await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 await migrate();
 assert.equal(before.length,MIGRATION_FILES.length);
 assert.deepEqual((await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,before);
 pass('canonical '+before.length+' migration checksums apply and replay unchanged');

 const shop=randomUUID(),otherShop=randomUUID(),owner=randomUUID(),cashier=randomUUID();
 const p1=randomUUID(),p2=randomUUID(),p3=randomUUID();
 const token=()=>randomBytes(32).toString('base64url'),ownerToken=token(),cashierToken=token();
 const user=async(id,t)=>{await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Synthetic QA','qa-only',now())",[id,id+'@example.invalid']);await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(t).digest('hex'),id]);};
 await user(owner,ownerToken);await user(cashier,cashierToken);
 for(const [id,slug] of [[shop,'global-price-qa-'],[otherShop,'global-price-qa-2-']])
  await db.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Synthetic Global Price QA',$3,now()+interval '30 days')",[id,slug+id.slice(0,12),owner]);
 await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true)",[shop,owner,cashier]);
 for(const [id,label,price,cost] of [[p1,'Rice',10000,8000],[p2,'Oil',12000,9500],[p3,'Soap',5000,null]]){
  await db.query("INSERT INTO catalog_products(shop_id,id,name,unit_code,sku,unit_price_minor,cost_price_minor,active,track_stock,stock_on_hand) VALUES($1,$2,$3,'PCS',$4,$5,$6,true,false,0)",
   [shop,id,label,'SKU-'+id.slice(0,10),price,cost]);
 }
 const unit=async(id)=>{const r=await db.query("SELECT version,retail_price_minor::text p FROM product_selling_units WHERE shop_id=$1 AND product_id=$2 AND is_default",[shop,id]);assert.equal(r.rowCount,1);return r.rows[0];};
 const u1=await unit(p1),u2=await unit(p2);
 assert.equal(u1.p,'10000');assert.equal(u2.p,'12000');
 const {buildApp}=await import('../src/app.ts');dbModule=await import('../src/db.ts');
 app=await buildApp();await app.ready();
 let seq=0;
 const send=(method,path,payload=undefined,identity=ownerToken,key=undefined,which=shop)=>{
  const headers={'x-ozzyl-client':'1',...(identity?{cookie:'ozzyl_session='+identity}:{}),...(key?{'idempotency-key':key}:{})};
  return app.inject({method,url:'/api/shops/'+which+'/retail/price-center'+path,remoteAddress:'10.77.1.'+(++seq%240+5),headers,...(payload===undefined?{}:{payload})});
 };
 const ok=r=>{assert.equal(r.statusCode,200,r.body);return r.json();};
 assert.equal((await send('GET','?search=Rice',undefined,null)).statusCode,401);
 assert.equal((await send('GET','?search=Rice',undefined,cashierToken)).statusCode,403);
 assert.equal((await send('GET','?search=Rice',undefined,ownerToken,undefined,otherShop)).statusCode,403);
 pass('anonymous cashier and cross-shop access rejected');
 const signalResponse=await send('GET','?search=Rice&targetMarginBps=2000');
 assert.equal(signalResponse.headers['cache-control'],'no-store');
 const signal=ok(signalResponse);
 assert.equal(signal.items.length,1);
 assert.equal(signal.items[0].costBasis,'MANUAL_CATALOG_COST');
 assert.equal(signal.items[0].suggestedPriceMinor,'10000'); // 80 / 0.8
 assert.equal(signal.items[0].grossMarginBps,2000);
 assert.equal(signal.items[0].purchaseTrend,'NO_RECEIPT');
 assert.equal(ok(await send('GET','?search=Soap')).items[0].costUnknown,true);
 pass('catalog cost fallback and unknown are distinct; no fake purchase receipt');
 const reason='Verified purchase prices and approved margins';
 const rows=[{productId:p1,oldPriceMinor:'10000',expectedCostPriceMinor:'8000',expectedUnitVersion:u1.version,newPriceMinor:'12500'},
  {productId:p2,oldPriceMinor:'12000',expectedCostPriceMinor:'9500',expectedUnitVersion:u2.version,newPriceMinor:'13000'}];
 const input={reason,rows};
 assert.equal((await send('POST','/preview',{reason,rows:[rows[0],rows[0]]})).statusCode,422);
 assert.equal((await send('POST','/preview',{reason,rows:[{...rows[0],oldPriceMinor:'9999'}]})).statusCode,409);
 const preview=ok(await send('POST','/preview',input));
 assert.equal(preview.changedCount,2);assert.equal(preview.applied,false);
 assert.equal((await db.query("SELECT count(*)::int n FROM audit_events WHERE shop_id=$1 AND action='RETAIL_PRODUCT_PRICE_CHANGED'",[shop])).rows[0].n,0);
 pass('preview read-only, no-op/duplicate/stale inputs blocked');
 const key=randomUUID(),approved={...input,previewDigest:preview.previewDigest,confirmed:true};
 assert.equal((await send('POST','/publish',{...approved,previewDigest:'0'.repeat(64)},ownerToken,key)).statusCode,409);
 assert.equal((await send('POST','/publish',approved,cashierToken,key)).statusCode,403);
 const commit=ok(await send('POST','/publish',approved,ownerToken,key));
 assert.equal(commit.changedCount,2);assert.equal(commit.replayed,false);
 assert.equal(ok(await send('POST','/publish',approved,ownerToken,key)).replayed,true);
 assert.equal((await send('POST','/publish',{...approved,reason:'different approved price reason'},ownerToken,key)).statusCode,409);
 assert.deepEqual((await db.query("SELECT id,unit_price_minor::text p,cost_price_minor::text cost FROM catalog_products WHERE shop_id=$1 AND id=ANY($2::uuid[]) ORDER BY id",[shop,[p1,p2]])).rows.map(x=>[x.id,x.p,x.cost]),
   [[p1,'12500','8000'],[p2,'13000','9500']].sort((a,b)=>a[0].localeCompare(b[0])));
 assert.deepEqual([await unit(p1),await unit(p2)].map(x=>x.p),['12500','13000']);
 assert.equal((await db.query("SELECT count(*)::int n FROM audit_events WHERE shop_id=$1 AND action='RETAIL_PRODUCT_PRICE_CHANGED'",[shop])).rows[0].n,2);
 assert.equal((await db.query("SELECT count(*)::int n FROM idempotency_keys WHERE shop_id=$1 AND action='RETAIL_PRICE_CENTER_PUBLISH'",[shop])).rows[0].n,1);
 pass('atomic bulk price posting, exact replay, cost unchanged, canonical unit sync and audit');
 const history=ok(await send('GET','/history?limit=50'));
 assert.equal(history.items.filter(x=>[p1,p2].includes(x.productId)&&x.newPriceMinor!=='10000'&&x.newPriceMinor!=='12000').length,2);
 assert.ok(history.items.some(x=>x.productId===p1&&x.oldPriceMinor==='10000'&&x.newPriceMinor==='12500'&&x.actorUserId===owner&&x.reason===reason));
 pass('existing MUS01 immutable default price history reused');
 // An old disabled/UNKNOWN pharmacy control is still an actual regulated
 // product. Never let the general price publisher bypass lot MRP authority.
 await db.query("INSERT INTO pharmacy_product_controls(shop_id,product_id) VALUES($1,$2)",[shop,p3]);
 const protectedUnit=await unit(p3);
 const restricted=await send('POST','/preview',{reason,rows:[{
  productId:p3,oldPriceMinor:'5000',expectedCostPriceMinor:null,
  expectedUnitVersion:protectedUnit.version,newPriceMinor:'6000'
 }]});
 assert.equal(restricted.statusCode,409,restricted.body);
 assert.equal(ok(await send('GET','?search=Soap')).items[0].regulated,true);
 pass('ordinary price center refuses all Pharmacy-controlled products, including disabled controls');

 // Entire set remains atomic when one product changes AFTER an approved
 // preview. No stale proposal can partially update the first product.
 const v1=await unit(p1),v2=await unit(p2);
 const batch={reason,rows:[
  {productId:p1,oldPriceMinor:'12500',expectedCostPriceMinor:'8000',expectedUnitVersion:v1.version,newPriceMinor:'14500'},
  {productId:p2,oldPriceMinor:'13000',expectedCostPriceMinor:'9500',expectedUnitVersion:v2.version,newPriceMinor:'15000'}
 ]};
 const batchPreview=ok(await send('POST','/preview',batch));
 await db.query("UPDATE catalog_products SET cost_price_minor=9600 WHERE shop_id=$1 AND id=$2",[shop,p2]);
 assert.equal((await send('POST','/publish',{...batch,previewDigest:batchPreview.previewDigest,confirmed:true},
  ownerToken,randomUUID())).statusCode,409);
 assert.equal((await db.query("SELECT unit_price_minor::text p FROM catalog_products WHERE shop_id=$1 AND id=$2",[shop,p1])).rows[0].p,'12500');
 assert.equal((await db.query("SELECT unit_price_minor::text p FROM catalog_products WHERE shop_id=$1 AND id=$2",[shop,p2])).rows[0].p,'13000');
 assert.equal((await db.query("SELECT count(*)::int n FROM audit_events WHERE shop_id=$1 AND action='RETAIL_PRODUCT_PRICE_CHANGED'",[shop])).rows[0].n,2);
 pass('atomic whole-batch approval rejects changed receipt/catalog cost before any price mutation');

 // A successful request key cannot be reused to approve a different preview.
 const after=await unit(p1);
 const alternative={reason,rows:[{productId:p1,oldPriceMinor:'12500',
  expectedCostPriceMinor:'8000',expectedUnitVersion:after.version,newPriceMinor:'14700'}]};
 const alternativePreview=ok(await send('POST','/preview',alternative));
 assert.equal((await send('POST','/publish',{...alternative,previewDigest:alternativePreview.previewDigest,confirmed:true},ownerToken,key)).statusCode,409);
 assert.equal((await db.query("SELECT unit_price_minor::text p FROM catalog_products WHERE shop_id=$1 AND id=$2",[shop,p1])).rows[0].p,'12500');
 pass('original idempotency key rejects different valid later preview without new writes');

 const stale=ok(await send('POST','/preview',{reason,rows:[{...rows[0],oldPriceMinor:'12500',expectedUnitVersion:(await unit(p1)).version,newPriceMinor:'13500'}]}));
 const staleBody={reason,rows:[{...rows[0],oldPriceMinor:'12500',expectedUnitVersion:(await unit(p1)).version,newPriceMinor:'13500'}],previewDigest:stale.previewDigest,confirmed:true};
 await db.query("UPDATE catalog_products SET unit_price_minor=14000 WHERE shop_id=$1 AND id=$2",[shop,p1]);
 assert.equal((await send('POST','/publish',staleBody,ownerToken,randomUUID())).statusCode,409);
 assert.equal((await db.query('SELECT unit_price_minor::text p FROM catalog_products WHERE shop_id=$1 AND id=$2',[shop,p1])).rows[0].p,'14000');
 pass('stale price conflict rejects publication after concurrent catalog write');
 await db.query("UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2",[shop,owner]);
 assert.equal((await send('GET','/history',undefined,ownerToken)).statusCode,403);
 assert.equal((await send('POST','/publish',approved,ownerToken,key)).statusCode,403);
 pass('revoked owner cannot read history or replay completed approval');
 console.log('PRC01_GLOBAL_PRICE_PG18_QA '+passed+'/11 PASS');
}finally{
 await app?.close().catch(()=>{});await dbModule?.pool.end().catch(()=>{});
 await db?.end().catch(()=>{});if(started)docker('rm','-f',name);
}
