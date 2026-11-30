/**
 * Agent B: real PG18/Fastify loose serial custody, on a fresh private g16qa DB.
 * Prerequisites: existing G16 runtime, tracked order, combined and loose-GRN QA.
 * This script applies ONLY its unnumbered candidate to the disposable database.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import pg,{type PoolClient} from 'pg';
if(process.env.NODE_ENV==='production'||process.env.DATABASE_URL||process.env.DATABASE_OWNER_URL||
   process.env.G16_DATABASE_URL||process.env.PGHOST||process.env.PGPORT||process.env.PGDATABASE||
   process.env.CI||process.env.CODESPACES||process.env.GITHUB_ACTIONS)throw Error('G16_SERIAL_QA_EXISTING_DATABASE_DENIED');
const port=process.env.G16_QA_PORT;
if(!port||!/^55[0-9]{3}$/.test(port))throw Error('G16_SERIAL_QA_DISPOSABLE_PORT_REQUIRED');
const target='127.0.0.1:'+port+'/g16qa';
process.env.NODE_ENV='test';
process.env.DATABASE_OWNER_URL='postgres://postgres@'+target;
process.env.DATABASE_URL='postgres://ozzyl_app@'+target;
process.env.G16_DATABASE_URL='postgres://g16_writer@'+target;
process.env.DATABASE_APP_PASSWORD='qa';
process.env.OZZYL_G16_RUNTIME_ENABLED='true';
process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED='1';
process.env.OZZYL_SERIAL_PACK_PERSISTENCE_ENABLED='true';
const admin=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:4});
const app=new pg.Pool({connectionString:process.env.DATABASE_URL,max:4});
const writer=new pg.Pool({connectionString:process.env.G16_DATABASE_URL,max:3});
const [shop,owner,cashier,foreignShop,foreignOwner,product,supplier,order,poLine]=Array.from({length:9},()=>randomUUID());
const [branchA,branchB,locationA,locationB]=Array.from({length:4},()=>randomUUID());
const name='Agent B loose physical serial QA';
const serials=Array.from({length:4},(_,i)=>('AGENT-B-IMEI-'+i+'-'+randomUUID()).toUpperCase());
const token=()=>randomUUID()+randomUUID();
const ownerToken=token(),cashierToken=token(),foreignToken=token();
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const key=()=>randomUUID().replaceAll('-','');
let passed=0;
async function pass(label:string,fn:()=>Promise<void>){await fn();console.log('AGENT_B_SERIAL_PG18_PASS',++passed,label);}
async function scoped<T>(role:pg.Pool,shopId:string,fn:(tx:PoolClient)=>Promise<T>){
 const tx=await role.connect();
 try{await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
  const result=await fn(tx);await tx.query('COMMIT');return result;
 }catch(e){await tx.query('ROLLBACK').catch(()=>undefined);throw e;}finally{tx.release();}
}
async function facts(){
 return scoped(admin,shop,async tx=>(await tx.query(`SELECT
    (SELECT stock_on_hand::int FROM catalog_products WHERE shop_id=$1 AND id=$2) global,
    (SELECT physical_base::int FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$3) a,
    (SELECT physical_base::int FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$4) b,
    (SELECT count(*)::int FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$2 AND state='AVAILABLE') available,
    (SELECT count(*)::int FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$2 AND state='DELIVERED') delivered,
    (SELECT count(*)::int FROM invoices WHERE shop_id=$1) invoices,
    (SELECT count(*)::int FROM invoice_payments WHERE shop_id=$1) payments,
    (SELECT count(*)::int FROM electronics_serial_warranties WHERE shop_id=$1) warranties,
    (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1 AND product_id=$2 AND kind='SALE') sales`,
    [shop,product,locationA,locationB])).rows[0]);
}
let fastify:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
try{
 await pass('private PostgreSQL 18 and unmodified 87-entry migration ledger',async()=>{
  const q=await admin.query("SELECT current_database() db,current_setting('server_version_num')::int version,(SELECT count(*)::int FROM schema_migrations) ledger");
  assert.equal(q.rows[0].db,'g16qa');assert.equal(Math.floor(q.rows[0].version/10000),18);assert.equal(q.rows[0].ledger,87);
  if(process.env.A00_COMBINED_DISPOSABLE_QA==='YES'){
   // Do not reapply older DDL over the fully staged exact-transfer authority.
   const proof=(await admin.query(`SELECT to_regprocedure('public.g16_serial_apply_exact_transfer(uuid,uuid,uuid,text,text)') IS NOT NULL AS transfer,
      to_regprocedure('public.g16_apply_original_tracked_order_line(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text,uuid,text)') IS NOT NULL AS tracked,
      (SELECT count(*)::int FROM pg_trigger WHERE NOT tgisinternal AND tgenabled='O' AND tgfoid='public.g16_serial_verify_location_event()'::regprocedure) AS verified`)).rows[0];
   assert.deepEqual(proof,{transfer:true,tracked:true,verified:1});
  }else{
   await admin.query(await readFile(new URL('../sql/candidates/serial_p0_g16_loose_sale_UNNUMBERED.sql',import.meta.url),'utf8'));
   await admin.query(await readFile(new URL('../sql/candidates/g16_tracked_order_UNNUMBERED.sql',import.meta.url),'utf8'));
  }
  const acl=await admin.query(`SELECT has_table_privilege('ozzyl_app','electronics_serial_pack_memberships','INSERT,UPDATE,DELETE') dml,
    has_function_privilege('ozzyl_app','g16_serial_verify_location_event()','EXECUTE') exec,
    (SELECT relforcerowsecurity FROM pg_class WHERE oid='electronics_serial_pack_memberships'::regclass) rls`);
  assert.deepEqual(acl.rows[0],{dml:false,exec:false,rls:true});
 });
 for(const [s,u,t] of [[shop,owner,ownerToken],[foreignShop,foreignOwner,foreignToken]]){
  await scoped(admin,s,async tx=>{
   await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'QA Owner','synthetic',now())",[u,u+'@example.invalid']);
   await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Agent B QA',$3,now()+interval '30 days')",[s,'agentb-'+s.slice(0,13),u]);
   await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[s,u]);
   await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[hash(t),u]);
  });
 }
 await scoped(admin,shop,async tx=>{
   await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'QA Cashier','synthetic',now())",[cashier,cashier+'@example.invalid']);
   await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shop,cashier]);
   await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[hash(cashierToken),cashier]);
   await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'AA','Branch A',$4),($1,$3,'BB','Branch B',$4)",[shop,branchA,branchB,owner]);
   await tx.query("INSERT INTO branch_memberships(shop_id,branch_id,user_id,granted_by) VALUES($1,$2,$3,$4)",[shop,branchA,cashier,owner]);
   await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$4,'LOC-A','Location A','SALEABLE',$6),($1,$3,$5,'LOC-B','Location B','SALEABLE',$6)",[shop,locationA,locationB,branchA,branchB,owner]);
   await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-empty','qa-empty')",[shop]);
   await tx.query("INSERT INTO commerce_shop_capabilities(shop_id,capability,enabled,version,changed_by,change_reason) VALUES($1,'SERIAL_TRACKING',true,1,$2,'Synthetic acceptance only')",[shop,owner]);
   await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,track_stock,active,stock_on_hand,reserved_pieces,unit_code) VALUES($1,$2,$3,100,true,true,0,0,'PCS')",[shop,product,name]);
   await tx.query("INSERT INTO electronics_product_profiles(shop_id,product_id,serial_tracking_enabled,brand_warranty_months,shop_warranty_months,updated_by) VALUES($1,$2,true,12,6,$3)",[shop,product,owner]);
   await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id) VALUES($1,$2,$4),($1,$3,$4)",[shop,locationA,locationB,product]);
   await tx.query("INSERT INTO retail_suppliers(shop_id,id,name,created_by) VALUES($1,$2,'Agent B Supplier',$3)",[shop,supplier,owner]);
   await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',400,$4,$4,now())",[shop,order,supplier,owner]);
   await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,$5,'PCS','Piece',1,4,4,100,400)",[shop,poLine,order,product,name]);
 });
 const {buildApp}=await import('../src/app.js');fastify=await buildApp();await fastify.ready();
 const http=fastify;
 const post=(url:string,payload:object,session=ownerToken,id=key())=>http.inject({method:'POST',url:'/api/shops/'+shop+url,headers:{cookie:'ozzyl_session='+session,'x-ozzyl-client':'1','idempotency-key':id},payload});
 const pick=(location:string|undefined,session=ownerToken,serial?:string)=>http.inject({method:'GET',url:'/api/shops/'+shop+'/warranty/serial-options?productId='+product+(location?'&sourceLocationId='+location:'')+(serial?'&serialNumber='+encodeURIComponent(serial):''),headers:{cookie:'ozzyl_session='+session}});
 const receipt=(locationId:string,list:string[])=>post('/purchases/'+order+'/receipts',{destinationLocationId:locationId,reference:'Synthetic exact source',lines:[{purchaseOrderLineId:poLine,receivePacks:String(list.length),serialNumbers:list,physicalPack:{locationId,cartons:[],boxes:[],looseSerialNumbers:list}}]});
 const bill=(list:string[],location=locationA)=>({sourceLocationId:location,customer:{name:'Agent B QA',phone:'01712345678'},lines:[{description:name,quantity:'1',unitPriceMinor:100,productId:product,serialNumbers:list}],payments:[{method:'MANUAL_BANK',amountMinor:100}]});
 await pass('authenticated original HTTP GRN at two branches conserves exact four serials',async()=>{
   for(const [loc,list] of [[locationA,serials.slice(0,2)],[locationB,serials.slice(2)]] as const){
    const r=await receipt(loc,[...list]);assert.equal(r.statusCode,201,r.body);
   }
   assert.deepEqual(await facts(),{global:4,a:2,b:2,available:4,delivered:0,invoices:0,payments:0,warranties:0,sales:0});
 });
 await pass('location-bound picker requires explicit source, active grant and tenant',async()=>{
   const a=await pick(locationA,cashierToken),b=await pick(locationB,ownerToken);
   assert.equal(a.statusCode,200,a.body);assert.equal(b.statusCode,200,b.body);
   assert.deepEqual(a.json().units.map((x:{serialNumber:string})=>x.serialNumber).sort(),serials.slice(0,2).sort());
   assert.deepEqual(b.json().units.map((x:{serialNumber:string})=>x.serialNumber).sort(),serials.slice(2).sort());
   assert.equal((await pick(undefined)).statusCode,422);
   assert.equal((await pick(locationB,cashierToken)).statusCode,403);
   assert.equal((await pick(locationA,foreignToken)).statusCode,403);
 });
 await pass('exact scanner lookup respects case, tenant, source, format and physical state',async()=>{
   const exact=await pick(locationA,cashierToken,' '+serials[0].toLowerCase()+' ');
   assert.equal(exact.statusCode,200,exact.body);
   assert.deepEqual(exact.json().units.map((x:{serialNumber:string})=>x.serialNumber),[serials[0]]);
   const wrong=await pick(locationA,cashierToken,serials[2]);
   assert.equal(wrong.statusCode,200,wrong.body);assert.deepEqual(wrong.json().units,[]);
   assert.equal((await pick(locationB,cashierToken,serials[2])).statusCode,403);
   assert.equal((await pick(locationA,foreignToken,serials[0])).statusCode,403);
   assert.equal((await pick(undefined,ownerToken,serials[0])).statusCode,422);
   assert.equal((await pick(locationA,ownerToken,'x')).statusCode,422);
 });
 await pass('wrong-location and missing serial roll back original invoice, payment and stock',async()=>{
   const before=await facts();
   const bad=await post('/bills',bill([serials[2]]));
   assert.equal(bad.statusCode,409,bad.body);
   const missing=await post('/bills',bill([]));
   assert.equal(missing.statusCode,409,missing.body);
   assert.deepEqual(await facts(),before);
 });
 let soldInvoice='';
 await pass('exact original loose sale and idempotent replay commit once',async()=>{
   const id=key(),body=bill([serials[0]]);
   const first=await post('/bills',body,ownerToken,id);
   assert.equal(first.statusCode,201,first.body);soldInvoice=first.json().id;
   const replay=await post('/bills',body,ownerToken,id);
   assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().id,soldInvoice);
   assert.equal((await post('/bills',bill([serials[1]]),ownerToken,id)).statusCode,409);
   assert.deepEqual(await facts(),{global:3,a:1,b:2,available:3,delivered:1,invoices:1,payments:1,warranties:1,sales:1});
 });
 await pass('concurrent same IMEI purchase permits exactly one commit',async()=>{
   const [a,b]=await Promise.all([post('/bills',bill([serials[1]])),post('/bills',bill([serials[1]]))]);
   assert.deepEqual([a.statusCode,b.statusCode].sort(),[201,409],a.body+' / '+b.body);
   assert.deepEqual(await facts(),{global:2,a:0,b:2,available:2,delivered:2,invoices:2,payments:2,warranties:2,sales:2});
   const r=await pick(locationA);assert.equal(r.statusCode,200,r.body);assert.deepEqual(r.json().units,[]);
   const exact=await pick(locationA,ownerToken,serials[1]);assert.equal(exact.statusCode,200,exact.body);assert.deepEqual(exact.json().units,[]);
 });
 await pass('direct app serial rewrite and unverified original transfer remain fail closed',async()=>{
   const before=await facts();
   await assert.rejects(scoped(app,shop,async tx=>{
    const line=(await tx.query('SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',[shop,soldInvoice])).rows[0].id;
    await tx.query("UPDATE electronics_serial_units SET state='DELIVERED',invoice_line_id=$3 WHERE shop_id=$1 AND serial_key=$2",[shop,serials[2].toUpperCase(),line]);
   }),e=>(e as {code?:string}).code==='23514');
   // Verify database-side denial of unsupported transfer movement directly
   // under the original dedicated G16 writer role; not a transfer lifecycle test.
   await assert.rejects(scoped(writer,shop,tx=>tx.query(`INSERT INTO location_stock_events
    (shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,
     before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
    VALUES($1,$2,$3,'TRANSFER_DISPATCH',$4,2,-1,1,0,0,0,$5)`,[shop,locationB,product,randomUUID(),owner])),
    e=>(e as {code?:string}).code==='23514');
   assert.deepEqual(await facts(),before);
 });
 const orderBody=(list:string[],location=locationB)=>({sourceLocationId:location,customer:{name:'Agent B QA',phone:'01712345678'},lines:[{description:name,quantity:String(list.length),unitPriceMinor:100,productId:product,requiresDelivery:true,serialNumbers:list}],handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-12-01',initialPayments:[]});
 async function trackedFacts(){return scoped(admin,shop,async tx=>(await tx.query(`SELECT
  (SELECT stock_on_hand::int FROM catalog_products WHERE shop_id=$1 AND id=$2) physical,
  (SELECT reserved_pieces::int FROM catalog_products WHERE shop_id=$1 AND id=$2) reserved,
  (SELECT physical_base::int FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$3) bphysical,
  (SELECT reserved_base::int FROM location_stock WHERE shop_id=$1 AND product_id=$2 AND location_id=$3) breserved,
  (SELECT count(*)::int FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$2 AND state='ALLOCATED') allocated,
  (SELECT count(*)::int FROM electronics_serial_units WHERE shop_id=$1 AND product_id=$2 AND state='DELIVERED') delivered,
  (SELECT count(*)::int FROM electronics_serial_warranties WHERE shop_id=$1 AND started_at IS NOT NULL) activated,
  (SELECT COALESCE(sum(reserved_base),0)::int FROM line_location_reservations WHERE shop_id=$1 AND product_id=$2) claims`,[shop,product,locationB])).rows[0]);}
 await pass('exact tracked reservation, replay and atomic unpaid cancellation release',async()=>{
   const body=orderBody(serials.slice(2)),idem=key();
   const created=await post('/orders',body,ownerToken,idem);assert.equal(created.statusCode,201,created.body);
   const invoice=created.json().order.invoiceId;
   const replay=await post('/orders',body,ownerToken,idem);assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().order.invoiceId,invoice);
   assert.deepEqual(await trackedFacts(),{physical:2,reserved:2,bphysical:2,breserved:2,allocated:2,delivered:2,activated:2,claims:2});
   const empty=await pick(locationB);assert.equal(empty.statusCode,200,empty.body);assert.deepEqual(empty.json().units,[]);
   const canceled=await post('/orders/'+invoice+'/cancel',{reason:'Exact unpaid serial cancellation QA'});assert.equal(canceled.statusCode,200,canceled.body);
   assert.deepEqual(await trackedFacts(),{physical:2,reserved:0,bphysical:2,breserved:0,allocated:0,delivered:2,activated:2,claims:0});
   const available=await pick(locationB);assert.equal(available.statusCode,200,available.body);assert.equal(available.json().units.length,2);
 });
 await pass('original partial and full physical handover activate exact serial warranty, not a second sale',async()=>{
   const created=await post('/orders',orderBody(serials.slice(2)));assert.equal(created.statusCode,201,created.body);
   const invoice=created.json().order.invoiceId,line=created.json().order.lineItems[0].id;
   const hand=(serial:string,idem=key())=>post('/orders/'+invoice+'/handovers',{items:[{invoiceLineId:line,quantity:'1',serialNumbers:[serial]}],handedOverOn:'2026-11-20'},ownerToken,idem);
   const before=await trackedFacts();
   const wrong=await hand(serials[0]);assert.equal(wrong.statusCode,409,wrong.body);assert.deepEqual(await trackedFacts(),before);
   const idem=key(),partial=await hand(serials[2],idem);assert.equal(partial.statusCode,200,partial.body);
   const again=await hand(serials[2],idem);assert.equal(again.statusCode,200,again.body);
   assert.deepEqual(await trackedFacts(),{physical:1,reserved:1,bphysical:1,breserved:1,allocated:1,delivered:3,activated:3,claims:1});
   const last=await hand(serials[3]);assert.equal(last.statusCode,200,last.body);
   assert.deepEqual(await trackedFacts(),{physical:0,reserved:0,bphysical:0,breserved:0,allocated:0,delivered:4,activated:4,claims:0});
   const duplicate=await hand(serials[3]);assert.equal(duplicate.statusCode,409,duplicate.body);
 });
 await pass('revoked cashier and foreign tenant never receive source serials',async()=>{
   await scoped(admin,shop,tx=>tx.query('UPDATE branch_memberships SET active=false,revoked_at=now() WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3',[shop,branchA,cashier]));
   assert.equal((await pick(locationA,cashierToken)).statusCode,403);
   await scoped(admin,shop,tx=>tx.query('DELETE FROM sessions WHERE token_hash=$1',[hash(cashierToken)]));
   assert.equal((await pick(locationA,cashierToken)).statusCode,403);
   const q=await scoped(app,foreignShop,tx=>tx.query('SELECT count(*)::int n FROM electronics_serial_pack_memberships WHERE shop_id=$1',[shop]));
   assert.equal(q.rows[0].n,0);
 });
 console.log('AGENT_B_SERIAL_PG18_SUMMARY '+passed+'/'+passed+' PASS (LOOSE SALE/UNPAID TRACKED ORDER; FULL LIFECYCLE HOLD)');
}finally{if(fastify)await fastify.close();await admin.end();await app.end();await writer.end();
 const {endG16Pool}=await import('../src/branch/g16-db.js');await endG16Pool();}
