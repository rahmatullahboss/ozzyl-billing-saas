import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {config} from '../src/config.js';
import {loadSupplierSettlementReviewTx} from '../src/retail/gl-supplier-settlement-review.ts';

test('GL05AV exact SQL032/033/035/039 PG18 source + forced RLS', {timeout:90000},async t=>{
 const owner=new URL(config.ownerUrl),appUrl=new URL(config.databaseUrl);
 if(config.production||owner.hostname!=='127.0.0.1'||appUrl.hostname!=='127.0.0.1'||
  !['55492','56492'].includes(owner.port)||appUrl.port!==owner.port||
  owner.username!=='ozzyl_owner'||appUrl.username!=='ozzyl_app'){
  t.skip('Pinned isolated local PostgreSQL18 only');return;
 }
 owner.pathname='/postgres';appUrl.pathname='/postgres';
 const dbName='ozzyl_gl05av_purchase_'+randomUUID().replaceAll('-','').slice(0,12);
 const admin=new pg.Client({connectionString:owner.toString()});
 let db,app,created=false;
 t.after(async()=>{
  await app?.end().catch(()=>undefined);await db?.end().catch(()=>undefined);
  if(created)await admin.query('DROP DATABASE "'+dbName+'" WITH (FORCE)');
  await admin.end().catch(()=>undefined);
 });
 await admin.connect();await admin.query('CREATE DATABASE "'+dbName+'"');created=true;
 owner.pathname='/'+dbName;appUrl.pathname='/'+dbName;
 db=new pg.Client({connectionString:owner.toString()});await db.connect();
 assert.match((await db.query('SHOW server_version_num')).rows[0].server_version_num,/^18/);
 await db.query([
 "CREATE TABLE shops(id uuid PRIMARY KEY);",
 "CREATE TABLE users(id uuid PRIMARY KEY);",
 "CREATE TABLE purchase_orders(id uuid PRIMARY KEY,shop_id uuid NOT NULL REFERENCES shops(id),supplier_id uuid NOT NULL,UNIQUE(shop_id,id));",
 "CREATE TABLE purchase_order_lines(id uuid PRIMARY KEY,shop_id uuid NOT NULL,purchase_order_id uuid NOT NULL,product_id uuid NOT NULL,base_units_per_pack bigint NOT NULL DEFAULT 1,unit_cost_minor bigint NOT NULL DEFAULT 100);",
 "CREATE TABLE stock_movements(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),shop_id uuid NOT NULL,product_id uuid NOT NULL,kind text NOT NULL,before_pieces bigint NOT NULL,after_pieces bigint NOT NULL,delta_pieces bigint NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),CONSTRAINT stock_movements_refund_kind_check CHECK(kind IN('INITIAL','IN','OUT','CORRECTION','SALE','VOID','DAMAGE','REFUND','RETURN')));"
 ].join("\n"));
 for(const f of ['032_purchase_goods_receiving.sql','033_purchase_supplier_payables.sql',
  '035_purchase_supplier_returns.sql','039_supplier_paid_return_receivables.sql']){
  await db.query(await readFile(new URL('../sql/'+f,import.meta.url),'utf8'));
 }
 for(const name of ['purchase_orders','purchase_order_lines','stock_movements']){
  await db.query('ALTER TABLE '+name+' ENABLE ROW LEVEL SECURITY');
  await db.query('ALTER TABLE '+name+' FORCE ROW LEVEL SECURITY');
  await db.query('CREATE POLICY shop ON '+name+
    " USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)");
 }
 await db.query("GRANT SELECT ON shops,users,purchase_orders,purchase_order_lines,stock_movements TO ozzyl_app");
 const shop=randomUUID(),other=randomUUID(),actor=randomUUID(),supplier=randomUUID(),
  order=randomUUID(),poLine=randomUUID(),product=randomUUID(),receipt=randomUUID(),
  line=randomUUID(),payable=randomUUID(),ret=randomUUID(),alloc=randomUUID(),claim=randomUUID();
 await db.query('INSERT INTO shops(id) VALUES($1),($2)',[shop,other]);
 await db.query('INSERT INTO users(id) VALUES($1)',[actor]);
 await db.query('INSERT INTO purchase_orders(id,shop_id,supplier_id) VALUES($1,$2,$3)',[order,shop,supplier]);
 await db.query('INSERT INTO purchase_order_lines(id,shop_id,purchase_order_id,product_id) VALUES($1,$2,$3,$4)',[poLine,shop,order,product]);
 await db.query("INSERT INTO purchase_receipts(id,shop_id,order_id,received_by,total_minor,created_at) VALUES($1,$2,$3,$4,1000,'2020-05-03T04:00:00Z')",[receipt,shop,order,actor]);
 await db.query("INSERT INTO purchase_receipt_lines(id,shop_id,receipt_id,order_id,purchase_order_line_id,product_id,received_pack_quantity,received_base_units,received_cost_minor,stock_before,stock_after) VALUES($1,$2,$3,$4,$5,$6,10,10,1000,0,10)",[line,shop,receipt,order,poLine,product]);
 await db.query("INSERT INTO stock_movements(shop_id,product_id,kind,before_pieces,after_pieces,delta_pieces,created_at,purchase_receipt_line_id) VALUES($1,$2,'PURCHASE',0,10,10,'2020-05-03T04:00:01Z',$3)",[shop,product,line]);
 await db.query("INSERT INTO purchase_payables(id,shop_id,receipt_id,order_id,supplier_id,original_amount_minor,created_at) VALUES($1,$2,$3,$4,$5,1000,'2020-05-03T04:00:02Z')",[payable,shop,receipt,order,supplier]);
 app=new pg.Client({connectionString:appUrl.toString()});await app.connect();
 async function read(request=shop,access=shop){
  await app.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try{await app.query("SELECT set_config('app.shop_id',$1,true)",[access]);
   const v=await loadSupplierSettlementReviewTx(app,request,'2020-05-05');
   await app.query('COMMIT');return v;
  }catch(e){await app.query('ROLLBACK');throw e;}
 }
 let x=await read();
 assert.equal(x.status,'RECORDED_AP_NO_ADJUSTMENT_GL_UNCERTIFIED');
 assert.equal(x.recordedDueMinor,'1000');
 await db.query("INSERT INTO purchase_supplier_payments(shop_id,payable_id,recorded_by,amount_minor,method,reference,recorded_at) VALUES($1,$2,$3,900,'MANUAL_BANK','QA','2020-05-04T01:00:00Z')",[shop,payable,actor]);
 await db.query("INSERT INTO purchase_supplier_returns(id,shop_id,payable_id,receipt_id,purchase_receipt_line_id,product_id,returned_base_units,credit_minor,stock_before,stock_after,reason,recorded_by,recorded_at) VALUES($1,$2,$3,$4,$5,$6,2,200,10,8,'QA physical return',$7,'2020-05-04T03:00:00Z')",[ret,shop,payable,receipt,line,product,actor]);
 await db.query("INSERT INTO stock_movements(shop_id,product_id,kind,before_pieces,after_pieces,delta_pieces,created_at,purchase_supplier_return_id) VALUES($1,$2,'SUPPLIER_RETURN',10,8,-2,'2020-05-04T03:00:01Z',$3)",[shop,product,ret]);
 await db.query("INSERT INTO purchase_supplier_return_allocations(id,shop_id,return_id,payable_id,ap_offset_minor,receivable_minor,created_by,created_at) VALUES($1,$2,$3,$4,100,100,$5,'2020-05-04T03:00:02Z')",[alloc,shop,ret,payable,actor]);
 await db.query("INSERT INTO purchase_supplier_refund_receivables(id,shop_id,return_allocation_id,payable_id,supplier_id,amount_minor,created_by,created_at) VALUES($1,$2,$3,$4,$5,100,$6,'2020-05-04T03:00:03Z')",[claim,shop,alloc,payable,supplier,actor]);
 await db.query("INSERT INTO purchase_supplier_refund_receipts(shop_id,receivable_id,amount_minor,method,reference,received_at,recorded_by,recorded_at) VALUES($1,$2,40,'MANUAL_BANK','RECORDED_ONLY','2020-05-04T04:00:00Z',$3,'2020-05-04T04:00:01Z')",[shop,claim,actor]);
 x=await read();
 assert.equal(x.status,'RECORDED_AP_ADJUSTMENTS_GL_UNCERTIFIED');
 assert.deepEqual([x.originalMinor,x.paidMinor,x.returnCreditMinor,x.apOffsetMinor,x.refundReceivableAllocationMinor,x.recordedDueMinor],['1000','900','200','100','100','0']);
 assert.equal(x.supplierApJournalCovered,false);assert.equal(x.refundReceiptsReconciled,false);
 const foreign=await read(other,shop);assert.equal(foreign.payableCount,'0');
 const denied=await app.query("SELECT has_table_privilege('ozzyl_app','purchase_supplier_return_allocations','UPDATE') bad");
 assert.equal(denied.rows[0].bad,false);
 await assert.rejects(db.query("INSERT INTO purchase_supplier_return_allocations(shop_id,return_id,payable_id,ap_offset_minor,receivable_minor,created_by) VALUES($1,$2,$3,100,100,$4)",[shop,ret,payable,actor]),e=>['23505','23514'].includes(e.code));
 await db.query("INSERT INTO purchase_supplier_payments(shop_id,payable_id,recorded_by,amount_minor,method,reference,recorded_at) VALUES($1,$2,$3,1,'MANUAL_BANK','LATER','2020-05-07T01:00:00Z')",[shop,payable,actor]);
 x=await read();assert.equal(x.paymentCount,'1');
 assert.equal(x.recordedDueMinor,'0');
 console.log('EXACT MIGRATIONS 032/033/035/039 + PG18 + RLS PASS');
});
