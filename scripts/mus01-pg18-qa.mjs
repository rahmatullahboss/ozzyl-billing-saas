/**
 * MUS-01 isolated PostgreSQL 18 acceptance. Explicit opt-in only:
 *   MUS01_PG18=1 node --import tsx scripts/mus01-pg18-qa.mjs
 * Creates and destroys ONE random localhost QA database, never production.
 * Does NOT edit src/migration-manifest.ts or execute the candidate in production.
 */
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';

if(process.env.MUS01_PG18!=='1'){
 console.log('SKIP MUS01_PG18 is not enabled');process.exit(0);
}
const base='postgres://ozzyl_owner:ozzyl_local_owner_pw@127.0.0.1:55492/postgres';
const root=new URL(base);
if(root.hostname!=='127.0.0.1'||root.port!=='55492'||process.env.NODE_ENV==='production')
 throw Error('MUS01_UNSAFE_DATABASE');
const name='ozzyl_mus01_qa_'+randomBytes(8).toString('hex');
const ownerUrl=new URL(root),appUrl=new URL(root);
ownerUrl.pathname='/'+name;appUrl.pathname='/'+name;
appUrl.username='ozzyl_app';appUrl.password='ozzyl_local_app_pw';
process.env.NODE_ENV='test';process.env.DATABASE_OWNER_URL=ownerUrl.toString();
process.env.DATABASE_URL=appUrl.toString();
process.env.DATABASE_APP_PASSWORD='ozzyl_local_app_pw';
const admin=new pg.Client({connectionString:root.toString()});
let owner,appDb,server,created=false;
const passes=[];
function ok(v,message){if(!v)throw Error('MUS01_QA_FAILED '+message);}
function pass(id){passes.push(id);console.log('PASS '+id);}
async function rejected(fn,code){
 try{await fn();}catch(e){ok(e.code===code,'expected '+code+' got '+(e.code??e.message));return;}
 throw Error('MUS01_EXPECTED_REJECTION '+code);
}
async function scope(db,shopId,fn){
 await db.query('BEGIN');
 try{
  await db.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
  return await fn();
 }finally{await db.query('ROLLBACK').catch(()=>{});}
}
const hashToken=t=>createHash('sha256').update(t).digest('hex');
try{
 await admin.connect();
 const version=await admin.query('SHOW server_version_num');
 ok(Number(version.rows[0].server_version_num)>=180000,'requires PG18');
 const role=await admin.query("SELECT rolsuper,rolbypassrls,rolcanlogin FROM pg_roles WHERE rolname='ozzyl_app'");
 ok(role.rowCount===1&&!role.rows[0].rolsuper&&!role.rows[0].rolbypassrls&&role.rows[0].rolcanlogin,'nonprivileged app role');
 await admin.query('CREATE DATABASE "'+name+'"');
 created=true;
 // Preserve canonical migration ledger. MUS01 SQL is deliberately unnumbered.
 const {migrate}=await import('../src/migrate.js');
 await migrate();
 owner=new pg.Client({connectionString:ownerUrl.toString()});await owner.connect();
 appDb=new pg.Client({connectionString:appUrl.toString()});await appDb.connect();
 const id=randomUUID().slice(0,8);
 async function makeShop(suffix){
  const user=await owner.query(
   "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,$2,'!QA!',now()) RETURNING id",
   ['mus01-'+suffix+'-'+id+'@example.invalid','MUS01 QA '+suffix]);
  const userId=user.rows[0].id;
  const shop=await owner.query(
   "INSERT INTO shops(slug,name,owner_user_id,active_until) VALUES($1,$2,$3,now()+interval '30 days') RETURNING id",
   ['mus01-'+suffix+'-'+id,'MUS01 '+suffix,userId]);
  const shopId=shop.rows[0].id;
  await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shopId,userId]);
  return {userId,shopId};
 }
 const a=await makeShop('a'),b=await makeShop('b');
 const ca=await owner.query(
  "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,'MUS01 Cashier','!QA!',now()) RETURNING id",
  ['mus01-cashier-'+id+'@example.invalid']);
 const cashierId=ca.rows[0].id;
 await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[a.shopId,cashierId]);
 async function product(shop,name,price=1500){
  const out=await owner.query("INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,unit_code) VALUES($1,$2,$3,$4,'PCS') RETURNING id",
   [shop.shopId,name,'MUS-'+name+'-'+id,price]);
  return out.rows[0].id;
 }
 const pa=await product(a,'A',1500),pa2=await product(a,'C',1600),pb=await product(b,'B',1400);
 await owner.query("INSERT INTO product_barcode_aliases(shop_id,product_id,code,gtin14) VALUES($1,$2,'036000291452','00036000291452')",[a.shopId,pa2]);
 // A real posted historical invoice exists BEFORE candidate schema/backfill.
 await owner.query('INSERT INTO invoice_sequences(shop_id,last_number) VALUES($1,1) ON CONFLICT DO NOTHING',[a.shopId]);
 const invoice=await owner.query(
  "INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,status) VALUES($1,1,$2,1500,1500,'POSTED') RETURNING id",
  [a.shopId,a.userId]);
 await owner.query(
  "INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id) VALUES($1,$2,1,'Legacy Piece',1,1500,1500,$3)",
  [a.shopId,invoice.rows[0].id,pa]);
 await owner.query(
  "INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor) VALUES($1,$2,'CASH',1500)",
  [a.shopId,invoice.rows[0].id]);
 const oldHistory=await owner.query(
  "SELECT md5(string_agg(to_jsonb(i)::text,'|' ORDER BY i.id)) AS fingerprint FROM invoice_lines i");
 const source=await readFile(new URL('../docs/commerce/UNNUMBERED_MUS01_selling_unit_catalog.sql',import.meta.url),'utf8');
 await owner.query('BEGIN');
 try{await owner.query(source);await owner.query('COMMIT');}
 catch(e){await owner.query('ROLLBACK');throw e;}
 const legacy=await owner.query(
  "SELECT code,base_units_per_unit::text AS factor,retail_price_minor::text AS price,is_default FROM product_selling_units WHERE shop_id=$1 AND product_id=$2",
  [a.shopId,pa]);
 ok(legacy.rowCount===1&&legacy.rows[0].code==='PCS'&&legacy.rows[0].factor==='1'&&legacy.rows[0].price==='1500'&&legacy.rows[0].is_default,'legacy backfill');
 const same=await owner.query(
  "SELECT md5(string_agg(to_jsonb(i)::text,'|' ORDER BY i.id)) AS fingerprint FROM invoice_lines i");
 ok(same.rows[0].fingerprint===oldHistory.rows[0].fingerprint,'historic invoice immutable');
 pass('populated_forward_default_and_invoice_immutable');
 // DDL replay must not produce duplicate rows or duplicate ledger.
 await owner.query('BEGIN');
 try{await owner.query(source);await owner.query('COMMIT');}
 catch(e){await owner.query('ROLLBACK');throw e;}
 const afterReplay=await owner.query(
  'SELECT count(*)::int AS n FROM product_selling_units WHERE shop_id=$1 AND product_id=$2',[a.shopId,pa]);
 ok(afterReplay.rows[0].n===1,'replay default stable');
 pass('candidate_replay_idempotent');
 const rls=await owner.query("SELECT c.relname AS tablename,c.relrowsecurity AS rowsecurity,c.relforcerowsecurity AS forcerowsecurity FROM pg_class c WHERE c.relname LIKE 'product_selling_unit%' AND c.relkind='r'");
 ok(rls.rowCount===3&&rls.rows.every(r=>r.rowsecurity&&r.forcerowsecurity),'FORCE RLS');
 const visible=await scope(appDb,a.shopId,()=>appDb.query('SELECT count(*)::int AS n FROM product_selling_units'));
 ok(visible.rows[0].n===2,'tenant A scope');
 const hidden=await scope(appDb,b.shopId,()=>appDb.query('SELECT count(*)::int AS n FROM product_selling_units WHERE product_id=$1',[pa]));
 ok(hidden.rows[0].n===0,'tenant B cannot read A');
 await scope(appDb,a.shopId,()=>rejected(
  ()=>appDb.query('UPDATE product_selling_unit_price_events SET unit_version=10'), '42501'));
 pass('forced_rls_tenant_deny_and_history_no_app_write');
 // Exercise real authenticated HTTP boundary after schema exists.
 const {buildApp}=await import('../src/app.js');
 server=await buildApp();await server.ready();
 async function login(userId){
  const token=randomBytes(32).toString('base64url');
  await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",
   [hashToken(token),userId]);
  return 'ozzyl_session='+token;
 }
 const ownerCookie=await login(a.userId),cashierCookie=await login(cashierId),otherCookie=await login(b.userId);
 const route=(shop,product)=>'/api/shops/'+shop+'/retail/products/'+product+'/selling-units';
 async function req(method,url,cookie,payload){
  return server.inject({method,url,headers:{'x-ozzyl-client':'1',...(cookie?{cookie}:{})},
   ...(payload?{payload}:{})});
 }
 const baseRoute=route(a.shopId,pa);
 ok((await req('GET',baseRoute,null)).statusCode===401,'anonymous deny');
 ok((await req('GET',baseRoute,otherCookie)).statusCode===403,'cross membership deny');
 ok((await req('POST',baseRoute,cashierCookie,{code:'BOX'})).statusCode===403,'cashier write deny');
 const box={code:'BOX',label:'Box',baseUnitsPerUnit:'12',retailPriceMinor:'15000',
  wholesalePriceMinor:'12000',wholesaleMinQuantity:'5',parentCode:'PCS',barcode:'MUS-BOX-'+id,active:true};
 const posted=await req('POST',baseRoute,ownerCookie,box);
 ok(posted.statusCode===201,'owner POST '+posted.statusCode+' '+posted.body);
 const uid=posted.json().unit.id;
 ok(posted.json().unit.baseUnitsPerUnit==='12','box conversion');
 const cashierRead=await req('GET',baseRoute,cashierCookie);
 ok(cashierRead.statusCode===200,'cashier list');
 ok(cashierRead.json().units.find(x=>x.code==='BOX').wholesalePriceMinor===null,'no cashier wholesale data leak');
 const child=await req('POST',baseRoute,ownerCookie,{...box,code:'CARTON',label:'Carton',
  baseUnitsPerUnit:'120',barcode:'MUS-CARTON-'+id,parentCode:'BOX'});
 ok(child.statusCode===201,'carton nested '+child.statusCode+' '+child.body);
 const bad=await req('POST',baseRoute,ownerCookie,{...box,code:'BAD',label:'Invalid',
  baseUnitsPerUnit:'13',barcode:'MUS-BAD-'+id,parentCode:'BOX'});
 ok(bad.statusCode===422,'reject invalid parent factor');
 const dup=await req('POST',baseRoute,ownerCookie,{...box,code:'DUP',label:'Duplicate',
  barcode:box.barcode,parentCode:'PCS'});
 ok(dup.statusCode===409,'reject duplicate barcode');
 const sameShop=await req('POST',route(a.shopId,pa2),ownerCookie,{...box,code:'STRIP',label:'Strip',baseUnitsPerUnit:'10',barcode:box.barcode});
 ok(sameShop.statusCode===409,'reject same-shop barcode across products');
 const preexistingAlias=await req('POST',baseRoute,ownerCookie,{...box,code:'PAIR',label:'Pair',baseUnitsPerUnit:'2',barcode:'036000291452'});
 ok(preexistingAlias.statusCode===409,'reject existing product GTIN alias');
 const numeric=await req('POST',baseRoute,ownerCookie,{...box,code:'PACKET',label:'Packet',baseUnitsPerUnit:'6',barcode:'9780201379624'});
 ok(numeric.statusCode===201,'numeric unit barcode');
 const equivalent=await req('POST',route(a.shopId,pa2),ownerCookie,{...box,code:'CASE',label:'Case',baseUnitsPerUnit:'6',barcode:'09780201379624'});
 ok(equivalent.statusCode===409,'reject canonical GTIN duplicate');
 const collision=await req('POST',route(b.shopId,pb),otherCookie,box);
 ok(collision.statusCode===201,'allow cross-tenant barcode identity');
 const patch=await req('PATCH',baseRoute+'/'+uid,ownerCookie,{...box,retailPriceMinor:'16000',
  expectedVersion:1,reason:'Owner approved pricing'});
 ok(patch.statusCode===200,'update optimistic price '+patch.statusCode+' '+patch.body);
 const stale=await req('PATCH',baseRoute+'/'+uid,ownerCookie,{...box,expectedVersion:1,
  reason:'Stale pricing attempt'});
 ok(stale.statusCode===409,'reject stale price');
 const prices=await req('GET',baseRoute+'/'+uid+'/history',ownerCookie);
 ok(prices.statusCode===200&&prices.json().priceHistory.length===2,
  'create + update immutable price events');
 ok((await req('GET',baseRoute+'/'+uid+'/history',cashierCookie)).statusCode===403,'cashier history forbidden');
 pass('http_owner_cashier_history_barcode_wholesale_and_conversions');
 // The existing product editor price must keep its legacy default profile in sync.
 await owner.query('BEGIN');
 try{
  await owner.query("SELECT set_config('app.shop_id',$1,true)",[a.shopId]);
  await owner.query('UPDATE catalog_products SET unit_price_minor=1700 WHERE shop_id=$1 AND id=$2',[a.shopId,pa]);
  await owner.query('COMMIT');
 }catch(e){await owner.query('ROLLBACK');throw e;}
 const def=await owner.query("SELECT retail_price_minor::text AS price,version FROM product_selling_units WHERE shop_id=$1 AND product_id=$2 AND is_default",[a.shopId,pa]);
 ok(def.rows[0].price==='1700'&&def.rows[0].version===2,'legacy price synchronization');
 const savedLine=await owner.query("SELECT unit_price_minor::text AS price FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2",[a.shopId,invoice.rows[0].id]);
 ok(savedLine.rows[0].price==='1500','historical posted line stays unchanged');
 pass('legacy_default_sync_preserves_posted_invoice_price');
 console.log(JSON.stringify({status:'MUS01_PG18_PASS',passed:passes.length,db:'disposable'}));
}catch(e){
 console.error('MUS01_PG18_FAIL',e.code||e.name,String(e.message||e).slice(0,1300), 'position='+String(e.position??''),'internal='+String(e.internalQuery??'').slice(0,300));process.exitCode=1;
}finally{
 await server?.close().catch(()=>{});
 await appDb?.end().catch(()=>{});
 await owner?.end().catch(()=>{});
 if(created){
  try{
   await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid<>pg_backend_pid()",[name]);
   await admin.query('DROP DATABASE IF EXISTS "'+name+'"');
  }catch(e){console.error('MUS01_QA_CLEANUP_FAIL',String(e.message||e));process.exitCode=1;}
 }
 await admin.end().catch(()=>{});
}
