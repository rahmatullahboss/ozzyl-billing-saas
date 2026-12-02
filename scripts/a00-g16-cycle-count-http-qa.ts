/** Real original HTTP writes on the existing isolated combined candidate PG18. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {readFile} from 'node:fs/promises';
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])
 if(process.env[key])throw Error('EXISTING_TARGET_DENIED '+key);
if(process.env.NODE_ENV==='production'||process.env.A00_COMBINED_DISPOSABLE_QA!=='YES')throw Error('DISPOSABLE_QA_REQUIRED');
const port=process.env.G16_QA_PORT;
if(!port||!/^\d{4,5}$/.test(port)||Number(port)<1024)throw Error('DISPOSABLE_PORT_REQUIRED');
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_URL:'postgres://ozzyl_app@'+target,DATABASE_OWNER_URL:'postgres://postgres@'+target,
 G16_DATABASE_URL:'postgres://g16_writer@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true',ENABLE_G07_CYCLE_COUNT:'true'});
const db=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:3});
const [shop,owner,branch,location,product,warehouse]=Array.from({length:6},()=>randomUUID());
const token=randomUUID()+randomUUID();
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
try{
 const proof=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger,to_regclass('public.electronics_serial_pack_memberships') pack")).rows[0];
 assert.equal(proof.db,'g16qa');assert.equal(Math.floor(proof.v/10000),18);assert.ok([87,230,231,232].includes(proof.ledger),'unexpected ledger '+proof.ledger);assert.ok(proof.pack);
 const installed=(await db.query("SELECT to_regprocedure('public.g16_approve_original_location_count(uuid,uuid,uuid,text)') IS NOT NULL ready")).rows[0].ready;
 if(!installed)await db.query(await readFile(new URL('../sql/candidates/g16_original_cycle_count_UNNUMBERED.sql',import.meta.url),'utf8'));
 // Explicit synthetic initial stock provenance; not a claim of production opening certification.
 const tx=await db.connect();
 try{
  await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Order QA','synthetic',now())",[owner,owner+'@example.invalid']);
  await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Order QA',$3,now()+interval '30 days')",[shop,'orderqa-'+shop.slice(0,13),owner]);
  await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,owner]);
  await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),owner]);
  await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'MAIN','Main branch',$3)",[shop,branch,owner]);
  await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'SALE','Sale shelf','SALEABLE',$4)",[shop,location,branch,owner]);
  await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'WH','Warehouse','WAREHOUSE',$4)",[shop,warehouse,branch,owner]);
  await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,'Synthetic PCS',100,true,true,14,0)",[shop,product]);
  await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,10,0)",[shop,location,product]);
  await tx.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'CUTOVER',$4,0,10,10,0,0,0,$5)",[shop,location,product,randomUUID(),owner]);
  await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,4,0)",[shop,warehouse,product]);
  await tx.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'CUTOVER',$4,0,4,4,0,0,0,$5)",[shop,warehouse,product,randomUUID(),owner]);
  await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-opening','qa-opening')",[shop]);
  await tx.query('COMMIT');
 }catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}
 const {buildApp}=await import('../src/app.js');app=await buildApp();const http=app;await http.ready();
 const today=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
 let seq=0;
 const send=(path:string,body?:object,key=randomUUID())=>http.inject({method:body?'POST':'GET',url:'/api/shops/'+shop+path,remoteAddress:'10.232.0.'+(++seq),headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key},...(body?{payload:body}:{})});
 const ok=(r:{statusCode:number;body:string;json:()=>any})=>{assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);return r.json();};
 const snapshotPath='/stock-counts/products/'+product+'/snapshot';
 const options=ok(await send(snapshotPath));assert.equal(options.g16Active,true);assert.deepEqual(options.locations,[{id:location,name:'Sale shelf'},{id:warehouse,name:'Warehouse'}]);
 const snapshot=()=>send(snapshotPath+'?locationId='+location).then(ok);
 const history=()=>send('/stock-counts?productId='+product).then(ok);
 const count=async(qty:string)=>{
  const s=await snapshot();return {productId:product,locationId:location,countedQuantity:qty,observedBaseUnits:s.physicalBaseUnits,observedStockRevision:s.stockRevision,reservedBaseUnits:s.reservedBaseUnits,varianceReason:qty===s.physicalBaseUnits?null:'Physical QA recount difference'};
 };
 const before=await snapshot();assert.equal(before.physicalBaseUnits,'10');
 const body=await count('8'),key=randomUUID();
 const a=ok(await send('/stock-counts',body,key));assert.equal(a.status,'PENDING');assert.equal(a.locationId,location);
 assert.equal(ok(await send('/stock-counts',body,key)).countId,a.countId);
 assert.equal((await snapshot()).physicalBaseUnits,'10');
 assert.equal((await send('/stock-counts',{...body,countedQuantity:'9'},key)).statusCode,409);
 console.log('PASS location selection, pending count and same-key replay with no stock change');
 const approve='/stock-counts/'+a.countId+'/approve',approveKey=randomUUID();
 const pair=await Promise.all([send(approve,{},approveKey),send(approve,{},approveKey)]);
 const replies=pair.map(ok);assert.equal(replies[0].stockMovementId,replies[1].stockMovementId);assert.ok(replies[0].stockMovementId);
 assert.equal((await snapshot()).physicalBaseUnits,'8');
 const evidence=await db.query("SELECT p.stock_on_hand::int global,l.physical_base::int local,(SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1 AND source_id=$3 AND source_kind='ADJUST') events,(SELECT count(*)::int FROM stock_movements WHERE shop_id=$1 AND product_id=$2 AND kind='CORRECTION') movements FROM catalog_products p JOIN location_stock l ON l.shop_id=p.shop_id AND l.product_id=p.id WHERE p.shop_id=$1 AND p.id=$2 AND l.location_id=$4",[shop,product,a.countId,location]);
 assert.deepEqual(evidence.rows[0],{global:12,local:8,events:1,movements:1});
 const h=(await history()).counts.find((r:any)=>r.id===a.countId);assert.equal(h.localObservedBaseUnits,'10');assert.equal(h.localCountedBaseUnits,'8');assert.equal(h.locationId,location);
 assert.equal(ok(await send(snapshotPath+'?locationId='+warehouse)).physicalBaseUnits,'4');
 console.log('PASS concurrent approval, exact local/global adjustment, untouched second location and history');
 const x=ok(await send('/stock-counts',await count('7'))),y=ok(await send('/stock-counts',await count('9')));
 ok(await send('/stock-counts/'+y.countId+'/approve',{}));
 const stale=await send('/stock-counts/'+x.countId+'/approve',{});assert.equal(stale.statusCode,409,stale.body);assert.match(stale.body,/STALE/);
 ok(await send('/stock-counts/'+x.countId+'/reject',{reason:'Stale count; recount required'}));
 assert.equal((await snapshot()).physicalBaseUnits,'9');
 console.log('PASS competing count stale, rejection, surplus');
 const match=ok(await send('/stock-counts',await count('9')));const noChange=ok(await send('/stock-counts/'+match.countId+'/approve',{}));assert.equal(noChange.stockMovementId,null);
 const order=ok(await send('/orders',{sourceLocationId:location,customer:{name:'Count QA',phone:'01712345678'},lines:[{description:'Synthetic PCS',quantity:'5',unitPriceMinor:100,productId:product,requiresDelivery:true}],handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:[]}));
 assert.equal(order.order.lineItems[0].reservedPieces,5);
 const low=await send('/stock-counts',await count('4'));assert.equal(low.statusCode,422,low.body);
 console.log('PASS no-op count and below-reservation rejection');
 const pending=ok(await send('/stock-counts',await count('8')));
 const bearer=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1});
 try{
  const c=await bearer.connect();try{
   await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
   await assert.rejects(c.query("UPDATE inventory_cycle_counts SET status='APPROVED',resolved_by=$3,resolved_at=now(),stock_movement_id=$4 WHERE shop_id=$1 AND id=$2",[shop,pending.countId,owner,replies[0].stockMovementId]));
   await c.query('ROLLBACK');
   await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[randomUUID()]);
   await assert.rejects(c.query("SELECT public.g16_approve_original_location_count($1,$2,$3,$4)",[shop,pending.countId,owner,createHash('sha256').update(token).digest('hex')]),/G16_COUNT_PRINCIPAL_DENIED/);
   await c.query('ROLLBACK');
  }finally{c.release();}
 }finally{await bearer.end();}
 assert.equal((await snapshot()).physicalBaseUnits,'9');
 const acl=(await db.query("SELECT has_table_privilege('ozzyl_app','location_stock','UPDATE') app_write,has_function_privilege('ozzyl_app','g16_approve_original_location_count(uuid,uuid,uuid,text)','EXECUTE') app_exec")).rows[0];assert.deepEqual(acl,{app_write:false,app_exec:true});
 console.log('PASS direct count resolution/cross-tenant forgery denied, no broad stock grant');
 console.log('A00_G16_CYCLE_COUNT 5/5 PASS');
}finally{if(app)await app.close();await db.end();}
