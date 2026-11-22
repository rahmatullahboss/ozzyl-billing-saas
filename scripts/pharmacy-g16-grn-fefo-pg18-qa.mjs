// Disposable PG18 only, canonical G16 GRN and immediate-sale definer acceptance.
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.OZZYL_PHARMACY_POST094_DISPOSABLE_QA!=='1'||
 process.env.DATABASE_OWNER_URL!=='postgres://ozzyl_owner@127.0.0.1:55559/pharmacy_post094_qa'||
 process.env.DATABASE_URL!=='postgres://ozzyl_app@127.0.0.1:55559/pharmacy_post094_qa')
 throw Error('PHARMACY_G16_DISPOSABLE_ONLY');
const owner=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL});
const app=new pg.Pool({connectionString:process.env.DATABASE_URL});
const shop=randomUUID(),actor=randomUUID(),reviewer=randomUUID(),product=randomUUID();
const branchA=randomUUID(),branchB=randomUUID(),locA=randomUUID(),locB=randomUUID();
const supplier=randomUUID(),order=randomUUID(),purchaseLine=randomUUID();
const token=randomBytes(32).toString('base64url');
const session=createHash('sha256').update(token).digest('hex'),name='Synthetic G16 pharmacy';
let httpApp;
let number=1000,groups=0;
const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const pass=s=>console.log('PASS',++groups,s);
async function scoped(pool,fn,scope=shop){
 const tx=await pool.connect();try{
  await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[scope]);
  const v=await fn(tx);await tx.query('COMMIT');return v;
 }catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}
}
async function grn(location,qty,expiry,label){
 return scoped(app,async tx=>{
  // Take original product lock before calculating receipt before/after.
  const before=Number((await tx.query('SELECT stock_on_hand FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shop,product])).rows[0].stock_on_hand);
  const receipt=(await tx.query("INSERT INTO purchase_receipts(shop_id,order_id,received_by,reference,total_minor) VALUES($1,$2,$3,$4,$5) RETURNING id",[shop,order,actor,label,qty*100])).rows[0].id;
  const line=(await tx.query("INSERT INTO purchase_receipt_lines(shop_id,receipt_id,order_id,purchase_order_line_id,product_id,received_pack_quantity,received_base_units,received_cost_minor,stock_before,stock_after) VALUES($1,$2,$3,$4,$5,$6::bigint::numeric,$6::bigint,$7,$8,$9) RETURNING id",[shop,receipt,order,purchaseLine,product,String(qty),qty*100,before,before+qty])).rows[0].id;
  const batch=(await tx.query("INSERT INTO pharmacy_batches(shop_id,product_id,batch_number,expires_on,evidence_reference,created_by,purchase_receipt_line_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",[shop,product,label,expiry,'GRN-'+randomUUID(),actor,line])).rows[0].id;
  await tx.query("SELECT g16_post_canonical_grn($1,$2,$3,$4,$5,'OWNER',1)",[shop,line,location,actor,session]);
  return batch;
 });
}
async function sale(location,branch,qty){
 const n=++number;
 return scoped(app,async tx=>{
  const invoice=(await tx.query("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor,issue_branch_id) VALUES($1,$2,$3,'POSTED',$4,0,$5) RETURNING id",[shop,n,actor,qty*100,branch])).rows[0].id;
  const line=(await tx.query("INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id,unit_code) VALUES($1,$2,1,$3,$4,100,$5,$6,'PCS') RETURNING id",[shop,invoice,name,qty,qty*100,product])).rows[0].id;
  await tx.query("SELECT g16_post_canonical_immediate_sale($1,$2,$3,$4,$5,'OWNER',1)",[shop,line,location,actor,session]);
  return line;
 });
}
const read=fn=>scoped(owner,fn);
try{
 const db=await owner.query("SELECT current_database() AS db,current_setting('server_version_num')::int AS version");
 assert.equal(db.rows[0].db,'pharmacy_post094_qa');assert.equal(Math.floor(db.rows[0].version/10000),18);
 await read(async tx=>{
  for(const u of [actor,reviewer])await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Synthetic QA','!QA!',now())",[u,u+'@example.invalid']);
  await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until,walk_in_full_paid_enabled) VALUES($1,$2,'G16 pharmacy QA',$3,now()+interval '30 days',true)",[shop,'qa-'+shop,actor]);
  await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,actor]);
  await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '40 minutes')",[session,actor]);
  await tx.query("INSERT INTO catalog_products(shop_id,id,name,sku,unit_price_minor,unit_code,track_stock,stock_on_hand) VALUES($1,$2,$3,$4,100,'PCS',true,0)",[shop,product,name,'QA-'+product]);
  await tx.query("UPDATE pharmacy_global_authority SET approved=true,approved_by=$1,approved_at=now() WHERE singleton_id=1",[reviewer]);
  await tx.query("INSERT INTO pharmacy_product_controls(shop_id,product_id,legal_class,regulatory_reference,regulatory_verified_by,regulatory_verified_at,enabled,approved_by,approved_at) VALUES($1,$2,'OTC','SYNTHETIC-NOT-DGDA',$3,now(),true,$3,now())",[shop,product,reviewer]);
  await tx.query("INSERT INTO pharmacy_operator_verification_requests(shop_id,operator_user_id,requested_by,credential_reference) VALUES($1,$2,$2,'SYNTHETIC-QA')",[shop,actor]);
  await tx.query("UPDATE pharmacy_operator_verification_requests SET status='VERIFIED',verified_by=$3,verified_at=now(),authority_reference='SYNTHETIC-QA' WHERE shop_id=$1 AND operator_user_id=$2",[shop,actor,reviewer]);
  await tx.query("INSERT INTO pharmacy_operator_approvals(shop_id,user_id,verified_by,active) VALUES($1,$2,$3,true)",[shop,actor,reviewer]);
  for(const [b,l,c] of [[branchA,locA,'A'],[branchB,locB,'B']]){
   await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,$3,$3,$4)",[shop,b,'BR-'+c,actor]);
   await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,$4,$4,'SALEABLE',$5)",[shop,l,b,'LOC-'+c,actor]);
   await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id) VALUES($1,$2,$3)",[shop,l,product]);
  }
  // Synthetic activation only; production opening gate is unchanged.
  await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest,approved_by,approved_at) VALUES($1,'ACTIVE',1,'SYNTHETIC-QA','SYNTHETIC-QA',$2,now())",[shop,actor]);
  await tx.query("INSERT INTO retail_suppliers(shop_id,id,name,created_by) VALUES($1,$2,'QA supplier',$3)",[shop,supplier,actor]);
  await tx.query("INSERT INTO purchase_orders(shop_id,id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,$3,'ORDERED',10000,$4,$4,now())",[shop,order,supplier,actor]);
  await tx.query("INSERT INTO purchase_order_lines(shop_id,id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,$5,'PCS','Piece',1,100,100,100,10000)",[shop,purchaseLine,order,product,name]);
 });
 const bOld=await grn(locB,8,day(20),'SAME-PRINTED-LOT');
 const aOld=await grn(locA,5,day(30),'SAME-PRINTED-LOT');
 const aNew=await grn(locA,10,day(60),'A-NEW');
 let rows=await read(tx=>tx.query("SELECT batch_id,location_id FROM pharmacy_original_grn_locations WHERE shop_id=$1 ORDER BY batch_id",[shop]));
 assert.equal(rows.rowCount,3);assert.equal(rows.rows.find(x=>x.batch_id===bOld).location_id,locB);
 assert.notEqual(bOld,aOld);assert.equal(rows.rows.find(x=>x.batch_id===aOld).location_id,locA);
 pass('three original GRNs, exact location provenance, one canonical stock writer');
 await assert.rejects(grn(locA,2,day(-1),'EXPIRED-LOT'),/PHARMACY_GRN_ORIGINAL_LOT_REQUIRED/);
 const rejected=await read(tx=>tx.query("SELECT (SELECT count(*) FROM pharmacy_batches WHERE shop_id=$1) AS batches,(SELECT stock_on_hand FROM catalog_products WHERE shop_id=$1 AND id=$2) AS qty",[shop,product]));
 assert.equal(rejected.rows[0].batches,'3');assert.equal(String(rejected.rows[0].qty),'23');
 pass('expired original GRN rolls back receipt, lot and stock');
 const line=await sale(locA,branchA,7);
 rows=await read(tx=>tx.query("SELECT e.batch_id,e.pieces::int FROM pharmacy_batch_events e JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id WHERE e.shop_id=$1 AND m.invoice_line_id=$2 AND e.kind='SALE'",[shop,line]));
 assert.deepEqual(new Map(rows.rows.map(x=>[x.batch_id,x.pieces])),new Map([[aOld,5],[aNew,2]]));
 pass('location FEFO skips older lot at another branch');
 const totals=async()=>read(tx=>tx.query("SELECT location_id,physical_base::int AS qty FROM location_stock WHERE shop_id=$1 AND product_id=$2 ORDER BY location_id",[shop,product])).then(r=>Object.fromEntries(r.rows.map(x=>[x.location_id,x.qty])));
 assert.deepEqual(await totals(),{[locA]:8,[locB]:8});
 const race=await Promise.allSettled([sale(locA,branchA,5),sale(locA,branchA,5)]);
 assert.equal(race.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(race.filter(x=>x.status==='rejected').length,1);
 assert.deepEqual(await totals(),{[locA]:3,[locB]:8});
 pass('concurrent local allocation: one winner, no oversell');
 await assert.rejects(sale(locA,branchA,4),/G16_BILL_LOCATION_INSUFFICIENT/);
 assert.deepEqual(await totals(),{[locA]:3,[locB]:8});
 pass('local stock shortfall cannot consume remote lot');
 await read(tx=>tx.query("SELECT pharmacy_post094_hold_lot($1,$2,'RECALL','QA recall evidence','QA-RECALL-EVIDENCE',$3)",[shop,aNew,actor]));
 await assert.rejects(sale(locA,branchA,1),/PHARMACY_FEFO_BATCH_SHORTFALL/);
 await sale(locB,branchB,1);
 assert.deepEqual(await totals(),{[locA]:3,[locB]:7});
 pass('recalled local lot blocks dispensing but other branch sale works');
 await assert.rejects(read(tx=>tx.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'RESERVE',$4,7,0,7,0,1,1,$5)",[shop,locB,product,randomUUID(),actor])),/PHARMACY_G16_EXACT_CUSTODY_REQUIRED/);
 await assert.rejects(read(tx=>tx.query("UPDATE location_stock SET physical_base=physical_base+1 WHERE shop_id=$1 AND product_id=$2 AND location_id=$3",[shop,product,locB])),/PHARMACY_G16_BATCH_LOCATION_DRIFT/);
 pass('unsupported reservation and bare location mutation fail closed');
 await assert.rejects(read(tx=>tx.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'GRN',$4,7,1,8,0,0,0,$5)",[shop,locB,product,randomUUID(),actor])),/PHARMACY_G16_ORIGINAL_MOVEMENT_MISSING/);
 assert.deepEqual(await totals(),{[locA]:3,[locB]:7});
 pass('location event without canonical movement fails at commit');
 const foreign=await scoped(app,tx=>tx.query("SELECT * FROM pharmacy_original_grn_locations WHERE shop_id=$1",[shop]),randomUUID());
 assert.equal(foreign.rowCount,0);
 pass('tenant isolation on derived location evidence');
 const {buildApp}=await import('../src/app.js');httpApp=await buildApp();await httpApp.ready();
 const report=await httpApp.inject({method:'GET',url:'/api/shops/'+shop+'/pharmacy/batches?productId='+product,headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
 assert.equal(report.statusCode,200,report.body);
 assert.equal(report.json().batches.find(x=>x.id===bOld).original_grn_location.locationId,locB);
 assert.equal(report.json().batches.find(x=>x.id===aNew).original_grn_location.locationId,locA);
 pass('authenticated pharmacy report displays original location without inventing current custody');
 console.log(JSON.stringify({status:'PHARMACY_G16_GRN_FEFO_PG18_PASS',groups,realDb:true,activation:'SYNTHETIC_ONLY'}));
}catch(e){console.error(e);process.exitCode=1;}finally{await httpApp?.close();await owner.end();await app.end();}
