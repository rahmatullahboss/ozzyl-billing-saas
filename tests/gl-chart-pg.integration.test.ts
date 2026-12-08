import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import Fastify,{type FastifyError,type FastifyRequest,type FastifyReply} from 'fastify';
import cookie from '@fastify/cookie';
import {ZodError} from 'zod';
import {MIGRATION_FILES} from '../src/migration-manifest.js';

test('GL252 PG18: shop chart is owner-only, bearer-authenticated, replay-safe, not a financial ledger',
  {timeout:180000},async t=>{
  const {config}=await import('../src/config.js');
  const ownerUrl=new URL(config.ownerUrl),appUrl=new URL(config.databaseUrl);
  if(config.production||ownerUrl.hostname!=='127.0.0.1'||appUrl.hostname!=='127.0.0.1'||
     ownerUrl.port!=='55492'||appUrl.port!=='55492'||
     ownerUrl.username!=='ozzyl_owner'||appUrl.username!=='ozzyl_app'){
    t.skip('Only isolated PG18 localhost:55492 with pinned test roles is allowed');return;
  }
  const qaName='ozzyl_gl252_qa_'+randomUUID().replaceAll('-','').slice(0,12);
  const adminUrl=new URL(ownerUrl);adminUrl.pathname='/postgres';
  const isolatedOwner=new URL(ownerUrl);isolatedOwner.pathname='/'+qaName;
  const isolatedApp=new URL(appUrl);isolatedApp.pathname='/'+qaName;
  const admin=new pg.Client({connectionString:adminUrl.toString()});
  let isolated:pg.Client|undefined,sqlApp:pg.Client|undefined;
  let server:ReturnType<typeof Fastify>|undefined;
  let db:typeof import('../src/db.js')|undefined;
  let created=false,adminConnected=false;
  const beforeDb=config.databaseUrl,beforeOwner=config.ownerUrl;
  t.after(async()=>{
    await server?.close().catch(()=>undefined);
    await db?.pool.end().catch(()=>undefined);
    await sqlApp?.end().catch(()=>undefined);
    await isolated?.end().catch(()=>undefined);
    if(created&&adminConnected)await admin.query('DROP DATABASE "'+qaName+'" WITH (FORCE)');
    if(adminConnected)await admin.end();
    config.databaseUrl=beforeDb;config.ownerUrl=beforeOwner;
  });
  await admin.connect();adminConnected=true;
  await admin.query('CREATE DATABASE "'+qaName+'"');created=true;
  isolated=new pg.Client({connectionString:isolatedOwner.toString()});await isolated.connect();
  // Targeted PG18 contract fixture: the host already has globally registered
  // private roles from the production lineage. Replaying every older migration
  // into a new database is forbidden by their genuine global-role guards.
  // Recreate only the four canonical columns/interfaces GL252 needs, then run
  // the *exact* new SQL byte-for-byte in this disposable database.
  await isolated.query(`
    CREATE TABLE users(id uuid PRIMARY KEY,email text,display_name text,
      password_hash text,email_verified_at timestamptz);
    CREATE TABLE sessions(token_hash text PRIMARY KEY,user_id uuid NOT NULL REFERENCES users(id),
      expires_at timestamptz NOT NULL);
    CREATE TABLE shops(id uuid PRIMARY KEY,slug text,name text,owner_user_id uuid REFERENCES users(id),
      active_until timestamptz NOT NULL,subscription_mode text NOT NULL DEFAULT 'FIXED',
      subscription_disabled_at timestamptz);
    CREATE TABLE memberships(shop_id uuid NOT NULL REFERENCES shops(id),
      user_id uuid NOT NULL REFERENCES users(id),role text NOT NULL,
      active boolean NOT NULL DEFAULT true,invite_revoked_at timestamptz,
      PRIMARY KEY(shop_id,user_id));
    GRANT SELECT ON users,sessions,shops,memberships TO ozzyl_app;
    -- Minimal historical-reader table interfaces; exact G16 reader SQL runs below.
    CREATE TABLE invoices(id uuid PRIMARY KEY,shop_id uuid,created_at timestamptz,issue_branch_id uuid,
      total_minor bigint,paid_minor bigint,status text,voided_at timestamptz,tracked_order boolean,
       discount_minor bigint NOT NULL DEFAULT 0);
    CREATE TABLE invoice_payments(shop_id uuid,invoice_id uuid,amount_minor bigint,received_at timestamptz,
       g16_correction_source_payment_id uuid,g16_correction_paired_payment_id uuid,
       id uuid,method text,received_on date);
    CREATE TABLE invoice_lines(id uuid PRIMARY KEY,shop_id uuid,invoice_id uuid,total_minor bigint);
     CREATE TABLE invoice_tax_snapshots(shop_id uuid,invoice_id uuid,subtotal_minor bigint,
       tax_minor bigint,total_minor bigint,policy_version bigint,rate_bps integer,calculation_mode text,
       PRIMARY KEY(shop_id,invoice_id));
     CREATE TABLE invoice_order_returns(shop_id uuid,invoice_id uuid,credit_minor bigint,refund_minor bigint,recorded_at timestamptz);
    CREATE TABLE invoice_order_partial_returns(LIKE invoice_order_returns);
    CREATE TABLE refund_records(id uuid,shop_id uuid,invoice_id uuid,amount_minor bigint,recorded_at timestamptz,
       method text NOT NULL DEFAULT 'CASH',partial_return_id uuid,recorded_only boolean NOT NULL DEFAULT true);
    CREATE TABLE g16_refund_payment_allocations(shop_id uuid,refund_id uuid,amount_minor bigint,recorded_at timestamptz);
    GRANT SELECT ON invoices,invoice_payments,invoice_order_returns,invoice_order_partial_returns,
      refund_records,g16_refund_payment_allocations TO ozzyl_app;
    CREATE TABLE purchase_receipts(id uuid PRIMARY KEY,shop_id uuid,order_id uuid,total_minor bigint,created_at timestamptz);
    CREATE TABLE purchase_receipt_lines(id uuid PRIMARY KEY,shop_id uuid,receipt_id uuid,order_id uuid,received_cost_minor bigint);
    CREATE TABLE purchase_payables(id uuid PRIMARY KEY,shop_id uuid,receipt_id uuid,order_id uuid,original_amount_minor bigint,created_at timestamptz);
    CREATE TABLE purchase_supplier_payments(id uuid PRIMARY KEY,shop_id uuid,payable_id uuid,amount_minor bigint,recorded_at timestamptz);
    CREATE TABLE purchase_supplier_returns(id uuid PRIMARY KEY,shop_id uuid,payable_id uuid,credit_minor bigint,recorded_at timestamptz);
    CREATE TABLE purchase_supplier_return_allocations(id uuid PRIMARY KEY,shop_id uuid,return_id uuid,payable_id uuid,ap_offset_minor bigint,receivable_minor bigint,created_at timestamptz);
    CREATE TABLE catalog_products(id uuid PRIMARY KEY,shop_id uuid,created_at timestamptz,track_stock boolean,stock_on_hand bigint,name text DEFAULT 'QA',unit_code text DEFAULT 'PCS');
    CREATE TABLE stock_movements(id uuid PRIMARY KEY,shop_id uuid,product_id uuid,created_at timestamptz,
      kind text,before_pieces bigint,after_pieces bigint,delta_pieces bigint,invoice_line_id uuid,purchase_receipt_line_id uuid,reverses_id uuid);
    CREATE TABLE cogs_opening_evidence(id uuid PRIMARY KEY,shop_id uuid,product_id uuid,recorded_at timestamptz,physical_base bigint,approved_asset_minor bigint);
    CREATE TABLE cogs_stock_events(id uuid PRIMARY KEY,shop_id uuid,product_id uuid,stock_movement_id uuid,kind text,invoice_line_id uuid,
      recorded_at timestamptz,valuation_version bigint,on_hand_before bigint,on_hand_after bigint,physical_base bigint,
      asset_before bigint,asset_after bigint,unknown_before bigint,unknown_after bigint,cost_minor bigint,unknown_reason text,
      source_evidence jsonb,source_purchase_receipt_line_id uuid);
    CREATE TABLE purchase_order_lines(id uuid PRIMARY KEY,shop_id uuid,purchase_order_id uuid,product_id uuid,base_units_per_pack bigint,unit_cost_minor bigint);
    ALTER TABLE purchase_receipt_lines ADD COLUMN product_id uuid, ADD COLUMN purchase_order_line_id uuid,
      ADD COLUMN received_base_units bigint, ADD COLUMN received_pack_quantity numeric, ADD COLUMN stock_before bigint, ADD COLUMN stock_after bigint;
    -- Mirror relevant existing migration 006/055 lookup indexes for scale QA.
    CREATE INDEX ON stock_movements(shop_id,product_id,created_at DESC);
    CREATE UNIQUE INDEX ON cogs_opening_evidence(shop_id,product_id);
    CREATE INDEX ON cogs_stock_events(shop_id,product_id,valuation_version);
    CREATE UNIQUE INDEX ON cogs_stock_events(shop_id,stock_movement_id);
    GRANT SELECT ON cogs_stock_events,purchase_order_lines TO ozzyl_app;
    ALTER TABLE purchase_supplier_payments
      ADD COLUMN recorded_only BOOLEAN NOT NULL DEFAULT true;
    ALTER TABLE purchase_supplier_returns
      ADD COLUMN product_id uuid,
      ADD COLUMN returned_base_units bigint,
      ADD COLUMN stock_before bigint,
      ADD COLUMN stock_after bigint;
    ALTER TABLE purchase_supplier_return_allocations
      ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
    ALTER TABLE stock_movements ADD COLUMN purchase_supplier_return_id uuid;
    -- GL05AV source reader references these immutable original supplier fields
    -- even on an empty payable set. Keep this isolated PG fixture current.
    GRANT SELECT ON purchase_receipts,purchase_receipt_lines,purchase_payables,purchase_supplier_payments,
      purchase_supplier_returns,purchase_supplier_return_allocations,catalog_products,stock_movements,cogs_opening_evidence TO ozzyl_app;
  `);
  await isolated.query(await readFile(new URL('./fixtures/gl05-return-review-schema.sql',import.meta.url),'utf8'));
  assert.deepEqual(MIGRATION_FILES.filter(file=>{const n=Number(file.slice(0,3));return n>=252&&n<=276;}),['252_gl_owner_chart_config_only.sql','253_gl_fiscal_calendar_config_only.sql','254_gl_opening_draft_persistence_only.sql','255_gl_opening_reference_review_only.sql','256_gl_payment_mapping_config_only.sql','257_gl_immutable_journal_storage_only.sql','258_gl_revenue_tax_mapping_config_only.sql','259_gl_opening_external_document_fingerprint_only.sql','260_gl_accounting_period_control.sql','261_gl_journal_readonly_reporting.sql','262_gl_immediate_invoice_post_engine_restricted.sql','263_gl_recorded_payment_post_engine_restricted.sql','264_gl_full_immediate_refund_post_engine_restricted.sql','265_gl_opening_document_custody.sql','266_gl_inventory_cogs_mapping_config_only.sql','267_gl_opening_evidence_integrity_readonly.sql','268_gl_owner_source_amount_attestation_only.sql','269_gl_verified_original_cogs_post_engine_restricted.sql','270_gl_cogs_journal_reconciliation_readonly.sql','271_gl_recompute_original_cogs_digest_readonly.sql','272_gl_recompute_original_invoice_digest_readonly.sql','273_gl_inventory_asset_position_readonly.sql','274_gl_full_immediate_cogs_reversal_restricted.sql','275_inventory_owner_module_preference.sql','276_gl_cogs_reversal_journal_readback_readonly.sql']);
  await isolated.query(await readFile(new URL('../sql/252_gl_owner_chart_config_only.sql',
    import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/253_gl_fiscal_calendar_config_only.sql',
    import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/254_gl_opening_draft_persistence_only.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/255_gl_opening_reference_review_only.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/256_gl_payment_mapping_config_only.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/257_gl_immutable_journal_storage_only.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/258_gl_revenue_tax_mapping_config_only.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/259_gl_opening_external_document_fingerprint_only.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/260_gl_accounting_period_control.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/261_gl_journal_readonly_reporting.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/262_gl_immediate_invoice_post_engine_restricted.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/263_gl_recorded_payment_post_engine_restricted.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/264_gl_full_immediate_refund_post_engine_restricted.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/265_gl_opening_document_custody.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/266_gl_inventory_cogs_mapping_config_only.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/267_gl_opening_evidence_integrity_readonly.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/268_gl_owner_source_amount_attestation_only.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/269_gl_verified_original_cogs_post_engine_restricted.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/270_gl_cogs_journal_reconciliation_readonly.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/271_gl_recompute_original_cogs_digest_readonly.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/272_gl_recompute_original_invoice_digest_readonly.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/273_gl_inventory_asset_position_readonly.sql',import.meta.url),'utf8'));
  await isolated.query(await readFile(new URL('../sql/276_gl_cogs_reversal_journal_readback_readonly.sql',import.meta.url),'utf8'));
  const roles=await isolated.query(`SELECT relrowsecurity,relforcerowsecurity
    FROM pg_class WHERE oid='public.gl_chart_accounts'::regclass`);
  assert.deepEqual(roles.rows[0],{relrowsecurity:true,relforcerowsecurity:true});
  const permissions=await isolated.query(`SELECT
    has_table_privilege('ozzyl_app','public.gl_chart_accounts','SELECT') "select",
    has_table_privilege('ozzyl_app','public.gl_chart_accounts','INSERT') "insert",
    has_table_privilege('ozzyl_app','public.gl_chart_accounts','UPDATE') "update",
    has_table_privilege('ozzyl_app','public.gl_chart_accounts','DELETE') "delete"`);
  assert.deepEqual(permissions.rows[0],{select:false,insert:false,update:false,delete:false});
  const column=await isolated.query(`SELECT column_name FROM information_schema.columns
    WHERE table_schema='public' AND table_name='gl_chart_accounts'`);
  for(const name of ['amount_minor','balance_minor','debit_minor','credit_minor','opening_balance_minor'])
    assert.equal(column.rows.some(r=>r.column_name===name),false);
  const [shopA,shopB,ownerA,ownerB,cashierA]=Array.from({length:5},()=>randomUUID());
  const tag=randomUUID().slice(0,9);
  const tokens:Record<string,string>={};
  for(const [id,key] of [[ownerA,'ownerA'],[ownerB,'ownerB'],[cashierA,'cashierA']] as const){
    const token=randomUUID()+randomUUID();tokens[key]=token;
    await isolated.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
      VALUES($1,$2,$3,$4,now())`,
    [id,'gl252-'+key+'-'+tag+'@example.invalid',key,'qa']);
    await isolated.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
      VALUES($1,$2,now()+interval '1 day')`,
    [createHash('sha256').update(token).digest('hex'),id]);
  }
  for(const [id,ownerId,which] of [[shopA,ownerA,'a'],[shopB,ownerB,'b']] as const){
    await isolated.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until)
      VALUES($1,$2,'Synthetic chart shop',$3,now()+interval '365 days')`,
    [id,'gl252-'+which+'-'+tag,ownerId]);
    await isolated.query(`INSERT INTO memberships(shop_id,user_id,role)
      VALUES($1,$2,'OWNER')`,[id,ownerId]);
  }
  await isolated.query(`INSERT INTO memberships(shop_id,user_id,role)
      VALUES($1,$2,'CASHIER')`,[shopA,cashierA]);

  config.databaseUrl=isolatedApp.toString();config.ownerUrl=isolatedOwner.toString();
  const [{registerGlChartRoutes},database]=await Promise.all([
    import('../src/retail/gl-chart-routes.js'),import('../src/db.js')
  ]);
  db=database;
  server=Fastify({logger:false});
  await server.register(cookie);
  // Match the real app.ts global validation mapping without booting unrelated
  // commerce/payment modules in this isolated GL-only route test.
  server.setErrorHandler((error:FastifyError,_request:FastifyRequest,reply:FastifyReply)=>{
    if(error instanceof ZodError)return reply.code(422).send({code:'VALIDATION_ERROR'});
    if('statusCode' in error&&typeof error.statusCode==='number')
      return reply.code(error.statusCode).send({code:'INVALID_REQUEST'});
    return reply.code(500).send({code:'INTERNAL_ERROR'});
  });
  registerGlChartRoutes(server);
  const {registerGlOpeningCustodyRoutes}=await import('../src/retail/gl-opening-custody-routes.js');
  registerGlOpeningCustodyRoutes(server);
  const {registerGlOwnerSourceRoutes}=await import('../src/retail/gl-owner-source-routes.js');
  registerGlOwnerSourceRoutes(server);
  await server.ready();
  const path=(id:string)=>'/api/shops/'+id+'/accounting/chart';
  const request=(id:string,key:string,method:'GET'|'POST'='GET',payload?:unknown)=>
    server!.inject({method,url:path(id),
      headers:tokens[key]?{cookie:'ozzyl_session='+tokens[key]}:{},
      payload:payload===undefined?undefined:payload});
  assert.equal((await request(shopA,'anonymous')).statusCode,401);
  assert.equal((await request(shopA,'cashierA')).statusCode,403);
  assert.equal((await request(shopB,'ownerA')).statusCode,403);
  // GL05N: read-only COGS digest API cannot disclose foreign-shop data or
  // grant posting; missing invoice never becomes a zero-cost journal.
  const missingInvoice=randomUUID();
  const digestUrl=(shop:string)=>'/api/shops/'+shop+
    '/accounting/cogs-reconciliation/'+missingInvoice;
  const digestGet=(shop:string,key:string)=>server!.inject({
    method:'GET',url:digestUrl(shop),
    headers:tokens[key]?{cookie:'ozzyl_session='+tokens[key]}:{}
  });
  assert.equal((await digestGet(shopA,'anonymous')).statusCode,401);
  assert.equal((await digestGet(shopA,'cashierA')).statusCode,403);
  assert.equal((await digestGet(shopB,'ownerA')).statusCode,403);
  const returnURL=(shop:string)=>'/api/shops/'+shop+
    '/accounting/return-cogs-source/'+missingInvoice;
  const returnGet=(shop:string,key:string)=>server!.inject({
    method:'GET',url:returnURL(shop),
    headers:tokens[key]?{cookie:'ozzyl_session='+tokens[key]}:{}
  });
  assert.equal((await returnGet(shopA,'anonymous')).statusCode,401);
  assert.equal((await returnGet(shopA,'cashierA')).statusCode,403);
  assert.equal((await returnGet(shopB,'ownerA')).statusCode,403);
  const missingReturn=await returnGet(shopA,'ownerA');
  assert.equal(missingReturn.statusCode,200,missingReturn.body);
  assert.equal(missingReturn.json().mode,'RETURN_COGS_SOURCE_REVIEW_ONLY');
  assert.equal(missingReturn.json().status,'BLOCKED');
  assert.equal(missingReturn.json().sourceCostMinor,null);
  assert.equal(missingReturn.json().postedReversalJournal,false);
  assert.equal(missingReturn.json().canPostJournal,false);
  assert.equal((await returnGet(shopB,'ownerB')).statusCode,200);
    const noDigest=await digestGet(shopA,'ownerA');
  assert.equal(noDigest.statusCode,200,noDigest.body);
  assert.equal(noDigest.json().status,'SOURCE_UNVERIFIED');
  assert.equal(noDigest.json().cogsSourceDigestMatches,false);
  assert.equal(noDigest.json().cogsSourceDigestRecomputed,false);
  assert.equal(noDigest.json().originalInvoiceSourceReplayed,false);
  assert.equal(noDigest.json().canPostJournal,false);
  assert.equal((await digestGet(shopB,'ownerB')).json().status,'SOURCE_UNVERIFIED');
  // GL05P: previous completed-day inventory vs booked Asset is Owner only,
  // not a claim of opening import, zero COGS or reconciled financial statements.
  const invURL=(s:string)=>'/api/shops/'+s+'/accounting/inventory-asset-parity';
  const invGet=(s:string,k:string)=>server!.inject({method:'GET',url:invURL(s),
    headers:tokens[k]?{cookie:'ozzyl_session='+tokens[k]}:{}});
  assert.equal((await invGet(shopA,'anonymous')).statusCode,401);
  assert.equal((await invGet(shopA,'cashierA')).statusCode,403);
  assert.equal((await invGet(shopB,'ownerA')).statusCode,403);
  const emptyAsset=await invGet(shopA,'ownerA');
  assert.equal(emptyAsset.statusCode,200,emptyAsset.body);
  assert.equal(emptyAsset.json().status,'ACCOUNT_MAPPING_MISSING');
  assert.equal(emptyAsset.json().mode,'INVENTORY_ASSET_NUMERIC_PARITY_READONLY');
  assert.equal(emptyAsset.json().inventoryAssetBalanceReconciled,false);
  assert.equal(emptyAsset.json().sourceJournalsFullyCovered,false);
  assert.equal(emptyAsset.json().canPostJournal,false);
  assert.equal((await invGet(shopB,'ownerB')).statusCode,200);
  assert.equal((await invGet(shopB,'ownerB')).json().status,'ACCOUNT_MAPPING_MISSING');
  const empty=await request(shopA,'ownerA');
  assert.equal(empty.statusCode,200,empty.body);
  assert.equal(empty.json().accounts.length,0);
  assert.equal(empty.json().noJournalPosting,true);
  assert.equal(empty.json().noBalance,true);
  const id=randomUUID();
  const fresh={id,code:'CASH-001',name:'Cash on hand',kind:'ASSET',active:true,
    expectedRevision:0};
  const createdAccount=await request(shopA,'ownerA','POST',fresh);
  assert.equal(createdAccount.statusCode,201,createdAccount.body);
  assert.equal(createdAccount.json().account.revision,'1');
  const repeated=await request(shopA,'ownerA','POST',fresh);
  assert.equal(repeated.statusCode,201,repeated.body);
  assert.equal(repeated.json().account.id,id);
  assert.equal(repeated.json().account.revision,'1');
  assert.equal((await request(shopA,'ownerA','POST',{...fresh,id:randomUUID()})).statusCode,409);
  assert.equal((await request(shopA,'ownerA','POST',{...fresh,id:randomUUID(),
    code:'CASH-002',name:'Other',kind:'UNKNOWN'})).statusCode,422);
  const updated={...fresh,name:'Cash in store',active:false,expectedRevision:1};
  const patch=await request(shopA,'ownerA','POST',updated);
  assert.equal(patch.statusCode,200,patch.body);
  assert.equal(patch.json().account.revision,'2');
  assert.equal((await request(shopA,'ownerA','POST',updated)).statusCode,409);
  assert.equal((await request(shopA,'ownerA','POST',{
    ...updated,code:'BANK-001',expectedRevision:2})).statusCode,409);
  assert.equal((await request(shopB,'ownerB')).json().accounts.length,0);
  const ownB=await request(shopB,'ownerB','POST',{...fresh,id:randomUUID()});
  assert.equal(ownB.statusCode,201,ownB.body);
  assert.equal((await request(shopA,'ownerA')).json().accounts.length,1);
  assert.equal((await request(shopB,'ownerB')).json().accounts.length,1);

  // Test the real untrusted generic PostgreSQL login, not just HTTP middleware.
  sqlApp=new pg.Client({connectionString:isolatedApp.toString()});await sqlApp.connect();
  await sqlApp.query('BEGIN');
  try{
    await sqlApp.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    await assert.rejects(
      sqlApp.query(`INSERT INTO gl_chart_accounts(shop_id,id,code,name,kind,created_by)
        VALUES($1,$2,'BAD-001','Untrusted','ASSET',$3)`,
      [shopA,randomUUID(),ownerA]),{code:'42501'});
  }finally{await sqlApp.query('ROLLBACK');}
  await sqlApp.query('BEGIN');
  try{
    await sqlApp.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    await sqlApp.query("SELECT set_config('app.g17_bearer_token',$1,true)",['forged-token']);
    await assert.rejects(sqlApp.query('SELECT * FROM g17_chart_accounts_list($1::uuid)',[shopA]),
      {code:'42501'});
  }finally{await sqlApp.query('ROLLBACK');}
  await sqlApp.query('BEGIN');
  try{
    await sqlApp.query("SELECT set_config('app.shop_id',$1,true)",[shopB]);
    await sqlApp.query("SELECT set_config('app.g17_bearer_token',$1,true)",[tokens.ownerA]);
    await assert.rejects(sqlApp.query('SELECT * FROM g17_chart_accounts_list($1::uuid)',[shopB]),
      {code:'42501'});
  }finally{await sqlApp.query('ROLLBACK');}

  // Capacity is bounded to the Owner list's 200 visible rows. All synthetic
  // bulk setup stays in a disposable transaction and is rolled back.
  await isolated.query('BEGIN');
  try{
    await isolated.query("SELECT set_config('app.shop_id',$1,true)",[shopB]);
    await isolated.query("SELECT set_config('app.g17_bearer_token',$1,true)",[tokens.ownerB]);
    for(let i=1;i<=199;i++){
      const code='QA'+String(i).padStart(3,'0');
      await isolated.query(`SELECT id FROM public.g17_chart_account_put(
        $1::uuid,$2::uuid,$3::text,$4::text,$5::text,$6::boolean,$7::bigint)`,
      [shopB,randomUUID(),code,'Synthetic account '+i,'ASSET',true,0]);
    }
    const capacity=await isolated.query(`SELECT count(*)::int n
      FROM public.g17_chart_accounts_list($1::uuid)`,[shopB]);
    assert.equal(capacity.rows[0].n,200);
    await assert.rejects(isolated.query(`SELECT id FROM public.g17_chart_account_put(
      $1::uuid,$2::uuid,$3::text,$4::text,$5::text,$6::boolean,$7::bigint)`,
    [shopB,randomUUID(),'QA201','Over capacity','ASSET',true,0]),{code:'23514'});
  }finally{await isolated.query('ROLLBACK');}

  // V11-10 period calendar: independent configuration only. This verifies
  // the identical Owner session/role guard on GET/PUT and the exact 253 SQL.
  const policyUrl=(shop:string)=>'/api/shops/'+shop+'/accounting/fiscal-calendar';
  const fiscal=async(shop:string,key:string,method:'GET'|'PUT'='GET',input?:unknown)=>
    server!.inject({method,url:policyUrl(shop),
      headers:tokens[key]?{cookie:'ozzyl_session='+tokens[key]}:{},
      payload:input===undefined?undefined:input});
  assert.equal((await fiscal(shopA,'anonymous')).statusCode,401);
  assert.equal((await fiscal(shopA,'cashierA')).statusCode,403);
  assert.equal((await fiscal(shopB,'ownerA')).statusCode,403);
  const initial=await fiscal(shopA,'ownerA');
  assert.equal(initial.statusCode,200,initial.body);
  assert.equal(initial.json().configured,false);
  assert.equal(initial.json().policy,null);
  assert.equal(initial.json().canOpenPeriod,false);
  assert.equal(initial.json().canClosePeriod,false);
  assert.equal(initial.json().canPostJournal,false);
  assert.equal(initial.json().financeReportsChanged,false);
  assert.match(initial.json().todayDhaka,/^\d{4}-\d{2}-\d{2}$/);
  const policyInput={fiscalYearStartMonth:7,expectedRevision:0};
  const save=await fiscal(shopA,'ownerA','PUT',policyInput);
  assert.equal(save.statusCode,200,save.body);
  assert.equal(save.json().policy.fiscalYearStartMonth,7);
  assert.equal(save.json().policy.revision,'1');
  assert.equal(save.json().policy.timezone,'Asia/Dhaka');
  assert.equal(save.json().policy.cadence,'MONTHLY');
  assert.equal(save.json().canClosePeriod,false);
  const retry=await fiscal(shopA,'ownerA','PUT',policyInput);
  assert.equal(retry.statusCode,200,retry.body);
  assert.equal(retry.json().policy.revision,'1');
  const mismatched=await fiscal(shopA,'ownerA','PUT',
    {fiscalYearStartMonth:4,expectedRevision:0});
  assert.equal(mismatched.statusCode,409);
  assert.equal((await fiscal(shopA,'ownerA','PUT',{
    fiscalYearStartMonth:13,expectedRevision:1})).statusCode,422);
  const changed=await fiscal(shopA,'ownerA','PUT',{
    fiscalYearStartMonth:4,expectedRevision:1});
  assert.equal(changed.statusCode,200,changed.body);
  assert.equal(changed.json().policy.revision,'2');
  assert.equal((await fiscal(shopA,'ownerA','PUT',{
    fiscalYearStartMonth:10,expectedRevision:1})).statusCode,409);
  assert.equal((await fiscal(shopB,'ownerB')).json().configured,false);
  assert.equal((await fiscal(shopB,'ownerB','PUT',{
    fiscalYearStartMonth:10,expectedRevision:0})).statusCode,200);
  assert.equal((await fiscal(shopB,'ownerB')).json().policy.fiscalYearStartMonth,10);
  assert.equal((await fiscal(shopA,'ownerA')).json().policy.fiscalYearStartMonth,4);
  const fiscalPerm=await isolated.query(`SELECT relrowsecurity,relforcerowsecurity
    FROM pg_class WHERE oid='public.gl_fiscal_policies'::regclass`);
  assert.deepEqual(fiscalPerm.rows[0],{relrowsecurity:true,relforcerowsecurity:true});
  for(const privilege of ['SELECT','INSERT','UPDATE','DELETE']){
    const denied:pg.QueryResult<{permitted:boolean}>=await isolated.query(`SELECT
      has_table_privilege('ozzyl_app','public.gl_fiscal_policies',$1) permitted`,
      [privilege]);
    assert.equal(denied.rows[0].permitted,false);
  }
  for(const field of ['balance_minor','amount_minor','status','closed_at','posted_at']){
    const check:pg.QueryResult<{count:number}>=await isolated.query(`SELECT count(*)::int count
      FROM information_schema.columns WHERE table_schema='public'
        AND table_name='gl_fiscal_policies' AND column_name=$1`,[field]);
    assert.equal(check.rows[0].count,0);
  }
  await sqlApp.query('BEGIN');
  try{
    await sqlApp.query("SELECT set_config('app.shop_id',$1,true)",[shopB]);
    await sqlApp.query("SELECT set_config('app.g17_bearer_token',$1,true)",[tokens.ownerA]);
    await assert.rejects(sqlApp.query(
      'SELECT * FROM public.g17_fiscal_policy_get($1::uuid)',[shopB]),{code:'42501'});
  }finally{await sqlApp.query('ROLLBACK');}

  // GL-04: persistent draft is nonposting, revision checked and shop isolated.
  const opening=(shop:string,key:string,method:'GET'|'PUT'='GET',input?:unknown)=>
    server!.inject({method,url:'/api/shops/'+shop+'/accounting/opening-draft',
      headers:tokens[key]?{cookie:'ozzyl_session='+tokens[key]}:{},
      payload:input===undefined?undefined:input});
  assert.equal((await opening(shopA,'anonymous')).statusCode,401);
  assert.equal((await opening(shopA,'cashierA')).statusCode,403);
  assert.equal((await opening(shopB,'ownerA')).statusCode,403);
  assert.equal((await opening(shopA,'ownerA')).json().draft,null);
  const reactivated=await request(shopA,'ownerA','POST',{...updated,active:true,expectedRevision:2});
  assert.equal(reactivated.statusCode,200,reactivated.body);
  const line={source:'CASH',accountId:id,accountRevision:'3',evidenceRef:'QA-CASH-001',amountMinor:'12345',side:'DEBIT'};
  const proposal={openingDate:'2020-04-01',fiscalPolicyRevision:2,expectedRevision:0,lines:[line]};
  const first=await opening(shopA,'ownerA','PUT',proposal);
  assert.equal(first.statusCode,200,first.body);
  assert.equal(first.json().draft.revision,'1');
  assert.equal(first.json().canPostJournal,false);
  assert.equal(first.json().evidenceVerified,false);
  assert.equal(first.json().preflight.complete,false);
  assert.equal(first.json().preflight.debitMinor,'12345');
  assert.deepEqual((await opening(shopA,'ownerA')).json().draft.lines,[line]);
  assert.equal((await opening(shopA,'ownerA','PUT',proposal)).json().draft.revision,'1');
  assert.equal((await opening(shopB,'ownerB')).json().draft,null);
  assert.equal((await opening(shopA,'ownerA','PUT',{...proposal,openingDate:'2020-04-02',expectedRevision:1})).statusCode,422);
  assert.equal((await opening(shopA,'ownerA','PUT',{...proposal,openingDate:'2020-02-31',expectedRevision:1})).statusCode,422);
  assert.equal((await opening(shopA,'ownerA','PUT',{...proposal,fiscalPolicyRevision:1,expectedRevision:1})).statusCode,409);
  assert.equal((await opening(shopA,'ownerA','PUT',{...proposal,expectedRevision:1,lines:[line,line]})).statusCode,422);
  assert.equal((await opening(shopA,'ownerA','PUT',{...proposal,expectedRevision:1,lines:[{...line,accountRevision:'2'}]})).statusCode,409);
  assert.equal((await opening(shopA,'ownerA','PUT',{...proposal,expectedRevision:1,lines:[{...line,accountId:ownB.json().account.id,accountRevision:'1'}]})).statusCode,409);
  assert.equal((await opening(shopA,'ownerA','PUT',{...proposal,expectedRevision:1,lines:[{...line,amountMinor:'9223372036854775808'}]})).statusCode,422);
  const contenders=await Promise.all([
    opening(shopA,'ownerA','PUT',{...proposal,expectedRevision:1,lines:[{...line,amountMinor:'222'}]}),
    opening(shopA,'ownerA','PUT',{...proposal,expectedRevision:1,lines:[{...line,amountMinor:'333'}]})
  ]);
  assert.deepEqual(contenders.map(x=>x.statusCode).sort(),[200,409]);
  assert.equal((await opening(shopA,'ownerA')).json().draft.revision,'2');
  // Actual historical G16 reader: one invoice before midnight, one after, one foreign shop.
  const i1=randomUUID(),i2=randomUUID(),i3=randomUUID();
  await isolated.query(`INSERT INTO invoices(id,shop_id,created_at,total_minor,paid_minor,status,tracked_order)
    VALUES($1,$2,'2020-03-31T12:00:00Z',10000,2500,'POSTED',false),
      ($3,$2,'2020-03-31T18:00:00Z',7000,0,'POSTED',false),
      ($4,$5,'2020-03-31T10:00:00Z',99000,0,'POSTED',false)`,[i1,shopA,i2,i3,shopB]);
  await isolated.query(`INSERT INTO invoice_payments VALUES($1,$2,2500,'2020-03-31T13:00:00Z')`,[shopA,i1]);
  const ar={...line,source:'RECEIVABLE_POS',amountMinor:'7500',evidenceRef:'POS-CUTOFF'};
  const arSave=await opening(shopA,'ownerA','PUT',{...proposal,expectedRevision:2,lines:[ar]});
  assert.equal(arSave.statusCode,200,arSave.body);
  const compare=(shop:string,key:string,revision='3')=>server!.inject({method:'GET',
    url:'/api/shops/'+shop+'/accounting/opening-draft/source-comparison?revision='+revision,
    headers:tokens[key]?{cookie:'ozzyl_session='+tokens[key]}:{}});
  assert.equal((await compare(shopA,'anonymous')).statusCode,401);
  assert.equal((await compare(shopA,'cashierA')).statusCode,403);
  assert.equal((await compare(shopB,'ownerA')).statusCode,403);
  assert.equal((await compare(shopA,'ownerA','2')).statusCode,409);
  const matched=await compare(shopA,'ownerA');
  assert.equal(matched.statusCode,200,matched.body);
  assert.equal(matched.json().draftRevision,'3');
  assert.equal(matched.json().cutoffAt,'2020-03-31T18:00:00.000Z');
  assert.equal(matched.json().recordedInvoiceCount,'1');
  assert.equal(matched.json().rows[0].recordedMinor,'7500');
  assert.equal(matched.json().rows[0].status,'MATCHED_RECORDED_TOTAL');
  assert.equal(matched.json().evidenceVerified,false);
  assert.equal(matched.json().canPostJournal,false);
  await isolated.query('UPDATE invoice_payments SET received_at=NULL WHERE invoice_id=$1',[i1]);
  const unknown=await compare(shopA,'ownerA');
  assert.equal(unknown.statusCode,200,unknown.body);
  assert.equal(unknown.json().rows[0].status,'SOURCE_UNKNOWN');
  assert.equal(unknown.json().rows[0].recordedMinor,null);
  assert.equal((await opening(shopA,'ownerA')).json().draft.revision,'3');
  // GL-04C: use actual supplier query and bounded historical shop valuation.
  // GL04E: 51 tracked products span keyset pages; missing evidence remains unknown.
  const liabilityId=randomUUID();
  const liability=await request(shopA,'ownerA','POST',{...fresh,id:liabilityId,code:'AP-01',name:'Supplier AP',kind:'LIABILITY'});
  assert.equal(liability.statusCode,201,liability.body);
  const rec=randomUUID(),po=randomUUID(),apId=randomUUID(),ret=randomUUID(),foreignReceipt=randomUUID();
  await isolated.query(`INSERT INTO purchase_receipts VALUES
    ($1,$2,$3,10000,'2020-03-31T12:00:00Z'),
    ($4,$5,$3,99999,'2020-03-31T12:00:00Z')`,[rec,shopA,po,foreignReceipt,shopB]);
  await isolated.query(`INSERT INTO purchase_receipt_lines(id,shop_id,receipt_id,order_id,received_cost_minor) VALUES($1,$2,$3,$4,10000)`,[randomUUID(),shopA,rec,po]);
  await isolated.query(`INSERT INTO purchase_payables VALUES($1,$2,$3,$4,10000,'2020-03-31T12:00:00Z')`,[apId,shopA,rec,po]);
  await isolated.query(`INSERT INTO purchase_supplier_payments VALUES
    ($1,$2,$3,2000,'2020-03-31T13:00:00Z'),($4,$2,$3,1000,'2020-03-31T18:00:00Z')`,[randomUUID(),shopA,apId,randomUUID()]);
  await isolated.query(`INSERT INTO purchase_supplier_returns VALUES($1,$2,$3,3000,'2020-03-31T14:00:00Z')`,[ret,shopA,apId]);
  await isolated.query(`INSERT INTO purchase_supplier_return_allocations VALUES($1,$2,$3,$4,3000,0,'2020-03-31T14:00:00Z')`,[randomUUID(),shopA,ret,apId]);
  await isolated.query(`INSERT INTO catalog_products(id,shop_id,created_at,track_stock,stock_on_hand) SELECT gen_random_uuid(),$1,'2020-03-31T12:00:00Z'::timestamptz,true,1 FROM generate_series(1,51)`,[shopA]);
  const assetLines=[ar,{...ar,source:'INVENTORY',evidenceRef:'STOCK-QA',amountMinor:'0'},
    {...ar,source:'SUPPLIER_PAYABLE',accountId:liabilityId,accountRevision:'1',evidenceRef:'AP-QA',amountMinor:'5000',side:'CREDIT'}];
  const assetSave=await opening(shopA,'ownerA','PUT',{...proposal,expectedRevision:3,lines:assetLines});
  assert.equal(assetSave.statusCode,200,assetSave.body);
  const assetComparison=await compare(shopA,'ownerA','4');
  assert.equal(assetComparison.statusCode,200,assetComparison.body);
  const findSource=(response:ReturnType<typeof assetComparison.json>,source:string)=>response.rows.find((x:{source:string})=>x.source===source);
  assert.equal(findSource(assetComparison.json(),'SUPPLIER_PAYABLE').recordedMinor,'5000');
  assert.equal(findSource(assetComparison.json(),'SUPPLIER_PAYABLE').status,'MATCHED_RECORDED_TOTAL');
  assert.equal(findSource(assetComparison.json(),'INVENTORY').status,'SOURCE_UNKNOWN');
  assert.equal(assetComparison.json().inventoryEvidence.complete,true);
  assert.equal(assetComparison.json().inventoryEvidence.totalCount,'51');
  assert.equal(assetComparison.json().inventoryEvidence.scannedCount,'51');
  assert.equal(assetComparison.json().inventoryEvidence.unknownCount,'51');
  // A single exact historical approved opening is valued by the original reader.
  // This fixture manipulates only synthetic rows in the disposable database.
  await isolated.query('DELETE FROM catalog_products WHERE shop_id=$1',[shopA]);
  const product=randomUUID();
  await isolated.query(`INSERT INTO catalog_products(id,shop_id,created_at,track_stock,stock_on_hand)
    VALUES($1,$2,'2020-03-31T12:00:00Z',true,1)`,[product,shopA]);
  await isolated.query(`INSERT INTO cogs_opening_evidence VALUES($1,$2,$3,'2020-03-31T13:00:00Z',1,1200)`,
    [randomUUID(),shopA,product]);
  const stockComparison=await compare(shopA,'ownerA','4');
  assert.equal(stockComparison.statusCode,200,stockComparison.body);
  assert.equal(findSource(stockComparison.json(),'INVENTORY').recordedMinor,'1200');
  assert.equal(findSource(stockComparison.json(),'INVENTORY').differenceMinor,'-1200');
  assert.equal(stockComparison.json().inventoryEvidence.unknownCount,'0');
  // Exercise canonical movement SQL inside the batch reader, not just anchors.
  // Synthetic approved opening then a recorded partial sale with verified reference.
  await isolated.query('UPDATE cogs_opening_evidence SET physical_base=2 WHERE product_id=$1',[product]);
  const movement=randomUUID();
  await isolated.query(`INSERT INTO stock_movements(id,shop_id,product_id,created_at,kind,before_pieces,after_pieces,delta_pieces)
    VALUES($1,$2,$3,'2020-03-31T14:00:00Z','SALE',2,1,-1)`,[movement,shopA,product]);
  await isolated.query(`INSERT INTO cogs_stock_events(id,shop_id,product_id,stock_movement_id,kind,recorded_at,valuation_version,
    on_hand_before,on_hand_after,physical_base,asset_before,asset_after,unknown_before,unknown_after,cost_minor,source_evidence)
    SELECT gen_random_uuid(),o.shop_id,o.product_id,$1,'SALE','2020-03-31T14:00:00Z'::timestamptz,2,2,1,-1,1200,600,0,0,600,
      jsonb_build_array(jsonb_build_object('kind','APPROVED_OPENING','referenceId',o.id::text,'sourceVersion',o.recorded_at::text))
    FROM cogs_opening_evidence o WHERE o.shop_id=$2 AND o.product_id=$3`,[movement,shopA,product]);
  const sold=await compare(shopA,'ownerA','4');
  assert.equal(sold.statusCode,200,sold.body);
  assert.equal(findSource(sold.json(),'INVENTORY').recordedMinor,'600');
  // 1,201 known products across 25 pages; no client-side total.
  await isolated.query(`INSERT INTO catalog_products(id,shop_id,created_at,track_stock,stock_on_hand)
    SELECT gen_random_uuid(),$1,'2020-03-31T12:00:00Z'::timestamptz,true,1 FROM generate_series(1,1200)`,[shopA]);
  await isolated.query(`INSERT INTO cogs_opening_evidence
    SELECT gen_random_uuid(),$1,p.id,'2020-03-31T13:00:00Z'::timestamptz,1,100
    FROM catalog_products p WHERE p.shop_id=$1 AND p.id<>$2`,[shopA,product]);
  // Cross-tenant/future catalog and its evidence must not enter the cohort.
  await isolated.query(`INSERT INTO catalog_products(id,shop_id,created_at,track_stock,stock_on_hand)
    VALUES(gen_random_uuid(),$1,'2020-03-31T12:00:00Z',true,99),
    (gen_random_uuid(),$2,'2020-03-31T18:00:00Z',true,99)`,[shopB,shopA]);
  const largeStart=performance.now();
  const large=await compare(shopA,'ownerA','4');
  assert.equal(large.statusCode,200,large.body);
  assert.equal(findSource(large.json(),'INVENTORY').recordedMinor,'120600');
  assert.equal(large.json().inventoryEvidence.scannedCount,'1201');
  assert.equal(large.json().inventoryEvidence.totalCount,'1201');
  assert.equal(large.json().inventoryEvidence.knownCount,'1201');
  console.log('GL04E 1201-product synthetic PG18 aggregate ms='+Math.round(performance.now()-largeStart));
  await isolated.query('DELETE FROM cogs_opening_evidence WHERE product_id=$1',[product]);
  const gap=await compare(shopA,'ownerA','4');
  assert.equal(gap.statusCode,200,gap.body);
  assert.equal(gap.json().inventoryEvidence.unknownCount,'1');
  assert.equal(findSource(gap.json(),'INVENTORY').recordedMinor,null);
  // At the exact bound, all 5,000 records must reconcile. Restore the
  // missing anchor and fill 3,799 more known products in the same shop.
  await isolated.query(`INSERT INTO cogs_opening_evidence VALUES($1,$2,$3,'2020-03-31T13:00:00Z',2,1200)`,
    [randomUUID(),shopA,product]);
  // Restore the exact reference ID used by the synthetic sale after re-adding the anchor.
  await isolated.query(`UPDATE cogs_stock_events e SET source_evidence=jsonb_build_array(jsonb_build_object(
    'kind','APPROVED_OPENING','referenceId',o.id::text,'sourceVersion',o.recorded_at::text))
    FROM cogs_opening_evidence o WHERE e.shop_id=o.shop_id AND e.product_id=o.product_id AND e.stock_movement_id=$1`,[movement]);
  await isolated.query(`WITH extra AS (
    INSERT INTO catalog_products(id,shop_id,created_at,track_stock,stock_on_hand)
    SELECT gen_random_uuid(),$1,'2020-03-31T12:00:00Z'::timestamptz,true,1 FROM generate_series(1,3799) RETURNING id
  ) INSERT INTO cogs_opening_evidence SELECT gen_random_uuid(),$1,id,'2020-03-31T13:00:00Z'::timestamptz,1,100 FROM extra`,[shopA]);
  const capStart=performance.now();
  const atCap=await compare(shopA,'ownerA','4');
  assert.equal(atCap.statusCode,200,atCap.body);
  assert.equal(atCap.json().inventoryEvidence.scannedCount,'5000');
  assert.equal(atCap.json().inventoryEvidence.knownCount,'5000');
  assert.equal(findSource(atCap.json(),'INVENTORY').recordedMinor,'500500');
  console.log('GL04E 5000-product synthetic PG18 aggregate ms='+Math.round(performance.now()-capStart));
  // More than the new explicit safety cap never emits a partial subtotal.
  await isolated.query(`INSERT INTO catalog_products(id,shop_id,created_at,track_stock,stock_on_hand)
    VALUES(gen_random_uuid(),$1,'2020-03-31T12:00:00Z',true,1)`,[shopA]);
  const oversized=await compare(shopA,'ownerA','4');
  assert.equal(oversized.statusCode,200,oversized.body);
  assert.equal(oversized.json().inventoryEvidence.scanState,'TOO_LARGE');
  assert.equal(oversized.json().inventoryEvidence.totalCount,'5001');
  assert.equal(oversized.json().inventoryEvidence.scannedCount,'0');
  assert.equal(findSource(oversized.json(),'INVENTORY').recordedMinor,null);
  // Return to the earlier synthetic one-product fixture for following AP checks.
  await isolated.query('DELETE FROM cogs_stock_events WHERE stock_movement_id=$1',[movement]);
  await isolated.query('DELETE FROM stock_movements WHERE id=$1',[movement]);
  await isolated.query('DELETE FROM cogs_opening_evidence WHERE shop_id=$1',[shopA]);
  await isolated.query('DELETE FROM catalog_products WHERE shop_id=$1 AND id<>$2',[shopA,product]);
  await isolated.query(`INSERT INTO cogs_opening_evidence VALUES($1,$2,$3,'2020-03-31T13:00:00Z',1,1200)`,
    [randomUUID(),shopA,product]);
  // Dense page: 3 x 2001 movements exceed both per-product and page row
  // budgets. Adaptive split must never turn a truncated history into money.
  const dense=(await isolated.query<{id:string}>(`INSERT INTO catalog_products(id,shop_id,created_at,track_stock,stock_on_hand)
    SELECT gen_random_uuid(),$1,'2020-03-31T12:00:00Z'::timestamptz,true,1 FROM generate_series(1,3) RETURNING id`,[shopA])).rows.map(r=>r.id);
  await isolated.query(`INSERT INTO stock_movements(id,shop_id,product_id,created_at,kind,before_pieces,after_pieces,delta_pieces)
    SELECT gen_random_uuid(),$1,p,'2020-03-31T14:00:00Z'::timestamptz,'CORRECTION',0,1,1
    FROM unnest($2::uuid[]) p CROSS JOIN generate_series(1,2001)`,[shopA,dense]);
  const denseResult=await compare(shopA,'ownerA','4');
  assert.equal(denseResult.statusCode,200,denseResult.body);
  assert.equal(denseResult.json().inventoryEvidence.scannedCount,'4');
  assert.equal(denseResult.json().inventoryEvidence.unknownCount,'3');
  assert.equal(findSource(denseResult.json(),'INVENTORY').recordedMinor,null);
  await isolated.query('DELETE FROM stock_movements WHERE shop_id=$1 AND product_id=ANY($2::uuid[])',[shopA,dense]);
  await isolated.query('DELETE FROM catalog_products WHERE shop_id=$1 AND id=ANY($2::uuid[])',[shopA,dense]);
  // Missing original AP allocation and receipt without payable must NOT be treated as zero.
  await isolated.query('DELETE FROM purchase_supplier_return_allocations WHERE return_id=$1',[ret]);
  const missingAllocation=await compare(shopA,'ownerA','4');
  assert.equal(missingAllocation.statusCode,200,missingAllocation.body);
  assert.equal(findSource(missingAllocation.json(),'SUPPLIER_PAYABLE').recordedMinor,null);
  assert.equal(missingAllocation.json().payablesEvidence.unknownCount,'1');
  await isolated.query(`INSERT INTO purchase_supplier_return_allocations VALUES($1,$2,$3,$4,3000,0,'2020-03-31T14:00:00Z')`,[randomUUID(),shopA,ret,apId]);
  await isolated.query(`INSERT INTO purchase_receipts VALUES($1,$2,$3,2000,'2020-03-31T12:00:00Z')`,[randomUUID(),shopA,po]);
  const missingPayable=await compare(shopA,'ownerA','4');
  assert.equal(missingPayable.statusCode,200,missingPayable.body);
  assert.equal(findSource(missingPayable.json(),'SUPPLIER_PAYABLE').status,'SOURCE_UNKNOWN');
  assert.equal(missingPayable.json().canPostJournal,false);
  // GL255 records an Owner reference review, not source verification.
  const review=(shop:string,key:string,method:'GET'|'POST'='GET',payload?:unknown,revision='4')=>
    server!.inject({method,url:'/api/shops/'+shop+'/accounting/opening-draft/reviews'+(method==='GET'?'?revision='+revision:''),
      headers:tokens[key]?{cookie:'ozzyl_session='+tokens[key]}:{},payload:payload===undefined?undefined:payload});
  assert.equal((await review(shopA,'anonymous')).statusCode,401);
  assert.equal((await review(shopA,'cashierA')).statusCode,403);
  assert.equal((await review(shopB,'ownerA')).statusCode,403);
  const reviewBody={id:randomUUID(),draftRevision:'4',lineIndex:1,decision:'REFERENCE_REVIEWED',note:'QA external reference only'};
  assert.equal((await review(shopA,'ownerA','POST',{...reviewBody,draftRevision:'3'})).statusCode,409);
  assert.equal((await review(shopA,'ownerA','POST',{...reviewBody,lineIndex:99})).statusCode,422);
  assert.equal((await review(shopA,'ownerA','POST',{...reviewBody,evidenceVerified:true})).statusCode,422);
  const reviews=await Promise.all([review(shopA,'ownerA','POST',reviewBody),review(shopA,'ownerA','POST',reviewBody)]);
  for(const item of reviews){
    assert.equal(item.statusCode,200,item.body);
    assert.equal(item.json().event.id,reviewBody.id);
    assert.deepEqual(item.json().event.line,assetLines[1]);
    assert.equal(item.json().event.reviewedBy,ownerA);
    assert.equal(item.json().evidenceVerified,false);
    assert.equal(item.json().canPostJournal,false);
  }
  assert.equal((await review(shopA,'ownerA','POST',{...reviewBody,note:'Changed'})).statusCode,409);
  assert.equal((await review(shopA,'ownerA')).json().events.length,1);
  assert.equal((await review(shopB,'ownerB')).json().events.length,0);
  const correction=await review(shopA,'ownerA','POST',{...reviewBody,id:randomUUID(),decision:'NEEDS_CORRECTION',note:'Correct reference'});
  assert.equal(correction.statusCode,200,correction.body);
  assert.equal((await review(shopA,'ownerA')).json().events.length,2);
  // GL258: Owner-local file hash receipt, not server file intake or approval.
  const fingerprint=(shop:string,key:string,method:'GET'|'POST'='GET',payload?:unknown,revision='4')=>
    server!.inject({method,url:'/api/shops/'+shop+'/accounting/opening-draft/document-fingerprints'+
      (method==='GET'?'?revision='+revision:''),
      headers:tokens[key]?{cookie:'ozzyl_session='+tokens[key]}:{},
      payload:payload===undefined?undefined:payload});
  assert.equal((await fingerprint(shopA,'anonymous')).statusCode,401);
  assert.equal((await fingerprint(shopA,'cashierA')).statusCode,403);
  assert.equal((await fingerprint(shopB,'ownerA')).statusCode,403);
  const fpBody={id:randomUUID(),draftRevision:'4',lineIndex:1,sha256:createHash('sha256').update('synthetic-bank-proof').digest('hex'),
    byteSize:34,mimeType:'application/pdf'};
  assert.equal((await fingerprint(shopA,'ownerA','POST',{...fpBody,draftRevision:'3'})).statusCode,409);
  assert.equal((await fingerprint(shopA,'ownerA','POST',{...fpBody,lineIndex:99})).statusCode,422);
  assert.equal((await fingerprint(shopA,'ownerA','POST',{...fpBody,sha256:'ZZ'})).statusCode,422);
  assert.equal((await fingerprint(shopA,'ownerA','POST',{...fpBody,byteSize:10485761})).statusCode,422);
  assert.equal((await fingerprint(shopA,'ownerA','POST',{...fpBody,mimeType:'application/x-msdownload'})).statusCode,422);
  assert.equal((await fingerprint(shopA,'ownerA','POST',{...fpBody,originalFileStored:true})).statusCode,422);
  const stamped=await Promise.all([fingerprint(shopA,'ownerA','POST',fpBody),fingerprint(shopA,'ownerA','POST',fpBody)]);
  for(const res of stamped){
    assert.equal(res.statusCode,200,res.body);
    assert.equal(res.json().event.id,fpBody.id);
    assert.equal(res.json().event.recordedBy,ownerA);
    assert.equal(res.json().event.sha256,fpBody.sha256);
    assert.deepEqual(res.json().event.line,assetLines[1]);
    assert.equal(res.json().event.byteSize,'34');
    assert.equal(res.json().originalFileStored,false);
    assert.equal(res.json().serverHashVerified,false);
    assert.equal(res.json().canPostJournal,false);
  }
  assert.equal((await fingerprint(shopA,'ownerA','POST',{...fpBody,sha256:'a'.repeat(64)})).statusCode,409);
  assert.equal((await fingerprint(shopA,'ownerA')).json().events.length,1);
  assert.equal((await fingerprint(shopB,'ownerB')).json().events.length,0);
  const fpPerm=await isolated.query(`SELECT relrowsecurity,relforcerowsecurity,
    has_table_privilege('ozzyl_app','gl_opening_document_fingerprints','SELECT') sel,
    has_table_privilege('ozzyl_app','gl_opening_document_fingerprints','INSERT') ins,
    has_table_privilege('ozzyl_app','gl_opening_document_fingerprints','UPDATE') upd,
    has_table_privilege('ozzyl_app','gl_opening_document_fingerprints','DELETE') del
    FROM pg_class WHERE oid='public.gl_opening_document_fingerprints'::regclass`);
  assert.deepEqual(fpPerm.rows[0],{relrowsecurity:true,relforcerowsecurity:true,sel:false,ins:false,upd:false,del:false});
  await isolated.query('BEGIN');
  try{
    await isolated.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    await isolated.query("SELECT set_config('app.g17_bearer_token',$1,true)",[tokens.ownerA]);
    await assert.rejects(isolated.query('DELETE FROM gl_opening_document_fingerprints WHERE shop_id=$1 AND id=$2',[shopA,fpBody.id]),{code:'23514'});
  }finally{await isolated.query('ROLLBACK');}
  // GL264 actual original PDF bytes, immutable custody linked to GL259 exact digest.
  const pdf=Buffer.from('%PDF-1.4\nSynthetic-only source document\n%%EOF');
  const digest=createHash('sha256').update(pdf).digest('hex');
  const custodyId=randomUUID();
  const custodyRef={id:custodyId,draftRevision:'4',lineIndex:1,sha256:digest,
    byteSize:pdf.length,mimeType:'application/pdf'};
  assert.equal((await fingerprint(shopA,'ownerA','POST',custodyRef)).statusCode,200);
  const blob=(shop:string,key:string,id:string,method:'GET'|'PUT'='GET',
    payload?:Buffer,type='application/pdf')=>server!.inject({method,
    url:'/api/shops/'+shop+'/accounting/opening-draft/document-fingerprints/'+id+'/file',
    headers:{...(tokens[key]?{cookie:'ozzyl_session='+tokens[key]}:{}),
      ...(method==='PUT'?{'content-type':type}:{})},payload});
  assert.equal((await blob(shopA,'anonymous',custodyId)).statusCode,401);
  assert.equal((await blob(shopA,'cashierA',custodyId)).statusCode,403);
  assert.equal((await blob(shopB,'ownerA',custodyId)).statusCode,403);
  assert.equal((await blob(shopB,'ownerB',custodyId)).statusCode,404);
  assert.equal((await blob(shopA,'ownerA',custodyId,'PUT',Buffer.from('NOT-A-PDF'))).statusCode,422);
  assert.equal((await blob(shopA,'ownerA',randomUUID(),'PUT',pdf)).statusCode,409);
  const written=await Promise.all([
    blob(shopA,'ownerA',custodyId,'PUT',pdf),
    blob(shopA,'ownerA',custodyId,'PUT',pdf)]);
  for(const receipt of written){
    assert.equal(receipt.statusCode,200,receipt.body);
    assert.equal(receipt.json().event.id,custodyId);
    assert.equal(receipt.json().event.sha256,digest);
    assert.equal(receipt.json().event.byteSize,String(pdf.length));
    assert.equal(receipt.json().event.mimeType,'application/pdf');
    assert.equal(receipt.json().originalFileStored,true);
    assert.equal(receipt.json().serverHashVerified,true);
    assert.equal(receipt.json().independentSourceVerified,false);
    assert.equal(receipt.json().canPostJournal,false);
  }
  const fetched=await blob(shopA,'ownerA',custodyId);
  assert.equal(fetched.statusCode,200);
  assert.deepEqual(fetched.rawPayload,pdf);
  assert.match(String(fetched.headers['content-disposition']),/^attachment;/);
  assert.equal(fetched.headers['cache-control'],'private, no-store, max-age=0');
  assert.equal((await fingerprint(shopA,'ownerA')).json().events.find((e:any)=>e.id===custodyId).originalStored,true);
  assert.equal((await blob(shopA,'ownerA',custodyId,'PUT',Buffer.from('%PDF-1.4\nDIFFERENT'))).statusCode,409);
  const custodyPerm=await isolated.query(`SELECT relrowsecurity,relforcerowsecurity,
    has_table_privilege('ozzyl_app','gl_opening_document_custody','SELECT') sel,
    has_table_privilege('ozzyl_app','gl_opening_document_custody','INSERT') ins,
    has_table_privilege('ozzyl_app','gl_opening_document_custody','UPDATE') upd,
    has_table_privilege('ozzyl_app','gl_opening_document_custody','DELETE') del
    FROM pg_class WHERE oid='public.gl_opening_document_custody'::regclass`);
  assert.deepEqual(custodyPerm.rows[0],{relrowsecurity:true,relforcerowsecurity:true,sel:false,ins:false,upd:false,del:false});
  await isolated.query('BEGIN');
  try{
    await isolated.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    await isolated.query("SELECT set_config('app.g17_bearer_token',$1,true)",[tokens.ownerA]);
    await assert.rejects(isolated.query('DELETE FROM gl_opening_document_custody WHERE shop_id=$1 AND id=$2',
      [shopA,custodyId]),{code:'23514'});
  }finally{await isolated.query('ROLLBACK');}
  // GL268: Owner self-attested document-linked amount, not third-party truth.
  const ownerSource=(shop:string,key:string,method:'GET'|'POST'='GET',payload?:unknown,
    suffix='?revision=4')=>server!.inject({method,
      url:'/api/shops/'+shop+'/accounting/opening-draft/owner-source-assertions'+
       (method==='GET'?suffix:''),
      headers:tokens[key]?{cookie:'ozzyl_session='+tokens[key]}:{},
      payload:payload===undefined?undefined:payload});
  assert.equal((await ownerSource(shopA,'anonymous')).statusCode,401);
  assert.equal((await ownerSource(shopA,'cashierA')).statusCode,403);
  assert.equal((await ownerSource(shopB,'ownerA')).statusCode,403);
  assert.equal((await ownerSource(shopB,'ownerB')).statusCode,409);
  assert.equal((await ownerSource(shopA,'ownerA','GET',undefined,'?revision=3')).statusCode,409);
  assert.equal((await ownerSource(shopA,'ownerA','GET',undefined,'?revision=0')).statusCode,422);
  const docs=await ownerSource(shopA,'ownerA','GET',undefined,
    '?revision=4&lineIndex=1'); // strict query rejects extra arguments
  assert.equal(docs.statusCode,422);
  const docsAvailable=await ownerSource(shopA,'ownerA','GET',undefined,
    '/documents?revision=4&lineIndex=1');
  assert.equal(docsAvailable.statusCode,200,docsAvailable.body);
  assert.deepEqual(docsAvailable.json().originalDocuments.map((d:any)=>d.id),[custodyId]);
  assert.equal(docsAvailable.json().independentBankOrSupplierVerified,false);
  assert.equal((await ownerSource(shopA,'cashierA','GET',undefined,
    '/documents?revision=4&lineIndex=1')).statusCode,403);
  const ownerAmountMinor=assetLines[1].amountMinor;
  const assertion={id:randomUUID(),draftRevision:'4',lineIndex:1,documentId:custodyId,
    amountMinor:ownerAmountMinor,sourceCutoffDate:'2020-03-31',
    decision:'OWNER_CONFIRMED',note:'QA owner self declaration'};
  assert.equal((await ownerSource(shopA,'ownerA','POST',{...assertion,amountMinor:'1'})).statusCode,409);
  assert.equal((await ownerSource(shopA,'ownerA','POST',{...assertion,sourceCutoffDate:'2020-04-01'})).statusCode,409);
  assert.equal((await ownerSource(shopA,'ownerA','POST',{...assertion,draftRevision:'3'})).statusCode,409);
  assert.equal((await ownerSource(shopA,'ownerA','POST',{...assertion,lineIndex:0})).statusCode,409);
  assert.equal((await ownerSource(shopA,'ownerA','POST',{...assertion,documentId:fpBody.id})).statusCode,409);
  assert.equal((await ownerSource(shopA,'ownerA','POST',{...assertion,documentId:randomUUID()})).statusCode,409);
  assert.equal((await ownerSource(shopA,'ownerA','POST',{...assertion,decision:'BANK_VERIFIED'})).statusCode,422);
  assert.equal((await ownerSource(shopA,'ownerA','POST',{...assertion,independentBankOrSupplierVerified:true})).statusCode,422);
  assert.equal((await ownerSource(shopA,'cashierA','POST',assertion)).statusCode,403);
  assert.equal((await ownerSource(shopB,'ownerA','POST',assertion)).statusCode,403);
  const ownerReceipts=await Promise.all([
    ownerSource(shopA,'ownerA','POST',assertion),
    ownerSource(shopA,'ownerA','POST',assertion)]);
  for(const saved of ownerReceipts){
    assert.equal(saved.statusCode,200,saved.body);
    assert.equal(saved.json().event.id,assertion.id);
    assert.equal(saved.json().event.documentId,custodyId);
    assert.equal(saved.json().event.amountMinor,ownerAmountMinor);
    assert.deepEqual(saved.json().event.line,assetLines[1]);
    assert.equal(saved.json().event.sourceCutoffDate,'2020-03-31');
    assert.equal(saved.json().event.recordedBy,ownerA);
    assert.equal(saved.json().ownerAttestationOnly,true);
    assert.equal(saved.json().independentBankOrSupplierVerified,false);
    assert.equal(saved.json().sourceEligibleForPosting,false);
    assert.equal(saved.json().canPostJournal,false);
  }
  assert.equal((await ownerSource(shopA,'ownerA','POST',{...assertion,note:'reused ID with changed content'})).statusCode,409);
  const initialOwner=await ownerSource(shopA,'ownerA');
  assert.equal(initialOwner.statusCode,200,initialOwner.body);
  assert.equal(initialOwner.json().latest.length,1);
  assert.equal(initialOwner.json().latest[0].decision,'OWNER_CONFIRMED');
  assert.equal((await ownerSource(shopA,'ownerA','GET',undefined,
    '/history?revision=4&lineIndex=1&offset=0')).json().events.length,1);
  const withdrawal={...assertion,id:randomUUID(),decision:'OWNER_WITHDRAWN',note:'QA owner rescinds claim'};
  assert.equal((await ownerSource(shopA,'ownerA','POST',withdrawal)).statusCode,200);
  assert.equal((await ownerSource(shopA,'ownerA')).json().latest[0].decision,'OWNER_WITHDRAWN');
  assert.equal((await ownerSource(shopA,'ownerA','GET',undefined,
    '/history?revision=4&lineIndex=1&offset=0')).json().events.length,2);
  assert.equal((await ownerSource(shopA,'ownerA','POST',assertion)).json().event.decision,'OWNER_CONFIRMED');
  const ownerPerm=await isolated.query(`SELECT relrowsecurity,relforcerowsecurity,
    has_table_privilege('ozzyl_app','gl_opening_owner_source_assertions','SELECT') sel,
    has_table_privilege('ozzyl_app','gl_opening_owner_source_assertions','INSERT') ins,
    has_table_privilege('ozzyl_app','gl_opening_owner_source_assertions','UPDATE') upd,
    has_table_privilege('ozzyl_app','gl_opening_owner_source_assertions','DELETE') del
    FROM pg_class WHERE oid='public.gl_opening_owner_source_assertions'::regclass`);
  assert.deepEqual(ownerPerm.rows[0],{relrowsecurity:true,relforcerowsecurity:true,sel:false,ins:false,upd:false,del:false});
  await isolated.query('BEGIN');
  try{
    await isolated.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    await isolated.query("SELECT set_config('app.g17_bearer_token',$1,true)",[tokens.ownerA]);
    await assert.rejects(isolated.query(
      'DELETE FROM gl_opening_owner_source_assertions WHERE shop_id=$1 AND id=$2',[shopA,assertion.id]),{code:'23514'});
  }finally{await isolated.query('ROLLBACK');}
  // GL267 current-revision Owner-only audit: no bank/counterparty confirmation,
  // no evidence approval or journal authority. Includes every saved draft line.
  const audit=(shop:string,key:string,revision='4')=>server!.inject({method:'GET',
    url:'/api/shops/'+shop+'/accounting/opening-draft/evidence-audit?revision='+revision,
    headers:tokens[key]?{cookie:'ozzyl_session='+tokens[key]}:{}});
  assert.equal((await audit(shopA,'anonymous')).statusCode,401);
  assert.equal((await audit(shopA,'cashierA')).statusCode,403);
  assert.equal((await audit(shopB,'ownerA')).statusCode,403);
  assert.equal((await audit(shopB,'ownerB')).statusCode,409);
  assert.equal((await audit(shopA,'ownerA','3')).statusCode,409);
  assert.equal((await audit(shopA,'ownerA','0')).statusCode,422);
  const inspected=await audit(shopA,'ownerA');
  assert.equal(inspected.statusCode,200,inspected.body);
  assert.equal(inspected.json().mode,'OPENING_EVIDENCE_INTEGRITY_ONLY');
  assert.equal(inspected.json().totalLines,assetLines.length);
  assert.equal(inspected.json().draftRevision,'4');
  assert.equal(inspected.json().rows[1].fingerprintCount,'2');
  assert.equal(inspected.json().rows[1].custodyCount,'1');
  assert.equal(inspected.json().rows[1].bytesIntegrityCount,'1');
  assert.equal(inspected.json().rows[1].bytesFailedCount,'0');
  assert.equal(inspected.json().rows[1].status,'CORRECTION_REQUESTED');
  assert.equal(inspected.json().fullyStoredLines,0);
  assert.equal(inspected.json().sourceAmountsIndependentlyVerified,false);
  assert.equal(inspected.json().thirdPartyAuthenticityVerified,false);
  assert.equal(inspected.json().openingSourceEligible,false);
  assert.equal(inspected.json().canPostJournal,false);
  assert.equal(inspected.headers['cache-control'],'private, no-store');
  // GL04H: fresh DISPOSABLE PG18 binary custom dump/restore of actual
  // synthetic original bytes, not a replay of a live merchant document.
  // The existing encrypted production backup chain remains untouched.
  const restoreName='ozzyl_gl04h_restore_'+randomUUID().replaceAll('-','').slice(0,12);
  const pgEnv={...process.env,PGPASSWORD:decodeURIComponent(ownerUrl.password)};
  const dump=spawnSync('docker',['run','--rm','--network','host','-e','PGPASSWORD',
    'postgres:18','pg_dump','-Fc','--no-owner','--no-acl','-d',
    'postgresql://ozzyl_owner@127.0.0.1:55492/'+qaName],
    {env:pgEnv,timeout:45000,maxBuffer:32*1024*1024});
  assert.equal(dump.status,0,'GL04H_DISPOSABLE_PG_DUMP_FAILED');
  assert.ok((dump.stdout?.length??0)>1000,'GL04H_EMPTY_DB_ARCHIVE');
  await admin.query('CREATE DATABASE "'+restoreName+'"');
  try{
    const restore=spawnSync('docker',['run','--rm','--network','host','-i','-e','PGPASSWORD',
      'postgres:18','pg_restore','--no-owner','--no-acl','--exit-on-error','-d',
      'postgresql://ozzyl_owner@127.0.0.1:55492/'+restoreName],
      {env:pgEnv,input:dump.stdout,timeout:60000,maxBuffer:1024*1024});
    assert.equal(restore.status,0,'GL04H_DISPOSABLE_PG_RESTORE_FAILED');
    const restoredUrl=new URL(ownerUrl);restoredUrl.pathname='/'+restoreName;
    const restored=new pg.Client({connectionString:restoredUrl.toString()});await restored.connect();
    try{
      const originals=await restored.query<{id:string;sha:string;digest:string;original:Buffer}>(
        `SELECT c.id, c.sha256 AS sha, encode(sha256(c.body),'hex') AS digest,
          c.body AS original FROM public.gl_opening_document_custody c
          WHERE c.shop_id=$1`,[shopA]);
      assert.equal(originals.rowCount,1);
      assert.equal(originals.rows[0].id,custodyId);
      assert.equal(originals.rows[0].sha,digest);
      assert.equal(originals.rows[0].digest,digest);
      assert.deepEqual(originals.rows[0].original,pdf);
      const references=await restored.query<{digest:string;size:string}>(
        `SELECT f.document_sha256 AS digest,f.byte_size::text AS size
           FROM public.gl_opening_document_fingerprints f
           WHERE f.shop_id=$1 AND f.id=$2`,[shopA,custodyId]);
      assert.equal(references.rowCount,1);
      assert.equal(references.rows[0].digest,digest);
      assert.equal(references.rows[0].size,String(pdf.length));
      const sourceDecisions=await restored.query<{id:string;decision:string;
        document_id:string;amount_minor:string;source_cutoff_date:string}>(`SELECT id,decision,document_id,
          amount_minor::text AS amount_minor,to_char(source_cutoff_date,'YYYY-MM-DD') AS source_cutoff_date
          FROM public.gl_opening_owner_source_assertions WHERE shop_id=$1 ORDER BY recorded_at,id`,[shopA]);
      assert.equal(sourceDecisions.rowCount,2);
      assert.deepEqual(sourceDecisions.rows.map(e=>e.decision).sort(),['OWNER_CONFIRMED','OWNER_WITHDRAWN']);
      assert.deepEqual(sourceDecisions.rows.map(e=>e.id).sort(),[assertion.id,withdrawal.id].sort());
      for(const row of sourceDecisions.rows){
        assert.equal(row.document_id,custodyId);
        assert.equal(row.amount_minor,ownerAmountMinor);
        assert.equal(row.source_cutoff_date,'2020-03-31');
      }
      console.log('GL04I_SYNTHETIC_ORIGINAL_PLUS_OWNER_DECISIONS_FRESH_PG18_RESTORE_PASS');
    }finally{await restored.end();}
  }finally{await admin.query('DROP DATABASE "'+restoreName+'" WITH (FORCE)');}
  const revise=await opening(shopA,'ownerA','PUT',{...proposal,expectedRevision:4,lines:assetLines});
  assert.equal(revise.statusCode,200,revise.body);
  assert.equal((await ownerSource(shopA,'ownerA','GET',undefined,'?revision=4')).statusCode,409);
  assert.equal((await ownerSource(shopA,'ownerA','GET',undefined,'?revision=5')).json().latest.length,0);
  assert.equal((await ownerSource(shopA,'ownerA','POST',{...assertion,id:randomUUID()})).statusCode,409);
  assert.equal((await ownerSource(shopA,'ownerA','POST',assertion)).json().event.id,assertion.id);
  assert.equal((await ownerSource(shopA,'ownerA','GET',undefined,
    '/history?revision=4&lineIndex=1&offset=0')).json().events.length,2);
  assert.equal((await audit(shopA,'ownerA','4')).statusCode,409);
  const newAudit=await audit(shopA,'ownerA','5');
  assert.equal(newAudit.statusCode,200,newAudit.body);
  assert.equal(newAudit.json().referenceLines,0);
  assert.equal(newAudit.json().rows[1].status,'REFERENCE_MISSING');
  assert.equal((await review(shopA,'ownerA','POST',{...reviewBody,id:randomUUID()})).statusCode,409);
  assert.equal((await review(shopA,'ownerA','GET',undefined,'5')).json().events.length,0);
  assert.equal((await review(shopA,'ownerA','GET',undefined,'4')).json().events.length,2);
  assert.equal((await fingerprint(shopA,'ownerA','GET',undefined,'4')).json().events.length,2);
  assert.equal((await fingerprint(shopA,'ownerA','GET',undefined,'5')).json().events.length,0);
  assert.equal((await fingerprint(shopA,'ownerA','POST',{...fpBody,id:randomUUID()})).statusCode,409);
  assert.equal((await fingerprint(shopA,'ownerA','POST',fpBody)).json().event.draftRevision,'4');
  assert.equal((await review(shopA,'ownerA','POST',reviewBody)).json().event.draftRevision,'4');
  const reviewPerm=await isolated.query(`SELECT relrowsecurity,relforcerowsecurity,
    has_table_privilege('ozzyl_app','gl_opening_review_events','SELECT') sel,
    has_table_privilege('ozzyl_app','gl_opening_review_events','INSERT') ins,
    has_table_privilege('ozzyl_app','gl_opening_review_events','UPDATE') upd,
    has_table_privilege('ozzyl_app','gl_opening_review_events','DELETE') del
    FROM pg_class WHERE oid='public.gl_opening_review_events'::regclass`);
  assert.deepEqual(reviewPerm.rows[0],{relrowsecurity:true,relforcerowsecurity:true,sel:false,ins:false,upd:false,del:false});
  await isolated.query('BEGIN');
  try{
    await isolated.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    await isolated.query("SELECT set_config('app.g17_bearer_token',$1,true)",[tokens.ownerA]);
    await assert.rejects(isolated.query('UPDATE gl_opening_review_events SET note=$1 WHERE shop_id=$2 AND id=$3',['mutate',shopA,reviewBody.id]),{code:'23514'});
  }finally{await isolated.query('ROLLBACK');}
  const directPerm=await isolated.query(`SELECT relrowsecurity,relforcerowsecurity,
    has_table_privilege('ozzyl_app','public.gl_opening_drafts','SELECT') sel,
    has_table_privilege('ozzyl_app','public.gl_opening_drafts','INSERT') ins,
    has_table_privilege('ozzyl_app','public.gl_opening_drafts','UPDATE') upd,
    has_table_privilege('ozzyl_app','public.gl_opening_drafts','DELETE') del
    FROM pg_class WHERE oid='public.gl_opening_drafts'::regclass`);
  assert.deepEqual(directPerm.rows[0],{relrowsecurity:true,relforcerowsecurity:true,sel:false,ins:false,upd:false,del:false});
  await sqlApp.query('BEGIN');
  try{
    await sqlApp.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    await sqlApp.query("SELECT set_config('app.g17_bearer_token',$1,true)",['forged']);
    await assert.rejects(sqlApp.query('SELECT * FROM public.g17_opening_draft_get($1::uuid)',[shopA]),{code:'42501'});
  }finally{await sqlApp.query('ROLLBACK');}
  // GL256: independent, revisioned payment mapping configuration; no posting.
  const mapping=(shop:string,key:string,method:'GET'|'PUT'='GET',payload?:unknown)=>
    server!.inject({method,url:'/api/shops/'+shop+'/accounting/payment-mapping',
      headers:tokens[key]?{cookie:'ozzyl_session='+tokens[key]}:{},payload:payload===undefined?undefined:payload});
  assert.equal((await mapping(shopA,'anonymous')).statusCode,401);
  assert.equal((await mapping(shopA,'cashierA')).statusCode,403);
  assert.equal((await mapping(shopB,'ownerA')).statusCode,403);
  assert.equal((await mapping(shopA,'ownerA')).json().mapping,null);
  const arId=randomUUID(),clearId=randomUUID(),incomeId=randomUUID();
  for(const [aid,code,kind] of [[arId,'MAP-AR','ASSET'],[clearId,'MAP-CLEAR','ASSET'],[incomeId,'MAP-INCOME','REVENUE']]){
    const res=await request(shopA,'ownerA','POST',{id:aid,code,name:code,kind,active:true,expectedRevision:0});
    assert.equal(res.statusCode,201,res.body);
  }
  const mapSlots={RECEIVABLE:{accountId:arId,accountRevision:'1'},CASH_RECORDED_CLEARING:{accountId:clearId,accountRevision:'1'}};
  const mp={requestId:randomUUID(),expectedRevision:0,slots:mapSlots};
  assert.equal((await mapping(shopA,'ownerA','PUT',{...mp,canPostJournal:true})).statusCode,422);
  assert.equal((await mapping(shopA,'ownerA','PUT',{...mp,slots:{...mapSlots,OTHER:mapSlots.RECEIVABLE}})).statusCode,422);
  assert.equal((await mapping(shopA,'ownerA','PUT',{...mp,slots:{...mapSlots,MANUAL_BANK_CLEARING:mapSlots.RECEIVABLE}})).statusCode,422);
  assert.equal((await mapping(shopA,'ownerA','PUT',{...mp,slots:{RECEIVABLE:{accountId:ownB.json().account.id,accountRevision:'1'}}})).statusCode,409);
  assert.equal((await mapping(shopA,'ownerA','PUT',{...mp,slots:{RECEIVABLE:{accountId:incomeId,accountRevision:'1'}}})).statusCode,409);
  assert.equal((await mapping(shopA,'ownerA','PUT',{...mp,slots:{RECEIVABLE:{accountId:arId,accountRevision:'2'}}})).statusCode,409);
  const repeatedMappings=await Promise.all([mapping(shopA,'ownerA','PUT',mp),mapping(shopA,'ownerA','PUT',mp)]);
  for(const result of repeatedMappings){
    assert.equal(result.statusCode,200,result.body);assert.equal(result.json().mapping.revision,'1');
    assert.deepEqual(result.json().mapping.slots,mapSlots);assert.equal(result.json().canPostJournal,false);
    assert.equal(result.json().settlementVerified,false);
  }
  assert.equal((await mapping(shopB,'ownerB')).json().mapping,null);
  assert.equal((await mapping(shopA,'ownerA','PUT',{...mp,slots:{}})).statusCode,409);
  const changedMappingAccount=await request(shopA,'ownerA','POST',{id:arId,code:'MAP-AR',name:'Renamed AR',kind:'ASSET',active:true,expectedRevision:1});
  assert.equal(changedMappingAccount.statusCode,200,changedMappingAccount.body);
  assert.deepEqual((await mapping(shopA,'ownerA')).json().staleSlots,['RECEIVABLE']);
  const cleared={requestId:randomUUID(),expectedRevision:1,slots:{}};
  const clearedResult=await mapping(shopA,'ownerA','PUT',cleared);
  assert.equal(clearedResult.statusCode,200,clearedResult.body);
  assert.equal(clearedResult.json().mapping.revision,'2');
  assert.deepEqual(clearedResult.json().mapping.slots,{});
  assert.equal((await mapping(shopA,'ownerA','PUT',mp)).statusCode,409);
  // GL258 uses the same mapping revision, including shared Receivable.
  const accountMapping=(shop:string,key:string,method:'GET'|'PUT'='GET',payload?:unknown)=>
    server!.inject({method,url:'/api/shops/'+shop+'/accounting/account-mapping',
      headers:tokens[key]?{cookie:'ozzyl_session='+tokens[key]}:{},payload});
  assert.equal((await accountMapping(shopA,'anonymous')).statusCode,401);
  assert.equal((await accountMapping(shopA,'cashierA')).statusCode,403);
  assert.equal((await accountMapping(shopB,'ownerA')).statusCode,403);
  const taxAccountId=randomUUID();
  const taxAccount=await request(shopA,'ownerA','POST',{id:taxAccountId,code:'MAP-TAX',name:'Tax payable',kind:'LIABILITY',active:true,expectedRevision:0});
  assert.equal(taxAccount.statusCode,201,taxAccount.body);
  const salesSlots={RECEIVABLE:{accountId:arId,accountRevision:'2'},CASH_RECORDED_CLEARING:{accountId:clearId,accountRevision:'1'},
    SALES_REVENUE:{accountId:incomeId,accountRevision:'1'},SALES_TAX_PAYABLE:{accountId:taxAccountId,accountRevision:'1'}};
  const salesInput={requestId:randomUUID(),expectedRevision:2,slots:salesSlots};
  assert.equal((await accountMapping(shopA,'ownerA','PUT',{...salesInput,slots:{...salesSlots,SALES_REVENUE:salesSlots.RECEIVABLE}})).statusCode,422);
  assert.equal((await accountMapping(shopA,'ownerA','PUT',{...salesInput,slots:{SALES_REVENUE:salesSlots.SALES_TAX_PAYABLE}})).statusCode,409);
  assert.equal((await accountMapping(shopA,'ownerA','PUT',{...salesInput,slots:{SALES_TAX_PAYABLE:salesSlots.SALES_REVENUE}})).statusCode,409);
  assert.equal((await mapping(shopA,'ownerA','PUT',salesInput)).statusCode,422);
  const sales=await accountMapping(shopA,'ownerA','PUT',salesInput);
  assert.equal(sales.statusCode,200,sales.body);
  assert.deepEqual(sales.json().mapping.slots,salesSlots);assert.equal(sales.json().mapping.revision,'3');
  assert.deepEqual(sales.json().staleSlots,[]);assert.equal(sales.json().canPostJournal,false);
  assert.equal((await accountMapping(shopA,'ownerA','PUT',salesInput)).statusCode,200);
  const legacyView=await mapping(shopA,'ownerA');
  assert.equal(legacyView.json().mapping.slots.SALES_REVENUE,undefined);
  const legacyClear={requestId:randomUUID(),expectedRevision:3,slots:{}};
  const legacySaved=await mapping(shopA,'ownerA','PUT',legacyClear);
  assert.equal(legacySaved.statusCode,200,legacySaved.body);assert.deepEqual(legacySaved.json().mapping.slots,{});
  const preservedSales=(await accountMapping(shopA,'ownerA')).json().mapping;
  assert.deepEqual(preservedSales.slots,{SALES_REVENUE:salesSlots.SALES_REVENUE,SALES_TAX_PAYABLE:salesSlots.SALES_TAX_PAYABLE});
  assert.equal(preservedSales.revision,'4');
  assert.equal((await mapping(shopA,'ownerA','PUT',legacyClear)).statusCode,200);
  assert.equal((await accountMapping(shopA,'ownerA','PUT',salesInput)).statusCode,409);
  const changedRevenue=await request(shopA,'ownerA','POST',{id:incomeId,code:'MAP-INCOME',name:'Sales renamed',kind:'REVENUE',active:true,expectedRevision:1});
  assert.equal(changedRevenue.statusCode,200,changedRevenue.body);
  assert.deepEqual((await accountMapping(shopA,'ownerA')).json().staleSlots,['SALES_REVENUE']);
  const clearAll=await accountMapping(shopA,'ownerA','PUT',{requestId:randomUUID(),expectedRevision:4,slots:{}});
  assert.equal(clearAll.statusCode,200,clearAll.body);assert.deepEqual(clearAll.json().mapping.slots,{});
  assert.equal((await accountMapping(shopB,'ownerB')).json().mapping,null);
  // GL265 8-slot extension: old 4/6-slot native clients cannot erase COGS.
  const fullMapping=(shop:string,key:string,method:'GET'|'PUT'='GET',payload?:unknown)=>
    server!.inject({method,url:'/api/shops/'+shop+'/accounting/all-account-mapping',
      headers:tokens[key]?{cookie:'ozzyl_session='+tokens[key]}:{},payload});
  assert.equal((await fullMapping(shopA,'anonymous')).statusCode,401);
  assert.equal((await fullMapping(shopA,'cashierA')).statusCode,403);
  assert.equal((await fullMapping(shopB,'ownerA')).statusCode,403);
  const inventoryAsset=randomUUID(),cogsExpense=randomUUID();
  for(const [id,code,kind] of [[inventoryAsset,'MAP-INVENTORY','ASSET'],[cogsExpense,'MAP-COGS','EXPENSE']]){
    const created=await request(shopA,'ownerA','POST',{id,code,name:code,kind,active:true,expectedRevision:0});
    assert.equal(created.statusCode,201,created.body);
  }
  const fullExisting=(await fullMapping(shopA,'ownerA')).json().mapping;
  assert.deepEqual(fullExisting.slots,{});
  const inventorySlots={
    INVENTORY_ASSET:{accountId:inventoryAsset,accountRevision:'1'},
    COGS_EXPENSE:{accountId:cogsExpense,accountRevision:'1'}
  };
  const firstInventory={requestId:randomUUID(),expectedRevision:Number(fullExisting.revision),slots:inventorySlots};
  assert.equal((await fullMapping(shopA,'ownerA','PUT',{...firstInventory,slots:{
    INVENTORY_ASSET:inventorySlots.COGS_EXPENSE}})).statusCode,409);
  assert.equal((await fullMapping(shopA,'ownerA','PUT',{...firstInventory,slots:{
    COGS_EXPENSE:inventorySlots.INVENTORY_ASSET}})).statusCode,409);
  assert.equal((await fullMapping(shopA,'ownerA','PUT',{...firstInventory,slots:{
    INVENTORY_ASSET:{accountId:ownB.json().account.id,accountRevision:'1'}}})).statusCode,409);
  assert.equal((await accountMapping(shopA,'ownerA','PUT',firstInventory)).statusCode,422);
  assert.equal((await mapping(shopA,'ownerA','PUT',firstInventory)).statusCode,422);
  const inventorySet=await fullMapping(shopA,'ownerA','PUT',firstInventory);
  assert.equal(inventorySet.statusCode,200,inventorySet.body);
  assert.equal(inventorySet.json().mapping.revision,String(BigInt(fullExisting.revision)+1n));
  assert.deepEqual(inventorySet.json().mapping.slots,inventorySlots);
  assert.equal((await fullMapping(shopA,'ownerA','PUT',firstInventory)).statusCode,200);
  assert.deepEqual((await accountMapping(shopA,'ownerA')).json().mapping.slots,{});
  assert.deepEqual((await mapping(shopA,'ownerA')).json().mapping.slots,{});
  const legacySixPut={requestId:randomUUID(),expectedRevision:Number(inventorySet.json().mapping.revision),
    slots:{RECEIVABLE:{accountId:arId,accountRevision:'2'},
      SALES_REVENUE:{accountId:incomeId,accountRevision:'2'}}};
  const legacySixSaved=await accountMapping(shopA,'ownerA','PUT',legacySixPut);
  assert.equal(legacySixSaved.statusCode,200,legacySixSaved.body);
  assert.deepEqual(legacySixSaved.json().mapping.slots,legacySixPut.slots);
  const fullAfterSix=(await fullMapping(shopA,'ownerA')).json().mapping;
  assert.deepEqual(fullAfterSix.slots,{...legacySixPut.slots,...inventorySlots});
  const legacyFourPut={requestId:randomUUID(),expectedRevision:Number(fullAfterSix.revision),slots:{}};
  const oldPaymentSaved=await mapping(shopA,'ownerA','PUT',legacyFourPut);
  assert.equal(oldPaymentSaved.statusCode,200,oldPaymentSaved.body);
  assert.deepEqual(oldPaymentSaved.json().mapping.slots,{});
  const preservedAfterFour=(await fullMapping(shopA,'ownerA')).json().mapping;
  assert.deepEqual(preservedAfterFour.slots,{SALES_REVENUE:legacySixPut.slots.SALES_REVENUE,...inventorySlots});
  const expenseChanged=await request(shopA,'ownerA','POST',{
    id:cogsExpense,code:'MAP-COGS',name:'Updated COGS expense',kind:'EXPENSE',
    active:true,expectedRevision:1});
  assert.equal(expenseChanged.statusCode,200,expenseChanged.body);
  assert.deepEqual((await fullMapping(shopA,'ownerA')).json().staleSlots,['COGS_EXPENSE']);
  const newSlots={...preservedAfterFour.slots,COGS_EXPENSE:{accountId:cogsExpense,accountRevision:'2'}};
  const corrected=await fullMapping(shopA,'ownerA','PUT',{
    requestId:randomUUID(),expectedRevision:Number(preservedAfterFour.revision),slots:newSlots});
  assert.equal(corrected.statusCode,200,corrected.body);
  assert.deepEqual(corrected.json().staleSlots,[]);
  assert.equal((await fullMapping(shopB,'ownerB')).json().mapping,null);
  assert.equal((await fullMapping(shopA,'ownerA','PUT',firstInventory)).statusCode,409);
  const mapAcl=await isolated.query(`SELECT relrowsecurity,relforcerowsecurity,
    has_table_privilege('ozzyl_app','gl_payment_mapping_revisions','SELECT') sel,
    has_table_privilege('ozzyl_app','gl_payment_mapping_revisions','INSERT') ins,
    has_table_privilege('ozzyl_app','gl_payment_mapping_revisions','UPDATE') upd,
    has_table_privilege('ozzyl_app','gl_payment_mapping_revisions','DELETE') del
    FROM pg_class WHERE oid='public.gl_payment_mapping_revisions'::regclass`);
  assert.deepEqual(mapAcl.rows[0],{relrowsecurity:true,relforcerowsecurity:true,sel:false,ins:false,upd:false,del:false});
  await isolated.query('BEGIN');
  try{
    await isolated.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    await isolated.query("SELECT set_config('app.g17_bearer_token',$1,true)",[tokens.ownerA]);
    await assert.rejects(isolated.query('UPDATE gl_payment_mapping_revisions SET slots=$1 WHERE shop_id=$2',[{},shopA]),{code:'23514'});
  }finally{await isolated.query('ROLLBACK');}
  await sqlApp.query('BEGIN');
  try{
    await sqlApp.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    await sqlApp.query("SELECT set_config('app.g17_bearer_token',$1,true)",['forged']);
    await assert.rejects(sqlApp.query('SELECT * FROM public.g17_payment_mapping_get($1::uuid)',[shopA]),{code:'42501'});
  }finally{await sqlApp.query('ROLLBACK');}
  // GL259: real Owner-controlled periods, audited CAS and DB journal guard.
  const periodApi=(shop:string,key:string,method:'GET'|'PUT'='GET',input?:unknown)=>
    server!.inject({method,url:'/api/shops/'+shop+'/accounting/periods',
      headers:tokens[key]?{cookie:'ozzyl_session='+tokens[key]}:{},payload:input});
  assert.equal((await periodApi(shopA,'anonymous')).statusCode,401);
  assert.equal((await periodApi(shopA,'cashierA')).statusCode,403);
  assert.equal((await periodApi(shopB,'ownerA')).statusCode,403);
  const noPeriods=await periodApi(shopA,'ownerA');
  assert.equal(noPeriods.statusCode,200,noPeriods.body);
  assert.deepEqual(noPeriods.json().periods,[]);
  assert.equal(noPeriods.json().canPostJournal,false);
  const month='2020-04-01',reasonOpen='Open historical period for isolated journal QA';
  const periodOpen={periodStart:month,status:'OPEN',expectedRevision:0,
    requestId:randomUUID(),reason:reasonOpen};
  assert.equal((await periodApi(shopA,'ownerA','PUT',{...periodOpen,periodStart:'2020-04-02'})).statusCode,422);
  assert.equal((await periodApi(shopA,'ownerA','PUT',{...periodOpen,reason:'short'})).statusCode,422);
  assert.equal((await periodApi(shopA,'cashierA','PUT',periodOpen)).statusCode,403);
  const opened=await periodApi(shopA,'ownerA','PUT',periodOpen);
  assert.equal(opened.statusCode,200,opened.body);
  assert.equal(opened.json().period.status,'OPEN');assert.equal(opened.json().period.revision,'1');
  assert.equal(opened.json().period.lastRequestId,periodOpen.requestId);
  const replayOpen=await periodApi(shopA,'ownerA','PUT',periodOpen);
  assert.equal(replayOpen.statusCode,200,replayOpen.body);
  assert.equal((await periodApi(shopA,'ownerA','PUT',{...periodOpen,status:'CLOSED'})).statusCode,409);
  const oldMonthClosed={periodStart:month,status:'CLOSED',expectedRevision:1,
    requestId:randomUUID(),reason:'Closing historical period for guarded write QA'};
  assert.equal((await periodApi(shopA,'ownerA','PUT',oldMonthClosed)).statusCode,200);
  assert.equal((await periodApi(shopA,'ownerA','PUT',oldMonthClosed)).statusCode,200);
  assert.equal((await periodApi(shopA,'ownerA','PUT',{...oldMonthClosed,reason:'Changed closing reason for QA'})).statusCode,409);
  const periodEvents=await server!.inject({method:'GET',url:'/api/shops/'+shopA+
    '/accounting/periods/'+month+'/events',headers:{cookie:'ozzyl_session='+tokens.ownerA}});
  assert.equal(periodEvents.statusCode,200,periodEvents.body);
  assert.deepEqual(periodEvents.json().events.map((e:{status:string})=>e.status),['CLOSED','OPEN']);
  assert.equal((await periodApi(shopB,'ownerB')).json().periods.length,0);
  const periodAcl=await isolated.query(`SELECT relrowsecurity,relforcerowsecurity,
    has_table_privilege('ozzyl_app','public.gl_accounting_periods','INSERT') ins,
    has_table_privilege('ozzyl_app','public.gl_accounting_periods','UPDATE') upd,
    has_table_privilege('ozzyl_app','public.gl_accounting_period_events','INSERT') eventIns
    FROM pg_class WHERE oid='public.gl_accounting_periods'::regclass`);
  assert.deepEqual(periodAcl.rows[0],{relrowsecurity:true,relforcerowsecurity:true,ins:false,upd:false,eventins:false});
  await assert.rejects(isolated.query('UPDATE gl_accounting_period_events SET reason=$1',
    ['tamper']),{code:'23514'});
  const periodReopen={periodStart:month,status:'OPEN',expectedRevision:2,
    requestId:randomUUID(),reason:'Reopen historical period for checked journal QA'};
  const reopen=await periodApi(shopA,'ownerA','PUT',periodReopen);
  assert.equal(reopen.statusCode,200,reopen.body);
  assert.equal(reopen.json().period.revision,'3');
  // GL257: privileged isolated storage fixture only; no runtime journal writer.
  const fiscalRevision=Number((await fiscal(shopA,'ownerA')).json().policy.revision);
  const glId=randomUUID(),glSource=randomUUID(),amount='9007199254740993';
  const glLines=[
    {lineId:'cash',accountId:clearId,accountRevision:'1',side:'DEBIT',amountMinor:amount},
    {lineId:'ar',accountId:arId,accountRevision:'2',side:'CREDIT',amountMinor:amount}
  ];
  type JournalInput={shopId:string;id:string;sourceKind:string;sourceId:string;sourceDigest:string;fiscalRevision:number;mappingRevision:number|null;reversesId:string|null;effectiveDay:string;lines:unknown[]};
  const glBase:JournalInput={shopId:shopA,id:glId,sourceKind:'TEST_SOURCE',sourceId:glSource,
    sourceDigest:'a'.repeat(64),fiscalRevision,mappingRevision:null,reversesId:null,effectiveDay:'2020-04-01',lines:glLines};
  const insertJournal=(j:JournalInput,client=isolated!)=>client.query(`INSERT INTO gl_journal_entries
    (shop_id,id,source_kind,source_id,source_digest,fiscal_revision,mapping_revision,reverses_id,effective_day,lines,debit_minor,credit_minor,receipt_digest)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,1,1,$11)
    RETURNING *,debit_minor::text AS debit,credit_minor::text AS credit`,
    [j.shopId,j.id,j.sourceKind,j.sourceId,j.sourceDigest,j.fiscalRevision,j.mappingRevision,j.reversesId,j.effectiveDay,JSON.stringify(j.lines),'0'.repeat(64)]);
  const newJournal=(patch:Partial<JournalInput>={})=>({...glBase,id:randomUUID(),sourceId:randomUUID(),...patch});
  const journalAcl=await isolated.query(`SELECT relrowsecurity,relforcerowsecurity,
    has_table_privilege('ozzyl_app','gl_journal_entries','SELECT') sel,
    has_table_privilege('ozzyl_app','gl_journal_entries','INSERT') ins,
    has_table_privilege('ozzyl_app','gl_journal_entries','UPDATE') upd,
    has_table_privilege('ozzyl_app','gl_journal_entries','DELETE') del,
    has_table_privilege('ozzyl_app','gl_journal_entries','TRUNCATE') trunc
    FROM pg_class WHERE oid='public.gl_journal_entries'::regclass`);
  assert.deepEqual(journalAcl.rows[0],{relrowsecurity:true,relforcerowsecurity:true,sel:false,ins:false,upd:false,del:false,trunc:false});
  assert.equal((await isolated.query('SELECT count(*)::int n FROM gl_journal_entries')).rows[0].n,0);
  await sqlApp.query('BEGIN');
  try{
    await sqlApp.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    await sqlApp.query("SELECT set_config('app.g17_bearer_token',$1,true)",[tokens.ownerA]);
    await assert.rejects(insertJournal(glBase,sqlApp),{code:'42501'});
  }finally{await sqlApp.query('ROLLBACK');}
  await isolated.query("SELECT set_config('app.shop_id',$1,false)",[shopA]);
  await isolated.query("SELECT set_config('app.g17_bearer_token',$1,false)",[tokens.ownerA]);
  const stored=(await insertJournal(glBase)).rows[0];
  assert.equal(stored.debit,amount);assert.equal(stored.credit,amount);
  assert.match(stored.receipt_digest,/^[0-9a-f]{64}$/);
  assert.notEqual(stored.receipt_digest,'0'.repeat(64));
  assert.equal(stored.lines[0].lineId,'ar');assert.equal(stored.lines[0].accountName,'Renamed AR');
  assert.equal(stored.lines[0].accountKind,'ASSET');
  await assert.rejects(insertJournal(newJournal({sourceId:glSource})),{code:'23505'});
  await assert.rejects(insertJournal(newJournal({lines:[glLines[0],{...glLines[1],amountMinor:'9007199254740992'}]})),{code:'23514'});
  await assert.rejects(insertJournal(newJournal({lines:[glLines[0],{...glLines[1],lineId:'cash'}]})),{code:'23514'});
  await assert.rejects(insertJournal(newJournal({lines:[glLines[0],{...glLines[1],amountMinor:1}]})),{code:'23514'});
  await assert.rejects(insertJournal(newJournal({lines:[glLines[0],{...glLines[1],accountRevision:'1'}]})),{code:'40001'});
  await assert.rejects(insertJournal(newJournal({lines:[glLines[0],{...glLines[1],accountId:ownB.json().account.id,accountRevision:'1'}]})),{code:'40001'});
  await assert.rejects(insertJournal(newJournal({fiscalRevision:fiscalRevision+1})),{code:'40001'});
  await assert.rejects(insertJournal(newJournal({effectiveDay:'9998-01-01'})),{code:'40001'});
  await assert.rejects(insertJournal(newJournal({sourceKind:'INVOICE_PAYMENT_RECORDED'})),{code:'23514'});
  const overflow='9223372036854775807';
  await assert.rejects(insertJournal(newJournal({lines:[
    {...glLines[0],amountMinor:overflow},{...glLines[1],amountMinor:overflow},
    {...glLines[0],lineId:'cash2',amountMinor:'1'},{...glLines[1],lineId:'ar2',amountMinor:'1'}
  ]})),{code:'23514'});
  // Unique canonical source identity remains under simultaneous transactions.
  const concurrentSource=randomUUID(),peer=new pg.Client({connectionString:isolatedOwner.toString()});
  await peer.connect();
  try{
    await peer.query("SELECT set_config('app.shop_id',$1,false)",[shopA]);
    await peer.query("SELECT set_config('app.g17_bearer_token',$1,false)",[tokens.ownerA]);
    const results=await Promise.allSettled([insertJournal(newJournal({sourceId:concurrentSource})),insertJournal(newJournal({sourceId:concurrentSource}),peer)]);
    assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
    assert.equal((results.find(x=>x.status==='rejected') as PromiseRejectedResult).reason.code,'23505');
  }finally{await peer.end();}
  const disabled=await request(shopA,'ownerA','POST',{id:arId,code:'MAP-AR',name:'Later name',kind:'ASSET',active:false,expectedRevision:2});
  assert.equal(disabled.statusCode,200,disabled.body);
  const reversedLines=glLines.map(l=>({...l,side:l.side==='DEBIT'?'CREDIT':'DEBIT'}));
  const reverseInput=newJournal({sourceKind:'JOURNAL_REVERSAL',sourceId:glId,sourceDigest:stored.receipt_digest,
    reversesId:glId,effectiveDay:'2020-04-02',lines:reversedLines});
  await assert.rejects(insertJournal({...reverseInput,sourceDigest:'b'.repeat(64)}),{code:'23514'});
  await assert.rejects(insertJournal({...reverseInput,lines:glLines}),{code:'23514'});
  await assert.rejects(insertJournal({...reverseInput,effectiveDay:'2020-03-31'}),{code:'40001'});
  await assert.rejects(insertJournal({...reverseInput,shopId:shopB,fiscalRevision:1}),{code:'40001'});
  const reversal=(await insertJournal(reverseInput)).rows[0];
  assert.equal(reversal.debit,amount);assert.equal(reversal.lines[0].accountName,'Renamed AR');
  assert.equal(reversal.lines[0].side,'DEBIT');
  await assert.rejects(insertJournal({...reverseInput,id:randomUUID()}),{code:'23505'});
  await assert.rejects(insertJournal(newJournal({sourceKind:'JOURNAL_REVERSAL',sourceId:reversal.id,
    sourceDigest:reversal.receipt_digest,reversesId:reversal.id,lines:glLines})),{code:'23514'});
  await assert.rejects(isolated.query('UPDATE gl_journal_entries SET source_digest=$1 WHERE shop_id=$2',['f'.repeat(64),shopA]),{code:'23514'});
  await assert.rejects(isolated.query('DELETE FROM gl_journal_entries WHERE shop_id=$1',[shopA]),{code:'23514'});
  await assert.rejects(isolated.query('TRUNCATE gl_journal_entries'),{code:'0A000'});
  const lastClose=await periodApi(shopA,'ownerA','PUT',{
    periodStart:month,status:'CLOSED',expectedRevision:3,
    requestId:randomUUID(),reason:'Close verified journal period after fixture tests'});
  assert.equal(lastClose.statusCode,200,lastClose.body);
  await assert.rejects(insertJournal(newJournal()),{code:'40001'});
  assert.equal((await isolated.query('SELECT count(*)::int n FROM gl_journal_entries WHERE shop_id=$1',[shopA])).rows[0].n,3);
  assert.equal((await server!.inject({method:'GET',url:'/api/shops/'+shopA+'/accounting/periods/'+month+'/events',
    headers:{cookie:'ozzyl_session='+tokens.cashierA}})).statusCode,403);
  // GL261 read-only reports: immutable journal snapshots only, never
  // operational sales, unverified external sources or fabricated opening.
  const report=(shop:string,key:string,query='from=2020-04-01&to=2020-04-30')=>
    server!.inject({method:'GET',url:'/api/shops/'+shop+'/accounting/journal-reports?'+query,
      headers:tokens[key]?{cookie:'ozzyl_session='+tokens[key]}:{}});
  assert.equal((await report(shopA,'anonymous')).statusCode,401);
  assert.equal((await report(shopA,'cashierA')).statusCode,403);
  assert.equal((await report(shopB,'ownerA')).statusCode,403);
  assert.equal((await report(shopA,'ownerA','from=2020-04-30&to=2020-04-01')).statusCode,422);
  assert.equal((await report(shopA,'ownerA','from=2020-04-01&to=2030-04-01')).statusCode,422);
  assert.equal((await report(shopA,'ownerA','from=2020-04-01&to=2020-04-30&beforeDay=2020-04-01')).statusCode,422);
  const postedReport=await report(shopA,'ownerA');
  assert.equal(postedReport.statusCode,200,postedReport.body);
  const journalOnly=postedReport.json();
  assert.equal(journalOnly.mode,'JOURNAL_POSTED_ONLY');
  for(const flag of ['sourceCoverageVerified','openingEvidenceVerified','statementsCertified','canPostJournal'])
    assert.equal(journalOnly[flag],false);
  assert.equal(journalOnly.journalOnly,true);
  assert.equal(journalOnly.trialBalance.balanced,true);
  assert.equal(journalOnly.trialBalance.debitMinor,amount);
  assert.equal(journalOnly.trialBalance.creditMinor,amount);
  assert.equal(journalOnly.profitLoss.netMinor,'0');
  assert.equal(journalOnly.balanceSheet.assetsMinor,'0');
  assert.equal(journalOnly.balanceSheet.differenceMinor,'0');
  assert.equal(journalOnly.entries.length,3);
  assert.equal(journalOnly.nextCursor,null);
  const directEntries=await isolated.query(`SELECT journal_id,effective_day,source_kind
    FROM g17_journal_entries_list($1::uuid,$2::date,$3::date,NULL,NULL,2)`,
    [shopA,'2020-04-01','2020-04-30']);
  assert.equal(directEntries.rows.length,2);
  const cursorEntry=directEntries.rows[1];
  const nextEntries=await isolated.query(`SELECT journal_id,effective_day
    FROM g17_journal_entries_list($1::uuid,$2::date,$3::date,$4::date,$5::uuid,2)`,
    [shopA,'2020-04-01','2020-04-30',cursorEntry.effective_day,cursorEntry.journal_id]);
  assert.equal(nextEntries.rows.length,1);
  assert.equal(new Set([...directEntries.rows,...nextEntries.rows].map(r=>r.journal_id)).size,3);
  await assert.rejects(isolated.query(`SELECT * FROM g17_journal_entries_list(
    $1::uuid,$2::date,$3::date,NULL,NULL,32)`,
    [shopA,'2020-04-01','2020-04-30']),{code:'23514'});
  const foreignPosted=await report(shopB,'ownerB');
  assert.equal(foreignPosted.statusCode,200,foreignPosted.body);
  assert.equal(foreignPosted.json().trialBalance.accounts.length,0);
  assert.deepEqual(foreignPosted.json().entries,[]);
  await sqlApp.query('BEGIN');
  try{
    await sqlApp.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    await sqlApp.query("SELECT set_config('app.g17_bearer_token',$1,true)",['forged']);
    await assert.rejects(sqlApp.query('SELECT * FROM g17_journal_account_summary($1::uuid,$2::date,$3::date)',
      [shopA,'2020-04-01','2020-04-30']),{code:'42501'});
  }finally{await sqlApp.query('ROLLBACK');}
  const readRights=await isolated.query(`SELECT
   has_table_privilege('ozzyl_app','public.gl_journal_entries','SELECT') AS journalSelect,
   has_function_privilege('ozzyl_app','public.g17_journal_account_summary(uuid,date,date)','EXECUTE') AS summaryFn,
   has_function_privilege('ozzyl_app','public.g17_journal_entries_list(uuid,date,date,date,uuid,int)','EXECUTE') AS listFn`);
  assert.deepEqual(readRights.rows[0],{journalselect:false,summaryfn:true,listfn:true});
  // GL262: source-locked immediate invoice engine, migration-owner ONLY.
  // Never expose this function to the normal app until all correction handlers
  // and financial source admission/period operations are end-to-end complete.
  const auditAcl=await isolated.query(`SELECT
    has_function_privilege('ozzyl_app','public.g17_post_immediate_invoice_engine(uuid,uuid)','EXECUTE') AS exec,
    has_table_privilege('ozzyl_app','public.gl_journal_source_audit','SELECT') AS sel,
    has_table_privilege('ozzyl_app','public.gl_journal_source_audit','INSERT') AS ins,
    (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class
      WHERE oid='public.gl_journal_source_audit'::regclass) AS forced`);
  assert.deepEqual(auditAcl.rows[0],{exec:false,sel:false,ins:false,forced:true});
  const sourceInvoice=randomUUID(),foreignInvoice=randomUUID();
  const sourceLine1=randomUUID(),sourceLine2=randomUUID();
  await isolated.query(`INSERT INTO invoices
    (id,shop_id,created_at,issue_branch_id,total_minor,paid_minor,status,voided_at,tracked_order,discount_minor)
    VALUES ($1,$2,'2020-04-09T04:00:00Z',NULL,945,0,'POSTED',NULL,false,100),
           ($3,$4,'2020-04-09T04:00:00Z',NULL,945,0,'POSTED',NULL,false,100)`,
    [sourceInvoice,shopA,foreignInvoice,shopB]);
  await isolated.query(`INSERT INTO invoice_lines(id,shop_id,invoice_id,total_minor)
    VALUES ($1,$2,$3,600),($4,$2,$3,400)`,
    [sourceLine1,shopA,sourceInvoice,sourceLine2]);
  await isolated.query(`INSERT INTO invoice_tax_snapshots
    (shop_id,invoice_id,subtotal_minor,tax_minor,total_minor,policy_version,rate_bps,calculation_mode)
    VALUES($1,$2,900,45,945,1,500,'EXCLUSIVE')`,[shopA,sourceInvoice]);
  const accountIds=[randomUUID(),randomUUID(),randomUUID()];
  const accountKinds=['ASSET','REVENUE','LIABILITY'];
  const accountCodes=['GL-SOURCE-AR','GL-SOURCE-REV','GL-SOURCE-TAX'];
  for(let idx=0;idx<3;idx++){
    const r=await request(shopA,'ownerA','POST',{
      id:accountIds[idx],code:accountCodes[idx],name:'GL restricted source QA '+idx,
      kind:accountKinds[idx],active:true,expectedRevision:0});
    assert.equal(r.statusCode,201,r.body);
  }
  const currentRevision=(await isolated.query(`SELECT COALESCE(MAX(revision),0)::text rev
    FROM gl_payment_mapping_revisions WHERE shop_id=$1`,[shopA])).rows[0].rev;
  const sourceSlots=Object.fromEntries(['RECEIVABLE','SALES_REVENUE','SALES_TAX_PAYABLE']
    .map((key,idx)=>[key,{accountId:accountIds[idx],accountRevision:'1'}]));
  const sourceMap=await accountMapping(shopA,'ownerA','PUT',{
    requestId:randomUUID(),expectedRevision:Number(currentRevision),slots:sourceSlots});
  assert.equal(sourceMap.statusCode,200,sourceMap.body);
  const reopenForPosting=await periodApi(shopA,'ownerA','PUT',{
    periodStart:month,status:'OPEN',expectedRevision:4,requestId:randomUUID(),
    reason:'Reopen synthetic April journal for restricted source engine QA'});
  assert.equal(reopenForPosting.statusCode,200,reopenForPosting.body);
  const post=(invoice:string,client=isolated!)=>client.query(
    `SELECT journal_id,receipt_digest,exact_replay FROM public.g17_post_immediate_invoice_engine($1::uuid,$2::uuid)`,
    [shopA,invoice]);
  await sqlApp.query('BEGIN');
  try{
    await sqlApp.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    await sqlApp.query("SELECT set_config('app.g17_bearer_token',$1,true)",[tokens.ownerA]);
    await assert.rejects(post(sourceInvoice,sqlApp),{code:'42501'});
  }finally{await sqlApp.query('ROLLBACK');}
  await assert.rejects(post(foreignInvoice),{code:'23514'});
  const firstPosted=await post(sourceInvoice);
  assert.equal(firstPosted.rowCount,1);
  assert.equal(firstPosted.rows[0].exact_replay,false);
  assert.match(firstPosted.rows[0].receipt_digest,/^[0-9a-f]{64}$/);
  const repeatPosted=await post(sourceInvoice);
  assert.equal(repeatPosted.rows[0].exact_replay,true);
  assert.deepEqual(repeatPosted.rows[0].journal_id,firstPosted.rows[0].journal_id);
  assert.deepEqual(repeatPosted.rows[0].receipt_digest,firstPosted.rows[0].receipt_digest);
  const postedSnapshot=await isolated.query(`SELECT id,source_kind,source_id,
     debit_minor::text debit,credit_minor::text credit,
     jsonb_array_length(lines)::int lines FROM gl_journal_entries
     WHERE shop_id=$1 AND source_kind='INVOICE_ISSUED' AND source_id=$2`,[shopA,sourceInvoice]);
  assert.equal(postedSnapshot.rows.length,1);
  assert.deepEqual(postedSnapshot.rows[0].lines,3);
  assert.equal(postedSnapshot.rows[0].debit,'945');
  assert.equal(postedSnapshot.rows[0].credit,'945');
  const auditReceipt=await isolated.query(`SELECT actor_id,source_digest
     FROM gl_journal_source_audit WHERE shop_id=$1 AND journal_id=$2`,
     [shopA,firstPosted.rows[0].journal_id]);
  assert.equal(auditReceipt.rows.length,1);
  assert.equal(auditReceipt.rows[0].actor_id,ownerA);
  assert.equal(auditReceipt.rows[0].source_digest.length,64);
  await assert.rejects(isolated.query('UPDATE gl_journal_source_audit SET source_digest=$1',
    ['f'.repeat(64)]),{code:'23514'});
  // Change line allocation while preserving invoice total: same source ID must
  // conflict rather than append a new economic event.
  await isolated.query('UPDATE invoice_lines SET total_minor=610 WHERE id=$1',[sourceLine1]);
  await isolated.query('UPDATE invoice_lines SET total_minor=390 WHERE id=$1',[sourceLine2]);
  await assert.rejects(post(sourceInvoice),{code:'40001'});
  await isolated.query('UPDATE invoice_lines SET total_minor=600 WHERE id=$1',[sourceLine1]);
  await isolated.query('UPDATE invoice_lines SET total_minor=400 WHERE id=$1',[sourceLine2]);
  await isolated.query(`INSERT INTO refund_records(id,shop_id,invoice_id,amount_minor,recorded_at)
    VALUES($1,$2,$3,1,'2020-04-10T00:00:00Z')`,[randomUUID(),shopA,sourceInvoice]);
  await assert.rejects(post(sourceInvoice),{code:'23514'});
  await isolated.query('DELETE FROM refund_records WHERE shop_id=$1 AND invoice_id=$2',[shopA,sourceInvoice]);
  await isolated.query("UPDATE invoices SET tracked_order=true WHERE id=$1",[sourceInvoice]);
  await assert.rejects(post(sourceInvoice),{code:'23514'});
  await isolated.query("UPDATE invoices SET tracked_order=false WHERE id=$1",[sourceInvoice]);
  const closedPosting=await periodApi(shopA,'ownerA','PUT',{
    periodStart:month,status:'CLOSED',expectedRevision:5,requestId:randomUUID(),
    reason:'Close synthetic April after restricted source posting QA'});
  assert.equal(closedPosting.statusCode,200,closedPosting.body);
  const anotherInvoice=randomUUID();
  await isolated.query(`INSERT INTO invoices(id,shop_id,created_at,total_minor,paid_minor,status,voided_at,tracked_order,discount_minor)
   VALUES($1,$2,'2020-04-09T05:00:00Z',100,0,'POSTED',NULL,false,0)`,[anotherInvoice,shopA]);
  await isolated.query('INSERT INTO invoice_lines VALUES($1,$2,$3,100)',
    [randomUUID(),shopA,anotherInvoice]);
  await assert.rejects(post(anotherInvoice),{code:'40001'});
  assert.equal((await isolated.query(`SELECT count(*)::int n FROM gl_journal_entries
    WHERE shop_id=$1 AND source_kind='INVOICE_ISSUED'`,[shopA])).rows[0].n,1);
  // GL263: narrow canonical payment -> recorded clearing, not settlement/cash.
  const payAcl=await isolated.query(`SELECT
    has_function_privilege('ozzyl_app','public.g17_post_recorded_payment_engine(uuid,uuid)','EXECUTE') AS exec,
    (SELECT count(*)::int n FROM public.gl_journal_source_audit
      WHERE shop_id=$1 AND source_kind='INVOICE_PAYMENT_RECORDED') AS existing`,[shopA]);
  assert.deepEqual(payAcl.rows[0],{exec:false,existing:0});
  const clearingAccount=randomUUID();
  const clearingAccountResp=await request(shopA,'ownerA','POST',{
    id:clearingAccount,code:'GL-PAY-CLEAR',name:'Recorded cash clearing',
    kind:'ASSET',active:true,expectedRevision:0});
  assert.equal(clearingAccountResp.statusCode,201,clearingAccountResp.body);
  const currentPaymentMap={...sourceSlots,CASH_RECORDED_CLEARING:{
    accountId:clearingAccount,accountRevision:'1'}};
  const newMapping=await accountMapping(shopA,'ownerA','PUT',{
    requestId:randomUUID(),expectedRevision:Number(sourceMap.json().mapping.revision),
    slots:currentPaymentMap});
  assert.equal(newMapping.statusCode,200,newMapping.body);
  const paymentReopen=await periodApi(shopA,'ownerA','PUT',{
    periodStart:month,status:'OPEN',expectedRevision:6,requestId:randomUUID(),
    reason:'Reopen April for synthetic recorded payment journal QA'});
  assert.equal(paymentReopen.statusCode,200,paymentReopen.body);
  const payId=randomUUID(),foreignPay=randomUUID();
  await isolated.query('UPDATE invoices SET paid_minor=200 WHERE id=$1',[sourceInvoice]);
  await isolated.query(`INSERT INTO invoice_payments
    (id,shop_id,invoice_id,amount_minor,received_at,method,received_on)
    VALUES($1,$2,$3,200,'2020-04-10T12:00:00Z','CASH','2020-04-10'),
          ($4,$5,$6,10,'2020-04-10T12:00:00Z','CASH','2020-04-10')`,
    [payId,shopA,sourceInvoice,foreignPay,shopB,foreignInvoice]);
  const postPayment=(id:string,client=isolated!)=>client.query(
    `SELECT journal_id,receipt_digest,exact_replay
      FROM public.g17_post_recorded_payment_engine($1::uuid,$2::uuid)`,[shopA,id]);
  await sqlApp.query('BEGIN');
  try{
    await sqlApp.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    await sqlApp.query("SELECT set_config('app.g17_bearer_token',$1,true)",[tokens.ownerA]);
    await assert.rejects(postPayment(payId,sqlApp),{code:'42501'});
  }finally{await sqlApp.query('ROLLBACK');}
  await assert.rejects(postPayment(foreignPay),{code:'23514'});
  const alternativeAr=randomUUID();
  const alternativeArCreate=await request(shopA,'ownerA','POST',{
    id:alternativeAr,code:'GL-PAY-WRONG-AR',name:'Another receivable',
    kind:'ASSET',active:true,expectedRevision:0});
  assert.equal(alternativeArCreate.statusCode,201,alternativeArCreate.body);
  const wrongArMapping=await accountMapping(shopA,'ownerA','PUT',{
    requestId:randomUUID(),expectedRevision:Number(newMapping.json().mapping.revision),
    slots:{...currentPaymentMap,RECEIVABLE:{accountId:alternativeAr,accountRevision:'1'}}});
  assert.equal(wrongArMapping.statusCode,200,wrongArMapping.body);
  await assert.rejects(postPayment(payId),{code:'40001'});
  const restoredArMapping=await accountMapping(shopA,'ownerA','PUT',{
    requestId:randomUUID(),expectedRevision:Number(wrongArMapping.json().mapping.revision),
    slots:currentPaymentMap});
  assert.equal(restoredArMapping.statusCode,200,restoredArMapping.body);
  const paymentFirst=await postPayment(payId);
  assert.equal(paymentFirst.rowCount,1);
  assert.equal(paymentFirst.rows[0].exact_replay,false);
  const paymentRepeat=await postPayment(payId);
  assert.equal(paymentRepeat.rows[0].exact_replay,true);
  assert.equal(paymentRepeat.rows[0].journal_id,paymentFirst.rows[0].journal_id);
  const paymentLines=(await isolated.query(`SELECT lines, debit_minor::text debit,credit_minor::text credit
    FROM gl_journal_entries WHERE shop_id=$1 AND id=$2`,[shopA,paymentFirst.rows[0].journal_id])).rows[0];
  assert.equal(paymentLines.debit,'200');assert.equal(paymentLines.credit,'200');
  const receivableSnapshot=paymentLines.lines.find((l:{lineId:string})=>l.lineId==='receivable');
  const clearingSnapshot=paymentLines.lines.find((l:{lineId:string})=>l.lineId==='recorded-clearing');
  assert.equal(receivableSnapshot.side,'CREDIT');assert.equal(receivableSnapshot.accountId,accountIds[0]);
  assert.equal(clearingSnapshot.side,'DEBIT');assert.equal(clearingSnapshot.accountId,clearingAccount);
  assert.equal((await isolated.query(`SELECT count(*)::int n FROM gl_journal_source_audit
    WHERE shop_id=$1 AND journal_id=$2`,[shopA,paymentFirst.rows[0].journal_id])).rows[0].n,1);
  await isolated.query("UPDATE invoice_payments SET method='MANUAL_BANK' WHERE id=$1",[payId]);
  await assert.rejects(postPayment(payId),{code:'40001'});
  await isolated.query("UPDATE invoice_payments SET method='CASH' WHERE id=$1",[payId]);
  await isolated.query(`INSERT INTO refund_records(id,shop_id,invoice_id,amount_minor,recorded_at)
    VALUES($1,$2,$3,1,'2020-04-10T00:00:00Z')`,[randomUUID(),shopA,sourceInvoice]);
  await assert.rejects(postPayment(payId),{code:'23514'});
  await isolated.query('DELETE FROM refund_records WHERE shop_id=$1 AND invoice_id=$2',[shopA,sourceInvoice]);
  const missingOriginalPay=randomUUID();
  await isolated.query('UPDATE invoices SET paid_minor=10 WHERE id=$1',[anotherInvoice]);
  await isolated.query(`INSERT INTO invoice_payments
    (id,shop_id,invoice_id,amount_minor,received_at,method,received_on)
    VALUES($1,$2,$3,10,'2020-04-10T12:00:00Z','CASH','2020-04-10')`,
    [missingOriginalPay,shopA,anotherInvoice]);
  await assert.rejects(postPayment(missingOriginalPay),{code:'40001'});
  const payClose=await periodApi(shopA,'ownerA','PUT',{
    periodStart:month,status:'CLOSED',expectedRevision:7,requestId:randomUUID(),
    reason:'Close April synthetic recorded payment QA'});
  assert.equal(payClose.statusCode,200,payClose.body);
  const secondPayment=randomUUID();
  await isolated.query('UPDATE invoices SET paid_minor=300 WHERE id=$1',[sourceInvoice]);
  await isolated.query(`INSERT INTO invoice_payments
    (id,shop_id,invoice_id,amount_minor,received_at,method,received_on)
    VALUES($1,$2,$3,100,'2020-04-11T12:00:00Z','CASH','2020-04-11')`,
    [secondPayment,shopA,sourceInvoice]);
  await assert.rejects(postPayment(secondPayment),{code:'40001'});
  assert.equal((await isolated.query(`SELECT count(*)::int n FROM gl_journal_entries
    WHERE shop_id=$1 AND source_kind='INVOICE_PAYMENT_RECORDED'`,[shopA])).rows[0].n,1);
  // GL264: full immediate refund is two atomic compensating entries:
  // reverse original invoice's historical revenue/tax and record refund
  // as credit to method-specific clearing via original receivable.
  const refundExec=await isolated.query(`SELECT
    has_function_privilege('ozzyl_app','public.g17_post_full_immediate_refund_engine(uuid,uuid)','EXECUTE') AS appExec`);
  assert.equal(refundExec.rows[0].appexec,false);
  const june='2020-06-01',juneOpen={periodStart:june,status:'OPEN',expectedRevision:0,
    requestId:randomUUID(),reason:'Open June full immediate refund accounting QA'};
  assert.equal((await periodApi(shopA,'ownerA','PUT',juneOpen)).statusCode,200);
  const fullInvoice=randomUUID(),fullPayment=randomUUID(),fullRefund=randomUUID();
  const fullLineA=randomUUID(),fullLineB=randomUUID();
  await isolated.query(`INSERT INTO invoices(id,shop_id,created_at,total_minor,paid_minor,
      status,voided_at,tracked_order,discount_minor)
    VALUES ($1,$2,'2020-06-04T12:00:00Z',945,945,'POSTED',NULL,false,100)`,[fullInvoice,shopA]);
  await isolated.query(`INSERT INTO invoice_lines(id,shop_id,invoice_id,total_minor)
    VALUES($1,$2,$3,600),($4,$2,$3,400)`,[fullLineA,shopA,fullInvoice,fullLineB]);
  await isolated.query(`INSERT INTO invoice_tax_snapshots(shop_id,invoice_id,subtotal_minor,
    tax_minor,total_minor,policy_version,rate_bps,calculation_mode)
    VALUES($1,$2,900,45,945,1,500,'EXCLUSIVE')`,[shopA,fullInvoice]);
  await isolated.query(`INSERT INTO invoice_payments
    (id,shop_id,invoice_id,amount_minor,received_at,method,received_on)
    VALUES($1,$2,$3,945,'2020-06-05T12:00:00Z','CASH','2020-06-05')`,
    [fullPayment,shopA,fullInvoice]);
  const julySource=await post(fullInvoice);
  assert.equal(julySource.rows[0].exact_replay,false);
  const fullPaymentJournal=await postPayment(fullPayment);
  assert.equal(fullPaymentJournal.rows[0].exact_replay,false);
  // Historical revenue account can be renamed/disabled after issuance:
  // reversing its stored snapshot must remain correct while the refund's
  // clearing and original AR are independently active.
  const historicalRev=await request(shopA,'ownerA','POST',{
    id:accountIds[1],code:accountCodes[1],name:'Historical sales revenue inactive',
    kind:'REVENUE',active:false,expectedRevision:1});
  assert.equal(historicalRev.statusCode,200,historicalRev.body);
  await isolated.query(`UPDATE invoices SET status='REFUNDED' WHERE id=$1`,[fullInvoice]);
  await isolated.query(`INSERT INTO refund_records(id,shop_id,invoice_id,amount_minor,recorded_at,
    method,recorded_only) VALUES($1,$2,$3,945,'2020-06-06T14:00:00Z','CASH',true)`,
    [fullRefund,shopA,fullInvoice]);
  const refundFn=(id:string,client=isolated!)=>client.query(`SELECT
    invoice_reversal_id,recorded_refund_id,exact_replay
    FROM public.g17_post_full_immediate_refund_engine($1::uuid,$2::uuid)`,[shopA,id]);
  await sqlApp.query('BEGIN');
  try{
    await sqlApp.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    await sqlApp.query("SELECT set_config('app.g17_bearer_token',$1,true)",[tokens.ownerA]);
    await assert.rejects(refundFn(fullRefund,sqlApp),{code:'42501'});
  }finally{await sqlApp.query('ROLLBACK');}
  await assert.rejects(refundFn(foreignPay),{code:'23514'});
  const refunded=await refundFn(fullRefund);
  assert.equal(refunded.rowCount,1);
  assert.equal(refunded.rows[0].exact_replay,false);
  assert.ok(refunded.rows[0].invoice_reversal_id);
  assert.ok(refunded.rows[0].recorded_refund_id);
  assert.notEqual(refunded.rows[0].invoice_reversal_id,refunded.rows[0].recorded_refund_id);
  const refundedAgain=await refundFn(fullRefund);
  assert.equal(refundedAgain.rows[0].exact_replay,true);
  assert.equal(refundedAgain.rows[0].invoice_reversal_id,refunded.rows[0].invoice_reversal_id);
  assert.equal(refundedAgain.rows[0].recorded_refund_id,refunded.rows[0].recorded_refund_id);
  const accounted=await isolated.query(`SELECT j.source_kind,j.debit_minor::text debit,
    j.credit_minor::text credit,j.lines,
    (SELECT count(*)::int n FROM gl_journal_source_audit a
       WHERE a.shop_id=j.shop_id AND a.journal_id=j.id) audit
    FROM gl_journal_entries j WHERE j.shop_id=$1 AND j.id=ANY($2::uuid[])`,
    [shopA,[julySource.rows[0].journal_id,fullPaymentJournal.rows[0].journal_id,
      refunded.rows[0].invoice_reversal_id,refunded.rows[0].recorded_refund_id]]);
  assert.equal(accounted.rows.length,4);
  assert.ok(accounted.rows.every(x=>x.debit==='945'&&x.credit==='945'&&x.audit===1));
  const kinds=new Set(accounted.rows.map(x=>x.source_kind));
  assert.deepEqual(kinds,new Set(['INVOICE_ISSUED','INVOICE_PAYMENT_RECORDED','JOURNAL_REVERSAL','REFUND_RECORDED']));
  // The complete refund and original sale/payment cancel in exact ledger money.
  const netByAccount=new Map<string,bigint>();
  for(const j of accounted.rows)for(const l of j.lines){
    const delta=BigInt(l.amountMinor)*(l.side==='DEBIT'?1n:-1n);
    netByAccount.set(l.accountId,(netByAccount.get(l.accountId)??0n)+delta);
  }
  assert.ok([...netByAccount.values()].every(x=>x===0n));
  const originalSalesReversal=accounted.rows.find(x=>x.source_kind==='JOURNAL_REVERSAL');
  assert.ok(originalSalesReversal.lines.some((l:{lineId:string;side:string;amountMinor:string})=>
    l.lineId==='revenue'&&l.side==='DEBIT'&&l.amountMinor==='900'));
  assert.ok(originalSalesReversal.lines.some((l:{lineId:string;side:string;amountMinor:string})=>
    l.lineId==='sales-tax'&&l.side==='DEBIT'&&l.amountMinor==='45'));
  await isolated.query("UPDATE refund_records SET method='MANUAL_BANK' WHERE id=$1",[fullRefund]);
  await assert.rejects(refundFn(fullRefund),{code:'40001'});
  await isolated.query("UPDATE refund_records SET method='CASH' WHERE id=$1",[fullRefund]);
  await isolated.query("UPDATE invoice_lines SET total_minor=610 WHERE id=$1",[fullLineA]);
  await isolated.query("UPDATE invoice_lines SET total_minor=390 WHERE id=$1",[fullLineB]);
  await assert.rejects(refundFn(fullRefund),{code:'40001'});
  await isolated.query("UPDATE invoice_lines SET total_minor=600 WHERE id=$1",[fullLineA]);
  await isolated.query("UPDATE invoice_lines SET total_minor=400 WHERE id=$1",[fullLineB]);
  const julyClose=await periodApi(shopA,'ownerA','PUT',{periodStart:june,status:'CLOSED',
    expectedRevision:1,requestId:randomUUID(),reason:'Close verified June refund accounting QA'});
  assert.equal(julyClose.statusCode,200,julyClose.body);
  // Existing exact replay is permitted even after closing (no new entry).
  assert.equal((await refundFn(fullRefund)).rows[0].exact_replay,true);
  assert.equal((await isolated.query(`SELECT count(*)::int n FROM gl_journal_entries
    WHERE shop_id=$1 AND source_kind='REFUND_RECORDED'`,[shopA])).rows[0].n,1);
  await isolated.query("SELECT set_config('app.shop_id','',false)");
  await isolated.query("SELECT set_config('app.g17_bearer_token','',false)");
  await isolated.query(`UPDATE memberships SET invite_revoked_at=now()
    WHERE shop_id=$1 AND user_id=$2`,[shopA,ownerA]);
  assert.equal((await request(shopA,'ownerA')).statusCode,403);
  await isolated.query(`UPDATE memberships SET invite_revoked_at=NULL
    WHERE shop_id=$1 AND user_id=$2`,[shopA,ownerA]);
  await isolated.query('DELETE FROM sessions WHERE token_hash=$1',
    [createHash('sha256').update(tokens.ownerA).digest('hex')]);
  assert.equal((await request(shopA,'ownerA')).statusCode,401);

  await isolated.query('BEGIN');
  try{
    await isolated.query("SELECT set_config('app.shop_id',$1,true)",[shopB]);
    await isolated.query("SELECT set_config('app.g17_bearer_token',$1,true)",[tokens.ownerB]);
    // The privileged migration-owner role in the shared QA cluster may
    // BYPASSRLS for direct table reads. The production app login is not
    // privileged and cannot query this table at all. Check the exact
    // auth-proven function used by the real owner route instead.
    const shopOnly=await isolated.query(`SELECT count(*)::int n
      FROM g17_chart_accounts_list($1::uuid)`,[shopB]);
    assert.equal(shopOnly.rows[0].n,1);
  }finally{await isolated.query('ROLLBACK');}
});
