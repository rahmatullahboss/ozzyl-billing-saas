import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
import {loadReturnCogsSourceTx} from '../src/retail/gl-return-cogs-source.js';
import {runMultiLinePartialPairPg18} from './gl05at-zm-multiline-pg18-fixture.js';
import {loadTrackedJournalReadbackTx} from '../src/retail/gl-tracked-original-journal-readback.js';
import type {PoolClient} from 'pg';

test('GL05L restricted original COGS writer, real PG18 journal/period/RLS', {timeout:120000},async t=>{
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
 let db:pg.Client|undefined,runtime:pg.Client|undefined,created=false,connected=false;
 t.after(async()=>{
  await runtime?.end().catch(()=>undefined);await db?.end().catch(()=>undefined);
  if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
  if(connected)await admin.end();
 });
 await admin.connect();connected=true;
 await admin.query('CREATE DATABASE "'+name+'"');created=true;
 db=new pg.Client({connectionString:owner.toString()});await db.connect();
 assert.match((await db.query('SHOW server_version_num')).rows[0].server_version_num,/^18/);
 await db.query("\n    CREATE TABLE users(id uuid PRIMARY KEY,email text,display_name text,\n      password_hash text,email_verified_at timestamptz);\n    CREATE TABLE sessions(token_hash text PRIMARY KEY,user_id uuid NOT NULL REFERENCES users(id),\n      expires_at timestamptz NOT NULL);\n    CREATE TABLE shops(id uuid PRIMARY KEY,slug text,name text,owner_user_id uuid REFERENCES users(id),\n      active_until timestamptz NOT NULL,subscription_mode text NOT NULL DEFAULT 'FIXED',\n      subscription_disabled_at timestamptz);\n    CREATE TABLE memberships(shop_id uuid NOT NULL REFERENCES shops(id),\n      user_id uuid NOT NULL REFERENCES users(id),role text NOT NULL,\n      active boolean NOT NULL DEFAULT true,invite_revoked_at timestamptz,\n      PRIMARY KEY(shop_id,user_id));\n    GRANT SELECT ON users,sessions,shops,memberships TO ozzyl_app;\n    -- Minimal historical-reader table interfaces; exact G16 reader SQL runs below.\n    CREATE TABLE invoices(id uuid PRIMARY KEY,shop_id uuid,created_at timestamptz,issue_branch_id uuid,\n      total_minor bigint,paid_minor bigint,status text,voided_at timestamptz,tracked_order boolean,\n       discount_minor bigint NOT NULL DEFAULT 0);\n    CREATE TABLE invoice_payments(shop_id uuid,invoice_id uuid,amount_minor bigint,received_at timestamptz,\n       g16_correction_source_payment_id uuid,g16_correction_paired_payment_id uuid,\n       id uuid,method text,received_on date,collected_branch_id uuid);\n    CREATE TABLE invoice_lines(id uuid PRIMARY KEY,shop_id uuid,invoice_id uuid,total_minor bigint);\n     CREATE TABLE invoice_tax_snapshots(shop_id uuid,invoice_id uuid,subtotal_minor bigint,\n       tax_minor bigint,total_minor bigint,policy_version bigint,rate_bps integer,calculation_mode text,\n       PRIMARY KEY(shop_id,invoice_id));\n     CREATE TABLE invoice_order_returns(shop_id uuid,invoice_id uuid,credit_minor bigint,refund_minor bigint,recorded_at timestamptz);\n    CREATE TABLE invoice_order_partial_returns(LIKE invoice_order_returns);\n    ALTER TABLE invoice_order_partial_returns ADD COLUMN id uuid;\n    CREATE TABLE invoice_order_partial_return_lines(shop_id uuid,partial_return_id uuid,invoice_line_id uuid,restocked_pieces bigint,inspected boolean,restockable boolean);\n    GRANT SELECT ON invoice_order_partial_return_lines TO ozzyl_app;\n    CREATE TABLE refund_records(id uuid,shop_id uuid,invoice_id uuid,amount_minor bigint,recorded_at timestamptz,\n       method text NOT NULL DEFAULT 'CASH',partial_return_id uuid,recorded_only boolean NOT NULL DEFAULT true);\n    CREATE TABLE g16_refund_payment_allocations(shop_id uuid,refund_id uuid,amount_minor bigint,recorded_at timestamptz);\n    GRANT SELECT ON invoices,invoice_payments,invoice_order_returns,invoice_order_partial_returns,\n      refund_records,g16_refund_payment_allocations TO ozzyl_app;\n    CREATE TABLE purchase_receipts(id uuid PRIMARY KEY,shop_id uuid,order_id uuid,total_minor bigint,created_at timestamptz);\n    CREATE TABLE purchase_receipt_lines(id uuid PRIMARY KEY,shop_id uuid,receipt_id uuid,order_id uuid,received_cost_minor bigint);\n    CREATE TABLE purchase_payables(id uuid PRIMARY KEY,shop_id uuid,receipt_id uuid,order_id uuid,original_amount_minor bigint,created_at timestamptz);\n    CREATE TABLE purchase_supplier_payments(id uuid PRIMARY KEY,shop_id uuid,payable_id uuid,amount_minor bigint,recorded_at timestamptz);\n    CREATE TABLE purchase_supplier_returns(id uuid PRIMARY KEY,shop_id uuid,payable_id uuid,credit_minor bigint,recorded_at timestamptz);\n    CREATE TABLE purchase_supplier_return_allocations(id uuid PRIMARY KEY,shop_id uuid,return_id uuid,payable_id uuid,ap_offset_minor bigint,receivable_minor bigint,created_at timestamptz);\n    CREATE TABLE catalog_products(id uuid PRIMARY KEY,shop_id uuid,created_at timestamptz,track_stock boolean,stock_on_hand bigint,name text DEFAULT 'QA',unit_code text DEFAULT 'PCS');\n    CREATE TABLE stock_movements(id uuid PRIMARY KEY,shop_id uuid,product_id uuid,created_at timestamptz,\n      kind text,before_pieces bigint,after_pieces bigint,delta_pieces bigint,invoice_line_id uuid,purchase_receipt_line_id uuid,reverses_id uuid);\n    CREATE TABLE cogs_opening_evidence(id uuid PRIMARY KEY,shop_id uuid,product_id uuid,recorded_at timestamptz,physical_base bigint,approved_asset_minor bigint);\n    CREATE TABLE cogs_stock_events(id uuid PRIMARY KEY,shop_id uuid,product_id uuid,stock_movement_id uuid,kind text,invoice_line_id uuid,\n      recorded_at timestamptz,valuation_version bigint,on_hand_before bigint,on_hand_after bigint,physical_base bigint,\n      asset_before bigint,asset_after bigint,unknown_before bigint,unknown_after bigint,cost_minor bigint,unknown_reason text,\n      source_evidence jsonb,source_purchase_receipt_line_id uuid);\n    CREATE TABLE purchase_order_lines(id uuid PRIMARY KEY,shop_id uuid,purchase_order_id uuid,product_id uuid,base_units_per_pack bigint,unit_cost_minor bigint);\n    ALTER TABLE purchase_receipt_lines ADD COLUMN product_id uuid, ADD COLUMN purchase_order_line_id uuid,\n      ADD COLUMN received_base_units bigint, ADD COLUMN received_pack_quantity numeric, ADD COLUMN stock_before bigint, ADD COLUMN stock_after bigint;\n    -- Mirror relevant existing migration 006/055 lookup indexes for scale QA.\n    CREATE INDEX ON stock_movements(shop_id,product_id,created_at DESC);\n    CREATE UNIQUE INDEX ON cogs_opening_evidence(shop_id,product_id);\n    CREATE INDEX ON cogs_stock_events(shop_id,product_id,valuation_version);\n    CREATE UNIQUE INDEX ON cogs_stock_events(shop_id,stock_movement_id);\n    GRANT SELECT ON cogs_stock_events,purchase_order_lines TO ozzyl_app;\n    GRANT SELECT ON purchase_receipts,purchase_receipt_lines,purchase_payables,purchase_supplier_payments,\n      purchase_supplier_returns,purchase_supplier_return_allocations,catalog_products,stock_movements,cogs_opening_evidence TO ozzyl_app;\n  ");
 await db.query(`ALTER TABLE invoice_lines ADD COLUMN product_id uuid,
   ADD COLUMN quantity numeric,ADD COLUMN unit_code text,
   ADD COLUMN requires_delivery boolean DEFAULT false,
   ADD COLUMN delivered_quantity numeric`);
 await db.query('ALTER TABLE invoice_lines ADD COLUMN IF NOT EXISTS line_no integer');
 await db.query('GRANT SELECT ON invoice_lines TO ozzyl_app');
  await db.query(await readFile(new URL('./fixtures/gl05-return-review-schema.sql',import.meta.url),'utf8'));
  assert.ok(MIGRATION_FILES.includes('340_gl_tracked_original_journal_readback.sql'),
  'Canonical SQL340 tracked readback must be registered before GL05AD candidate QA');
 for(let n=252;n<=273;n++){
  const file=MIGRATION_FILES.find(f=>Number(f.slice(0,3))===n);
  assert.ok(file,'Missing migration '+n);
  const sql=await readFile(new URL('../sql/'+file,import.meta.url),'utf8');
  await db.query(sql);
 }
 await db.query(await readFile(new URL('../sql/276_gl_cogs_reversal_journal_readback_readonly.sql',import.meta.url),'utf8'));
 // GL05AD candidate SQL: disposable PG18 only; no migration manifest changes.
 await db.query(await readFile(new URL(
  '../sql/341_gl_tracked_original_source_guard.sql',
  import.meta.url),'utf8'));
 await db.query(await readFile(new URL(
  '../sql/342_gl_tracked_original_pair_writer_private.sql',
  import.meta.url),'utf8'));
 // GL05AE remains outside canonical manifest: separated tracked-read-only function.
 await db.query(await readFile(new URL(
  '../sql/340_gl_tracked_original_journal_readback.sql',
  import.meta.url),'utf8'));
 // Current GL05AI readback needs the exact production document money columns.
 await db.query("ALTER TABLE invoice_order_partial_returns ADD COLUMN IF NOT EXISTS recorded_only boolean NOT NULL DEFAULT true");
 await db.query("ALTER TABLE invoice_order_partial_return_lines ADD COLUMN IF NOT EXISTS credit_minor bigint, ADD COLUMN IF NOT EXISTS quantity numeric, ADD COLUMN IF NOT EXISTS released_pieces bigint");
 await db.query("ALTER TABLE invoice_order_partial_returns ADD COLUMN IF NOT EXISTS actor_user_id uuid");
 if(process.env.GL05AL_LOCAL_QA==='YES'){
  await db.query(await readFile(new URL('../sql/candidates/gl05al_partial_original_source_lock_UNNUMBERED.sql',import.meta.url),'utf8'));
  await db.query(await readFile(new URL('../sql/candidates/gl05am_partial_cogs_post_private_UNNUMBERED.sql',import.meta.url),'utf8'));
  if(process.env.GL05AT_ZP_LOCAL_QA==='YES')
   await db.query(await readFile(new URL('../sql/candidates/gl05at_zp_tracked_recorded_payment_private_UNNUMBERED.sql',import.meta.url),'utf8'));
  if(process.env.GL05AT_ZR_LOCAL_QA==='YES')
   await db.query(await readFile(new URL('../sql/candidates/gl05at_zr_zero_tax_partial_revenue_pair_UNNUMBERED.sql',import.meta.url),'utf8'));
  const acl=await db.query(`SELECT
   has_function_privilege('ozzyl_app','public.g17_lock_partial_original_pair(uuid,uuid)','EXECUTE') locked,
   has_function_privilege('ozzyl_app','public.g17_tracked_original_source_snapshot_mode(uuid,uuid,boolean)','EXECUTE') mode,
   has_function_privilege('ozzyl_app','public.g17_lock_partial_return_physical_source(uuid,uuid,uuid)','EXECUTE') physical,
   has_function_privilege('ozzyl_app','public.g17_post_tracked_partial_cogs_engine(uuid,uuid,uuid)','EXECUTE') writer`);
  assert.deepEqual(acl.rows[0],{locked:false,mode:false,physical:false,writer:false});
  if(process.env.GL05AT_ZR_LOCAL_QA==='YES'){
   const restricted=await db.query(`SELECT has_function_privilege('ozzyl_app',
     'public.g17_post_tracked_partial_zero_tax_pair(uuid,uuid,uuid)','EXECUTE') denied`);
   assert.equal(restricted.rows[0].denied,false,'ZR normal app cannot execute finance writer');
   if(process.env.GL05AT_ZP_LOCAL_QA==='YES'){
    const denied=await db.query(`SELECT has_function_privilege('ozzyl_app',
      'public.g17_post_tracked_recorded_payment_private(uuid,uuid)',
      'EXECUTE') AS denied`);
    assert.equal(denied.rows[0].denied,false,'NORMAL_APP_CANNOT_POST_TRACKED_PAYMENT');
   }
  }
 }
 const permits=await db.query(`SELECT
  has_function_privilege('ozzyl_app','public.g17_tracked_original_source_snapshot(uuid,uuid)','EXECUTE') guard,
  has_function_privilege('ozzyl_app','public.g17_post_tracked_invoice_engine(uuid,uuid)','EXECUTE') invoice,
  has_function_privilege('ozzyl_app','public.g17_post_tracked_cogs_engine(uuid,uuid)','EXECUTE') cogs,
  has_function_privilege('ozzyl_app','public.g17_post_tracked_original_pair_engine(uuid,uuid)','EXECUTE') pair`);
 assert.deepEqual(permits.rows[0],{guard:false,invoice:false,cogs:false,pair:false});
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
 const ids=Array.from({length:5},()=>randomUUID());
 const accounts=[['AR-01','ASSET'],['REV-01','REVENUE'],['INV-01','ASSET'],['COGS-01','EXPENSE'],['CASH-CLEAR-01','ASSET']];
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
  COGS_EXPENSE:{accountId:ids[3],accountRevision:'1'},
  CASH_RECORDED_CLEARING:{accountId:ids[4],accountRevision:'1'}
 };
 await db.query("INSERT INTO gl_payment_mapping_revisions(shop_id,revision,request_id,slots,configured_by) VALUES($1,1,$2,$3,$4)",
  [shop,randomUUID(),JSON.stringify(slots),actor]);
 await db.query("INSERT INTO gl_accounting_periods(shop_id,period_start,status,revision,last_request_id,changed_by) VALUES($1,'2020-05-01','OPEN',1,$2,$3)",
  [shop,randomUUID(),actor]);
 await db.query(`INSERT INTO invoices(id,shop_id,created_at,total_minor,paid_minor,status,voided_at,tracked_order,discount_minor)
  VALUES($1,$2,'2020-05-04T05:00:00Z',1000,0,'POSTED',NULL,false,0)`,[inv,shop]);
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

 // GL05AB: disposable PG18 partial physical document + exact source SALE.
 const partialDoc=randomUUID(),partialMove=randomUUID(),partialCostEvent=randomUUID();
 await db.query("INSERT INTO invoice_order_partial_returns(id,shop_id,invoice_id,credit_minor,refund_minor,recorded_at) VALUES($1,$2,$3,80,0,'2020-05-05T05:00:00Z')",[partialDoc,shop,invoice2]);
 await db.query("INSERT INTO invoice_order_partial_return_lines(shop_id,partial_return_id,invoice_id,invoice_line_id,unhanded_quantity,received_quantity,restocked_pieces,inspected,restockable) VALUES($1,$2,$3,$4,0,1,1,true,true)",[shop,partialDoc,invoice2,line2]);
 await db.query("INSERT INTO stock_movements(id,shop_id,product_id,invoice_line_id,kind,order_partial_return_id,before_pieces,after_pieces,delta_pieces,created_at) VALUES($1,$2,$3,$4,'RETURN',$5,7,8,1,'2020-05-05T05:00:01Z')",[partialMove,shop,product,line2,partialDoc]);
 await db.query("INSERT INTO cogs_stock_events(id,shop_id,product_id,stock_movement_id,kind,invoice_line_id,recorded_at,valuation_version,on_hand_before,on_hand_after,physical_base,asset_before,asset_after,unknown_before,unknown_after,cost_minor,unknown_reason,source_evidence) SELECT $1,$2,$3,$4,'RETURN',$5,'2020-05-05T05:00:01Z',4,7,8,1,180,220,0,0,40,NULL,source_evidence FROM cogs_stock_events WHERE id=$6",[partialCostEvent,shop,product,partialMove,line2,event2]);
 const partialRead=()=>loadReturnCogsSourceTx(db as unknown as PoolClient,shop,invoice2);
 const completePartial=await partialRead();
 assert.equal(completePartial.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED',completePartial.blockers.join(','));
 assert.equal(completePartial.partialPhysicalCoverageMatched,true);
 assert.equal(completePartial.partialPhysicalCoverage?.verifiedPhysicalLineCount,'1');
 assert.equal(completePartial.partialPhysicalCoverage?.expectedRestockPieces,'1');
 assert.equal(completePartial.partialPhysicalCoverage?.observedRestockPieces,'1');
 assert.equal(completePartial.costAllocations[0]?.originalSaleMovementId,movement2);
 assert.equal(completePartial.costAllocations[0]?.returnMovementId,partialMove);
 assert.equal(completePartial.sourceCostMinor,'40');
 assert.equal(completePartial.adjustmentScope,'PARTIAL_ADJUSTMENT_WRITER_NOT_AVAILABLE');
 assert.equal(completePartial.canPostJournal,false);
 await db.query('UPDATE invoice_order_partial_return_lines SET restocked_pieces=2 WHERE shop_id=$1 AND partial_return_id=$2',[shop,partialDoc]);
 const brokenPartial=await partialRead();
 assert.equal(brokenPartial.status,'BLOCKED');
 assert.ok(brokenPartial.blockers.includes('PARTIAL_RETURN_DOCUMENT_LINE_COVERAGE_MISMATCH'));
 assert.equal(brokenPartial.sourceCostMinor,null);
 await db.query('UPDATE invoice_order_partial_return_lines SET restocked_pieces=1 WHERE shop_id=$1 AND partial_return_id=$2',[shop,partialDoc]);

 // A second invoice/document line without a real RETURN cannot be justified
 // by the first line's valid stock source (in isolated schema only).
 const missingLine=randomUUID();
 await db.query("INSERT INTO invoice_lines(id,shop_id,invoice_id,total_minor,product_id,quantity,unit_code,requires_delivery,delivered_quantity) VALUES($1,$2,$3,0,$4,1,'PCS',false,1)",[missingLine,shop,invoice2,product]);
 await db.query("INSERT INTO invoice_order_partial_return_lines(shop_id,partial_return_id,invoice_id,invoice_line_id,unhanded_quantity,received_quantity,restocked_pieces,inspected,restockable) VALUES($1,$2,$3,$4,0,1,1,true,true)",[shop,partialDoc,invoice2,missingLine]);
 const missingPhysical=await partialRead();
 assert.equal(missingPhysical.status,'BLOCKED');
 assert.ok(missingPhysical.blockers.includes('PARTIAL_RETURN_DOCUMENT_LINE_COVERAGE_MISMATCH'));
 assert.equal(missingPhysical.partialPhysicalCoverage?.physicalLineCount,'2');
 assert.equal(missingPhysical.partialPhysicalCoverage?.verifiedPhysicalLineCount,'1');
 assert.equal(missingPhysical.sourceCostMinor,null);
 await db.query("DELETE FROM invoice_order_partial_return_lines WHERE shop_id=$1 AND partial_return_id=$2 AND invoice_line_id=$3",[shop,partialDoc,missingLine]);
 await db.query("DELETE FROM invoice_lines WHERE id=$1",[missingLine]);
 const forgedSale=randomUUID();
 await db.query("INSERT INTO stock_movements(id,shop_id,product_id,invoice_line_id,kind,before_pieces,after_pieces,delta_pieces,created_at) VALUES($1,$2,$3,$4,'SALE',8,7,-1,'2020-05-04T05:00:04Z')",[forgedSale,shop,product,line2]);
 const ambiguousPartial=await partialRead();
 assert.equal(ambiguousPartial.status,'BLOCKED');
 assert.equal(ambiguousPartial.partialPhysicalCoverage?.ambiguousOriginalSaleLines,'1');
 await db.query('DELETE FROM stock_movements WHERE id=$1',[forgedSale]);
 assert.equal((await partialRead()).status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED');
 // GL05AC — actual PG18 tracked handover evidence, original cost admission
 // candidate and intentionally unavailable GL262/269 original journal writers.
 const trackInvoice=randomUUID(),trackLine=randomUUID(),trackSale=randomUUID(),
  trackEvent=randomUUID(),trackLocation=randomUUID(),trackBranch=randomUUID(),
  trackHandover=randomUUID(),trackHandoverLine=randomUUID();
 const zrCase=process.env.GL05AT_ZR_LOCAL_QA==='YES';
 await db.query("INSERT INTO invoices(id,shop_id,created_at,total_minor,paid_minor,status,voided_at,tracked_order,discount_minor) VALUES($1,$2,'2020-05-04T05:00:00Z',800,$3,'POSTED',NULL,true,0)",[trackInvoice,shop,zrCase?0:200]);
 if(!zrCase)await db.query("INSERT INTO invoice_payments(id,shop_id,invoice_id,amount_minor,received_at,method,received_on) VALUES($1,$2,$3,200,'2020-05-04T05:00:00Z','CASH','2020-05-04')",[randomUUID(),shop,trackInvoice]);
 await db.query("INSERT INTO invoice_lines(id,shop_id,invoice_id,total_minor,product_id,quantity,unit_code,requires_delivery,delivered_quantity,reserved_pieces,source_location_id) VALUES($1,$2,$3,800,$4,2,'PCS',true,2,0,$5)",[trackLine,shop,trackInvoice,product,trackLocation]);
 await db.query("INSERT INTO inventory_locations(id,shop_id,branch_id,active,kind) VALUES($1,$2,$3,true,'SALEABLE')",[trackLocation,shop,trackBranch]);
 await db.query("INSERT INTO invoice_handovers(id,shop_id,invoice_id,actor_user_id,handover_branch_id,handed_over_on,recorded_at) VALUES($1,$2,$3,$4,$5,'2020-05-04','2020-05-04T05:00:04Z')",[trackHandover,shop,trackInvoice,actor,trackBranch]);
 await db.query("INSERT INTO invoice_handover_lines(id,shop_id,invoice_id,handover_id,invoice_line_id,quantity) VALUES($1,$2,$3,$4,$5,2)",[trackHandoverLine,shop,trackInvoice,trackHandover,trackLine]);
 await db.query("INSERT INTO stock_movements(id,shop_id,product_id,invoice_line_id,handover_line_id,location_id,actor_user_id,kind,before_pieces,after_pieces,delta_pieces,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,'SALE',8,6,-2,'2020-05-04T05:00:05Z')",[trackSale,shop,product,trackLine,trackHandoverLine,trackLocation,actor]);
 await db.query("INSERT INTO location_stock_events(shop_id,product_id,source_kind,source_id,location_id,actor_user_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base) VALUES($1,$2,'HANDOVER',$3,$4,$5,8,-2,6,2,-2,0)",[shop,product,trackHandoverLine,trackLocation,actor]);
 await db.query("INSERT INTO cogs_stock_events(id,shop_id,product_id,stock_movement_id,kind,invoice_line_id,recorded_at,valuation_version,on_hand_before,on_hand_after,physical_base,asset_before,asset_after,unknown_before,unknown_after,cost_minor,unknown_reason,source_evidence) SELECT $1,$2,$3,$4,'SALE',$5,'2020-05-04T05:00:05Z',2,8,6,-2,220,140,0,0,80,NULL,source_evidence FROM cogs_stock_events WHERE id=$6",[trackEvent,shop,product,trackSale,trackLine,event]);

 // GL05AD: physical source guard and restricted actual immutable journals.
 const beforePair=await loadTrackedJournalReadbackTx(db as unknown as PoolClient,shop,trackInvoice);
 assert.equal(beforePair.status,'NO_TRACKED_JOURNALS');
 assert.equal(beforePair.postedOriginalCogsMinor,null);
 const oldReadback=await loadTrackedJournalReadbackTx(db as unknown as PoolClient,shop,inv);
 assert.equal(oldReadback.status,'LEGACY_ONLY_NO_TRACKED_JOURNALS');
 assert.equal(oldReadback.postedOriginalCogsMinor,null);
 const physical=await db.query('SELECT * FROM g17_tracked_original_source_snapshot($1,$2)',[shop,trackInvoice]);
 assert.equal(physical.rows[0].cost_minor,'80');
 assert.equal(physical.rows[0].effective_day?.toISOString().slice(0,10),'2020-05-04');
 assert.equal(physical.rows[0].source_snapshot.length,1);
 // Deliberately create only the issue half inside a disposable transaction,
 // read the incomplete pair, then rollback so no orphan remains.
 await db.query('BEGIN');
 try{
  const alone=await db.query('SELECT * FROM g17_post_tracked_invoice_engine($1,$2)',[shop,trackInvoice]);
  assert.equal(alone.rows[0].exact_replay,false);
  const incomplete=await loadTrackedJournalReadbackTx(db as unknown as PoolClient,shop,trackInvoice);
  assert.equal(incomplete.status,'INCOMPLETE_OR_SOURCE_CONFLICT');
  assert.equal(incomplete.postedOriginalCogsMinor,null);
  assert.equal(incomplete.canPostJournal,false);
 }finally{await db.query('ROLLBACK');}
 assert.equal((await loadTrackedJournalReadbackTx(db as unknown as PoolClient,shop,trackInvoice)).status,'NO_TRACKED_JOURNALS');
 await assert.rejects(db.query('SELECT * FROM g17_post_tracked_cogs_engine($1,$2)',[shop,trackInvoice]),{code:'40001'});
 await db.query("UPDATE gl_accounting_periods SET status='CLOSED' WHERE shop_id=$1 AND period_start='2020-05-01'",[shop]);
 await assert.rejects(db.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,trackInvoice]),{code:'40001'});
 assert.equal((await db.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1 AND source_id=$2",[shop,trackInvoice])).rows[0].n,0);
 await db.query("UPDATE gl_accounting_periods SET status='OPEN' WHERE shop_id=$1 AND period_start='2020-05-01'",[shop]);
 // First half must be rolled back if COGS account is unavailable. The
 // Owner cannot end up with a revenue journal but missing Inventory/COGS.
 await db.query('UPDATE gl_chart_accounts SET active=false WHERE shop_id=$1 AND id=$2',[shop,ids[3]]);
 await assert.rejects(db.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,trackInvoice]),{code:'40001'});
 assert.equal((await db.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1 AND source_id=$2",[shop,trackInvoice])).rows[0].n,0);
 await db.query('UPDATE gl_chart_accounts SET active=true WHERE shop_id=$1 AND id=$2',[shop,ids[3]]);
 // Two authenticated Owner sessions must serialize one exact source.
 const parallel=new pg.Client({connectionString:owner.toString()});await parallel.connect();
 let paired:pg.QueryResult[];
 try{
  await parallel.query("SELECT set_config('app.shop_id',$1,false)",[shop]);
  await parallel.query("SELECT set_config('app.g17_bearer_token',$1,false)",[token]);
  paired=await Promise.all([
   db.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,trackInvoice]),
   parallel.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,trackInvoice])
  ]);
 }finally{await parallel.end();}
 assert.deepEqual(paired.map(p=>p.rows[0].exact_replay).sort(),[false,true]);
 const trackedPair=paired.find(p=>p.rows[0].exact_replay===false)!;
 assert.notEqual(trackedPair.rows[0].invoice_journal_id,trackedPair.rows[0].cogs_journal_id);
 assert.match(trackedPair.rows[0].invoice_receipt_digest,/^[a-f0-9]{64}$/);
 assert.match(trackedPair.rows[0].cogs_receipt_digest,/^[a-f0-9]{64}$/);
 assert.equal((await db.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,trackInvoice])).rows[0].exact_replay,true);
 const trackedIssue=await db.query('SELECT * FROM g17_post_tracked_invoice_engine($1,$2)',[shop,trackInvoice]);
 assert.equal(trackedIssue.rows[0].exact_replay,true);
 const issuePost=await db.query("SELECT * FROM gl_journal_entries WHERE shop_id=$1 AND source_kind='TRACKED_INVOICE_ISSUED' AND source_id=$2",[shop,trackInvoice]);
 assert.equal(issuePost.rows[0].debit_minor,'800');
 assert.equal(issuePost.rows[0].credit_minor,'800');
 assert.equal(issuePost.rows[0].effective_day.toISOString().slice(0,10),'2020-05-04');
 assert.match(issuePost.rows[0].receipt_digest,/^[a-f0-9]{64}$/);
 assert.equal((await db.query('SELECT * FROM g17_post_tracked_invoice_engine($1,$2)',[shop,trackInvoice])).rows[0].exact_replay,true);
 const trackedCost=await db.query('SELECT * FROM g17_post_tracked_cogs_engine($1,$2)',[shop,trackInvoice]);
 assert.equal(trackedCost.rows[0].exact_replay,true);
 const costPost=await db.query("SELECT * FROM gl_journal_entries WHERE shop_id=$1 AND source_kind='TRACKED_SALE_COGS_VERIFIED' AND source_id=$2",[shop,trackInvoice]);
 assert.equal(costPost.rows[0].debit_minor,'80');
 assert.equal(costPost.rows[0].credit_minor,'80');
 assert.equal((await db.query('SELECT * FROM g17_post_tracked_cogs_engine($1,$2)',[shop,trackInvoice])).rows[0].exact_replay,true);
 const auditCount=(await db.query("SELECT count(*)::int n FROM gl_journal_source_audit WHERE shop_id=$1 AND source_id=$2",[shop,trackInvoice])).rows[0].n;
 assert.equal(auditCount,2);
 const trackedCount=(await db.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1 AND source_id=$2",[shop,trackInvoice])).rows[0].n;
 assert.equal(trackedCount,2);
 const sourcePaired=await loadTrackedJournalReadbackTx(db as unknown as PoolClient,shop,trackInvoice);
 assert.equal(sourcePaired.status,'PAIRED_POSTED_RECEIPTS_MATCHED',sourcePaired.blockers.join(','));
 assert.equal(sourcePaired.postedOriginalCogsMinor,'80');
 assert.equal(sourcePaired.historicalPhysicalSourceRecomputed,false);
 assert.equal(sourcePaired.canPostJournal,false);
 await assert.rejects(db.query('SELECT * FROM g17_post_tracked_invoice_engine($1,$2)',[other,trackInvoice]),{code:'42501'});
 await assert.rejects(loadTrackedJournalReadbackTx(db as unknown as PoolClient,other,trackInvoice),{code:'42501'});
 // A valid-looking mutation of historical event metadata must conflict with
 // immutable booked source digest, not silently reuse an old receipt.
 await db.query("UPDATE cogs_stock_events SET valuation_version=4 WHERE id=$1",[trackEvent]);
 await assert.rejects(db.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,trackInvoice]),{code:'40001'});
 await db.query("UPDATE cogs_stock_events SET valuation_version=2 WHERE id=$1",[trackEvent]);
 assert.equal((await db.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,trackInvoice])).rows[0].exact_replay,true);
 // Forged handover location/quantity cannot turn into a second COGS receipt.
 await db.query('UPDATE invoice_handover_lines SET quantity=1 WHERE id=$1',[trackHandoverLine]);
 await assert.rejects(db.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,trackInvoice]),{code:'23514'});
 await db.query('UPDATE invoice_handover_lines SET quantity=2 WHERE id=$1',[trackHandoverLine]);
 await db.query('UPDATE invoice_handovers SET handover_branch_id=$2 WHERE id=$1',[trackHandover,randomUUID()]);
 await assert.rejects(db.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,trackInvoice]),{code:'23514'});
 await db.query('UPDATE invoice_handovers SET handover_branch_id=$2 WHERE id=$1',[trackHandover,trackBranch]);
 assert.equal((await db.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1 AND source_id=$2",[shop,trackInvoice])).rows[0].n,2);
 // Already posted original receipts cannot silently change their source identity.
 await db.query('UPDATE invoices SET total_minor=801 WHERE id=$1',[trackInvoice]);
 await db.query('UPDATE invoice_lines SET total_minor=801 WHERE id=$1',[trackLine]);
 await assert.rejects(db.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,trackInvoice]),{code:'40001'});
 await db.query('UPDATE invoices SET total_minor=800 WHERE id=$1',[trackInvoice]);
 await db.query('UPDATE invoice_lines SET total_minor=800 WHERE id=$1',[trackLine]);
 if(zrCase)await db.query("INSERT INTO invoice_payments(id,shop_id,invoice_id,amount_minor,received_at,method,received_on) VALUES($1,$2,$3,201,'2020-05-04T05:00:00Z','CASH','2020-05-04')",[randomUUID(),shop,trackInvoice]);
  else await db.query('UPDATE invoice_payments SET amount_minor=201 WHERE shop_id=$1 AND invoice_id=$2',[shop,trackInvoice]);
 await assert.rejects(db.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,trackInvoice]),{code:'23514'});
 if(zrCase)await db.query('DELETE FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2',[shop,trackInvoice]);
  else await db.query('UPDATE invoice_payments SET amount_minor=200 WHERE shop_id=$1 AND invoice_id=$2',[shop,trackInvoice]);
 await db.query('UPDATE stock_movements SET delta_pieces=-3 WHERE id=$1',[trackSale]);
 await assert.rejects(db.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,trackInvoice]),{code:'23514'});
 await db.query('UPDATE stock_movements SET delta_pieces=-2 WHERE id=$1',[trackSale]);
 const phantomRefund=randomUUID();
 await db.query("INSERT INTO refund_records(id,shop_id,invoice_id,amount_minor,recorded_at) VALUES($1,$2,$3,100,now())",[phantomRefund,shop,trackInvoice]);
 await assert.rejects(db.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,trackInvoice]),{code:'23514'});
 await db.query('DELETE FROM refund_records WHERE id=$1',[phantomRefund]);
 await assert.rejects(db.query("UPDATE gl_journal_entries SET debit_minor=90 WHERE shop_id=$1 AND source_kind='TRACKED_SALE_COGS_VERIFIED' AND source_id=$2",[shop,trackInvoice]),{code:'23514'});
 assert.equal((await db.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,trackInvoice])).rows[0].exact_replay,true);
 if(process.env.GL05AL_LOCAL_QA==='YES'){
  const locked=()=>db!.query('SELECT * FROM g17_lock_partial_original_pair($1,$2)',[shop,trackInvoice]);
  // A stored pair without actual partial documents cannot admit this path.
  await assert.rejects(locked(),{code:'23514'});
  await db.query('BEGIN');
  try{
   const partialDoc=randomUUID(),returnMove=randomUUID();
   await db.query("INSERT INTO invoice_order_partial_returns(id,shop_id,invoice_id,credit_minor,refund_minor,recorded_at,actor_user_id) VALUES($1,$2,$3,400,0,'2020-05-04T06:00:00Z',$4)",[partialDoc,shop,trackInvoice,actor]);
   await db.query("INSERT INTO invoice_order_partial_return_lines(shop_id,invoice_id,partial_return_id,invoice_line_id,restocked_pieces,received_quantity,unhanded_quantity,credit_minor,inspected,restockable,quantity,released_pieces) VALUES($1,$2,$3,$4,1,1,0,400,true,true,1,0)",[shop,trackInvoice,partialDoc,trackLine]);
   await db.query("INSERT INTO stock_movements(id,shop_id,product_id,invoice_line_id,order_partial_return_id,location_id,actor_user_id,kind,before_pieces,after_pieces,delta_pieces,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,'RETURN',6,7,1,'2020-05-04T06:00:01Z')",[returnMove,shop,product,trackLine,partialDoc,trackLocation,actor]);
   const source=(await locked()).rows[0];
   assert.equal(source.original_cost_minor,'80');
   assert.equal(source.invoice_journal_id,trackedPair.rows[0].invoice_journal_id);
   assert.equal(source.cogs_journal_id,trackedPair.rows[0].cogs_journal_id);
   assert.equal(source.invoice_source_digest,issuePost.rows[0].source_digest);
   assert.equal(source.cogs_source_digest,costPost.rows[0].source_digest);
   assert.deepEqual((await locked()).rows[0],source);
   const returnEvent=randomUUID();
   await db.query("INSERT INTO cogs_stock_events(id,shop_id,product_id,stock_movement_id,kind,invoice_line_id,recorded_at,valuation_version,on_hand_before,on_hand_after,physical_base,asset_before,asset_after,unknown_before,unknown_after,cost_minor,unknown_reason,source_evidence) SELECT $1,$2,$3,$4,'RETURN',$5,'2020-05-04T06:00:01Z',2,6,7,1,140,180,0,0,40,NULL,source_evidence FROM cogs_stock_events WHERE id=$6",[returnEvent,shop,product,returnMove,trackLine,trackEvent]);
   const locEvent=randomUUID();
   await db.query("INSERT INTO location_stock_events(id,shop_id,product_id,source_kind,source_id,location_id,actor_user_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base) VALUES($1,$2,$3,'RETURN',$4,$5,$6,6,1,7,0,0,0)",[locEvent,shop,product,returnMove,trackLocation,actor]);
   const physicalSource=()=>db!.query('SELECT * FROM g17_lock_partial_return_physical_source($1,$2,$3)',[shop,trackInvoice,partialDoc]);
   const exactPhysical=(await physicalSource()).rows[0];
   assert.equal(exactPhysical.restored_cost_minor,'40');
   assert.equal(exactPhysical.restocked_pieces,'1');
   assert.equal(exactPhysical.original_cogs_journal_id,source.cogs_journal_id);
   assert.match(exactPhysical.source_digest,/^[a-f0-9]{64}$/);
   assert.deepEqual((await physicalSource()).rows[0],exactPhysical);
   const zrPost=(documentId:string)=>db!.query(
    'SELECT * FROM g17_post_tracked_partial_zero_tax_pair($1,$2,$3)',
     [shop,trackInvoice,documentId]);
   if(zrCase){
    const firstPair=(await zrPost(partialDoc)).rows[0];
    assert.equal(firstPair.exact_replay,false,'ZERO_TAX_FIRST_ATOMIC_PAIR');
    assert.match(firstPair.revenue_receipt_digest,/^[a-f0-9]{64}$/);
    assert.deepEqual((await zrPost(partialDoc)).rows[0],
      {...firstPair,exact_replay:true},'ZERO_TAX_EXACT_IDEMPOTENT_PAIR');
    const credited=await db.query("SELECT debit_minor,credit_minor,lines FROM gl_journal_entries WHERE shop_id=$1 AND source_kind='TRACKED_PARTIAL_ZERO_TAX_CREDIT' AND source_id=$2",[shop,trackInvoice+':'+partialDoc]);
    assert.equal(credited.rowCount,1);
    assert.equal(credited.rows[0].debit_minor,'400');
    assert.equal(credited.rows[0].credit_minor,'400');
    assert.deepEqual(new Set(credited.rows[0].lines.map((l:any)=>l.side)),
      new Set(['DEBIT','CREDIT']));
   }
   // Second chronological partial document must allocate the residual cost.
   const nextDoc=randomUUID(),nextMove=randomUUID(),nextCost=randomUUID(),nextLoc=randomUUID();
   await db.query("INSERT INTO invoice_order_partial_returns(id,shop_id,invoice_id,credit_minor,refund_minor,recorded_at,actor_user_id) VALUES($1,$2,$3,400,0,'2020-05-04T07:00:00Z',$4)",[nextDoc,shop,trackInvoice,actor]);
   await db.query("INSERT INTO invoice_order_partial_return_lines(shop_id,invoice_id,partial_return_id,invoice_line_id,restocked_pieces,received_quantity,unhanded_quantity,credit_minor,inspected,restockable,quantity,released_pieces) VALUES($1,$2,$3,$4,1,1,0,400,true,true,1,0)",[shop,trackInvoice,nextDoc,trackLine]);
   await db.query("INSERT INTO stock_movements(id,shop_id,product_id,invoice_line_id,order_partial_return_id,location_id,actor_user_id,kind,before_pieces,after_pieces,delta_pieces,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,'RETURN',7,8,1,'2020-05-04T07:00:01Z')",[nextMove,shop,product,trackLine,nextDoc,trackLocation,actor]);
   await db.query("INSERT INTO cogs_stock_events(id,shop_id,product_id,stock_movement_id,kind,invoice_line_id,recorded_at,valuation_version,on_hand_before,on_hand_after,physical_base,asset_before,asset_after,unknown_before,unknown_after,cost_minor,unknown_reason,source_evidence) SELECT $1,$2,$3,$4,'RETURN',$5,'2020-05-04T07:00:01Z',2,7,8,1,180,220,0,0,40,NULL,source_evidence FROM cogs_stock_events WHERE id=$6",[nextCost,shop,product,nextMove,trackLine,trackEvent]);
   await db.query("INSERT INTO location_stock_events(id,shop_id,product_id,source_kind,source_id,location_id,actor_user_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base) VALUES($1,$2,$3,'RETURN',$4,$5,$6,7,1,8,0,0,0)",[nextLoc,shop,product,nextMove,trackLocation,actor]);
   const second=(await db.query('SELECT * FROM g17_lock_partial_return_physical_source($1,$2,$3)',[shop,trackInvoice,nextDoc])).rows[0];
   assert.equal(second.restored_cost_minor,'40');
   assert.equal(second.restocked_pieces,'1');
   assert.notEqual(second.source_digest,exactPhysical.source_digest);
   assert.deepEqual((await physicalSource()).rows[0],exactPhysical,'FIRST_RECEIPT_STABLE_AFTER_LATER_DOCUMENT');
   const posting=(doc:string)=>db!.query('SELECT * FROM g17_post_tracked_partial_cogs_engine($1,$2,$3)',[shop,trackInvoice,doc]);
   await db.query('SAVEPOINT closed_month');
   await db.query("UPDATE gl_accounting_periods SET status='CLOSED' WHERE shop_id=$1 AND period_start='2020-05-01'",[shop]);
   await assert.rejects(posting(partialDoc),{code:'40001',message:'G17_PARTIAL_PERIOD_CLOSED'});
   await db.query('ROLLBACK TO SAVEPOINT closed_month');
   await db.query('SAVEPOINT stale_account');
   await db.query("UPDATE gl_chart_accounts SET active=false WHERE shop_id=$1 AND id=$2",[shop,ids[3]]);
   await assert.rejects(posting(partialDoc),{code:'40001',message:'G17_PARTIAL_ACCOUNTS_STALE'});
   await db.query('ROLLBACK TO SAVEPOINT stale_account');
   const firstPosted=(await posting(partialDoc)).rows[0];
   assert.equal(firstPosted.exact_replay,zrCase);
   assert.match(firstPosted.receipt_digest,/^[a-f0-9]{64}$/);
   assert.deepEqual((await posting(partialDoc)).rows[0],{...firstPosted,exact_replay:true});
   const secondPosted=(await posting(nextDoc)).rows[0];
   assert.equal(secondPosted.exact_replay,false);
   assert.notEqual(secondPosted.journal_id,firstPosted.journal_id);
   if(zrCase){
    const secondPair=(await zrPost(nextDoc)).rows[0];
    assert.equal(secondPair.exact_replay,false,'SECOND_FINANCE_JOURNAL_NEW');
    assert.deepEqual((await zrPost(nextDoc)).rows[0],
      {...secondPair,exact_replay:true},'SECOND_FINANCE_JOURNAL_EXACT_REPLAY');
    const revenue=await db.query("SELECT source_id,debit_minor::text,credit_minor::text FROM gl_journal_entries WHERE shop_id=$1 AND source_kind='TRACKED_PARTIAL_ZERO_TAX_CREDIT' ORDER BY source_id",[shop]);
    assert.deepEqual(revenue.rows.map(v=>[v.source_id,v.debit_minor,v.credit_minor]).sort(),
     [[trackInvoice+':'+partialDoc,'400','400'],[trackInvoice+':'+nextDoc,'400','400']].sort());
    const a=await db.query("SELECT count(*)::int n FROM gl_journal_source_audit WHERE shop_id=$1 AND source_kind='TRACKED_PARTIAL_ZERO_TAX_CREDIT'",[shop]);
    assert.equal(a.rows[0].n,2,'FINANCE_SOURCE_AUDIT_PAIR');
    await db.query('SAVEPOINT zr_closed_period');
    await db.query("UPDATE gl_accounting_periods SET status='CLOSED' WHERE shop_id=$1 AND period_start='2020-05-01'",[shop]);
    await assert.rejects(zrPost(partialDoc),{code:'40001'});
    await db.query('ROLLBACK TO SAVEPOINT zr_closed_period');
    await db.query('SAVEPOINT zr_revenue_account_stale');
    await db.query('UPDATE gl_chart_accounts SET active=false WHERE shop_id=$1 AND id=$2',[shop,ids[1]]);
    await assert.rejects(zrPost(partialDoc),{code:'40001'});
    await db.query('ROLLBACK TO SAVEPOINT zr_revenue_account_stale');
    await db.query('SAVEPOINT zr_taxed_original');
    await db.query("INSERT INTO invoice_tax_snapshots(shop_id,invoice_id,subtotal_minor,tax_minor,total_minor,policy_version,rate_bps,calculation_mode) VALUES($1,$2,799,1,800,1,0,'EXCLUSIVE')",
      [shop,trackInvoice]);
    await assert.rejects(zrPost(partialDoc),
      (e:any)=>['23514','40001'].includes(e.code));
    await db.query('ROLLBACK TO SAVEPOINT zr_taxed_original');
    await db.query('SAVEPOINT zr_discounted_original');
    await db.query('UPDATE invoices SET discount_minor=1 WHERE id=$1',[trackInvoice]);
    await assert.rejects(zrPost(partialDoc),
      (e:any)=>['23514','40001'].includes(e.code));
    await db.query('ROLLBACK TO SAVEPOINT zr_discounted_original');
    await db.query('SAVEPOINT zr_paid_source');
    await db.query('UPDATE invoices SET paid_minor=200 WHERE id=$1',[trackInvoice]);
    await db.query("INSERT INTO invoice_payments(id,shop_id,invoice_id,amount_minor,received_at,method,received_on) VALUES($1,$2,$3,200,'2020-05-04T05:00:00Z','CASH','2020-05-04')",
      [randomUUID(),shop,trackInvoice]);
    await assert.rejects(zrPost(partialDoc),{code:'23514'});
    await db.query('ROLLBACK TO SAVEPOINT zr_paid_source');
    await db.query('SAVEPOINT zr_missing_prior_document');
    const bogusDoc=randomUUID(),bogusJournal=randomUUID();
    await db.query(`INSERT INTO gl_journal_entries(shop_id,id,effective_day,
      source_kind,source_id,source_digest,fiscal_revision,mapping_revision,
      reverses_id,lines,debit_minor,credit_minor,receipt_digest)
      SELECT j.shop_id,$1,j.effective_day,j.source_kind,$2,$3,
       j.fiscal_revision,j.mapping_revision,NULL,
       (SELECT jsonb_agg(x.value-'accountCode'-'accountName'-'accountKind')
        FROM jsonb_array_elements(j.lines) x(value)),
       1,1,repeat('0',64)
      FROM gl_journal_entries j WHERE j.shop_id=$4
       AND j.source_kind='TRACKED_PARTIAL_ZERO_TAX_CREDIT' AND j.source_id=$5`,
      [bogusJournal,trackInvoice+':'+bogusDoc,'f'.repeat(64),shop,
       trackInvoice+':'+partialDoc]);
    await assert.rejects(zrPost(partialDoc),
      {code:'40001',message:'G17_ZR_PRIOR_DOCUMENT_DISAPPEARED'});
    await db.query('ROLLBACK TO SAVEPOINT zr_missing_prior_document');
   }
   assert.deepEqual((await posting(nextDoc)).rows[0],{...secondPosted,exact_replay:true});
   const restored=await db.query("SELECT source_id,debit_minor::text,credit_minor::text FROM gl_journal_entries WHERE shop_id=$1 AND source_kind='TRACKED_PARTIAL_COGS_RESTORED' ORDER BY source_id",[shop]);
   assert.deepEqual(restored.rows.map(x=>[x.source_id,x.debit_minor,x.credit_minor]).sort(),[[partialDoc,'40','40'],[nextDoc,'40','40']].sort());
   const restoredAudits=await db.query("SELECT count(*)::integer n FROM gl_journal_source_audit WHERE shop_id=$1 AND source_kind='TRACKED_PARTIAL_COGS_RESTORED'",[shop]);
   assert.equal(restoredAudits.rows[0].n,2);
   await db.query('SAVEPOINT wrong_document_credit');
   await db.query('UPDATE invoice_order_partial_returns SET credit_minor=401 WHERE id=$1',[partialDoc]);
   await assert.rejects(posting(partialDoc),{code:'23514',message:'G17_PARTIAL_MONEY_SOURCE_UNVERIFIED'});
   await db.query('ROLLBACK TO SAVEPOINT wrong_document_credit');
   await db.query('SAVEPOINT phantom_refund');
   await db.query("INSERT INTO refund_records(id,shop_id,invoice_id,partial_return_id,amount_minor,method,recorded_at) VALUES($1,$2,$3,$4,1,'CASH','2020-05-04T06:00:02Z')",[randomUUID(),shop,trackInvoice,partialDoc]);
   await assert.rejects(posting(partialDoc),{code:'23514',message:'G17_PARTIAL_MONEY_SOURCE_UNVERIFIED'});
   await db.query('ROLLBACK TO SAVEPOINT phantom_refund');
   await db.query('SAVEPOINT over_original');
   await db.query('UPDATE stock_movements SET delta_pieces=2,after_pieces=9 WHERE id=$1',[nextMove]);
   await assert.rejects(physicalSource(),{code:'23514'});
   await db.query('ROLLBACK TO SAVEPOINT over_original');
   await db.query('SAVEPOINT cost_forgery');
   await db.query("UPDATE cogs_stock_events SET cost_minor=41,asset_after=181 WHERE id=$1",[returnEvent]);
   await assert.rejects(physicalSource(),{code:'23514',message:'G17_PARTIAL_PHYSICAL_ROUNDING_CONFLICT'});
   await db.query('ROLLBACK TO SAVEPOINT cost_forgery');
   await db.query('SAVEPOINT writer_cost_forgery');
   await db.query("UPDATE cogs_stock_events SET cost_minor=41,asset_after=181 WHERE id=$1",[returnEvent]);
   await assert.rejects(posting(partialDoc),{code:'23514',message:'G17_PARTIAL_PHYSICAL_ROUNDING_CONFLICT'});
   await db.query('ROLLBACK TO SAVEPOINT writer_cost_forgery');
   await db.query('SAVEPOINT location_forgery');
   await db.query("UPDATE location_stock_events SET delta_reserved_base=1 WHERE id=$1",[locEvent]);
   await assert.rejects(physicalSource(),{code:'23514',message:'G17_PARTIAL_PHYSICAL_WITNESS_CONFLICT'});
   await db.query('ROLLBACK TO SAVEPOINT location_forgery');
   await db.query('SAVEPOINT missing_cost');
   await db.query("DELETE FROM cogs_stock_events WHERE id=$1",[returnEvent]);
   await assert.rejects(physicalSource(),{code:'23514'});
   await db.query('ROLLBACK TO SAVEPOINT missing_cost');
   assert.deepEqual((await physicalSource()).rows[0],exactPhysical);
   // The original writer must still reject all corrected invoices.
   await db.query('SAVEPOINT original_reject');
   await assert.rejects(db.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,trackInvoice]),{code:'23514'});
   await db.query('ROLLBACK TO SAVEPOINT original_reject');
   // The locked source refuses a changed, otherwise structurally valid proof.
   await db.query('SAVEPOINT source_tamper');
   await db.query('UPDATE cogs_stock_events SET valuation_version=4 WHERE id=$1',[trackEvent]);
   await assert.rejects(locked(),{code:'40001'});
   await db.query('ROLLBACK TO SAVEPOINT source_tamper');
   await db.query('SAVEPOINT orphan_return');
   await db.query('UPDATE stock_movements SET order_partial_return_id=$2 WHERE id=$1',[returnMove,randomUUID()]);
   await assert.rejects(locked(),{code:'23514'});
   await db.query('ROLLBACK TO SAVEPOINT orphan_return');
   await db.query('SAVEPOINT foreign_scope');
   await assert.rejects(db.query('SELECT * FROM g17_lock_partial_original_pair($1,$2)',[other,trackInvoice]),{code:'42501'});
   await db.query('ROLLBACK TO SAVEPOINT foreign_scope');
   await db.query('SAVEPOINT foreign_writer');
   await assert.rejects(db.query('SELECT * FROM g17_post_tracked_partial_cogs_engine($1,$2,$3)',[other,trackInvoice,partialDoc]),{code:'42501'});
   await db.query('ROLLBACK TO SAVEPOINT foreign_writer');
   if(zrCase){
    await db.query('SAVEPOINT finance_cross_shop');
    await assert.rejects(db.query(
     'SELECT * FROM g17_post_tracked_partial_zero_tax_pair($1,$2,$3)',
     [other,trackInvoice,partialDoc]),{code:'42501'});
    await db.query('ROLLBACK TO SAVEPOINT finance_cross_shop');
    await db.query('SAVEPOINT finance_refund_denial');
    await db.query("INSERT INTO refund_records(id,shop_id,invoice_id,partial_return_id,amount_minor,method,recorded_at) VALUES($1,$2,$3,$4,1,'CASH','2020-05-04T06:00:02Z')",
      [randomUUID(),shop,trackInvoice,partialDoc]);
    await assert.rejects(zrPost(partialDoc),{code:'23514'});
    await db.query('ROLLBACK TO SAVEPOINT finance_refund_denial');
   }
   const competing=new pg.Client({connectionString:owner.toString()});await competing.connect();
   try{
    await competing.query("SELECT set_config('app.shop_id',$1,false),set_config('app.g17_bearer_token',$2,false)",[shop,token]);
    await assert.rejects(competing.query('SELECT * FROM g17_lock_partial_original_pair($1,$2)',[shop,trackInvoice]),{code:'40001'});
    await assert.rejects(competing.query('SELECT id FROM invoices WHERE shop_id=$1 AND id=$2 FOR UPDATE NOWAIT',[shop,trackInvoice]),{code:'55P03'});
   }finally{await competing.end();}
   assert.equal((await db.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1 AND source_id=$2",[shop,trackInvoice])).rows[0].n,2);
  }finally{await db.query('ROLLBACK');}
  if(zrCase){
   const rollbackCheck=await db.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1 AND source_kind IN ('TRACKED_PARTIAL_ZERO_TAX_CREDIT','TRACKED_PARTIAL_COGS_RESTORED')",[shop]);
   assert.equal(rollbackCheck.rows[0].n,0,'DISPOSABLE_ONLY_ALL_PAIRS_ROLLED_BACK');
  }
  console.log('GL05AL_LOCKED_ORIGINAL_DIGEST_PAIR_PASS');
 }
 if(process.env.GL05AT_ZM_LOCAL_QA==='YES'){
  assert.equal(process.env.GL05AT_ZR_LOCAL_QA,'YES','ZR_REQUIRED_FOR_MULTILINE');
  await runMultiLinePartialPairPg18(db,shop,actor,product,trackLocation,trackBranch,event,other);
  console.log('GL05AT_ZM_MULTILINE_ATOMIC_SPLIT_399_401_PASS');
  if(process.env.GL05AT_ZP_LOCAL_QA==='YES'){
   await runMultiLinePartialPairPg18(db,shop,actor,product,trackLocation,
     trackBranch,event,other,0,200);
   console.log('GL05AT_ZP_BOOKED_TRACKED_PAYMENT_UNREFUNDED_CREDIT_PASS');
   await runMultiLinePartialPairPg18(db,shop,actor,product,trackLocation,
     trackBranch,event,other,0,500);
   console.log('GL05AT_ZP_OVERPAID_RELATIVE_TO_RETURN_CREDIT_BLOCKED');
  }
  if(process.env.GL05AT_ZD_LOCAL_QA==='YES'){
   await runMultiLinePartialPairPg18(db,shop,actor,product,trackLocation,trackBranch,event,other,10);
   console.log('GL05AT_ZD_DISCOUNTED_MULTILINE_ATOMIC_SPLIT_394_396_PASS');
  }
 }
 const trackedRead=()=>loadReturnCogsSourceTx(db as unknown as PoolClient,shop,trackInvoice);
 const exactTracked=await trackedRead();
 assert.equal(exactTracked.trackedOriginal?.status,'PHYSICAL_SOURCE_CANDIDATE_UNCERTIFIED',
  exactTracked.trackedOriginal?.blockers.join(','));
 assert.equal(exactTracked.trackedOriginal?.historicalCostMinor,'80');
 assert.equal(exactTracked.trackedOriginal?.handoverCount,'1');
 assert.equal(exactTracked.trackedOriginal?.handoverPieces,'2');
 assert.equal(exactTracked.trackedOriginal?.canPostJournal,false);
 assert.equal(exactTracked.trackedJournal?.status,'PAIRED_POSTED_RECEIPTS_MATCHED');
 assert.equal(exactTracked.trackedJournal?.postedOriginalCogsMinor,'80');
 assert.equal(exactTracked.trackedJournal?.historicalPhysicalSourceRecomputed,false);
 assert.equal(exactTracked.trackedJournal?.canPostJournal,false);
 assert.equal(exactTracked.status,'BLOCKED');
 // GL05AJ recognizes exact tracked original pair; no return still blocks posting.
 assert.ok(!exactTracked.blockers.includes('ORIGINAL_BOOKED_COGS_AND_AUDIT_UNVERIFIED'));
 assert.equal(exactTracked.canPostJournal,false);
 await assert.rejects(db.query('SELECT * FROM g17_post_verified_cogs_engine($1,$2)',[shop,trackInvoice]),{code:'23514'});
 await db.query("UPDATE location_stock_events SET delta_reserved_base=-1 WHERE shop_id=$1 AND source_kind='HANDOVER' AND source_id=$2",[shop,trackHandoverLine]);
 const forgedLocation=await trackedRead();
 assert.equal(forgedLocation.trackedOriginal?.status,'BLOCKED');
 assert.equal(forgedLocation.trackedOriginal?.historicalCostMinor,null);
 assert.ok(forgedLocation.trackedOriginal?.blockers.includes('TRACKED_ORIGINAL_HANDOVER_OR_SALE_MISMATCH'));
 await db.query("UPDATE location_stock_events SET delta_reserved_base=-2 WHERE shop_id=$1 AND source_kind='HANDOVER' AND source_id=$2",[shop,trackHandoverLine]);
 await db.query("UPDATE cogs_stock_events SET source_evidence='[]'::jsonb WHERE id=$1",[trackEvent]);
 const forgedCost=await trackedRead();
 assert.equal(forgedCost.trackedOriginal?.status,'BLOCKED');
 assert.ok(forgedCost.trackedOriginal?.blockers.includes('TRACKED_ORIGINAL_COGS_EVIDENCE_UNVERIFIED'));
 await db.query("UPDATE cogs_stock_events SET source_evidence=(SELECT source_evidence FROM cogs_stock_events WHERE id=$1) WHERE id=$2",[event,trackEvent]);
 assert.equal((await trackedRead()).trackedOriginal?.status,'PHYSICAL_SOURCE_CANDIDATE_UNCERTIFIED');
 runtime=new pg.Client({connectionString:app.toString()});await runtime.connect();
 await runtime.query("SELECT set_config('app.shop_id',$1,false)",[shop]);
 await runtime.query("SELECT set_config('app.g17_bearer_token',$1,false)",[token]);
 const appTrackedJournal=await loadTrackedJournalReadbackTx(runtime as unknown as PoolClient,shop,trackInvoice);
 assert.equal(appTrackedJournal.status,'PAIRED_POSTED_RECEIPTS_MATCHED');
 assert.equal(appTrackedJournal.postedOriginalCogsMinor,'80');
 assert.equal(appTrackedJournal.canPostJournal,false);
 await assert.rejects(loadTrackedJournalReadbackTx(runtime as unknown as PoolClient,other,trackInvoice),{code:'42501'});
 const trackedApp=await loadReturnCogsSourceTx(runtime as unknown as PoolClient,shop,trackInvoice);
 assert.equal(trackedApp.trackedOriginal?.status,'PHYSICAL_SOURCE_CANDIDATE_UNCERTIFIED');
 assert.equal(trackedApp.trackedOriginal?.historicalCostMinor,'80');
 assert.equal(trackedApp.trackedOriginal?.canPostJournal,false);
 assert.equal(trackedApp.trackedJournal?.status,'PAIRED_POSTED_RECEIPTS_MATCHED');
 assert.equal(trackedApp.trackedJournal?.postedOriginalCogsMinor,'80');
 await assert.rejects(runtime.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,trackInvoice]),{code:'42501'});
 if(zrCase)await assert.rejects(runtime.query(
  'SELECT * FROM g17_post_tracked_partial_zero_tax_pair($1,$2,$3)',
  [shop,trackInvoice,randomUUID()]),{code:'42501'});
 const appInventory=await runtime.query(
   "SELECT * FROM g17_inventory_asset_posted_position($1,$2::date)",
   [shop,'2026-12-04']);
  assert.equal(appInventory.rows[0].account_id,ids[2]);
  assert.equal(appInventory.rows[0].journal_count,'3');
  assert.equal(appInventory.rows[0].audited_journal_count,'3');
  assert.equal(appInventory.rows[0].credit_minor,'200');
  assert.equal(appInventory.rows[0].booked_asset_minor,'-200');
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
 await db.query("INSERT INTO invoice_payments(shop_id,invoice_id,amount_minor,received_at,id,method,received_on) VALUES($1,$2,1000,'2020-05-04T05:00:00.500Z',$3,'CASH','2020-05-04')",[shop,inv,randomUUID()]);
 await db.query("UPDATE invoices SET paid_minor=1000 WHERE shop_id=$1 AND id=$2",[shop,inv]);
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
  assert.equal(ownerReturn.costAllocationMode,'CHRONOLOGICAL_CUMULATIVE_HALF_UP_REVIEW_ONLY');
  assert.equal(ownerReturn.costAllocations.length,1);
  assert.equal(ownerReturn.costAllocations[0].costMinor,'40');
  assert.equal(ownerReturn.costAllocations[0].cumulativeReturnedPieces,'1');
  assert.equal(ownerReturn.costAllocations[0].remainingUnrestoredCostMinor,'40');
  assert.equal(ownerReturn.costAllocations[0].returnMovementId,refundedMovement);
  assert.equal(ownerReturn.canPostJournal,false);
  const appReturn=await review(runtime!);
  assert.equal(appReturn.status,'COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED');
  assert.equal(appReturn.sourceCostMinor,'40');
  await db!.query("UPDATE cogs_stock_events SET cost_minor=41,asset_after=261 WHERE id=$1",[refundedEvidence]);
  const mismatched=await review(db!);
  assert.equal(mismatched.status,'BLOCKED');
  assert.equal(mismatched.sourceCostMinor,null);
  assert.deepEqual(mismatched.costAllocations,[]);
  await db!.query("SELECT set_config('app.shop_id',$1,false)",[other]);
  await assert.rejects(review(db!),{code:'42501'});
  await db!.query("SELECT set_config('app.shop_id',$1,false)",[shop]);
 await assert.rejects(post(),{code:'23514'});

 // GL05AD: two invoice lines belonging to one recorded handover.
 // One missing physical movement must roll back BOTH original journals.
 const twoInvoice=randomUUID(),twoHandover=randomUUID(),twoLines=[randomUUID(),randomUUID()],
  twoHandoverLines=[randomUUID(),randomUUID()],twoMoves=[randomUUID(),randomUUID()];
 await db.query("INSERT INTO invoices(id,shop_id,created_at,total_minor,paid_minor,status,voided_at,tracked_order,discount_minor) VALUES($1,$2,'2020-05-04T05:00:00Z',800,0,'POSTED',NULL,true,0)",[twoInvoice,shop]);
 await db.query("INSERT INTO invoice_handovers(id,shop_id,invoice_id,actor_user_id,handover_branch_id,handed_over_on,recorded_at) VALUES($1,$2,$3,$4,$5,'2020-05-04','2020-05-04T05:00:09Z')",[twoHandover,shop,twoInvoice,actor,trackBranch]);
 for(let i=0;i<twoLines.length;i++){
  await db.query("INSERT INTO invoice_lines(id,shop_id,invoice_id,total_minor,product_id,quantity,unit_code,requires_delivery,delivered_quantity,reserved_pieces,source_location_id) VALUES($1,$2,$3,400,$4,1,'PCS',true,1,0,$5)",[twoLines[i],shop,twoInvoice,product,trackLocation]);
  await db.query("INSERT INTO invoice_handover_lines(id,shop_id,invoice_id,handover_id,invoice_line_id,quantity) VALUES($1,$2,$3,$4,$5,1)",[twoHandoverLines[i],shop,twoInvoice,twoHandover,twoLines[i]]);
 }
 const twoEvent=async(i:number)=>{
  const before=6-i,after=5-i,assetBefore=100-40*i,assetAfter=assetBefore-40;
  await db!.query("INSERT INTO stock_movements(id,shop_id,product_id,invoice_line_id,handover_line_id,location_id,actor_user_id,kind,before_pieces,after_pieces,delta_pieces,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,'SALE',$8,$9,-1,$10)",[twoMoves[i],shop,product,twoLines[i],twoHandoverLines[i],trackLocation,actor,before,after,'2020-05-04T05:00:'+String(10+i).padStart(2,'0')+'Z']);
  await db!.query("INSERT INTO location_stock_events(shop_id,product_id,source_kind,source_id,location_id,actor_user_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base) VALUES($1,$2,'HANDOVER',$3,$4,$5,$6,-1,$7,1,-1,0)",[shop,product,twoHandoverLines[i],trackLocation,actor,before,after]);
  await db!.query("INSERT INTO cogs_stock_events(id,shop_id,product_id,stock_movement_id,kind,invoice_line_id,recorded_at,valuation_version,on_hand_before,on_hand_after,physical_base,asset_before,asset_after,unknown_before,unknown_after,cost_minor,unknown_reason,source_evidence) SELECT $1,$2,$3,$4,'SALE',$5,$6,2,$7,$8,-1,$9,$10,0,0,40,NULL,source_evidence FROM cogs_stock_events WHERE id=$11",
    [randomUUID(),shop,product,twoMoves[i],twoLines[i],'2020-05-04T05:00:'+String(10+i).padStart(2,'0')+'Z',before,after,assetBefore,assetAfter,trackEvent]);
 };
 await twoEvent(0);
 await assert.rejects(db.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,twoInvoice]),{code:'23514'});
 assert.equal((await db.query("SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1 AND source_id=$2",[shop,twoInvoice])).rows[0].n,0);
 await twoEvent(1);
 const pairTwo=await db.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,twoInvoice]);
 assert.equal(pairTwo.rows[0].exact_replay,false);
 assert.equal((await db.query("SELECT count(*)::int n FROM gl_journal_source_audit WHERE shop_id=$1 AND source_id=$2",[shop,twoInvoice])).rows[0].n,2);
 assert.equal((await db.query("SELECT debit_minor::text amount FROM gl_journal_entries WHERE shop_id=$1 AND source_kind='TRACKED_SALE_COGS_VERIFIED' AND source_id=$2",[shop,twoInvoice])).rows[0].amount,'80');
 assert.equal((await db.query('SELECT * FROM g17_post_tracked_original_pair_engine($1,$2)',[shop,twoInvoice])).rows[0].exact_replay,true);
 const secondPaired=await loadTrackedJournalReadbackTx(db as unknown as PoolClient,shop,twoInvoice);
 assert.equal(secondPaired.status,'PAIRED_POSTED_RECEIPTS_MATCHED',secondPaired.blockers.join(','));
 assert.equal(secondPaired.postedOriginalCogsMinor,'80');
 assert.equal(secondPaired.canPostJournal,false);
});
