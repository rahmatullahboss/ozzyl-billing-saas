import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
import {loadReturnCogsSourceTx} from '../src/retail/gl-return-cogs-source.js';
import type {PoolClient} from 'pg';

test('GL05Y restricted full physical COGS reversal, atomic receipt and role guards', {timeout:120000},async t=>{
 const {config}=await import('../src/config.js');
 const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
 if(config.production||owner.hostname!=='127.0.0.1'||app.hostname!=='127.0.0.1'||
  owner.port!=='55492'||app.port!=='55492'||
  owner.username!=='ozzyl_owner'||app.username!=='ozzyl_app'){
  t.skip('Pinned isolated local PostgreSQL18 only');return;
 }
 const name='ozzyl_gl05l_qa_'+randomUUID().replaceAll('-','').slice(0,12);
 const adminUrl=new URL(owner);adminUrl.pathname='/postgres';
 owner.pathname='/'+name;app.pathname='/'+name;
 const admin=new pg.Client({connectionString:adminUrl.toString()});
 let db:pg.Client|undefined,runtime:pg.Client|undefined,second:pg.Client|undefined,created=false,connected=false;
 t.after(async()=>{
  await second?.end().catch(()=>undefined);await runtime?.end().catch(()=>undefined);await db?.end().catch(()=>undefined);
  if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
  if(connected)await admin.end();
 });
 await admin.connect();connected=true;
 await admin.query('CREATE DATABASE "'+name+'"');created=true;
 db=new pg.Client({connectionString:owner.toString()});await db.connect();
 assert.match((await db.query('SHOW server_version_num')).rows[0].server_version_num,/^18/);
 await db.query("\n    CREATE TABLE users(id uuid PRIMARY KEY,email text,display_name text,\n      password_hash text,email_verified_at timestamptz);\n    CREATE TABLE sessions(token_hash text PRIMARY KEY,user_id uuid NOT NULL REFERENCES users(id),\n      expires_at timestamptz NOT NULL);\n    CREATE TABLE shops(id uuid PRIMARY KEY,slug text,name text,owner_user_id uuid REFERENCES users(id),\n      active_until timestamptz NOT NULL,subscription_mode text NOT NULL DEFAULT 'FIXED',\n      subscription_disabled_at timestamptz);\n    CREATE TABLE memberships(shop_id uuid NOT NULL REFERENCES shops(id),\n      user_id uuid NOT NULL REFERENCES users(id),role text NOT NULL,\n      active boolean NOT NULL DEFAULT true,invite_revoked_at timestamptz,\n      PRIMARY KEY(shop_id,user_id));\n    GRANT SELECT ON users,sessions,shops,memberships TO ozzyl_app;\n    -- Minimal historical-reader table interfaces; exact G16 reader SQL runs below.\n    CREATE TABLE invoices(id uuid PRIMARY KEY,shop_id uuid,created_at timestamptz,issue_branch_id uuid,\n      total_minor bigint,paid_minor bigint,status text,voided_at timestamptz,tracked_order boolean,\n       discount_minor bigint NOT NULL DEFAULT 0);\n    CREATE TABLE invoice_payments(shop_id uuid,invoice_id uuid,amount_minor bigint,received_at timestamptz,\n       g16_correction_source_payment_id uuid,g16_correction_paired_payment_id uuid,\n       id uuid,method text,received_on date);\n    CREATE TABLE invoice_lines(id uuid PRIMARY KEY,shop_id uuid,invoice_id uuid,total_minor bigint);\n     CREATE TABLE invoice_tax_snapshots(shop_id uuid,invoice_id uuid,subtotal_minor bigint,\n       tax_minor bigint,total_minor bigint,policy_version bigint,rate_bps integer,calculation_mode text,\n       PRIMARY KEY(shop_id,invoice_id));\n     CREATE TABLE invoice_order_returns(shop_id uuid,invoice_id uuid,credit_minor bigint,refund_minor bigint,recorded_at timestamptz);\n    CREATE TABLE invoice_order_partial_returns(LIKE invoice_order_returns);\n    ALTER TABLE invoice_order_partial_returns ADD COLUMN id uuid;\n    CREATE TABLE invoice_order_partial_return_lines(shop_id uuid,partial_return_id uuid,invoice_line_id uuid,restocked_pieces bigint,inspected boolean,restockable boolean);\n    GRANT SELECT ON invoice_order_partial_return_lines TO ozzyl_app;\n    CREATE TABLE refund_records(id uuid,shop_id uuid,invoice_id uuid,amount_minor bigint,recorded_at timestamptz,\n       method text NOT NULL DEFAULT 'CASH',partial_return_id uuid,recorded_only boolean NOT NULL DEFAULT true);\n    CREATE TABLE g16_refund_payment_allocations(shop_id uuid,refund_id uuid,amount_minor bigint,recorded_at timestamptz);\n    GRANT SELECT ON invoices,invoice_payments,invoice_order_returns,invoice_order_partial_returns,\n      refund_records,g16_refund_payment_allocations TO ozzyl_app;\n    CREATE TABLE purchase_receipts(id uuid PRIMARY KEY,shop_id uuid,order_id uuid,total_minor bigint,created_at timestamptz);\n    CREATE TABLE purchase_receipt_lines(id uuid PRIMARY KEY,shop_id uuid,receipt_id uuid,order_id uuid,received_cost_minor bigint);\n    CREATE TABLE purchase_payables(id uuid PRIMARY KEY,shop_id uuid,receipt_id uuid,order_id uuid,original_amount_minor bigint,created_at timestamptz);\n    CREATE TABLE purchase_supplier_payments(id uuid PRIMARY KEY,shop_id uuid,payable_id uuid,amount_minor bigint,recorded_at timestamptz);\n    CREATE TABLE purchase_supplier_returns(id uuid PRIMARY KEY,shop_id uuid,payable_id uuid,credit_minor bigint,recorded_at timestamptz);\n    CREATE TABLE purchase_supplier_return_allocations(id uuid PRIMARY KEY,shop_id uuid,return_id uuid,payable_id uuid,ap_offset_minor bigint,receivable_minor bigint,created_at timestamptz);\n    CREATE TABLE catalog_products(id uuid PRIMARY KEY,shop_id uuid,created_at timestamptz,track_stock boolean,stock_on_hand bigint,name text DEFAULT 'QA',unit_code text DEFAULT 'PCS');\n    CREATE TABLE stock_movements(id uuid PRIMARY KEY,shop_id uuid,product_id uuid,created_at timestamptz,\n      kind text,before_pieces bigint,after_pieces bigint,delta_pieces bigint,invoice_line_id uuid,purchase_receipt_line_id uuid,reverses_id uuid);\n    CREATE TABLE cogs_opening_evidence(id uuid PRIMARY KEY,shop_id uuid,product_id uuid,recorded_at timestamptz,physical_base bigint,approved_asset_minor bigint);\n    CREATE TABLE cogs_stock_events(id uuid PRIMARY KEY,shop_id uuid,product_id uuid,stock_movement_id uuid,kind text,invoice_line_id uuid,\n      recorded_at timestamptz,valuation_version bigint,on_hand_before bigint,on_hand_after bigint,physical_base bigint,\n      asset_before bigint,asset_after bigint,unknown_before bigint,unknown_after bigint,cost_minor bigint,unknown_reason text,\n      source_evidence jsonb,source_purchase_receipt_line_id uuid);\n    CREATE TABLE purchase_order_lines(id uuid PRIMARY KEY,shop_id uuid,purchase_order_id uuid,product_id uuid,base_units_per_pack bigint,unit_cost_minor bigint);\n    ALTER TABLE purchase_receipt_lines ADD COLUMN product_id uuid, ADD COLUMN purchase_order_line_id uuid,\n      ADD COLUMN received_base_units bigint, ADD COLUMN received_pack_quantity numeric, ADD COLUMN stock_before bigint, ADD COLUMN stock_after bigint;\n    -- Mirror relevant existing migration 006/055 lookup indexes for scale QA.\n    CREATE INDEX ON stock_movements(shop_id,product_id,created_at DESC);\n    CREATE UNIQUE INDEX ON cogs_opening_evidence(shop_id,product_id);\n    CREATE INDEX ON cogs_stock_events(shop_id,product_id,valuation_version);\n    CREATE UNIQUE INDEX ON cogs_stock_events(shop_id,stock_movement_id);\n    GRANT SELECT ON cogs_stock_events,purchase_order_lines TO ozzyl_app;\n    GRANT SELECT ON purchase_receipts,purchase_receipt_lines,purchase_payables,purchase_supplier_payments,\n      purchase_supplier_returns,purchase_supplier_return_allocations,catalog_products,stock_movements,cogs_opening_evidence TO ozzyl_app;\n  ");
 await db.query(`ALTER TABLE invoice_lines ADD COLUMN product_id uuid,
   ADD COLUMN quantity numeric,ADD COLUMN unit_code text,
   ADD COLUMN requires_delivery boolean DEFAULT false,
   ADD COLUMN delivered_quantity numeric`);
 await db.query('GRANT SELECT ON invoice_lines TO ozzyl_app');
 await db.query(`ALTER TABLE stock_movements ADD COLUMN location_id uuid,
   ADD COLUMN order_return_id uuid,ADD COLUMN order_partial_return_id uuid,
   ADD COLUMN pharmacy_original_sale_movement_id uuid,
   ADD COLUMN pharmacy_original_batch_sale_event_id uuid;
   CREATE TABLE g16_shop_authority(shop_id uuid,mode text);
   CREATE TABLE pharmacy_product_controls(shop_id uuid,product_id uuid);
   CREATE TABLE electronics_serial_units(shop_id uuid,product_id uuid);`);
  assert.equal(MIGRATION_FILES.at(-1),'274_gl_full_immediate_cogs_reversal_restricted.sql');
 for(let n=252;n<=274;n++){
  const file=MIGRATION_FILES.find(f=>Number(f.slice(0,3))===n);
  assert.ok(file,'Missing migration '+n);
  const sql=await readFile(new URL('../sql/'+file,import.meta.url),'utf8');
  await db.query(sql);
 }
 const shop=randomUUID(),other=randomUUID(),actor=randomUUID(),
  inv=randomUUID(),product=randomUUID(),line=randomUUID(),
  movement=randomUUID(),event=randomUUID(),opening=randomUUID(),
  token=randomUUID()+randomUUID();
 await db.query("INSERT INTO users(id,email,email_verified_at) VALUES($1,'qa@example.invalid',now())",[actor]);
 await db.query("INSERT INTO shops(id,slug,owner_user_id,active_until) VALUES($1,'gl05l',$2,now()+interval '1 year')",[shop,actor]);
 await db.query("INSERT INTO shops(id,slug,owner_user_id,active_until) VALUES($1,'gl05l-foreign',$2,now()+interval '1 year')",[other,actor]);
 await db.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER'),($3,$2,'OWNER')",[shop,actor,other]);
 await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 year')",
  [createHash('sha256').update(token).digest('hex'),actor]);
 await db.query("SELECT set_config('app.shop_id',$1,false)",[shop]);
 await db.query("SELECT set_config('app.g17_bearer_token',$1,false)",[token]);
 assert.equal((await db.query('SELECT g17_chart_owner_authorized($1) ok',[shop])).rows[0].ok,true);
 const ids=Array.from({length:4},()=>randomUUID());
 const accounts=[['AR-01','ASSET'],['REV-01','REVENUE'],['INV-01','ASSET'],['COGS-01','EXPENSE']];
 for(let i=0;i<accounts.length;i++){
  const [code,kind]=accounts[i];
  await db.query("INSERT INTO gl_chart_accounts(shop_id,id,code,name,kind,active,created_by) VALUES($1,$2,$3,$4,$5,true,$6)",
   [shop,ids[i],code,code+' account',kind,actor]);
 }
 await db.query("INSERT INTO gl_fiscal_policies(shop_id,fiscal_year_start_month,configured_by) VALUES($1,1,$2)",[shop,actor]);
 const slots={
  RECEIVABLE:{accountId:ids[0],accountRevision:'1'},
  SALES_REVENUE:{accountId:ids[1],accountRevision:'1'},
  INVENTORY_ASSET:{accountId:ids[2],accountRevision:'1'},
  COGS_EXPENSE:{accountId:ids[3],accountRevision:'1'}
 };
 await db.query("INSERT INTO gl_payment_mapping_revisions(shop_id,revision,request_id,slots,configured_by) VALUES($1,1,$2,$3,$4)",
  [shop,randomUUID(),JSON.stringify(slots),actor]);
 await db.query("INSERT INTO gl_accounting_periods(shop_id,period_start,status,revision,last_request_id,changed_by) VALUES($1,'2020-05-01','OPEN',1,$2,$3)",
  [shop,randomUUID(),actor]);
 await db.query(`INSERT INTO invoices(id,shop_id,created_at,total_minor,paid_minor,status,voided_at,tracked_order,discount_minor)
  VALUES($1,$2,'2020-05-04T05:00:00Z',1000,1000,'POSTED',NULL,false,0)`,[inv,shop]);
 await db.query("INSERT INTO catalog_products(id,shop_id,track_stock) VALUES($1,$2,true)",[product,shop]);
 await db.query(`INSERT INTO invoice_lines(id,shop_id,invoice_id,total_minor,product_id,quantity,unit_code,requires_delivery,delivered_quantity)
  VALUES($1,$2,$3,1000,$4,2,'PCS',false,2)`,[line,shop,inv,product]);
 await assert.rejects(db.query('SELECT * FROM g17_post_verified_cogs_engine($1,$2)',[shop,inv]),{code:'40001'});
 const issueUnposted=await db.query('SELECT * FROM g17_recompute_invoice_source_digest($1,$2)',[shop,inv]);
 assert.equal(issueUnposted.rows[0].source_verified,true);
 assert.equal(issueUnposted.rows[0].digest_matches,false);
 assert.equal(issueUnposted.rows[0].reason,'ORIGINAL_INVOICE_JOURNAL_NOT_POSTED');
  const issue=await db.query('SELECT * FROM g17_post_immediate_invoice_engine($1,$2)',[shop,inv]);
 assert.equal(issue.rows[0].exact_replay,false);
 const recalcInvoice=()=>db!.query('SELECT * FROM g17_recompute_invoice_source_digest($1,$2)',[shop,inv]);
 const originalDigest=(await recalcInvoice()).rows[0];
 assert.equal(originalDigest.source_verified,true);
 assert.equal(originalDigest.digest_matches,true);
 assert.equal(originalDigest.audit_matches,true);
 assert.match(originalDigest.recomputed_digest,/^[0-9a-f]{64}$/);
 assert.equal(originalDigest.stored_digest,originalDigest.recomputed_digest);
 assert.equal((await db.query("SELECT source_digest FROM gl_journal_entries WHERE shop_id=$1 AND source_id=$2 AND source_kind='INVOICE_ISSUED'",[shop,inv])).rows[0].source_digest,originalDigest.recomputed_digest);
 const replayIssue=await db.query('SELECT * FROM g17_post_immediate_invoice_engine($1,$2)',[shop,inv]);
 assert.equal(replayIssue.rows[0].exact_replay,true);
 const originalJournalCount=(await db.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1",[shop])).rows[0].n;
 await db.query('UPDATE invoice_lines SET total_minor=1001 WHERE id=$1',[line]);
 await db.query('UPDATE invoices SET total_minor=1001 WHERE id=$1',[inv]);
 const alteredInvoiceProof=(await recalcInvoice()).rows[0];
 assert.equal(alteredInvoiceProof.source_verified,true);
 assert.equal(alteredInvoiceProof.digest_matches,false);
 assert.equal(alteredInvoiceProof.audit_matches,true);
 assert.notEqual(alteredInvoiceProof.recomputed_digest,originalDigest.recomputed_digest);
 await assert.rejects(db.query('SELECT * FROM g17_post_immediate_invoice_engine($1,$2)',[shop,inv]),{code:'40001'});
 assert.equal((await db.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1",[shop])).rows[0].n,originalJournalCount);
 await db.query('UPDATE invoice_lines SET total_minor=1000 WHERE id=$1',[line]);
 await db.query('UPDATE invoices SET total_minor=1000 WHERE id=$1',[inv]);
 assert.equal((await recalcInvoice()).rows[0].digest_matches,true);
 const post=()=>db!.query('SELECT * FROM g17_post_verified_cogs_engine($1,$2)',[shop,inv]);
 await assert.rejects(post(),{code:'23514'});
 await db.query(`INSERT INTO stock_movements(id,shop_id,product_id,invoice_line_id,kind,before_pieces,after_pieces,delta_pieces,created_at)
  VALUES($1,$2,$3,$4,'SALE',10,8,-2,'2020-05-04T05:00:01Z')`,
  [movement,shop,product,line]);
 await db.query(`INSERT INTO cogs_opening_evidence(id,shop_id,product_id,recorded_at,physical_base,approved_asset_minor)
  VALUES($1,$2,$3,'2020-05-01T05:00:00Z',10,300)`,[opening,shop,product]);
 await db.query(`INSERT INTO cogs_stock_events
  (id,shop_id,product_id,stock_movement_id,kind,invoice_line_id,
   recorded_at,valuation_version,on_hand_before,on_hand_after,physical_base,
   asset_before,asset_after,unknown_before,unknown_after,cost_minor,unknown_reason,source_evidence)
 SELECT $1,$2,$3,$4,'SALE',$5,'2020-05-04T05:00:01Z',2,10,8,-2,
  300,220,0,0,80,NULL,jsonb_build_array(jsonb_build_object('kind','APPROVED_OPENING',
   'referenceId',o.id::text,'sourceVersion',o.recorded_at::text))
 FROM cogs_opening_evidence o WHERE o.shop_id=$2 AND o.id=$6`,
  [event,shop,product,movement,line,opening]);
 const recompute=()=>db!.query('SELECT * FROM g17_recompute_cogs_source_digest($1,$2)',[shop,inv]);
 const beforePostRecompute=await recompute();
 assert.equal(beforePostRecompute.rowCount,1);
 assert.equal(beforePostRecompute.rows[0].source_verified,true);
 assert.equal(beforePostRecompute.rows[0].recomputed_cost_minor,'80');
 assert.match(beforePostRecompute.rows[0].recomputed_digest,/^[0-9a-f]{64}$/);
  const first=await post();assert.equal(first.rows[0].exact_replay,false);
 const digestStored=await db.query("SELECT source_digest FROM gl_journal_entries WHERE shop_id=$1 AND source_kind='SALE_COGS_VERIFIED' AND source_id=$2",[shop,inv]);
 assert.equal(digestStored.rows[0].source_digest,beforePostRecompute.rows[0].recomputed_digest);
 assert.equal((await recompute()).rows[0].recomputed_digest,digestStored.rows[0].source_digest);
  await db.query("UPDATE cogs_stock_events SET valuation_version=3 WHERE id=$1",[event]);
 const sameCostChangedVersion=(await recompute()).rows[0];
 assert.equal(sameCostChangedVersion.source_verified,true);
 assert.equal(sameCostChangedVersion.recomputed_cost_minor,'80');
 assert.notEqual(sameCostChangedVersion.recomputed_digest,digestStored.rows[0].source_digest);
 await db.query("UPDATE cogs_stock_events SET valuation_version=2 WHERE id=$1",[event]);
 assert.equal((await recompute()).rows[0].recomputed_digest,digestStored.rows[0].source_digest);
 const replay=await post();assert.equal(replay.rows[0].exact_replay,true);
 assert.equal(first.rows[0].journal_id,replay.rows[0].journal_id);
 const entries=await db.query("SELECT * FROM gl_journal_entries WHERE shop_id=$1 AND source_kind='SALE_COGS_VERIFIED'",[shop]);
 assert.equal(entries.rowCount,1);assert.equal(entries.rows[0].debit_minor,'80');
 assert.equal(entries.rows[0].credit_minor,'80');
 assert.equal(entries.rows[0].lines.length,2);
 assert.deepEqual(new Set(entries.rows[0].lines.map((x:any)=>x.accountKind)),new Set(['ASSET','EXPENSE']));
 const audit=await db.query("SELECT count(*)::int AS n FROM gl_journal_source_audit WHERE shop_id=$1 AND journal_id=$2",[shop,first.rows[0].journal_id]);
 assert.equal(audit.rows[0].n,1);
 assert.equal((await db.query("SELECT has_function_privilege('ozzyl_app','public.g17_post_verified_cogs_engine(uuid,uuid)','EXECUTE') yes")).rows[0].yes,false);
 const assetPosition=(await db.query(
  "SELECT * FROM g17_inventory_asset_posted_position($1,$2::date)",
  [shop,'2026-12-04'])).rows[0];
 assert.equal(assetPosition.account_id,ids[2]);
 assert.equal(assetPosition.account_valid,true);
 assert.equal(assetPosition.has_mapping,true);
 assert.equal(assetPosition.journal_count,'1');
 assert.equal(assetPosition.audited_journal_count,'1');
 assert.equal(assetPosition.debit_minor,'0');
 assert.equal(assetPosition.credit_minor,'80');
 assert.equal(assetPosition.booked_asset_minor,'-80');
 assert.equal(assetPosition.other_cogs_asset_accounts,'0');
 assert.equal(assetPosition.scan_overflow,false);
  const invoice2=randomUUID(),line2=randomUUID(),movement2=randomUUID(),event2=randomUUID();
 await db.query(`INSERT INTO invoices(id,shop_id,created_at,total_minor,paid_minor,status,voided_at,tracked_order,discount_minor)
 VALUES($1,$2,'2020-05-04T05:00:00Z',500,0,'POSTED',NULL,false,0)`,[invoice2,shop]);
 await db.query(`INSERT INTO invoice_lines(id,shop_id,invoice_id,total_minor,product_id,quantity,unit_code,requires_delivery,delivered_quantity)
 VALUES($1,$2,$3,500,$4,1,'PCS',false,1)`,[line2,shop,invoice2,product]);
 assert.equal((await db.query('SELECT * FROM g17_post_immediate_invoice_engine($1,$2)',[shop,invoice2])).rows[0].exact_replay,false);
 await db.query(`INSERT INTO stock_movements(id,shop_id,product_id,invoice_line_id,kind,before_pieces,after_pieces,delta_pieces,created_at)
 VALUES($1,$2,$3,$4,'SALE',8,7,-1,'2020-05-04T05:00:03Z')`,[movement2,shop,product,line2]);
 await db.query(`INSERT INTO cogs_stock_events
  (id,shop_id,product_id,stock_movement_id,kind,invoice_line_id,
   recorded_at,valuation_version,on_hand_before,on_hand_after,physical_base,
   asset_before,asset_after,unknown_before,unknown_after,cost_minor,unknown_reason,source_evidence)
 SELECT $1,$2,$3,$4,'SALE',$5,'2020-05-04T05:00:03Z',3,8,7,-1,
  220,180,0,0,40,NULL,jsonb_build_array(jsonb_build_object('kind','APPROVED_OPENING',
   'referenceId',o.id::text,'sourceVersion',o.recorded_at::text))
 FROM cogs_opening_evidence o WHERE o.shop_id=$2 AND o.id=$6`,
 [event2,shop,product,movement2,line2,opening]);
 const purchaseOrder=randomUUID(),purchaseLine=randomUUID(),purchaseReceiptLine=randomUUID();
 const purchaseMovement=randomUUID(),purchaseEvent=randomUUID();
 await db.query("INSERT INTO purchase_order_lines(id,shop_id,purchase_order_id,product_id,base_units_per_pack,unit_cost_minor) VALUES($1,$2,$3,$4,5,30)",
   [purchaseLine,shop,purchaseOrder,product]);
 await db.query(`INSERT INTO purchase_receipt_lines(id,shop_id,order_id,product_id,
  purchase_order_line_id,received_pack_quantity,received_base_units,received_cost_minor,
  stock_before,stock_after) VALUES($1,$2,$3,$4,$5,2,10,60,0,10)`,
  [purchaseReceiptLine,shop,purchaseOrder,product,purchaseLine]);
 await db.query(`INSERT INTO stock_movements(id,shop_id,product_id,purchase_receipt_line_id,
  kind,before_pieces,after_pieces,delta_pieces,created_at)
  VALUES($1,$2,$3,$4,'PURCHASE',0,10,10,'2020-05-02T05:00:00Z')`,
  [purchaseMovement,shop,product,purchaseReceiptLine]);
 await db.query(`INSERT INTO cogs_stock_events
  (id,shop_id,product_id,stock_movement_id,kind,recorded_at,
   valuation_version,on_hand_before,on_hand_after,physical_base,
   asset_before,asset_after,unknown_before,unknown_after,cost_minor,unknown_reason,
   source_evidence,source_purchase_receipt_line_id)
  VALUES($1,$2,$3,$4,'PURCHASE','2020-05-02T05:00:00Z',2,0,10,10,
   0,60,0,0,NULL,'NON_SALE_PURCHASE_ASSET','[]'::jsonb,$5)`,
   [purchaseEvent,shop,product,purchaseMovement,purchaseReceiptLine]);
 await db.query(`UPDATE cogs_stock_events SET source_evidence=
  jsonb_build_array(jsonb_build_object('kind','VERIFIED_RECEIPT',
    'referenceId',$1::text,'sourceVersion','2')) WHERE id=$2`,
  [purchaseReceiptLine,event2]);
 await db.query('UPDATE purchase_receipt_lines SET received_cost_minor=59 WHERE id=$1',[purchaseReceiptLine]);
 await assert.rejects(db.query('SELECT * FROM g17_post_verified_cogs_engine($1,$2)',[shop,invoice2]),{code:'23514'});
 await db.query('UPDATE purchase_receipt_lines SET received_cost_minor=60 WHERE id=$1',[purchaseReceiptLine]);
 await db.query("UPDATE gl_accounting_periods SET status='CLOSED' WHERE shop_id=$1 AND period_start='2020-05-01'",[shop]);
 await assert.rejects(db.query('SELECT * FROM g17_post_verified_cogs_engine($1,$2)',[shop,invoice2]),{code:'40001'});
 assert.equal((await post()).rows[0].exact_replay,true); // unchanged replay does not insert in a closed month
 await db.query("UPDATE gl_accounting_periods SET status='OPEN' WHERE shop_id=$1 AND period_start='2020-05-01'",[shop]);
 const issueTwoCogs=await db.query('SELECT * FROM g17_post_verified_cogs_engine($1,$2)',[shop,invoice2]);
 assert.equal(issueTwoCogs.rows[0].exact_replay,false);
 assert.equal((await db.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1 AND source_kind='SALE_COGS_VERIFIED'",[shop])).rows[0].n,2);
 runtime=new pg.Client({connectionString:app.toString()});await runtime.connect();
 await runtime.query("SELECT set_config('app.shop_id',$1,false)",[shop]);
 await runtime.query("SELECT set_config('app.g17_bearer_token',$1,false)",[token]);
 const appInventory=await runtime.query(
   "SELECT * FROM g17_inventory_asset_posted_position($1,$2::date)",
   [shop,'2026-12-04']);
  assert.equal(appInventory.rows[0].account_id,ids[2]);
  assert.equal(appInventory.rows[0].journal_count,'2');
  assert.equal(appInventory.rows[0].audited_journal_count,'2');
  assert.equal(appInventory.rows[0].credit_minor,'120');
  assert.equal(appInventory.rows[0].booked_asset_minor,'-120');
  assert.equal(appInventory.rows[0].other_cogs_asset_accounts,'0');
  await assert.rejects(runtime.query('SELECT * FROM gl_journal_entries'),{code:'42501'});
  await assert.rejects(
   runtime.query('SELECT * FROM g17_inventory_asset_posted_position($1,$2::date)',
    [other,'2026-12-04']),{code:'42501'});
  await assert.rejects(runtime.query('SELECT * FROM g17_post_verified_cogs_engine($1,$2)',[shop,inv]),{code:'42501'});
 const ownerInvoiceRead=await runtime.query(
  'SELECT * FROM g17_recompute_invoice_source_digest($1,$2)',[shop,inv]);
 assert.equal(ownerInvoiceRead.rows[0].source_verified,true);
 assert.equal(ownerInvoiceRead.rows[0].digest_matches,true);
 await assert.rejects(runtime.query('SELECT * FROM g17_post_immediate_invoice_engine($1,$2)',[shop,inv]),{code:'42501'});
  const appRead=await runtime.query('SELECT * FROM g17_recompute_cogs_source_digest($1,$2)',[shop,inv]);
 assert.equal(appRead.rows[0].source_verified,true);
 assert.equal(appRead.rows[0].recomputed_digest,digestStored.rows[0].source_digest);
  await db.query("UPDATE cogs_stock_events SET source_evidence='[]'::jsonb WHERE id=$1",[event]);
 const missingEvidence=(await recompute()).rows[0];
 assert.equal(missingEvidence.source_verified,false);
 assert.equal(missingEvidence.recomputed_digest,null);
 assert.equal(missingEvidence.recomputed_cost_minor,null);
 await assert.rejects(post(),{code:'23514'});
 await db.query(`UPDATE cogs_stock_events e SET source_evidence=jsonb_build_array(
  jsonb_build_object('kind','APPROVED_OPENING','referenceId',o.id::text,
  'sourceVersion',o.recorded_at::text)) FROM cogs_opening_evidence o
  WHERE e.id=$1 AND o.id=$2`,[event,opening]);
 assert.equal((await post()).rows[0].exact_replay,true);
 assert.equal((await recompute()).rows[0].recomputed_digest,digestStored.rows[0].source_digest);
  await db.query("UPDATE cogs_stock_events SET cost_minor=81 WHERE id=$1",[event]);
 assert.equal((await recompute()).rows[0].source_verified,false);
 await assert.rejects(post(),{code:'23514'});
 await db.query("UPDATE cogs_stock_events SET cost_minor=80 WHERE id=$1",[event]);
 await db.query("SELECT set_config('app.shop_id',$1,false)",[other]);
 await assert.rejects(post(),{code:'42501'});
 await db.query("SELECT set_config('app.shop_id',$1,false)",[shop]);
 await db.query("UPDATE invoices SET status='REFUNDED' WHERE id=$1",[inv]);
  const review=(client:pg.Client)=>loadReturnCogsSourceTx(
   client as unknown as PoolClient,shop,inv);
  const absent=await review(db!);
  assert.equal(absent.status,'BLOCKED');
  assert.equal(absent.sourceCostMinor,null);
  assert.ok(absent.blockers.includes('NO_PHYSICAL_RETURN_SOURCE'));
  const refundedMovement=randomUUID(),refundedEvidence=randomUUID(),refundDoc=randomUUID();
  await db!.query("INSERT INTO refund_records(id,shop_id,invoice_id,amount_minor,recorded_at) VALUES($1,$2,$3,1000,now())",[refundDoc,shop,inv]);
  await db!.query(`INSERT INTO stock_movements(id,shop_id,product_id,invoice_line_id,kind,
    reverses_id,before_pieces,after_pieces,delta_pieces,created_at)
   VALUES($1,$2,$3,$4,'REFUND',$5,8,9,1,'2020-05-05T05:00:00Z')`,
   [refundedMovement,shop,product,line,movement]);
  await db!.query(`INSERT INTO cogs_stock_events
   (id,shop_id,product_id,stock_movement_id,kind,invoice_line_id,recorded_at,
    valuation_version,on_hand_before,on_hand_after,physical_base,asset_before,asset_after,
    unknown_before,unknown_after,cost_minor,unknown_reason,source_evidence)
   SELECT $1,$2,$3,$4,'REFUND',$5,'2020-05-05T05:00:00Z',
    4,8,9,1,220,260,0,0,40,NULL,source_evidence
   FROM cogs_stock_events WHERE id=$6`,
   [refundedEvidence,shop,product,refundedMovement,line,event]);
  const ownerReturn=await review(db!);
  assert.equal(ownerReturn.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED');
  assert.equal(ownerReturn.sourceCostMinor,'40');
  assert.equal(ownerReturn.canPostJournal,false);
  const appReturn=await review(runtime!);
  assert.equal(appReturn.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED');
  assert.equal(appReturn.sourceCostMinor,'40');
  await db!.query("UPDATE cogs_stock_events SET cost_minor=41,asset_after=261 WHERE id=$1",[refundedEvidence]);
  const mismatched=await review(db!);
  assert.equal(mismatched.status,'BLOCKED');
  assert.equal(mismatched.sourceCostMinor,null);
  await db!.query("SELECT set_config('app.shop_id',$1,false)",[other]);
  await assert.rejects(review(db!),{code:'42501'});
  await db!.query("SELECT set_config('app.shop_id',$1,false)",[shop]);
 await assert.rejects(post(),{code:'23514'});
});
 const cashAccount=randomUUID(),paymentId=randomUUID(),refundId=randomUUID();
 // Real GL262 issue and GL269 original COGS journals were created above via
 // authentic source-locked DB functions, not fabricated journal table inserts.
 await db.query("INSERT INTO gl_chart_accounts(shop_id,id,code,name,kind,active,created_by) VALUES($1,$2,'CASH-01','Cash control','ASSET',true,$3)",[shop,cashAccount,actor]);
 await db.query("INSERT INTO gl_payment_mapping_revisions(shop_id,revision,request_id,slots,configured_by) VALUES($1,2,$2,$3,$4)",[
  shop,randomUUID(),JSON.stringify({...slots,CASH_RECORDED_CLEARING:{accountId:cashAccount,accountRevision:'1'}}),actor]);
 await db.query("INSERT INTO invoice_payments(id,shop_id,invoice_id,method,amount_minor,received_at,received_on) VALUES($1,$2,$3,'CASH',1000,'2020-05-04T05:00:00.500Z','2020-05-04')",[paymentId,shop,inv]);
 const paymentPosting=await db.query('SELECT * FROM g17_post_recorded_payment_engine($1,$2)',[shop,paymentId]);
 assert.equal(paymentPosting.rows[0].exact_replay,false);
 await db.query("UPDATE invoices SET status='REFUNDED' WHERE shop_id=$1 AND id=$2",[shop,inv]);
 await db.query("INSERT INTO refund_records(id,shop_id,invoice_id,amount_minor,method,recorded_at,recorded_only) VALUES($1,$2,$3,1000,'CASH','2020-05-06T05:00:00Z',true)",[refundId,shop,inv]);
 const fullMoneyRefund=await db.query('SELECT * FROM g17_post_full_immediate_refund_engine($1,$2)',[shop,refundId]);
 assert.equal(fullMoneyRefund.rows[0].exact_replay,false);
 const reversal=()=>db!.query('SELECT * FROM g17_post_full_immediate_cogs_reversal_engine($1,$2)',[shop,refundId]);
 await assert.rejects(reversal(),{code:'23514'});
 assert.equal((await db.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1 AND source_kind='JOURNAL_REVERSAL'",[shop])).rows[0].n,1);
 const returnMovement=randomUUID(),returnEvent=randomUUID();
 await db.query(\`INSERT INTO stock_movements(id,shop_id,product_id,invoice_line_id,kind,
   reverses_id,before_pieces,after_pieces,delta_pieces,created_at)
  VALUES($1,$2,$3,$4,'REFUND',$5,8,10,2,'2020-05-05T05:00:00Z')\`,
  [returnMovement,shop,product,line,movement]);
 await db.query(\`INSERT INTO cogs_stock_events(id,shop_id,product_id,stock_movement_id,kind,
   invoice_line_id,recorded_at,valuation_version,on_hand_before,on_hand_after,physical_base,
   asset_before,asset_after,unknown_before,unknown_after,cost_minor,unknown_reason,source_evidence)
  SELECT $1,$2,$3,$4,'REFUND',$5,'2020-05-05T05:00:00Z',
    3,8,10,2,220,300,0,0,80,NULL,source_evidence
  FROM cogs_stock_events WHERE id=$6\`,
  [returnEvent,shop,product,returnMovement,line,event]);
 // Original source must survive tampering and both cost/asset sides match exactly.
 await db.query("UPDATE cogs_stock_events SET cost_minor=81,asset_after=301 WHERE id=$1",[returnEvent]);
 await assert.rejects(reversal(),{code:'23514'});
 await db.query("UPDATE cogs_stock_events SET cost_minor=80,asset_after=300 WHERE id=$1",[returnEvent]);
 second=new pg.Client({connectionString:owner.toString()});await second.connect();
 await second.query("SELECT set_config('app.shop_id',$1,false)",[shop]);
 await second.query("SELECT set_config('app.g17_bearer_token',$1,false)",[token]);
 const [a,b]=await Promise.all([
   reversal(),second.query('SELECT * FROM g17_post_full_immediate_cogs_reversal_engine($1,$2)',[shop,refundId])
 ]);
 const pair=[a.rows[0],b.rows[0]];
 assert.deepEqual(pair.map(r=>r.exact_replay).sort(),[false,true]);
 assert.equal(pair[0].journal_id,pair[1].journal_id);
 const booked=(await db.query("SELECT * FROM gl_journal_entries WHERE shop_id=$1 AND source_kind='SALE_COGS_VERIFIED' AND source_id=$2",[shop,inv])).rows[0];
 const credited=await db.query("SELECT * FROM gl_journal_entries WHERE shop_id=$1 AND source_kind='JOURNAL_REVERSAL' AND source_id=$2",[shop,booked.id]);
 assert.equal(credited.rowCount,1);
 assert.equal(credited.rows[0].reverses_id,booked.id);
 assert.equal(credited.rows[0].debit_minor,'80');
 assert.equal(credited.rows[0].credit_minor,'80');
 assert.equal((await db.query("SELECT count(*)::int n FROM gl_journal_source_audit WHERE shop_id=$1 AND journal_id=$2",[shop,credited.rows[0].id])).rows[0].n,1);
 assert.deepEqual(new Set(credited.rows[0].lines.map((l:any)=>l.side)),new Set(['DEBIT','CREDIT']));
 assert.equal((await reversal()).rows[0].exact_replay,true);
 // A closed month allows unchanged replay, not new posting.
 await db.query("UPDATE gl_accounting_periods SET status='CLOSED' WHERE shop_id=$1 AND period_start='2020-05-01'",[shop]);
 assert.equal((await reversal()).rows[0].exact_replay,true);
 await db.query("UPDATE cogs_stock_events SET cost_minor=79,asset_after=299 WHERE id=$1",[returnEvent]);
 await assert.rejects(reversal(),{code:'23514'});
 await db.query("UPDATE cogs_stock_events SET cost_minor=80,asset_after=300 WHERE id=$1",[returnEvent]);
 await db.query("SELECT set_config('app.shop_id',$1,false)",[other]);
 await assert.rejects(reversal(),{code:'42501'});
 await db.query("SELECT set_config('app.shop_id',$1,false)",[shop]);
 runtime=new pg.Client({connectionString:app.toString()});await runtime.connect();
 await runtime.query("SELECT set_config('app.shop_id',$1,false)",[shop]);
 await runtime.query("SELECT set_config('app.g17_bearer_token',$1,false)",[token]);
 assert.equal((await db.query("SELECT has_function_privilege('ozzyl_app','public.g17_post_full_immediate_cogs_reversal_engine(uuid,uuid)','EXECUTE') v")).rows[0].v,false);
 await assert.rejects(runtime.query('SELECT * FROM g17_post_full_immediate_cogs_reversal_engine($1,$2)',[shop,refundId]),{code:'42501'});
 await assert.rejects(runtime.query('INSERT INTO gl_journal_entries(shop_id) VALUES($1)',[shop]),{code:'42501'});
});
