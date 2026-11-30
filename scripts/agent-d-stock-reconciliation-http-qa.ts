/** Synthetic isolated PG18 only. No existing or production database target. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])
 if(process.env[key])throw Error('EXISTING_TARGET_DENIED '+key);
if(process.env.NODE_ENV==='production'||process.env.AGENT_D_DISPOSABLE_QA!=='YES'||process.env.G16_QA_PORT!=='55973')
 throw Error('DISPOSABLE_QA_REQUIRED');
const target='127.0.0.1:55973/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_URL:'postgres://ozzyl_app@'+target,
 DATABASE_OWNER_URL:'postgres://postgres@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true'});
const db=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:3});
const [shop,owner,cashier,foreignShop,foreignOwner,branch,source,dest,quarantine,product,foreignProduct,transfer,invoice,line,transferLine]=Array.from({length:15},()=>randomUUID());
const tokens=[randomUUID()+randomUUID(),randomUUID()+randomUUID(),randomUUID()+randomUUID()];
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
async function seed(s:string,fn:(tx:pg.PoolClient)=>Promise<void>){
 const tx=await db.connect();
 try{await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[s]);await fn(tx);await tx.query('COMMIT');}
 catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}
}
try{
 const proof=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int v,to_regclass('public.shops') existing")).rows[0];
 assert.equal(proof.db,'g16qa');assert.equal(Math.floor(proof.v/10000),18);assert.equal(proof.existing,null);
 await db.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 const {migrate}=await import('../src/migrate.js');await migrate();
 await db.query(await readFile(new URL('../sql/candidates/g16_location_runtime_UNNUMBERED.sql',import.meta.url),'utf8'));
 await seed(shop,async tx=>{
  for(const [i,id] of [owner,cashier,foreignOwner].entries()){
   await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Synthetic QA','test-only',now())",[id,id+'@example.invalid']);
   await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(tokens[i]).digest('hex'),id]);
  }
  for(const [s,u] of [[shop,owner],[foreignShop,foreignOwner]]){
   await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Synthetic QA',$3,now()+interval '30 days')",[s,'qa-'+s.slice(0,14),u]);
   await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[s,u]);
  }
  await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shop,cashier]);
  await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'MAIN','Main branch',$3)",[shop,branch,owner]);
  for(const [id,code,kind] of [[source,'SOURCE','SALEABLE'],[dest,'DEST','WAREHOUSE'],[quarantine,'QUARANTINE','QUARANTINE']])
   await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,$4,$4,$5,$6)",[shop,id,branch,code,kind,owner]);
  await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,'Synthetic PCS',100,true,true,12,2)",[shop,product]);
  await tx.query("INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason) VALUES($1,$2,$3,'INITIAL',12,0,12,'Synthetic QA original stock')",[shop,product,owner]);
  await tx.query("INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,issue_branch_id) VALUES($1,$2,1,$3,200,0,$4)",[invoice,shop,owner,branch]);
  await tx.query("INSERT INTO invoice_lines(id,shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id,requires_delivery,reserved_pieces,source_location_id) VALUES($1,$2,$3,1,'Synthetic PCS',2,100,200,$4,true,2,$5)",[line,shop,invoice,product,source]);
  for(const [id,phys,res] of [[source,7,2],[dest,2,0],[quarantine,1,0]])
   await tx.query('INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,$4,$5)',[shop,id,product,phys,res]);
  const movement=async(loc:string,kind:string,id:string,before:number,delta:number,br:number,dr:number)=>
   tx.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",[shop,loc,product,kind,id,before,delta,before+delta,br,dr,br+dr,owner]);
  await movement(source,'CUTOVER',randomUUID(),0,12,0,0);
  await movement(source,'RESERVE',line,12,0,0,2);
  await tx.query("INSERT INTO line_location_reservations(shop_id,invoice_line_id,invoice_id,product_id,source_location_id,reserved_base,provenance_digest) VALUES($1,$2,$3,$4,$5,2,$6)",[shop,line,invoice,product,source,'synthetic-qa-reserve']);
  await tx.query("INSERT INTO branch_transfers(shop_id,id,source_location_id,destination_location_id,requested_by,status,reason) VALUES($1,$2,$3,$4,$5,'PARTIALLY_RECEIVED','Synthetic QA transfer')",[shop,transfer,source,dest,owner]);
  await tx.query("INSERT INTO branch_transfer_lines(shop_id,transfer_id,id,product_id,unit_code_snapshot,requested_base,approved_base,dispatched_base,accepted_base,quarantined_base,returned_base) VALUES($1,$2,$3,$4,'PCS',5,5,5,2,1,1)",[shop,transfer,transferLine,product]);
  const dispatch=randomUUID(),receive=randomUUID();
  await tx.query("INSERT INTO branch_transfer_events(shop_id,id,transfer_id,actor_user_id,action,request_key,event_detail) VALUES($1,$2,$3,$4,'DISPATCH','qa-dispatch','{}'),($1,$5,$3,$4,'RECEIVE','qa-receive',$6)",[shop,dispatch,transfer,owner,receive,JSON.stringify({quarantineLocationId:quarantine})]);
  await movement(source,'TRANSFER_DISPATCH',dispatch,12,-5,2,0);
  await movement(dest,'TRANSFER_ACCEPT',receive,0,2,0,0);
  await movement(quarantine,'TRANSFER_QUARANTINE',receive,0,1,0,0);
  await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'synthetic-marker','synthetic-marker')",[shop]);
 });
 await seed(foreignShop,async tx=>{
  await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,'Foreign synthetic PCS',100,true,true,99,0)",[foreignShop,foreignProduct]);
 });
 const {buildApp}=await import('../src/app.js');app=await buildApp();await app.ready();
 let seq=0;
 const get=(s=shop,id=product,t=0)=>app!.inject({method:'GET',url:'/api/shops/'+s+'/inventory-reconciliation/'+id,
  remoteAddress:'10.232.2.'+(++seq),headers:{cookie:'ozzyl_session='+tokens[t],'x-ozzyl-client':'1'}});
 const ok=(r:Awaited<ReturnType<typeof get>>)=>{assert.equal(r.statusCode,200,r.body);return r.json();};
 const report=ok(await get());
 assert.equal(report.balanced,true,JSON.stringify(report));
 assert.equal(report.originalMovementBase,'12');assert.equal(report.originalMovementMismatchCount,'0');
 assert.equal(report.globalPhysicalBase,'12');assert.equal(report.locationPhysicalBase,'10');assert.equal(report.inTransitBase,'2');
 assert.equal(report.globalReservedBase,'2');assert.equal(report.claimedBase,'2');assert.equal(report.originalReservedBase,'2');
 assert.equal(report.locations.length,3);assert.ok(report.locations.every((l:any)=>l.balanced));
 console.log('PASS exact global/location/forward and reverse transit, reservation and event conservation');
 assert.equal((await get(shop,product,1)).statusCode,403);
 assert.equal((await get(foreignShop,foreignProduct,0)).statusCode,403);
 assert.equal((await get(shop,foreignProduct,0)).statusCode,404);
 assert.equal((await get(foreignShop,product,2)).statusCode,404);
 const legacy=ok(await get(foreignShop,foreignProduct,2));
 assert.equal(legacy.balanced,false);assert.ok(legacy.issues.includes('NOT_ACTIVE_TRACKED_STOCK'));
 console.log('PASS owner-only, both tenant boundaries and legacy not certified');
 // Zero-net events at an absent balance must not certify, even if global totals match.
 const missing=randomUUID();
 await seed(shop,async tx=>{
  await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'MISSING','Missing balance','WAREHOUSE',$4)",[shop,missing,branch,owner]);
  // Healthy schema prohibits this. Simulate a damaged restore ONLY in the
  // disposable database after recording the original FK denial.
  const insertEvents=()=>tx.query(`INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,
   before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
   VALUES($1,$2,$3,'ADJUST',$4,0,1,1,0,0,0,$6),($1,$2,$3,'ADJUST',$5,1,-1,0,0,0,0,$6)`,
   [shop,missing,product,randomUUID(),randomUUID(),owner]);
  await tx.query('SAVEPOINT verify_fk');
  await assert.rejects(insertEvents(),{code:'23503'});
  await tx.query('ROLLBACK TO SAVEPOINT verify_fk');
  await tx.query('ALTER TABLE location_stock_events DROP CONSTRAINT location_stock_events_shop_id_location_id_product_id_fkey');
  await insertEvents();
 });
 const missingReport=ok(await get());
 assert.equal(missingReport.globalPhysicalBase,'12');
 assert.equal(missingReport.locationPhysicalBase,'10');
 assert.equal(missingReport.globalReservedBase,'2');
 assert.equal(missingReport.balanced,false);
 assert.deepEqual(missingReport.issues,['LOCATION_EVIDENCE_MISMATCH']);
 const absent=missingReport.locations.find((l:any)=>l.locationId===missing);
 assert.equal(absent.hasBalance,false);assert.equal(absent.eventPhysicalBase,'0');assert.equal(absent.balanced,false);
 console.log('PASS missing balance with zero-net evidence fails closed without aggregate drift');
 // Inject further mismatches in disposable fixture only, never in production.
 await seed(shop,async tx=>{
  await tx.query("INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason) VALUES($1,$2,$3,'CORRECTION',1,12,13,'Synthetic QA injected original ledger drift')",[shop,product,owner]);
  await tx.query("UPDATE branch_transfer_lines SET accepted_base=1 WHERE shop_id=$1 AND id=$2",[shop,transferLine]);
  await tx.query("UPDATE line_location_reservations SET reserved_base=1 WHERE shop_id=$1 AND invoice_line_id=$2",[shop,line]);
 });
 const corrupt=ok(await get());
 assert.equal(corrupt.balanced,false);
 for(const issue of ['GLOBAL_PHYSICAL_MISMATCH','ORIGINAL_MOVEMENT_MISMATCH','GLOBAL_RESERVATION_MISMATCH','LOCATION_EVIDENCE_MISMATCH','ORIGINAL_RESERVATION_MISMATCH','TRANSFER_EVENT_MISMATCH'])
  assert.ok(corrupt.issues.includes(issue),JSON.stringify(corrupt));
 assert.equal(corrupt.transferMismatchCount,'1');assert.equal(corrupt.reservationMismatchCount,'1');
 assert.deepEqual(ok(await get()),corrupt);
 console.log('PASS drift detection and read-only repeated report');
 const acl=(await db.query("SELECT has_table_privilege('ozzyl_app','public.location_stock','UPDATE') AS writes")).rows[0];
 assert.equal(acl.writes,false);
 console.log('AGENT_D_STOCK_RECONCILIATION 4/4 PASS');
}finally{if(app)await app.close();await db.end();}
