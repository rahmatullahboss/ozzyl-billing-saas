import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {config} from '../src/config.js';
import {loadSupplierSettlementReviewTx} from '../src/retail/gl-supplier-settlement-review.js';

test('GL05AV real isolated PG18 payment-return AP source and RLS/cutoff', {timeout:90000},async t=>{
 const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
 if(config.production||owner.hostname!=='127.0.0.1'||app.hostname!=='127.0.0.1'||
    !['55492','56492'].includes(owner.port)||app.port!==owner.port||
    owner.username!=='ozzyl_owner'||app.username!=='ozzyl_app'){
  t.skip('requires local isolated QA PostgreSQL only');return;
 }
 const name='ozzyl_gl05av_qa_'+randomUUID().replaceAll('-','').slice(0,12);
 const adminUrl=new URL(owner);adminUrl.pathname='/postgres';
 owner.pathname='/'+name;app.pathname='/'+name;
 const admin=new pg.Client({connectionString:adminUrl.toString()});
 let db,appdb,created=false,connected=false;
 t.after(async()=>{
  await appdb?.end().catch(()=>undefined);
  await db?.end().catch(()=>undefined);
  if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
  if(connected)await admin.end().catch(()=>undefined);
 });
 await admin.connect();connected=true;
 await admin.query('CREATE DATABASE "'+name+'"');created=true;
 db=new pg.Client({connectionString:owner.toString()});await db.connect();
 assert.match((await db.query('SHOW server_version_num')).rows[0].server_version_num,/^18/);
 await db.query(`
  CREATE TABLE purchase_receipts(
   id uuid PRIMARY KEY, shop_id uuid NOT NULL, order_id uuid, total_minor bigint, created_at timestamptz);
  CREATE TABLE purchase_payables(
   id uuid PRIMARY KEY, shop_id uuid NOT NULL, receipt_id uuid, order_id uuid,
   original_amount_minor bigint, created_at timestamptz);
  CREATE TABLE purchase_supplier_payments(
   id uuid PRIMARY KEY, shop_id uuid NOT NULL, payable_id uuid, amount_minor bigint,
   recorded_at timestamptz, recorded_only boolean);
  CREATE TABLE purchase_supplier_returns(
   id uuid PRIMARY KEY, shop_id uuid NOT NULL, payable_id uuid, product_id uuid,
   credit_minor bigint, returned_base_units bigint, stock_before bigint,
   stock_after bigint, recorded_at timestamptz);
  CREATE TABLE purchase_supplier_return_allocations(
   id uuid PRIMARY KEY, shop_id uuid NOT NULL,return_id uuid,payable_id uuid,
   ap_offset_minor bigint,receivable_minor bigint,created_at timestamptz);
  CREATE TABLE stock_movements(
   id uuid PRIMARY KEY,shop_id uuid NOT NULL,purchase_supplier_return_id uuid,
   product_id uuid,kind text,delta_pieces bigint,before_pieces bigint,
   after_pieces bigint,created_at timestamptz);
  GRANT SELECT ON purchase_receipts,purchase_payables,purchase_supplier_payments,
   purchase_supplier_returns,purchase_supplier_return_allocations,stock_movements TO ozzyl_app;
 `);
 const tables=['purchase_receipts','purchase_payables','purchase_supplier_payments',
  'purchase_supplier_returns','purchase_supplier_return_allocations','stock_movements'];
 for(const table of tables){
  await db.query('ALTER TABLE '+table+' ENABLE ROW LEVEL SECURITY');
  await db.query('ALTER TABLE '+table+' FORCE ROW LEVEL SECURITY');
  await db.query('CREATE POLICY tenant ON '+table+
   " USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)");
 }
 const shop=randomUUID(),foreign=randomUUID(),order=randomUUID(),receipt=randomUUID(),
  payable=randomUUID(),returnId=randomUUID(),allocation=randomUUID(),product=randomUUID();
 appdb=new pg.Client({connectionString:app.toString()});await appdb.connect();
 async function review(requestShop=shop,txShop=shop){
  await appdb.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try{
   await appdb.query("SELECT set_config('app.shop_id',$1,true)",[txShop]);
   const r=await loadSupplierSettlementReviewTx(appdb,requestShop,'2020-05-05');
   await appdb.query('COMMIT');return r;
  }catch(e){await appdb.query('ROLLBACK');throw e;}
 }
 const none=await review();
 assert.equal(none.status,'NO_RECORDED_SUPPLIER_AP');
 await db.query("INSERT INTO purchase_receipts VALUES($1,$2,$3,1000,'2020-05-03T04:00:00Z')",
  [receipt,shop,order]);
 await db.query("INSERT INTO purchase_payables VALUES($1,$2,$3,$4,1000,'2020-05-03T04:00:01Z')",
  [payable,shop,receipt,order]);
 let r=await review();
 assert.equal(r.status,'RECORDED_AP_NO_ADJUSTMENT_GL_UNCERTIFIED');
 assert.equal(r.recordedDueMinor,'1000');
 await db.query("INSERT INTO purchase_supplier_payments VALUES($1,$2,$3,300,'2020-05-04T01:00:00Z',true)",
  [randomUUID(),shop,payable]);
 r=await review();assert.equal(r.recordedDueMinor,'700');
 await db.query("INSERT INTO purchase_supplier_returns VALUES($1,$2,$3,$4,200,2,10,8,'2020-05-04T03:00:00Z')",
  [returnId,shop,payable,product]);
 await db.query("INSERT INTO purchase_supplier_return_allocations VALUES($1,$2,$3,$4,100,100,'2020-05-04T03:00:01Z')",
  [allocation,shop,returnId,payable]);
 await db.query("INSERT INTO stock_movements VALUES($1,$2,$3,$4,'SUPPLIER_RETURN',-2,10,8,'2020-05-04T03:00:02Z')",
  [randomUUID(),shop,returnId,product]);
 r=await review();
 assert.equal(r.status,'RECORDED_AP_ADJUSTMENTS_GL_UNCERTIFIED');
 assert.equal(r.paidMinor,'300');
 assert.equal(r.returnCreditMinor,'200');
 assert.equal(r.apOffsetMinor,'100');
 assert.equal(r.refundReceivableAllocationMinor,'100');
 assert.equal(r.recordedDueMinor,'600');
 assert.equal(r.cashOrBankDisbursementVerified,false);
 assert.equal(r.supplierApJournalCovered,false);
 await db.query('UPDATE purchase_supplier_return_allocations SET ap_offset_minor=101 WHERE id=$1',[allocation]);
 r=await review();assert.equal(r.status,'RECORDED_AP_SOURCE_CONFLICT');
 assert.equal(r.recordedDueMinor,null);
 await db.query('UPDATE purchase_supplier_return_allocations SET ap_offset_minor=100 WHERE id=$1',[allocation]);
 await db.query("INSERT INTO purchase_supplier_payments VALUES($1,$2,$3,10,'2020-05-07T01:00:00Z',true)",
  [randomUUID(),shop,payable]);
 r=await review();assert.equal(r.recordedDueMinor,'600');
 assert.equal(r.paymentCount,'1');
 await db.query("INSERT INTO purchase_supplier_return_allocations VALUES($1,$2,$3,$4,100,100,'2020-05-04T03:00:01Z')",
  [randomUUID(),shop,returnId,payable]);
 r=await review();assert.equal(r.status,'RECORDED_AP_SOURCE_CONFLICT');
 assert.equal(r.recordedDueMinor,null);
 await db.query('DELETE FROM purchase_supplier_return_allocations WHERE id<>$1',[allocation]);
 // Row-level tenant scope must hide foreign rows, not simply label them.
 await db.query("INSERT INTO purchase_payables VALUES($1,$2,$3,$4,150,'2020-05-03T04:00:01Z')",
  [randomUUID(),foreign,randomUUID(),randomUUID()]);
 r=await review();assert.equal(r.payableCount,'1');
 const denied=await review(foreign,shop);
 assert.equal(denied.payableCount,'0');
 assert.equal(denied.originalMinor,'0');
 await db.query("INSERT INTO purchase_payables SELECT gen_random_uuid(),$1,gen_random_uuid(),gen_random_uuid(),1,'2020-05-03T04:00:01Z' FROM generate_series(1,101)",
  [shop]);
 const over=await review();
 assert.equal(over.status,'SOURCE_SCAN_OVERFLOW');
 assert.equal(over.originalMinor,null);
});
