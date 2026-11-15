import pg from 'pg';
import {randomBytes} from 'node:crypto';
if(process.env.MUS_A00_PG18!=='1'||process.env.NODE_ENV==='production')
 throw Error('MUS04_PHARMACY_QA_DISABLED');
const u=new URL(process.env.DATABASE_OWNER_URL??'');
if(u.hostname!=='127.0.0.1'||u.port!=='55519'||u.pathname!=='/mus04_pharm_cert_20261115'||
 u.username!=='ozzyl_owner'||u.password||u.search||u.hash)
 throw Error('MUS04_PHARMACY_DISPOSABLE_ONLY');
const owner=new pg.Client({connectionString:u.toString()});
const rnd=()=>randomBytes(8).toString('hex');
let tests=0;const ok=(condition,message)=>{if(!condition)throw Error('QA_FAIL '+message);};
const pass=label=>{tests++;console.log('PASS '+label);};
async function mustDeny(sql,args,contains){
 await owner.query('SAVEPOINT negative_case');
 try{
   await owner.query(sql,args);
   throw Error('UNEXPECTED_SUCCESS_'+contains);
 }catch(e){
   if(String(e.message).startsWith('UNEXPECTED_SUCCESS_'))throw e;
   ok(String(e.message).includes(contains),'expected '+contains+', got '+String(e.message));
 }finally{
   await owner.query('ROLLBACK TO SAVEPOINT negative_case');
   await owner.query('RELEASE SAVEPOINT negative_case');
 }
}
try{
 await owner.connect();await owner.query('BEGIN');
 const user=(await owner.query(
   "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,'Pharmacy QA Owner','!QA_ONLY!',now()) RETURNING id",
   ['pharmacy-mus4-'+rnd()+'@example.invalid'])).rows[0].id;
 const shop=(await owner.query(
   "INSERT INTO shops(slug,name,owner_user_id,active_until) VALUES($1,'Pharmacy QA', $2, now()+interval '30 days') RETURNING id",
   ['mus4pharmacy-'+rnd(),user])).rows[0].id;
 const peer=(await owner.query(
   "INSERT INTO shops(slug,name,owner_user_id,active_until) VALUES($1,'Other Pharmacy QA', $2, now()+interval '30 days') RETURNING id",
   ['mus4other-'+rnd(),user])).rows[0].id;
 await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,user]);
 await owner.query('SELECT set_config($1,$2,true)',['app.shop_id',shop]);
 const product=(await owner.query(
   "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,unit_code,track_stock,stock_on_hand) VALUES($1,'Synthetic OTC Medicine',$2,1500,'PCS',true,0) RETURNING id",
   [shop,'P04-'+rnd()])).rows[0].id;
 // Nobody can activate an imported HMS/MedEx product without independent global
 // review, even if the product has a medicine-like name or an Owner account.
 await mustDeny(
   `INSERT INTO pharmacy_product_controls
     (shop_id,product_id,legal_class,regulatory_reference,regulatory_verified_by,
      regulatory_verified_at,enabled,approved_by,approved_at)
     VALUES($1,$2,'OTC','SYNTHETIC-QA-NOT-REAL-DGDA',$3,now(),true,$3,now())`,
   [shop,product,user],'PHARMACY_ACTIVATION_NOT_APPROVED');
 pass('independent_global_approval_required');
 await owner.query('UPDATE pharmacy_global_authority SET approved=true,approved_by=$1,approved_at=now() WHERE singleton_id=1',[user]);
 await owner.query(
   `INSERT INTO pharmacy_product_controls
     (shop_id,product_id,legal_class,regulatory_reference,regulatory_verified_by,
      regulatory_verified_at,enabled,approved_by,approved_at)
     VALUES($1,$2,'OTC','SYNTHETIC-QA-NOT-REAL-DGDA',$3,now(),true,$3,now())`,
   [shop,product,user]);
 await owner.query(
   "INSERT INTO pharmacy_operator_approvals(shop_id,user_id,verified_by,active) VALUES($1,$2,$2,true)",[shop,user]);
 pass('OTC_control_and_authorized_operator');
 const oldest=(await owner.query(
  `INSERT INTO pharmacy_batches
   (shop_id,product_id,batch_number,expires_on,evidence_reference,created_by)
   VALUES($1,$2,'LOT-OLD',CURRENT_DATE+30,$3,$4) RETURNING id`,
  [shop,product,'RECEIPT-OLD-'+rnd(),user])).rows[0].id;
 const newer=(await owner.query(
  `INSERT INTO pharmacy_batches
   (shop_id,product_id,batch_number,expires_on,evidence_reference,created_by)
   VALUES($1,$2,'LOT-NEW',CURRENT_DATE+60,$3,$4) RETURNING id`,
  [shop,product,'RECEIPT-NEW-'+rnd(),user])).rows[0].id;
 await mustDeny(
  `INSERT INTO pharmacy_batches(shop_id,product_id,batch_number,expires_on,
    evidence_reference,created_by,saleable_pieces)
   VALUES($1,$2,'FORGED',CURRENT_DATE+60,$3,$4,100)`,
  [shop,product,'FORGED-RECEIPT-'+rnd(),user],
  'PHARMACY_BATCH_OPENING_STOCK_FORBIDDEN');
 pass('opening_batch_forgery_blocked');
 async function receive(batch,qty,before){
  await owner.query("SELECT set_config('app.pharmacy_receiving_batch',$1,true)",[batch]);
  const updated=await owner.query(
    'UPDATE catalog_products SET stock_on_hand=stock_on_hand+$3 WHERE shop_id=$1 AND id=$2 RETURNING stock_on_hand',
    [shop,product,qty]);
  ok(Number(updated.rows[0].stock_on_hand)===before+qty,'canonical receive');
  const movement=await owner.query(
    `INSERT INTO stock_movements
     (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason)
     VALUES($1,$2,$3,'IN',$4,$5,$6,'Recorded original pharmacy batch receiving')
     RETURNING id`,
    [shop,product,user,qty,before,before+qty]);
  await owner.query("SELECT set_config('app.pharmacy_receiving_batch','',true)");
  return movement.rows[0].id;
 }
 await mustDeny(
  `INSERT INTO stock_movements
   (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason)
   VALUES($1,$2,$3,'IN',1,0,1,'No original batch receipt')`,
  [shop,product,user],'PHARMACY_DOCUMENTED_BATCH_RECEIPT_REQUIRED');
 await receive(oldest,12,0);
 await receive(newer,6,12);
 const initial=await owner.query(
  `SELECT batch_number,saleable_pieces::int AS saleable,quarantined_pieces::int AS quarantine
    FROM pharmacy_batches WHERE shop_id=$1 AND product_id=$2 ORDER BY expires_on,id`,
  [shop,product]);
 ok(initial.rows.length===2&&initial.rows[0].saleable===12&&
    initial.rows[1].saleable===6,'two separately sourced lots');
 pass('batch_receiving_uses_only_canonical_stock_movement');
 const invoice=(await owner.query(
  `INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor)
   VALUES($1,30001,$2,22500,22500) RETURNING id`,
  [shop,user])).rows[0].id;
 const line=(await owner.query(
  `INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,
    unit_price_minor,total_minor,product_id)
   VALUES($1,$2,1,'Synthetic OTC Medicine',15,1500,22500,$3) RETURNING id`,
  [shop,invoice,product])).rows[0].id;
 await owner.query('UPDATE catalog_products SET stock_on_hand=3 WHERE shop_id=$1 AND id=$2',
  [shop,product]);
 const sale=(await owner.query(
  `INSERT INTO stock_movements
   (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,
     after_pieces,reason,invoice_line_id)
   VALUES($1,$2,$3,'SALE',-15,18,3,'Authorized synthetic OTC dispensing',$4)
   RETURNING id`,[shop,product,user,line])).rows[0].id;
 const after=await owner.query(
  `SELECT batch_number,saleable_pieces::int AS saleable FROM pharmacy_batches
   WHERE shop_id=$1 AND product_id=$2 ORDER BY expires_on,id`,[shop,product]);
 ok(after.rows[0].saleable===0&&after.rows[1].saleable===3,'12 oldest then 3 newest');
 const events=await owner.query(
  `SELECT batch_id,pieces::int FROM pharmacy_batch_events
   WHERE shop_id=$1 AND stock_movement_id=$2 AND kind='SALE' ORDER BY pieces DESC`,
  [shop,sale]);
 ok(events.rows.length===2&&events.rows[0].pieces===12&&events.rows[1].pieces===3,
   'sale-source movements bound to exact batches');
 pass('FEFO_consumption_original_lots_immutable_sale_source');
 const untrustedUser=(await owner.query(
   "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,'Unapproved dispenser','!QA_ONLY!',now()) RETURNING id",
   ['mus4-untrusted-'+rnd()+'@example.invalid'])).rows[0].id;
 await owner.query(
   "INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",
   [shop,untrustedUser]);
 const badInvoice=(await owner.query(
   `INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor)
      VALUES($1,30002,$2,1500,1500) RETURNING id`,
   [shop,untrustedUser])).rows[0].id;
 const badLine=(await owner.query(
   `INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id)
      VALUES($1,$2,1,'Synthetic OTC Medicine',1,1500,1500,$3) RETURNING id`,
   [shop,badInvoice,product])).rows[0].id;
 await mustDeny(
  `INSERT INTO stock_movements
   (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id)
   VALUES($1,$2,$3,'SALE',-1,3,2,'Unsafe cashier dispensing',$4)`,
  [shop,product,untrustedUser,badLine],'PHARMACY_DISPENSER_NOT_AUTHORIZED');
 pass('unapproved_operator_fails_without_stock_mutation');
 await owner.query('UPDATE catalog_products SET stock_on_hand=18 WHERE shop_id=$1 AND id=$2',
   [shop,product]);
 const refund=(await owner.query(
  `INSERT INTO stock_movements
   (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,
    after_pieces,reason,invoice_line_id,reverses_id)
   VALUES($1,$2,$3,'REFUND',15,3,18,'Inspected synthetic return quarantine',$4,$5)
   RETURNING id`,
   [shop,product,user,line,sale])).rows[0].id;
 const afterRefund=await owner.query(
  `SELECT saleable_pieces::int AS saleable,quarantined_pieces::int AS quarantine
   FROM pharmacy_batches WHERE shop_id=$1 AND product_id=$2 ORDER BY expires_on,id`,
  [shop,product]);
 ok(afterRefund.rows[0].quarantine===12&&afterRefund.rows[1].quarantine===3&&
    afterRefund.rows[1].saleable===3,'original batch positions retained for return');
 const quarantine=await owner.query(
  `SELECT COALESCE(SUM(pieces),0)::int AS amount FROM pharmacy_batch_events
   WHERE shop_id=$1 AND stock_movement_id=$2 AND kind='QUARANTINE_RETURN'`,
  [shop,refund]);
 ok(quarantine.rows[0].amount===15,'return remains non-saleable');
 pass('full_refund_quarantines_each_original_lot_not_oldest_stock');
 const shortInvoice=(await owner.query(
   `INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor)
      VALUES($1,30003,$2,6000,6000) RETURNING id`,[shop,user])).rows[0].id;
 const shortLine=(await owner.query(
   `INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id)
      VALUES($1,$2,1,'Synthetic OTC Medicine',4,1500,6000,$3) RETURNING id`,
   [shop,shortInvoice,product])).rows[0].id;
 await mustDeny(
  `INSERT INTO stock_movements
   (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id)
   VALUES($1,$2,$3,'SALE',-4,18,14,'Insufficient saleable lot despite physical stock',$4)`,
  [shop,product,user,shortLine],'PHARMACY_FEFO_BATCH_SHORTFALL');
 pass('quarantine_cannot_be_dispensed_as_saleable');
 await owner.query('SAVEPOINT parity');
 try{
   await owner.query('UPDATE catalog_products SET stock_on_hand=19 WHERE shop_id=$1 AND id=$2',
    [shop,product]);
   await owner.query('SET CONSTRAINTS ALL IMMEDIATE');
   throw Error('UNEXPECTED_PARITY_SUCCESS');
 }catch(e){
   if(String(e.message).includes('UNEXPECTED_PARITY_SUCCESS'))throw e;
   ok(String(e.message).includes('PHARMACY_BATCH_CANONICAL_STOCK_DRIFT'),
     'deferred physical-stock and lot conservation');
 }finally{
   await owner.query('ROLLBACK TO SAVEPOINT parity');
   await owner.query('RELEASE SAVEPOINT parity');
 }
 pass('direct_canonical_stock_change_cannot_escape_batch_parity');
 await owner.query('SET LOCAL ROLE ozzyl_app');
 await owner.query('SELECT set_config($1,$2,true)',['app.shop_id',peer]);
 const unrelated=await owner.query(
  'SELECT id FROM pharmacy_batches WHERE shop_id=$1',[shop]);
 ok(unrelated.rows.length===0,'FORCE RLS must hide other shop batches');
 await owner.query('RESET ROLE');
 await owner.query('SELECT set_config($1,$2,true)',['app.shop_id',shop]);
 pass('FORCE_RLS_cross_shop_batch_isolation');
 const totals=(await owner.query(
  `SELECT COALESCE(SUM(saleable_pieces+quarantined_pieces),0)::int AS total
   FROM pharmacy_batches WHERE shop_id=$1 AND product_id=$2`,
  [shop,product])).rows[0].total;
 const physical=(await owner.query(
  'SELECT stock_on_hand::int AS n FROM catalog_products WHERE shop_id=$1 AND id=$2',
  [shop,product])).rows[0].n;
 ok(totals===18&&totals===physical,'canonical and lot count fully conserved');
 pass('single_physical_stock_no_parallel_mutation');
 console.log(JSON.stringify({status:'MUS04_PHARMACY_BATCH_PG18_PASS',tests}));

}catch(error){
 console.error('MUS04_PHARMACY_PG18_FAIL',String(error.code??'ERROR'),
  String(error.message??error).slice(0,2200));
 process.exitCode=1;
}finally{
 await owner.query('ROLLBACK').catch(()=>{});
 await owner.end().catch(()=>{});
}
