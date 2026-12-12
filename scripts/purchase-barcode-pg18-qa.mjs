/** Isolated real HTTP + PostgreSQL 18 Smart Purchase Scan verification. */
import './require-local-qa-host.mjs';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import pg from 'pg';
if(process.env.NODE_ENV!=='test')throw Error('ISOLATED_LOCAL_QA_ONLY');
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','AUTH_SESSION_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])if(process.env[key])throw Error('EXTERNAL_DB_TARGET_FORBIDDEN_'+key);
const name='ozzyl-purchase-barcode-'+randomUUID().slice(0,12);
const secret=()=>randomBytes(24).toString('hex');
const rootPass=secret(),appPass=secret(),controlPass=secret();
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000}).trim();
let started=false,db,server,pool,passed=0;
const pass=label=>{passed++;console.log('PASS '+label);};
try{
 docker('run','-d','--pull=never','--name',name,'-e','POSTGRES_PASSWORD='+rootPass,'-e','POSTGRES_DB=purchase_qa','-p','127.0.0.1::5432','postgres:18');
 started=true;
 const port=Number(docker('port',name,'5432/tcp').match(/^127\.0\.0\.1:(\d+)$/)?.[1]);assert.ok(port);
 const url=(u,p)=>'postgres://'+u+':'+p+'@127.0.0.1:'+port+'/purchase_qa';
 for(let i=0;i<100;i++){
  const c=new pg.Client({connectionString:url('postgres',rootPass),connectionTimeoutMillis:1000});
  try{await c.connect();db=c;break;}catch{await c.end().catch(()=>{});await new Promise(r=>setTimeout(r,300));}
 }
 assert.ok(db);assert.match((await db.query('SHOW server_version_num')).rows[0].server_version_num,/^18/);
 await db.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{DATABASE_OWNER_URL:url('postgres',rootPass),DATABASE_URL:url('ozzyl_app',appPass),DATABASE_APP_PASSWORD:appPass,AUTH_CONTROL_DATABASE_URL:url('purchase_control_qa',controlPass),AUTH062_LOCAL_ONLY:'YES'});
 const {migrate}=await import('../src/migrate.ts');await migrate();
 await db.query("CREATE ROLE purchase_control_qa LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '"+controlPass+"'");
 await db.query('GRANT ozzyl_auth_control_writer TO purchase_control_qa');
 pass('isolated PostgreSQL 18 canonical migrations');
 const shop=randomUUID(),otherShop=randomUUID(),actor=randomUUID(),cashier=randomUUID(),other=randomUUID(),product=randomUUID(),otherProduct=randomUUID(),foreign=randomUUID();
 const tokens=[actor,cashier,other].map(()=>randomBytes(32).toString('base64url'));
 for(const [i,u] of [actor,cashier,other].entries()){
   await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Synthetic QA','!QA!',now())",[u,u+'@example.invalid']);
   await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '40 minutes')",[createHash('sha256').update(tokens[i]).digest('hex'),u]);
 }
 for(const [s,u] of [[shop,actor],[otherShop,other]]){
   await db.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Synthetic QA',$3,now()+interval '30 days')",[s,'qa-'+s,u]);
   await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[s,u]);
 }
 await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shop,cashier]);
 async function scoped(s,fn){
   await db.query('BEGIN');try{await db.query("SELECT set_config('app.shop_id',$1,true)",[s]);const r=await fn(db);await db.query('COMMIT');return r;}
   catch(e){await db.query('ROLLBACK');throw e;}
 }
 for(const [s,id] of [[shop,product],[shop,otherProduct],[otherShop,foreign]])await scoped(s,tx=>tx.query("INSERT INTO catalog_products(shop_id,id,name,sku,unit_price_minor,unit_code,track_stock,stock_on_hand,cost_price_minor) VALUES($1,$2,$3,$4,3000,'PCS',true,10,2500)",[s,id,'Product '+id,'QA-'+id]));
 const {buildApp}=await import('../src/app.ts');const realDb=await import('../src/db.ts');pool=realDb.pool;
 server=await buildApp();await server.ready();let seq=0;
 const send=(s,t,path,payload,method=payload?'POST':'GET')=>server.inject({method,url:'/api/shops/'+s+path,remoteAddress:'10.18.4.'+(++seq),headers:{cookie:'ozzyl_session='+tokens[t],'x-ozzyl-client':'1'},...(payload?{payload}:{})});
 const link='/purchases/barcode-link';
 const body={productId:product,code:'4006381333931',confirmedBaseUnit:true};
 const r=await send(shop,0,link,{...body,code:'036000291452'});assert.equal(r.statusCode,200,r.body);
 const linked=await send(shop,0,link,body);assert.equal(linked.statusCode,200,linked.body);assert.equal(linked.json().product.id,product);
 const replay=await send(shop,0,link,body);assert.equal(replay.statusCode,200,replay.body);
 assert.equal((await send(shop,0,'/products/scan/4006381333931')).json().product.id,product);
 assert.equal((await send(shop,0,'/products/scan/036000291452')).json().product.id,product);
 pass('owner link, retained first alias, replay and existing scan');
 for(const [s,t,data,status] of [[shop,0,{...body,confirmedBaseUnit:false},422],[shop,0,{...body,code:'4006381333932'},422],[shop,1,body,403],[shop,2,body,403],[shop,0,{...body,productId:foreign},404],[shop,0,{...body,productId:otherProduct},409]]){
   const result=await send(s,t,link,data);assert.equal(result.statusCode,status,result.body);
 }
 pass('explicit confirmation, invalid GTIN, cashier, other shop, foreign product and duplicate rejection');
 const separate=await send(otherShop,2,link,{...body,productId:foreign});assert.equal(separate.statusCode,200,separate.body);
 pass('same manufacturer GTIN is independently usable by another tenant');
 const unitPath='/retail/products/'+product+'/selling-units';
 const createUnit={code:'BOX',label:'Box',baseUnitsPerUnit:'10',retailPriceMinor:'30000',wholesalePriceMinor:null,wholesaleMinQuantity:null,parentCode:null,barcode:null,active:true};
 const unitResult=await send(shop,0,unitPath,createUnit);
 assert.equal(unitResult.statusCode,201,unitResult.body);
 const unit=unitResult.json().unit;
 const {purchaseUnitBarcodeUpdate}=await import('../web/retail/purchase-barcode.ts');
 const update=purchaseUnitBarcodeUpdate(unit,'96385074');
 const updated=await send(shop,0,unitPath+'/'+unit.id,update,'PATCH');
 assert.equal(updated.statusCode,200,updated.body);
 assert.equal(updated.json().unit.retailPriceMinor,'30000');
 assert.equal(updated.json().unit.baseUnitsPerUnit,'10');
 assert.equal(updated.json().unit.barcode,'96385074');
 const match=await send(shop,0,'/selling-units/scan/96385074');
 assert.equal(match.statusCode,200,match.body);assert.equal(match.json().sellingUnit.sellingFactor,'10');
 const stale=await send(shop,0,unitPath+'/'+unit.id,update,'PATCH');
 assert.equal(stale.statusCode,409,stale.body);
 const collision=await send(shop,0,link,{...body,code:'96385074'});
 assert.equal(collision.statusCode,409,collision.body);
 pass('configured box link uses existing optimistic unit writer, exact conversion, stale version and alias collision rejection');
 const result=await scoped(shop,async tx=>({
   product:(await tx.query("SELECT stock_on_hand::int qty,unit_price_minor::int price,cost_price_minor::int cost FROM catalog_products WHERE shop_id=$1 AND id=$2",[shop,product])).rows[0],
   aliases:(await tx.query('SELECT code FROM product_barcode_aliases WHERE shop_id=$1 AND product_id=$2 ORDER BY code',[shop,product])).rows.map(x=>x.code),
   audits:(await tx.query("SELECT count(*)::int n FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action='PRODUCT_MANUFACTURER_BARCODES_CHANGED'",[shop,product])).rows[0].n,
   movements:(await tx.query('SELECT count(*)::int n FROM stock_movements WHERE shop_id=$1 AND product_id=$2',[shop,product])).rows[0].n
 }));
 assert.deepEqual(result.product,{qty:10,price:3000,cost:2500});assert.deepEqual(result.aliases,['036000291452','4006381333931']);assert.equal(result.audits,2);assert.equal(result.movements,0);
 pass('stock, selling price, cost unchanged; audit exactly once per new code');
 console.log('PURCHASE_BARCODE_PG18_PASS '+passed+'/'+passed);
}finally{
 if(server)await server.close().catch(()=>{});
 if(pool)await pool.end().catch(()=>{});
 if(db)await db.end().catch(()=>{});
 if(started)docker('rm','-f','-v',name);
}
