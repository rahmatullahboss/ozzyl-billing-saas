import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {loadCogsSourceAdmissionTx} from '../src/retail/gl-cogs-source-admission.js';
import type {PoolClient} from 'pg';

/** GL05K isolated original cost evidence contract, separately owned test file.
 * No GL04I shared harness, SQL268, merchant DB or persistent migration touched.
 */
test('GL05K native PostgreSQL 18 original opening/GRN proof, RLS and missing provenance',
 {timeout:120000},async t=>{
 const {config}=await import('../src/config.js');
 const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
 if(config.production||owner.hostname!=='127.0.0.1'||app.hostname!=='127.0.0.1'||
   owner.port!=='55492'||app.port!=='55492'||owner.username!=='ozzyl_owner'||
   app.username!=='ozzyl_app'){
  t.skip('Pinned local QA PostgreSQL only');return;
 }
 const name='ozzyl_gl05k_qa_'+randomUUID().replaceAll('-','').slice(0,12);
 const adminUrl=new URL(owner);adminUrl.pathname='/postgres';
 owner.pathname='/'+name;app.pathname='/'+name;
 const admin=new pg.Client({connectionString:adminUrl.toString()});
 let db:pg.Client|undefined,client:pg.Client|undefined,adminReady=false,created=false;
 t.after(async()=>{
  await client?.end().catch(()=>undefined);await db?.end().catch(()=>undefined);
  if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
  if(adminReady)await admin.end();
 });
 await admin.connect();adminReady=true;
 await admin.query('CREATE DATABASE "'+name+'"');created=true;
 db=new pg.Client({connectionString:owner.toString()});await db.connect();
 assert.match((await db.query('SHOW server_version_num')).rows[0].server_version_num,/^18/);
 await db.query(`
 CREATE TABLE invoices(shop_id uuid,id uuid,status text,tracked_order boolean,created_at timestamptz);
 CREATE TABLE invoice_lines(shop_id uuid,id uuid,invoice_id uuid,product_id uuid,
   quantity numeric,unit_code text,requires_delivery boolean,delivered_quantity numeric);
 CREATE TABLE invoice_payments(shop_id uuid,invoice_id uuid,amount_minor bigint,
   g16_correction_source_payment_id uuid,g16_correction_paired_payment_id uuid);
 CREATE TABLE refund_records(shop_id uuid,invoice_id uuid);
 CREATE TABLE invoice_order_returns(shop_id uuid,invoice_id uuid);
 CREATE TABLE invoice_order_partial_returns(shop_id uuid,invoice_id uuid);
 CREATE TABLE catalog_products(shop_id uuid,id uuid,track_stock boolean);
 CREATE TABLE stock_movements(shop_id uuid,id uuid,product_id uuid,invoice_line_id uuid,
   purchase_receipt_line_id uuid,kind text,delta_pieces bigint,
   before_pieces bigint,after_pieces bigint,created_at timestamptz);
 CREATE TABLE cogs_opening_evidence(shop_id uuid,id uuid,product_id uuid,recorded_at timestamptz);
 CREATE TABLE purchase_order_lines(shop_id uuid,id uuid,purchase_order_id uuid,product_id uuid,
   base_units_per_pack bigint,unit_cost_minor bigint);
 CREATE TABLE purchase_receipt_lines(shop_id uuid,id uuid,purchase_order_line_id uuid,
   order_id uuid,product_id uuid,received_pack_quantity numeric,received_base_units bigint,
   received_cost_minor bigint,stock_before bigint,stock_after bigint);
 CREATE TABLE cogs_stock_events(shop_id uuid,id uuid,product_id uuid,invoice_line_id uuid,
   source_purchase_receipt_line_id uuid,stock_movement_id uuid,kind text,
   physical_base bigint,on_hand_before bigint,on_hand_after bigint,valuation_version bigint,
   cost_minor bigint,unknown_reason text,asset_before bigint,asset_after bigint,
   source_evidence jsonb);
 `);
 const names=['invoices','invoice_lines','invoice_payments','refund_records',
  'invoice_order_returns','invoice_order_partial_returns','catalog_products',
  'stock_movements','cogs_opening_evidence','purchase_order_lines',
  'purchase_receipt_lines','cogs_stock_events'];
 for(const name of names){
  await db.query('ALTER TABLE '+name+' ENABLE ROW LEVEL SECURITY');
  await db.query('ALTER TABLE '+name+' FORCE ROW LEVEL SECURITY');
  await db.query('CREATE POLICY '+name+'_own ON '+name+
    " TO ozzyl_app USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)");
  await db.query('GRANT SELECT ON '+name+' TO ozzyl_app');
 }
 const shop=randomUUID(),other=randomUUID(),invoice=randomUUID(),line=randomUUID(),
   product=randomUUID(),sale=randomUUID(),event=randomUUID(),opening=randomUUID();
 await db.query("INSERT INTO invoices VALUES($1,$2,'POSTED',false,'2020-04-14T04:00:00Z')",[shop,invoice]);
 await db.query("INSERT INTO catalog_products VALUES($1,$2,true)",[shop,product]);
 await db.query("INSERT INTO invoice_lines VALUES($1,$2,$3,$4,2,'PCS',false,2)",[shop,line,invoice,product]);
 await db.query(`INSERT INTO stock_movements VALUES($1,$2,$3,$4,null,'SALE',
   -2,10,8,'2020-04-14T04:00:01Z')`,[shop,sale,product,line]);
 await db.query("INSERT INTO cogs_opening_evidence VALUES($1,$2,$3,'2020-04-01T00:00:00Z')",
   [shop,opening,product]);
 await db.query(`INSERT INTO cogs_stock_events
   (shop_id,id,product_id,invoice_line_id,stock_movement_id,kind,physical_base,
    on_hand_before,on_hand_after,valuation_version,cost_minor,unknown_reason,
    asset_before,asset_after,source_evidence)
 SELECT $1,$2,$3,$4,$5,'SALE',-2,10,8,2,30,NULL,100,70,
   jsonb_build_array(jsonb_build_object('kind','APPROVED_OPENING',
    'referenceId',o.id::text,'sourceVersion',o.recorded_at::text))
 FROM cogs_opening_evidence o WHERE o.shop_id=$1 AND o.id=$6`,
   [shop,event,product,line,sale,opening]);
 client=new pg.Client({connectionString:app.toString()});await client.connect();
 const run=async(scope:string)=>{
  await client!.query('BEGIN READ ONLY');
  try{
   await client!.query("SELECT set_config('app.shop_id',$1,true)",[scope]);
   return await loadCogsSourceAdmissionTx(client as unknown as PoolClient,scope,invoice);
  }finally{await client!.query('ROLLBACK');}
 };
 const proved=await run(shop);
 assert.equal(proved.status,'SOURCE_VERIFIED');
 assert.equal(proved.sourceCostMinor,'30');
 assert.equal(proved.invoiceJournalConfirmed,false);
 assert.equal(proved.canPostJournal,false);
 assert.equal((await run(other)).sourceCostMinor,null);
 await db.query(`UPDATE cogs_stock_events SET source_evidence='[]'::jsonb WHERE id=$1`,[event]);
 assert.equal((await run(shop)).sourceCostMinor,null);
 await db.query(`UPDATE cogs_stock_events e SET source_evidence=
   jsonb_build_array(jsonb_build_object('kind','APPROVED_OPENING',
     'referenceId',o.id::text,'sourceVersion',o.recorded_at::text))
   FROM cogs_opening_evidence o WHERE e.id=$1 AND o.id=$2`,[event,opening]);
 assert.equal((await run(shop)).sourceCostMinor,'30');
 // A real acquired stock source (PO->GRN->purchase movement->valuation)
 // is required for VERIFIED_RECEIPT; merely assigning a reference is insufficient.
 const order=randomUUID(),pol=randomUUID(),pr=randomUUID(),pm=randomUUID(),purchase=randomUUID();
 await db.query("INSERT INTO purchase_order_lines VALUES($1,$2,$3,$4,5,30)",
   [shop,pol,order,product]);
 await db.query("INSERT INTO purchase_receipt_lines VALUES($1,$2,$3,$4,$5,2,10,60,0,10)",
   [shop,pr,pol,order,product]);
 await db.query(`INSERT INTO stock_movements VALUES($1,$2,$3,NULL,$4,
   'PURCHASE',10,0,10,'2020-04-10T00:00:00Z')`,[shop,pm,product,pr]);
 await db.query(`INSERT INTO cogs_stock_events
   (shop_id,id,product_id,invoice_line_id,source_purchase_receipt_line_id,
    stock_movement_id,kind,physical_base,on_hand_before,on_hand_after,
    valuation_version,cost_minor,unknown_reason,asset_before,asset_after,source_evidence)
   VALUES($1,$2,$3,NULL,$4,$5,'PURCHASE',10,0,10,2,NULL,
    'NON_SALE_PURCHASE_ASSET',0,60,'[]'::jsonb)`,
   [shop,purchase,product,pr,pm]);
 await db.query(`UPDATE cogs_stock_events SET source_evidence=jsonb_build_array(
   jsonb_build_object('kind','VERIFIED_RECEIPT','referenceId',$1::text,'sourceVersion','2'))
   WHERE id=$2`,[pr,event]);
 assert.equal((await run(shop)).sourceCostMinor,'30');
 // Break immutable original acquisition-cost lineage: NEVER classify as verified.
 await db.query('UPDATE purchase_receipt_lines SET received_cost_minor=59 WHERE id=$1',[pr]);
 assert.equal((await run(shop)).sourceCostMinor,null);
 assert.equal((await run(other)).status,'BLOCKED');
});
