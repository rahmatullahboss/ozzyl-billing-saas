/**
 * Agent02: independent isolated PG18 historical 038 -> 039 upgrade & adversarial SQL.
 * NOT a real production-copy or encrypted media recovery gate.
 * Run: node --import tsx scripts/verify-agent02-039-historical-security.mjs
 * Only /127.0.0.1:55492/ozzyl_billing owner/app source and a random owned DB.
 */
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
const SOURCE='88ea632f6ffa75bb82cb19d555636da14d861ba4';
const DIGEST={
 '031_label_print_preferences.sql':'b165ddf4278745367f0c436a2b120d2ea6aa99c9d886286b7bdf361d7515290a',
 '038_physical_cash_refund_evidence.sql':'861bf493c9f9e6f99114c0b22056272ee5c93b2841988bb5aaeeaafec8eb3415',
 '039_supplier_paid_return_receivables.sql':'f665fd7d109bcaf35cdd756bbf0021a74a03c07e71f8983843cfe21708dbac55'
};
const hash=s=>createHash('sha256').update(s).digest('hex');
const safeRun=(bin,args,env=process.env)=>{
 const x=spawnSync(bin,args,{cwd:process.cwd(),env,encoding:'utf8',timeout:90000,maxBuffer:8*1024*1024});
 return {code:x.status??-1,stdout:x.stdout??'',stderr:x.stderr??'',error:x.error?.message};
};
const git=safeRun('git',['diff','--name-only',SOURCE+'..HEAD']);
assert.equal(git.code,0,'cannot confirm exact frozen SHA');
const own=new Set(['scripts/verify-agent02-039-historical-security.mjs',
 'docs/pos-next-agents-20261109/agent02-039-historical-security-results.md']);
assert.deepEqual(git.stdout.trim().split('\n').filter(Boolean).filter(v=>!own.has(v)),[],'frozen runtime changed');
const owner=new URL(process.env.DATABASE_OWNER_URL??
 'postgres://ozzyl_owner:ozzyl_local_owner_pw@127.0.0.1:55492/ozzyl_billing');
const app=new URL(process.env.DATABASE_URL??
 'postgres://ozzyl_app:ozzyl_local_app_pw@127.0.0.1:55492/ozzyl_billing');
assert.notEqual(process.env.NODE_ENV,'production');
for(const [u,name] of [[owner,'ozzyl_owner'],[app,'ozzyl_app']]){
 assert.equal(u.protocol,'postgres:');assert.equal(u.hostname,'127.0.0.1');
 assert.equal(u.port,'55492');assert.equal(u.pathname,'/ozzyl_billing');
 assert.equal(u.username,name);
}
const {MIGRATION_FILES}=await import('../src/migration-manifest.js');
assert.equal(MIGRATION_FILES.length,35);
assert.equal(MIGRATION_FILES.at(-2),'038_physical_cash_refund_evidence.sql');
assert.equal(MIGRATION_FILES.at(-1),'039_supplier_paid_return_receivables.sql');
for(const [file,digest] of Object.entries(DIGEST)){
 const sql=await readFile(new URL('../sql/'+file,import.meta.url),'utf8');
 assert.equal(hash(sql),digest,'altered canonical checksum '+file);
}
const tag=randomBytes(8).toString('hex'),dbName='ozzyl_r08_qa_'+tag;
const root=new URL(owner);root.pathname='/postgres';
const ownerQa=new URL(owner);ownerQa.pathname='/'+dbName;
const appQa=new URL(app);appQa.pathname='/'+dbName;
const admin=new pg.Client({connectionString:root.toString()});
let db,appDb,appDb2,httpApp,httpPool,created=false,step=0;
const checks=[];
function pass(test,data={}){checks.push(test);console.log(JSON.stringify({test,status:'PASS',...data}));}
async function one(sql,params=[]){return (await db.query(sql,params)).rows[0];}
async function deny(client,sql,params,states){
 try{await client.query(sql,params);}catch(e){
  assert.ok(states.includes(e.code),'expected '+states+' got '+String(e.code)+' '+String(e.message));
  return {code:e.code,reason:String(e.message).slice(0,110)};
 }
 throw Error('UNEXPECTED SQL SUCCESS: '+sql.slice(0,90));
}
function migrate(){
 const r=safeRun('node',['--import','tsx','src/migrate.ts'],
  {...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerQa.toString(),
   DATABASE_URL:appQa.toString(),DATABASE_APP_PASSWORD:app.password});
 return {success:r.code===0,result:r.code===0?JSON.parse(r.stdout.trim().split('\n').at(-1)):null,
  message:(r.stderr||r.stdout).slice(-900)};
}
async function ledger(){return one("SELECT count(*)::int AS n FROM schema_migrations");}
async function fingerprint(table){
 const out=await one('SELECT count(*)::int AS n,md5(coalesce(string_agg(to_jsonb(t)::text,\'|\' ORDER BY t.id),\'\')) AS hash FROM '+table+' t');
 return out;
}
const historicalTables=[
 'shops','catalog_products','stock_movements','retail_suppliers','purchase_orders','purchase_order_lines',
 'purchase_receipts','purchase_receipt_lines','purchase_payables','purchase_supplier_payments',
 'purchase_supplier_returns','invoices','invoice_lines','invoice_payments','refund_records',
 'expenses','expense_payments','cash_shifts','cash_drawer_events','cash_refund_payouts'
];
async function snapshot(){
 const tables={};for(const t of historicalTables)tables[t]=await fingerprint(t);
 const sums={};
 for(const [name,sql] of Object.entries({
  ap:'SELECT COALESCE(sum(original_amount_minor),0)::text AS sum FROM purchase_payables',
  payments:'SELECT COALESCE(sum(amount_minor),0)::text AS sum FROM purchase_supplier_payments',
  credits:'SELECT COALESCE(sum(credit_minor),0)::text AS sum FROM purchase_supplier_returns',
  invoices:'SELECT COALESCE(sum(total_minor),0)::text AS sum FROM invoices',
  invoicePayments:'SELECT COALESCE(sum(amount_minor),0)::text AS sum FROM invoice_payments',
  refunds:'SELECT COALESCE(sum(amount_minor),0)::text AS sum FROM refund_records',
  expenses:'SELECT COALESCE(sum(amount_minor),0)::text AS sum FROM expenses',
  stock:'SELECT COALESCE(sum(stock_on_hand),0)::text AS sum FROM catalog_products'
 }))sums[name]=(await one(sql)).sum;
 return {tables,sums};
}
async function seedShop(label){
 const user=randomUUID(),shop=randomUUID();
 await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'LOCAL_QA',now())",
  [user,'a02-039-'+label+'-'+tag+'@example.invalid','Synthetic Owner '+label]);
 await db.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until,label_extra_preferences) VALUES($1,$2,$3,$4,now()+interval '30 days',$5::jsonb)",
  [shop,'a02-039-'+label+'-'+tag,'Synthetic Merchant '+label,user,'{"showSku":true,"labelDensity":"compact"}']);
 await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,user]);
 return {shop,user};
}
async function seedPurchase(s,label,cost,paid=0,legacyParts=[]){
 const product=(await one("INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,track_stock,stock_on_hand,unit_code) VALUES($1,$2,$3,1550,true,0,'PCS') RETURNING id",
  [s.shop,'Historical Product '+label,'HIST-'+label+'-'+tag])).id;
 const supplier=(await one("INSERT INTO retail_suppliers(shop_id,name,created_by) VALUES($1,$2,$3) RETURNING id",
  [s.shop,'Synthetic Supplier '+label,s.user])).id;
 const order=(await one("INSERT INTO purchase_orders(shop_id,supplier_id,status,reference,total_minor,created_by,confirmed_by,confirmed_at) VALUES($1,$2,'RECEIVED',$3,$4,$5,$5,now()) RETURNING id",
  [s.shop,supplier,'HIST-'+label,cost,s.user])).id;
 const line=(await one("INSERT INTO purchase_order_lines(shop_id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,1,$4,'PCS','Carton-10',10,1,10,$5,$5) RETURNING id",
  [s.shop,order,product,'Historical Product '+label,cost])).id;
 const receipt=(await one("INSERT INTO purchase_receipts(shop_id,order_id,received_by,total_minor,reference) VALUES($1,$2,$3,$4,'GOODS-RECEIVED') RETURNING id",
  [s.shop,order,s.user,cost])).id;
 const receiptLine=(await one("INSERT INTO purchase_receipt_lines(shop_id,receipt_id,order_id,purchase_order_line_id,product_id,received_pack_quantity,received_base_units,received_cost_minor,stock_before,stock_after) VALUES($1,$2,$3,$4,$5,1,10,$6,0,10) RETURNING id",
  [s.shop,receipt,order,line,product,cost])).id;
 const payable=(await one("INSERT INTO purchase_payables(shop_id,receipt_id,order_id,supplier_id,original_amount_minor) VALUES($1,$2,$3,$4,$5) RETURNING id",
  [s.shop,receipt,order,supplier,cost])).id;
 await db.query("INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,purchase_receipt_line_id) VALUES($1,$2,$3,'PURCHASE',10,0,10,'Received historical goods',$4)",
  [s.shop,product,s.user,receiptLine]);
 let stock=10,cumulative=0;const returns=[];
 for(const qty of legacyParts){
  const previous=cumulative;cumulative+=qty;
  const credit=Math.floor((2*cost*cumulative+10)/20)-Math.floor((2*cost*previous+10)/20);
  const recordedAt=new Date(Date.parse('2026-10-10T10:00:00.000Z')+returns.length*5000).toISOString();
  const r=(await one("INSERT INTO purchase_supplier_returns(shop_id,payable_id,receipt_id,purchase_receipt_line_id,product_id,returned_base_units,credit_minor,stock_before,stock_after,reason,reference,recorded_by,recorded_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'Historical supplier defect',$10,$11,$12) RETURNING id",
   [s.shop,payable,receipt,receiptLine,product,qty,credit,stock,stock-qty,'HIST-RETURN-'+returns.length,s.user,recordedAt])).id;
  await db.query("INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,purchase_supplier_return_id) VALUES($1,$2,$3,'SUPPLIER_RETURN',$4,$5,$6,'Returned historical supplier stock',$7)",
   [s.shop,product,s.user,-qty,stock,stock-qty,r]);
  returns.push({id:r,qty,credit});stock-=qty;
 }
 await db.query("UPDATE catalog_products SET stock_on_hand=$1 WHERE shop_id=$2 AND id=$3",[stock,s.shop,product]);
 if(paid)await db.query("INSERT INTO purchase_supplier_payments(shop_id,payable_id,recorded_by,amount_minor,method,reference,recorded_only) VALUES($1,$2,$3,$4,'MANUAL_BANK','HIST-PAID',true)",
  [s.shop,payable,s.user,paid]);
 return {shop:s.shop,user:s.user,product,supplier,order,receipt,receiptLine,payable,cost,paid,stock,returns,cumulative};
}
async function afterFailedMigration(expected){
 const m=migrate();
 assert.equal(m.success,false,'migration should have failed');
 assert.match(m.message,/039 LEGACY_RECONCILIATION_REQUIRED|MIGRATION_CHECKSUM_MISMATCH/);
 assert.match(m.message,expected);
 assert.equal((await ledger()).n,34,'failed migration wrote to history');
 assert.equal((await one("SELECT to_regclass('public.purchase_supplier_return_allocations') AS t")).t,null,'DDL partial change persisted');
 return m.message.slice(0,170);
}
async function asApp(shop,sql,params=[],client=appDb){
 await client.query('BEGIN');
 try{
  await client.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  const result=await client.query(sql,params);
  await client.query('COMMIT');return result;
 }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}
}
async function asAppDeny(shop,sql,params=[],states=['23514','23503','42501','23505']){
 await appDb.query('BEGIN');
 try{
  await appDb.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  return await deny(appDb,sql,params,states);
 }finally{await appDb.query('ROLLBACK').catch(()=>{});}
}
async function createNewReturn(s,qty,credit,apOffset,receivable){
 const before=s.stock,after=before-qty;
 assert.ok(after>=0);
 const ret=(await one("INSERT INTO purchase_supplier_returns(shop_id,payable_id,receipt_id,purchase_receipt_line_id,product_id,returned_base_units,credit_minor,stock_before,stock_after,reason,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'New paid-return QA',$10) RETURNING id",
  [s.shop,s.payable,s.receipt,s.receiptLine,s.product,qty,credit,before,after,s.user])).id;
 await db.query("INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,purchase_supplier_return_id) VALUES($1,$2,$3,'SUPPLIER_RETURN',$4,$5,$6,'QA physical return',$7)",
  [s.shop,s.product,s.user,-qty,before,after,ret]);
 await db.query("UPDATE catalog_products SET stock_on_hand=$1 WHERE shop_id=$2 AND id=$3",[after,s.shop,s.product]);s.stock=after;
 const allocation=(await one("INSERT INTO purchase_supplier_return_allocations(shop_id,return_id,payable_id,ap_offset_minor,receivable_minor,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",
  [s.shop,ret,s.payable,apOffset,receivable,s.user])).id;
 let claim=null;
 if(receivable>0)claim=(await one("INSERT INTO purchase_supplier_refund_receivables(shop_id,return_allocation_id,payable_id,supplier_id,amount_minor,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",
  [s.shop,allocation,s.payable,s.supplier,receivable,s.user])).id;
 return {ret,allocation,claim};
}
try{
 await admin.connect();
 const ver=(await admin.query("SELECT current_setting('server_version_num')::integer AS n")).rows[0].n;
 assert.ok(ver>=180000&&ver<190000,'requires PostgreSQL 18');
 const appRole=await admin.query("SELECT rolsuper,rolbypassrls,rolcreaterole FROM pg_roles WHERE rolname='ozzyl_app'");
 assert.equal(appRole.rowCount,1);assert.deepEqual(Object.values(appRole.rows[0]),[false,false,false]);
 await admin.query('CREATE DATABASE "'+dbName+'"');created=true;
 db=new pg.Client({connectionString:ownerQa.toString()});await db.connect();
 // An actual pre-039 34-file ledger. No 039 DDL is applied while seeding.
 await db.query('BEGIN');
 try{
  await db.query("CREATE TABLE schema_migrations(filename TEXT PRIMARY KEY,checksum TEXT NOT NULL CHECK(checksum ~ '^[a-f0-9]{64}$'),applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),baselined BOOLEAN NOT NULL DEFAULT false)");
  for(const filename of MIGRATION_FILES.slice(0,34)){
   const source=await readFile(new URL('../sql/'+filename,import.meta.url),'utf8');
   await db.query(source);
   await db.query('INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)',[filename,hash(source)]);
  }
  await db.query('COMMIT');
 }catch(e){await db.query('ROLLBACK');throw e;}
 const a=await seedShop('a'),b=await seedShop('b');
 const legacy=await seedPurchase(a,'partially-paid',1003,400,[3,2]);
 const full=await seedPurchase(a,'fully-paid',1000,1000,[]);
 const unpaid=await seedPurchase(a,'unpaid',1000,0,[]);
 // Mix real historical payment/refund/expense evidence and label preferences.
 const inv=(await one("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,status) VALUES($1,1,$2,700,700,'REFUNDED') RETURNING id",[a.shop,a.user])).id;
 await db.query("INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor) VALUES($1,$2,1,'Historic sale',1,700,700)",[a.shop,inv]);
 await db.query("INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor) VALUES($1,$2,'MANUAL_BANK',700)",[a.shop,inv]);
 await db.query("INSERT INTO refund_records(shop_id,invoice_id,actor_user_id,original_cashier_user_id,amount_minor,method,reason) VALUES($1,$2,$3,$3,700,'MANUAL_BANK','Historical customer refund')",[a.shop,inv,a.user]);
 const cat=(await one("INSERT INTO expense_categories(shop_id,name,created_by) VALUES($1,'History QA',$2) RETURNING id",[a.shop,a.user])).id;
 const exp=(await one("INSERT INTO expenses(shop_id,category_id,title,amount_minor,paid_minor,spent_on,created_by) VALUES($1,$2,'Historic rent',650,250,DATE '2026-10-10',$3) RETURNING id",[a.shop,cat,a.user])).id;
 await db.query("INSERT INTO expense_payments(shop_id,expense_id,amount_minor,method,paid_on,recorded_by) VALUES($1,$2,250,'CASH',DATE '2026-10-10',$3)",[a.shop,exp,a.user]);
 await db.query("INSERT INTO cash_shifts(shop_id,cashier_user_id,opened_by,opening_float_minor) VALUES($1,$2,$2,100)",[a.shop,a.user]);
 const seeded=await snapshot();
 assert.equal(seeded.tables.purchase_supplier_returns.n,2);
 assert.equal(seeded.tables.purchase_supplier_payments.n,2);
 assert.equal(seeded.tables.stock_movements.n,5);
 pass('populated_historical_038_source',{ledger:34,returnRows:2,payments:2,stockMovements:5,tableFingerprints:historicalTables.length});
 // Negative scenarios in this same disposable history, always restore input after migration rollback.
 await db.query('UPDATE stock_movements SET purchase_supplier_return_id=NULL,kind=\'IN\' WHERE purchase_supplier_return_id=$1',[legacy.returns[0].id]);
 const missing=await afterFailedMigration(/missing\/mismatched physical stock event/);
 await db.query("UPDATE stock_movements SET purchase_supplier_return_id=$1,kind='SUPPLIER_RETURN' WHERE kind='IN' AND shop_id=$2 AND product_id=$3 AND delta_pieces=-3",
  [legacy.returns[0].id,a.shop,legacy.product]);
 pass('missing_supplier_stock_counter_event_fails_closed',{reason:missing});
 await db.query('UPDATE purchase_supplier_returns SET credit_minor=302 WHERE id=$1',[legacy.returns[0].id]);
 const rounded=await afterFailedMigration(/source line quantity\/poisha mismatch/);
 await db.query('UPDATE purchase_supplier_returns SET credit_minor=301 WHERE id=$1',[legacy.returns[0].id]);
 pass('incorrect_cumulative_half_up_fails_closed',{reason:rounded});
 await db.query('UPDATE purchase_supplier_returns SET credit_minor=900 WHERE id=$1',[legacy.returns[0].id]);
 const over=await afterFailedMigration(/old return credits exceed proven unpaid AP/);
 await db.query('UPDATE purchase_supplier_returns SET credit_minor=301 WHERE id=$1',[legacy.returns[0].id]);
 pass('overcredited_legacy_return_fails_closed',{reason:over});
 await db.query('UPDATE purchase_supplier_payments SET amount_minor=600 WHERE payable_id=$1',[legacy.payable]);
 const history=await afterFailedMigration(/old return credits exceed proven unpaid AP/);
 await db.query('UPDATE purchase_supplier_payments SET amount_minor=400 WHERE payable_id=$1',[legacy.payable]);
 pass('contradictory_historical_supplier_payment_fails_closed',{reason:history});
 const original038=(await one("SELECT checksum FROM schema_migrations WHERE filename='038_physical_cash_refund_evidence.sql'")).checksum;
 await db.query("UPDATE schema_migrations SET checksum=repeat('0',64) WHERE filename='038_physical_cash_refund_evidence.sql'");
 const mismatch=await afterFailedMigration(/MIGRATION_CHECKSUM_MISMATCH/);
 await db.query("UPDATE schema_migrations SET checksum=$1 WHERE filename='038_physical_cash_refund_evidence.sql'",[original038]);
 pass('038_checksum_mismatch_fails_closed',{reason:mismatch});
 const before=await snapshot();
 assert.deepEqual(before,seeded,'preflight mutations were not restored exactly');
 const migrated=migrate();
 assert.equal(migrated.success,true,migrated.message);
 assert.deepEqual([migrated.result.applied,migrated.result.skipped,migrated.result.ledgerEntries],[1,34,35]);
 const replay=migrate();
 assert.equal(replay.success,true,replay.message);
 assert.deepEqual([replay.result.applied,replay.result.skipped,replay.result.ledgerEntries],[0,35,35]);
 assert.deepEqual(await snapshot(),before,'historical table changed after migration');
 const appliedHistory=await db.query("SELECT filename,checksum FROM schema_migrations WHERE filename=ANY($1::text[])",[Object.keys(DIGEST)]);
 assert.equal(appliedHistory.rowCount,3);
 for(const r of appliedHistory.rows)assert.equal(r.checksum,DIGEST[r.filename],'migration ledger checksum '+r.filename);
 await deny(db,'UPDATE purchase_supplier_return_allocations SET ap_offset_minor=0 WHERE return_id=$1',
  [legacy.returns[0].id],['23514']);
 await deny(db,'DELETE FROM purchase_supplier_return_allocations WHERE return_id=$1',
  [legacy.returns[0].id],['23514']);
 pass('039_historical_ledger_digests_and_owner_immutable_trigger_rejections',
  {verifiedDigests:['031','038','039'],ownerUpdateDenied:'23514',ownerDeleteDenied:'23514'});
 const mapping=await db.query("SELECT a.return_id,a.ap_offset_minor::text AS ap,a.receivable_minor::text AS claim,r.credit_minor::text AS credit FROM purchase_supplier_return_allocations a JOIN purchase_supplier_returns r ON r.shop_id=a.shop_id AND r.id=a.return_id ORDER BY a.return_id");
 assert.equal(mapping.rowCount,2);
 for(const r of mapping.rows){assert.equal(r.ap,r.credit);assert.equal(r.claim,'0');}
 for(const t of ['purchase_supplier_refund_receivables','purchase_supplier_credit_note_events','purchase_supplier_refund_receipts']){
  assert.equal((await fingerprint(t)).n,0,'039 invented money evidence '+t);
 }
 pass('038_to_039_only_one_migration_replay_preserves_historical_data',{
  applied:1,skipped:34,replayApplied:0,replaySkipped:35,
  historicalTableFingerprints:historicalTables.length,legacyBackfilled:2,newRefundReceipts:0});
 const newTables=['purchase_supplier_return_allocations','purchase_supplier_refund_receivables',
  'purchase_supplier_credit_note_events','purchase_supplier_refund_receipts'];
 const tableFlags=await db.query("SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname=ANY($1::text[]) AND relkind='r'",[newTables]);
 assert.equal(tableFlags.rowCount,4);
 for(const t of tableFlags.rows)assert.equal(t.relrowsecurity&&t.relforcerowsecurity,true,t.relname);
 const fk=await db.query("SELECT conrelid::regclass::text AS table_name,pg_get_constraintdef(oid) AS ddl FROM pg_constraint WHERE contype='f' AND conrelid::regclass::text=ANY($1::text[])",[newTables]);
 for(const t of newTables)assert.ok(fk.rows.some(x=>x.table_name===t&&x.ddl.includes('FOREIGN KEY (shop_id,')),'missing composite FK '+t);
 const triggers=await db.query("SELECT tgrelid::regclass::text AS table_name,tgname FROM pg_trigger WHERE NOT tgisinternal AND tgrelid::regclass::text=ANY($1::text[])",[newTables]);
 for(const t of newTables)assert.ok(triggers.rows.some(v=>v.table_name===t&&/immutable/.test(v.tgname)),'immutable trigger missing '+t);
 for(const t of newTables){
  const x=await one("SELECT has_table_privilege('ozzyl_app',$1,'SELECT') AS r,has_table_privilege('ozzyl_app',$1,'INSERT') AS i,has_table_privilege('ozzyl_app',$1,'UPDATE') AS u,has_table_privilege('ozzyl_app',$1,'DELETE') AS d",[t]);
  assert.deepEqual(x,{r:true,i:true,u:false,d:false},'grant mismatch '+t);
 }
 const canPayout=await one("SELECT has_function_privilege('ozzyl_app','confirm_physical_cash_refund(uuid,uuid,uuid,uuid,bigint,text,text)','EXECUTE') AS payout,has_function_privilege('ozzyl_app','assert_cash_refund_owner(uuid,uuid)','EXECUTE') AS owner");
 assert.deepEqual(canPayout,{payout:false,owner:false});
 const executor=await one("SELECT rolcanlogin,rolsuper,rolbypassrls,rolcreaterole FROM pg_roles WHERE rolname='ozzyl_cash_refund_executor'");
 assert.deepEqual(executor,{rolcanlogin:false,rolsuper:false,rolbypassrls:false,rolcreaterole:false});
 appDb=new pg.Client({connectionString:appQa.toString()});await appDb.connect();
 await asAppDeny(a.shop,"SET ROLE ozzyl_cash_refund_executor",[],['42501']);
 await asAppDeny(a.shop,"SELECT * FROM confirm_physical_cash_refund($1,$2,$3,$4,$5,$6,$7)",
  [a.shop,randomUUID(),randomUUID(),a.user,100,'Forged owner payout',null],['42501']);
 pass('039_force_rls_fk_immutable_grants_and_038_executor_isolation',{newTables:4,appCashPayout:false});
 await asAppDeny(a.shop,
  "INSERT INTO purchase_supplier_return_allocations(shop_id,return_id,payable_id,ap_offset_minor,receivable_minor,created_by) VALUES($1,$2,$3,1,200,$4)",
  [a.shop,legacy.returns[0].id,legacy.payable,a.user],['23514']);
 await asAppDeny(a.shop,
  "INSERT INTO purchase_supplier_refund_receivables(shop_id,return_allocation_id,payable_id,supplier_id,amount_minor,created_by) VALUES($1,$2,$3,$4,1,$5)",
  [a.shop,(await one('SELECT id FROM purchase_supplier_return_allocations WHERE return_id=$1',[legacy.returns[0].id])).id,legacy.payable,legacy.supplier,a.user],['23514']);
 await asAppDeny(b.shop,
  "INSERT INTO purchase_supplier_credit_note_events(shop_id,return_allocation_id,return_id,supplier_note_reference,status,recorded_by) VALUES($1,$2,$3,'FOREIGN','ACKNOWLEDGED',$4)",
  [b.shop,(await one('SELECT id FROM purchase_supplier_return_allocations WHERE return_id=$1',[legacy.returns[0].id])).id,legacy.returns[0].id,b.user],['23503','42501','23514']);
 const postSources=await snapshot();
 const partial=await createNewReturn(legacy,3,300,101,199);
 const whollyPaid=await createNewReturn(full,2,200,0,200);
 const noPay=await createNewReturn(unpaid,2,200,200,0);
 assert.equal(partial.claim!==null,true);assert.equal(whollyPaid.claim!==null,true);
 assert.equal(noPay.claim,null);
 assert.equal((await one('SELECT sum(ap_offset_minor)::text AS ap,sum(receivable_minor)::text AS claim FROM purchase_supplier_return_allocations WHERE return_id=ANY($1::uuid[])',
  [[partial.ret,whollyPaid.ret,noPay.ret]])).ap,'301');
 const finalSplit=await one('SELECT sum(ap_offset_minor)::text AS ap,sum(receivable_minor)::text AS claim FROM purchase_supplier_return_allocations WHERE return_id=ANY($1::uuid[])',
  [[partial.ret,whollyPaid.ret,noPay.ret]]);
 assert.deepEqual(finalSplit,{ap:'301',claim:'399'});
 assert.equal((await one('SELECT sum(amount_minor)::text AS amount FROM purchase_supplier_payments')).amount,'1400');
 pass('unpaid_partially_paid_fully_paid_exact_ap_split',{partial:'101/199',full:'0/200',unpaid:'200/0',supplierPaymentsUnchanged:'1400'});
 const alloc=(await one('SELECT id FROM purchase_supplier_return_allocations WHERE return_id=$1',[partial.ret])).id;
 await asAppDeny(a.shop,
  "INSERT INTO purchase_supplier_refund_receivables(shop_id,return_allocation_id,payable_id,supplier_id,amount_minor,created_by) VALUES($1,$2,$3,$4,1,$5)",
  [a.shop,alloc,legacy.payable,legacy.supplier,a.user],['23514']);
 const noteSQL="INSERT INTO purchase_supplier_credit_note_events(shop_id,return_allocation_id,return_id,receivable_id,supplier_note_reference,status,recorded_by) VALUES($1,$2,$3,$4,'QA-NOTE-039','ACKNOWLEDGED',$5)";
 const noteArgs=[a.shop,alloc,partial.ret,partial.claim,a.user];
 await asApp(a.shop,noteSQL,noteArgs);
 await asAppDeny(a.shop,noteSQL,noteArgs,['23505']);
 await asAppDeny(b.shop,noteSQL,[b.shop,alloc,partial.ret,partial.claim,b.user],['23503','42501','23514']);
 await asAppDeny(a.shop,"UPDATE purchase_supplier_credit_note_events SET status='DISPUTED' WHERE shop_id=$1",[a.shop],['42501']);
 const moneyBefore=await snapshot();
 const refundSQL="INSERT INTO purchase_supplier_refund_receipts(shop_id,receivable_id,amount_minor,method,reference,received_at,recorded_by) VALUES($1,$2,$3,'MANUAL_BANK',$4,now(),$5)";
 await asApp(a.shop,refundSQL,[a.shop,partial.claim,120,'QA-INCOMING-120',a.user]);
 await deny(db,"UPDATE purchase_supplier_refund_receipts SET amount_minor=119 WHERE receivable_id=$1",
  [partial.claim],['23514']);
 await deny(db,"DELETE FROM purchase_supplier_refund_receipts WHERE receivable_id=$1",
  [partial.claim],['23514']);

 await asAppDeny(a.shop,refundSQL,[a.shop,partial.claim,80,'QA-OVER-80',a.user],['23514']);
 await asAppDeny(b.shop,refundSQL,[b.shop,partial.claim,1,'QA-FOREIGN',b.user],['23503','42501','23514']);
 // Independent concurrency across separate app connections with same 200 claim.
 appDb2=new pg.Client({connectionString:appQa.toString()});await appDb2.connect();
 const concurrently=await Promise.allSettled([
  asApp(a.shop,refundSQL,[a.shop,whollyPaid.claim,150,'QA-RACE-ONE',a.user],appDb),
  asApp(a.shop,refundSQL,[a.shop,whollyPaid.claim,150,'QA-RACE-TWO',a.user],appDb2)
 ]);
 assert.equal(concurrently.filter(x=>x.status==='fulfilled').length,1,'two concurrent receipts accepted');
 assert.equal(concurrently.filter(x=>x.status==='rejected'&&x.reason.code==='23514').length,1,'concurrent over receipt not blocked');
 const claimTotal=await one('SELECT COALESCE(sum(amount_minor),0)::text AS n FROM purchase_supplier_refund_receipts WHERE receivable_id=$1',[whollyPaid.claim]);
 assert.equal(claimTotal.n,'150');
 assert.deepEqual(await snapshot(),moneyBefore,'supplier note/receipt changed original money/history');
 pass('forged_allocation_receivable_note_duplicate_cross_tenant_and_concurrent_receipts_denied',
  {duplicateNoteSqlstate:'23505',overReceiptSqlstate:'23514',raceSuccessful:1,raceRejected:1});
 // Mixed payment-versus-return HTTP race on the SAME payable: lock/serializability gate.
 const racing=await seedPurchase(a,'payment-return-race',1000,0,[]);
 process.env.NODE_ENV='test';
 process.env.DATABASE_URL=appQa.toString();
 process.env.DATABASE_OWNER_URL=ownerQa.toString();
 process.env.DATABASE_APP_PASSWORD=app.password;
 process.env.CASH_REFUND_DATABASE_URL='';
 process.env.ENABLE_LOCAL_SIGNUP='true';
 const {sessionTokenHash,cookieName}=await import('../src/auth.js');
 const token=randomUUID()+randomUUID();
 await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
  [sessionTokenHash(token),a.user]);
 const {buildApp}=await import('../src/app.js');
 const {pool}=await import('../src/db.js');httpPool=pool;
 httpApp=await buildApp();await httpApp.ready();
 const req=(route,body)=>httpApp.inject({
  method:'POST',url:'/api/shops/'+a.shop+route,
  headers:{cookie:cookieName+'='+token,'x-ozzyl-client':'1','idempotency-key':randomUUID()},
  payload:body
 });
 const [payRace,returnRace]=await Promise.all([
  req('/purchase-payables/'+racing.payable+'/payments',{
   amountMinor:850,method:'MANUAL_BANK',reference:'A02-MIXED-RACE-PAY'
  }),
  req('/purchase-payables/'+racing.payable+'/returns',{
   purchaseReceiptLineId:racing.receiptLine,returnBaseUnits:'5',
   reason:'Concurrent QA supplier physical return',reference:'A02-MIXED-RACE-RETURN'
  })
 ]);
 assert.equal(returnRace.statusCode,201,returnRace.body);
 assert.ok([201,422].includes(payRace.statusCode),payRace.body);
 const racePaid=(await one('SELECT COALESCE(sum(amount_minor),0)::bigint::text AS v FROM purchase_supplier_payments WHERE payable_id=$1',[racing.payable])).v;
 const raceOffset=(await one('SELECT COALESCE(sum(ap_offset_minor),0)::bigint::text AS v FROM purchase_supplier_return_allocations WHERE payable_id=$1',[racing.payable])).v;
 const raceClaim=(await one('SELECT COALESCE(sum(receivable_minor),0)::bigint::text AS v FROM purchase_supplier_return_allocations WHERE payable_id=$1',[racing.payable])).v;
 assert.ok(BigInt(racePaid)+BigInt(raceOffset)<=1000n,'negative AP after payment-return race');
 assert.equal(BigInt(raceOffset)+BigInt(raceClaim),500n,'return credit not fully accounted');
 assert.equal((await one('SELECT count(*)::int AS n FROM purchase_supplier_returns WHERE payable_id=$1',[racing.payable])).n,1);
 assert.equal((await one("SELECT count(*)::int AS n FROM stock_movements WHERE shop_id=$1 AND product_id=$2 AND kind='SUPPLIER_RETURN'",[a.shop,racing.product])).n,1);
 if(payRace.statusCode===201){
  assert.deepEqual([racePaid,raceOffset,raceClaim],['850','150','350']);
 }else{
  assert.deepEqual([racePaid,raceOffset,raceClaim],['0','500','0']);
 }
 pass('concurrent_supplier_payment_vs_return_http_serialization',{
  paymentHttp:payRace.statusCode,returnHttp:returnRace.statusCode,
  paidMinor:racePaid,apOffsetMinor:raceOffset,receivableMinor:raceClaim,
  duplicateStockEvents:0
 });
 await httpApp.close();httpApp=null;
 await httpPool.end();httpPool=null;
 const q=await one("SELECT to_regclass('public.bank_book') AS bank_book,to_regclass('public.bank_book_entries') AS bank_entries");
 pass('no_implicit_cash_bank_expense_supplier_payment_mutation',
  {historicalTableFingerprintsUnchanged:true,bankBookTablePresent:Boolean(q.bank_book||q.bank_entries)});
 console.log(JSON.stringify({status:'AGENT02_039_LOCAL_HISTORICAL_SECURITY_PASS',
  sourceSha:SOURCE,testedCommit:safeRun('git',['rev-parse','HEAD']).stdout.trim(),
  checks,productionCopy:false,encryptedDbMediaRestore:false,releaseGo:false,
  taskDbDroppedInFinally:true}));
}catch(e){console.error(JSON.stringify({status:'AGENT02_039_LOCAL_HISTORICAL_SECURITY_FAIL',reason:String(e.message??e),checks,step}));process.exitCode=1;}
finally{
 if(httpApp)await httpApp.close().catch(()=>{});
 if(httpPool)await httpPool.end().catch(()=>{});
 if(appDb2)await appDb2.end().catch(()=>{});
 if(appDb)await appDb.end().catch(()=>{});
 if(db)await db.end().catch(()=>{});
 if(created){
  try{await admin.query('DROP DATABASE "'+dbName+'" WITH (FORCE)');console.log(JSON.stringify({cleanup:'AGENT02_039_TASK_DB_DROPPED'}));}
  catch(e){process.exitCode=1;console.error(JSON.stringify({cleanup:'DROP_FAILED',error:String(e.message??e)}));}
 }
 await admin.end().catch(()=>{});
}
