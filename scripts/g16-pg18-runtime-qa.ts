/**
 * Disposable PostgreSQL 18 G16 adversarial suite. ONLY synthetic data.
 * Refuses non-local/production DB and other database names. Uses the
 * isolated Docker pg18 QA container on loopback port 55580 with local trust.
 * Never invoke this script with an existing real DATABASE_URL.
 */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg,{type PoolClient} from 'pg';

if(process.env.NODE_ENV==='production'||process.env.DATABASE_URL||
   process.env.DATABASE_OWNER_URL||process.env.G16_DATABASE_URL)
  throw new Error('G16_QA_EXISTING_DB_ENV_DENIED');
// Dedicated loopback test port; this script never accepts an external DB URL.
const qaPort=process.env.G16_QA_PORT??'55580';
if(!/^[0-9]{4,5}$/.test(qaPort)||Number(qaPort)<1024||Number(qaPort)>65535)
  throw new Error('G16_QA_INVALID_LOOPBACK_PORT');
const target='127.0.0.1:'+qaPort+'/g16qa';
const ownerUrl='postgres://postgres@'+target;
const appUrl='postgres://ozzyl_app@'+target;
const writerUrl='postgres://g16_writer@'+target;
process.env.DATABASE_OWNER_URL=ownerUrl;
process.env.DATABASE_URL=appUrl;
process.env.G16_DATABASE_URL=writerUrl;
process.env.DATABASE_APP_PASSWORD='qa';
process.env.NODE_ENV='test';

const {migrate}=await import('../src/migrate.js');
const {scopedG16Tx,endG16Pool}=await import('../src/branch/g16-db.js');
const authority=await import('../src/branch/g16-authority.js');
const transfers=await import('../src/branch/g16-transfers.js');
const reports=await import('../src/branch/g16-reports.js');
let admin=new pg.Pool({connectionString:ownerUrl,max:5});
let app=new pg.Pool({connectionString:appUrl,max:4});
const endedPools=new WeakSet<pg.Pool>();
async function endPoolOnce(pool:pg.Pool|undefined|null){
  if(!pool||endedPools.has(pool)) return;
  endedPools.add(pool);
  try{ await pool.end(); }catch{ /* preserve original bootstrap/migration error; do not double-end */ }
}
const [shopId,shopB]=[randomUUID(),randomUUID()];
const [ownerId,cashierId,ownerB,sourceOnlyId,destOnlyId]=
  [randomUUID(),randomUUID(),randomUUID(),randomUUID(),randomUUID()];
const productId=randomUUID(),foreignProductId=randomUUID(),custodyProductId=randomUUID();
const testKey=()=>randomUUID().replaceAll('-','');
const principal=(shop:string,id:string,role:'OWNER'|'CASHIER')=>({
  actor:{id,shopId:shop,role,shopName:'Synthetic',
    activeUntil:new Date('2100-01-01'),subscriptionMode:'FIXED' as const,
    subscriptionDisabledAt:null,email:'qa@example.invalid',name:'Synthetic'} as any,
  sessionHash:'fixture-'+id
});
const owner=principal(shopId,ownerId,'OWNER');
const cashier=principal(shopId,cashierId,'CASHIER');
const sourceOnly=principal(shopId,sourceOnlyId,'CASHIER');
const destOnly=principal(shopId,destOnlyId,'CASHIER');
const other=principal(shopB,ownerB,'OWNER');
const hasCode=(code:string)=>(e:unknown)=>e instanceof Error&&e.message.includes(code);
let count=0;
async function pass(label:string,fn:()=>Promise<void>){
  await fn();console.log('G16 PG18 PASS',++count,label);
}
async function scopedApp<T>(shop:string,fn:(tx:PoolClient)=>Promise<T>):Promise<T>{
  const c=await app.connect();
  try{await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
    const r=await fn(c);await c.query('COMMIT');return r;
  }catch(e){await c.query('ROLLBACK').catch(()=>undefined);throw e;
  }finally{c.release();}
}
async function scopedAdmin<T>(shop:string,fn:(tx:PoolClient)=>Promise<T>):Promise<T>{
  const c=await admin.connect();
  try{await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
    const r=await fn(c);await c.query('COMMIT');return r;
  }catch(e){await c.query('ROLLBACK').catch(()=>undefined);throw e;
  }finally{c.release();}
}
let sourceBranch='',destBranch='',source='',destination='',quarantine='';
let transferId='',lineId='',revision=0;
async function postActiveTestInvoice(
  productId:string,name:string,quantity:number,invoiceNumber:number,
  options:{location?:string|null;sessionHash?:string}|undefined=undefined
):Promise<{invoiceId:string;lineId:string}>{
  const {maybePostG16ImmediateSaleTx,stampG16OriginalPaymentTx,
    prepareG16ImmediateFinanceSourceTx}=
    await import('../src/branch/g16-immediate-sale.js');
  return scopedApp(shopId,async tx=>{
    const total=quantity*100;
    const location=options?.location===null?undefined:options?.location??source;
    const session=options?.sessionHash??cashier.sessionHash;
    const finance=await prepareG16ImmediateFinanceSourceTx(
      tx,shopId,cashier.actor,session,location);
    assert.ok(finance,'ACTIVE checkout must resolve branch before invoice INSERT');
    const inv=await tx.query<{id:string}>(`INSERT INTO invoices
      (shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,issue_branch_id)
      VALUES($1,$2,$3,$4,$4,$5) RETURNING id`,
      [shopId,invoiceNumber,cashierId,total,finance.branchId]);
    const invoiceId=inv.rows[0].id;
    const line=await tx.query<{id:string}>(`INSERT INTO invoice_lines(
      shop_id,invoice_id,line_no,description,quantity,unit_price_minor,
      total_minor,product_id,unit_code)
      VALUES($1,$2,1,$3,$4,100,$5,$6,'PCS') RETURNING id`,
      [shopId,invoiceId,name,quantity,total,productId]);
    const lineId=line.rows[0].id;
    const ctx=await maybePostG16ImmediateSaleTx(
      tx,shopId,cashier.actor,session,invoiceId,location,
      [{invoiceLineId:lineId,productId}]);
    assert.ok(ctx,'Concurrently posted ACTIVE sale must require canonical G16 writer');
    const payment=await tx.query<{id:string}>(`INSERT INTO invoice_payments
      (shop_id,invoice_id,method,amount_minor,collected_branch_id)
      VALUES($1,$2,'CASH',$3,$4) RETURNING id`,[shopId,invoiceId,total,finance.branchId]);
    await stampG16OriginalPaymentTx(tx,shopId,payment.rows[0].id,ctx);
    return {invoiceId,lineId};
  });
}
async function main(){
try{
  // Shared-cluster disposable QA: recreate g16qa to avoid stale ledger/role state.
  await endG16Pool().catch(()=>undefined);
  await endPoolOnce(admin);
  await endPoolOnce(app);
  {
    const boot=new pg.Pool({connectionString:'postgres://postgres@127.0.0.1:'+qaPort+'/postgres',max:1});
    try{
      await boot.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='g16qa' AND pid<>pg_backend_pid()");
      await boot.query('DROP DATABASE IF EXISTS g16qa');
      await boot.query('CREATE DATABASE g16qa');
    } finally { await endPoolOnce(boot); }
  }
  admin=new pg.Pool({connectionString:ownerUrl,max:5});
  app=new pg.Pool({connectionString:appUrl,max:4});
  const proof=await admin.query('SELECT current_database() AS db,inet_server_port() AS port');
  assert.equal(proof.rows[0].db,'g16qa');
  assert.equal(Number(proof.rows[0].port),5432);
  await admin.query(`DO $$ BEGIN
    CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$;`);
  await migrate();
  // Disposable 232 review schema so current src reports/queries are compatible.
  {
    const manifest=JSON.parse(await readFile(new URL('../docs/coordination/tasks/A00-G11-OWNER-232-REVIEW-MANIFEST-20261129.json',import.meta.url),'utf8'));
    const c=await admin.connect();
    try{
      for(const entry of manifest.forward){
        const file=String(entry.sourcePath||'').replace(/^\/+/, '');
        if(!file) continue;
        const fsql=await readFile(new URL('../'+file, import.meta.url),'utf8');
        try{ await c.query(fsql); }catch(e:any){
          const msg=String(e?.message||e);
          await c.query('ROLLBACK').catch(()=>undefined);
          if(!/already exists|duplicate|does not exist|ALREADY_EXISTS/i.test(msg)) throw e;
        }
      }
    } finally { c.release(); }
  }
  const sql=await readFile(new URL('../sql/candidates/g16_location_runtime_UNNUMBERED.sql',
    import.meta.url),'utf8');
  await scopedAdmin(shopId,async tx=>{
    for(const f of [
      '../sql/candidates/g16_location_runtime_UNNUMBERED.sql',
      '../sql/candidates/g16_active_immediate_sale_UNNUMBERED.sql',
      '../sql/candidates/g16_finance_origin_guard_UNNUMBERED.sql',
      '../sql/candidates/g16_cash_shift_handover_UNNUMBERED.sql',
      '../sql/candidates/g16_original_shift_authority_UNNUMBERED.sql'
    ]){ const q=await readFile(new URL(f,import.meta.url),'utf8');
      await tx.query('SAVEPOINT qa_cand');
      try{ await tx.query(q); await tx.query('RELEASE SAVEPOINT qa_cand'); }
      catch(e:any){ await tx.query('ROLLBACK TO SAVEPOINT qa_cand'); const m=String(e?.message||e); if(!/already exists|duplicate|ALREADY_EXISTS/i.test(m)) throw e; }
    }
    await tx.query(`DO $$ BEGIN
      CREATE ROLE g16_writer LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;`);
    await tx.query('GRANT ozzyl_g16_executor TO g16_writer WITH INHERIT TRUE');
    await tx.query('GRANT USAGE ON SCHEMA public TO g16_writer');
  });
  await admin.query(await readFile(new URL('../sql/review/a00_g16_location_custody_readability_UNNUMBERED.sql',import.meta.url),'utf8'));
  await pass('RLS and dedicated executor privileges',async()=>{
    const q=await admin.query(`SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class
      WHERE relname=ANY($1::text[])`,[['branches','branch_memberships','inventory_locations',
      'location_stock','branch_transfers','location_stock_events']]);
    assert.equal(q.rows.length,6);assert.ok(q.rows.every(r=>r.relrowsecurity&&r.relforcerowsecurity));
    const roles=await admin.query(`SELECT
      has_table_privilege('ozzyl_app','branch_memberships','UPDATE') AS app_grant,
      has_table_privilege('ozzyl_app','location_stock','UPDATE') AS app_stock,
      has_table_privilege('g16_writer','location_stock','UPDATE') AS g16_stock,
      has_table_privilege('g16_writer','invoice_payments','UPDATE') AS finance_write`);
    assert.equal(roles.rows[0].app_grant,false);
    assert.equal(roles.rows[0].app_stock,false);
    assert.equal(roles.rows[0].g16_stock,true);
    assert.equal(roles.rows[0].finance_write,false);
  });
  await pass('electronics trigger reader is column-restricted and FORCE-RLS guarded',async()=>{
    const tables=await admin.query<{profiles:string|null;units:string|null}>(`
      SELECT to_regclass('public.electronics_product_profiles')::text AS profiles,
        to_regclass('public.electronics_serial_units')::text AS units`);
    assert.equal(tables.rows[0].profiles===null,tables.rows[0].units===null);
    if(tables.rows[0].profiles){
      const privileges=await admin.query<{
        profile:boolean;unitState:boolean;serialNumber:boolean;serialKey:boolean
      }>(`SELECT
        has_column_privilege('g16_writer','public.electronics_product_profiles',
          'serial_tracking_enabled','SELECT') AS profile,
        has_column_privilege('g16_writer','public.electronics_serial_units',
          'state','SELECT') AS "unitState",
        has_column_privilege('g16_writer','public.electronics_serial_units',
          'serial_number','SELECT') AS "serialNumber",
        has_column_privilege('g16_writer','public.electronics_serial_units',
          'serial_key','SELECT') AS "serialKey"`);
      assert.deepEqual(privileges.rows[0],
        {profile:true,unitState:true,serialNumber:false,serialKey:false});
      const rls=await admin.query<{relname:string;relrowsecurity:boolean;relforcerowsecurity:boolean}>(`
        SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class
        WHERE oid IN('public.electronics_product_profiles'::regclass,
          'public.electronics_serial_units'::regclass)`);
      assert.equal(rls.rows.length,2);
      assert.ok(rls.rows.every(r=>r.relrowsecurity&&r.relforcerowsecurity));
    }
  });
  for(const [i,id] of [ownerId,cashierId,ownerB,sourceOnlyId,destOnlyId].entries()){
    await admin.query(`INSERT INTO users(id,email,display_name,password_hash)
      VALUES($1,$2,$3,$4)`,[id,'g16qa'+i+'@example.invalid','QA '+i,'fixture']);
    await admin.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
      VALUES($1,$2,now()+interval '1 day')`,['fixture-'+id,id]);
  }
  await admin.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until)
    VALUES($1,$3,'Shop A',$4,now()+interval '30 days'),
          ($2,$5,'Shop B',$6,now()+interval '30 days')`,
    [shopId,shopB,'g16a-'+testKey(),ownerId,'g16b-'+testKey(),ownerB]);
  await admin.query(`INSERT INTO memberships(shop_id,user_id,role,active)
    VALUES($1,$3,'OWNER',true),($1,$4,'CASHIER',true),($2,$5,'OWNER',true),
      ($1,$6,'CASHIER',true),($1,$7,'CASHIER',true)`,
    [shopId,shopB,ownerId,cashierId,ownerB,sourceOnlyId,destOnlyId]);
  await admin.query(`INSERT INTO catalog_products(
    shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces)
    VALUES($1,$2,'QA SKU',100,true,true,100,20),
          ($3,$4,'Foreign SKU',100,true,true,99,0),
          ($1,$5,'Independent Custody SKU',100,true,true,6,0)`,
    [shopId,productId,shopB,foreignProductId,custodyProductId]);
  await pass('branch identity and cross-shop RLS',async()=>{
    sourceBranch=(await scopedG16Tx(shopId,tx=>authority.g16CreateBranchTx(
      tx,owner,testKey(),{code:'MAIN',name:'Main branch'}))).branchId;
    destBranch=(await scopedG16Tx(shopId,tx=>authority.g16CreateBranchTx(
      tx,owner,testKey(),{code:'OTHER',name:'Other branch'}))).branchId;
    await scopedG16Tx(shopB,tx=>authority.g16CreateBranchTx(
      tx,other,testKey(),{code:'MAIN',name:'Other shop main'}));
    await scopedApp(shopId,async tx=>{
      assert.equal((await tx.query('SELECT id FROM branches')).rowCount,2);
      assert.equal((await tx.query('SELECT id FROM branches WHERE shop_id=$1',[shopB])).rowCount,0);
    });
  });
  await pass('location, quarantine, cross-shop FK',async()=>{
    source=(await scopedG16Tx(shopId,tx=>authority.g16CreateLocationTx(
      tx,owner,testKey(),{branchId:sourceBranch,code:'MAIN-SALE',
        name:'Main saleable',kind:'SALEABLE'}))).locationId;
    destination=(await scopedG16Tx(shopId,tx=>authority.g16CreateLocationTx(
      tx,owner,testKey(),{branchId:destBranch,code:'OTHER-SALE',
        name:'Other saleable',kind:'SALEABLE'}))).locationId;
    quarantine=(await scopedG16Tx(shopId,tx=>authority.g16CreateLocationTx(
      tx,owner,testKey(),{branchId:destBranch,code:'OTHER-QUARANTINE',
        name:'Quarantine bay',kind:'QUARANTINE'}))).locationId;
    await assert.rejects(scopedG16Tx(shopB,tx=>authority.g16CreateLocationTx(
      tx,other,testKey(),{branchId:sourceBranch,code:'WRONG',name:'Foreign location',
        kind:'SALEABLE'})),hasCode('G16_BRANCH_GRANT_REQUIRED'));
  });
  await pass('owner-only branch stock and financial report SQL executes',async()=>{
    const ownerReport=await scopedApp(shopId,tx=>reports.g16BranchSummaryTx(
      tx,owner,sourceBranch));
    assert.equal(ownerReport.branch.id,sourceBranch);
    assert.equal(ownerReport.financeVisibility,'OWNER');
    assert.ok(ownerReport.finance,'Combined candidate must expose source-attributed Finance');
    assert.equal(ownerReport.authority.certified,false,'SHADOW must remain uncertified');
    assert.match(ownerReport.reportingNote,/historical NULL branch/);
  });
  await pass('grant, revoke, immutable history and replay',async()=>{
    await assert.rejects(scopedApp(shopId,tx=>authority.g16StockByLocationTx(
      tx,cashier,source)),hasCode('G16_BRANCH_GRANT_REQUIRED'));
    await scopedG16Tx(shopId,tx=>authority.g16GrantTx(tx,owner,testKey(),
      {branchId:sourceBranch,userId:cashierId,active:true,expectedRevision:0}));
    await scopedG16Tx(shopId,tx=>authority.g16GrantTx(tx,owner,testKey(),
      {branchId:destBranch,userId:cashierId,active:true,expectedRevision:0}));
    const k=testKey(),body={branchId:destBranch,userId:cashierId,
      active:false,expectedRevision:1};
    await scopedG16Tx(shopId,tx=>authority.g16GrantTx(tx,owner,k,body));
    const replay=await scopedG16Tx(shopId,tx=>authority.g16GrantTx(tx,owner,k,body));
    assert.equal(replay.replayed,true);
    await assert.rejects(scopedG16Tx(shopId,tx=>authority.g16GrantTx(
      tx,owner,k,{...body,active:true})),hasCode('G16_IDEMPOTENCY_MISMATCH'));
    await assert.rejects(scopedApp(shopId,tx=>authority.g16StockByLocationTx(
      tx,cashier,destination)),hasCode('G16_BRANCH_GRANT_REQUIRED'));
    await scopedG16Tx(shopId,tx=>authority.g16GrantTx(tx,owner,testKey(),
      {branchId:destBranch,userId:cashierId,active:true,expectedRevision:2}));
    const audit=await admin.query(`SELECT count(*)::int AS count FROM g16_branch_access_events
      WHERE shop_id=$1 AND action='GRANT'`,[shopId]);
    assert.equal(audit.rows[0].count,3);
  });
  await pass('owner-only revisioned grants read is tenant-scoped and revocation-safe',async()=>{
    const sourceGrants=await scopedApp(shopId,tx=>authority.g16ListGrantsTx(
      tx,owner,sourceBranch));
    assert.equal(sourceGrants.branchId,sourceBranch);
    assert.deepEqual(sourceGrants.grants,[{userId:cashierId,active:true,revision:'1'}]);
    const destGrants=await scopedApp(shopId,tx=>authority.g16ListGrantsTx(
      tx,owner,destBranch));
    assert.deepEqual(destGrants.grants,[{userId:cashierId,active:true,revision:'3'}]);
    await assert.rejects(scopedApp(shopId,tx=>authority.g16ListGrantsTx(
      tx,cashier,sourceBranch)),hasCode('G16_OWNER_ONLY'));
    await assert.rejects(scopedApp(shopB,tx=>authority.g16ListGrantsTx(
      tx,other,sourceBranch)),hasCode('G16_BRANCH_GRANT_REQUIRED'));
    await scopedApp(shopB,async tx=>{
      const foreign=await tx.query('SELECT user_id FROM branch_memberships WHERE shop_id=$1',
        [shopId]);
      assert.equal(foreign.rowCount,0);
    });
  });
  await pass('unproven cutover and inactive transfer denied',async()=>{
    const unproven={shopId,writerFenceConfirmed:true,authorityEpoch:1,
      sourceEventWatermark:'synthetic-source-watermark-001',
      physicalCountEvidenceDigest:'synthetic-count-digest-001',
      products:[{shopId,productId,tracked:true,
        legacyPhysicalBase:100,legacyReservedBase:20,
        locationCounts:[{shopId,locationId:source,
          kind:'SALEABLE' as const,countedPhysicalBase:100,verified:true}],
        openReservations:[]}]};
    await assert.rejects(scopedG16Tx(shopId,tx=>authority.g16StageCutoverTx(
      tx,owner,testKey(),unproven)),hasCode('G16_OPENING_RESERVED_MISMATCH'));
    await assert.rejects(scopedG16Tx(shopId,tx=>transfers.g16RequestTransferTx(
      tx,cashier,testKey(),{sourceLocationId:source,destinationLocationId:destination,
        reason:'No authority active',lines:[{productId,requestedBase:1}]})),
      hasCode('G16_AUTHORITY_NOT_ACTIVE'));
  });
  // Independent custodians intentionally have only one branch grant each.
  await scopedG16Tx(shopId,tx=>authority.g16GrantTx(tx,owner,testKey(),
    {branchId:sourceBranch,userId:sourceOnlyId,active:true,expectedRevision:0}));
  await scopedG16Tx(shopId,tx=>authority.g16GrantTx(tx,owner,testKey(),
    {branchId:destBranch,userId:destOnlyId,active:true,expectedRevision:0}));
  // Isolated PG18 simulation of independent A00 approval only.
  // There is no production route which performs this operation.
  await scopedAdmin(shopId,async tx=>{
    await tx.query(`INSERT INTO g16_shop_authority(
      shop_id,mode,epoch,source_watermark,count_digest,approved_by,approved_at)
      VALUES($1,'ACTIVE',1,'qa-only-watermark','qa-count-digest',$2,now())`,
      [shopId,ownerId]);
    await tx.query(`INSERT INTO location_stock(
      shop_id,location_id,product_id,physical_base,reserved_base)
      VALUES($1,$2,$4,100,20),($1,$3,$4,0,0),($1,$5,$4,0,0)`,
      [shopId,source,destination,productId,quarantine]);
    await tx.query(`INSERT INTO location_stock(
      shop_id,location_id,product_id,physical_base,reserved_base)
      VALUES($1,$2,$4,6,0),($1,$3,$4,0,0)`,
      [shopId,source,destination,custodyProductId]);
  });
  await pass('legacy checkout cannot touch ACTIVE source of truth',async()=>{
    await assert.rejects(scopedApp(shopId,tx=>tx.query(`UPDATE catalog_products
      SET stock_on_hand=stock_on_hand-1 WHERE shop_id=$1 AND id=$2`,
      [shopId,productId])),hasCode('G16_LEGACY_STOCK_WRITER_FENCED'));
    const r=await admin.query('SELECT stock_on_hand FROM catalog_products WHERE id=$1',[productId]);
    assert.equal(Number(r.rows[0].stock_on_hand),100);
  });
  await pass('MUS pack legacy adapter is fenced on ACTIVE stock authority (real PG18)',async()=>{
    const {assertPhysicalPackWriterSafeTx}=await import('../src/commerce/mus03-pack-safety.js');
    await assert.rejects(scopedApp(shopId,tx=>
      assertPhysicalPackWriterSafeTx(tx,shopId,productId)),
    hasCode('PACK_G16_LOCATION_WRITER_REQUIRED'));
    const untouched=await admin.query(`SELECT stock_on_hand,reserved_pieces
      FROM catalog_products WHERE shop_id=$1 AND id=$2`,[shopId,productId]);
    assert.equal(String(untouched.rows[0].stock_on_hand),'100');
    assert.equal(String(untouched.rows[0].reserved_pieces),'20');
  });
  await pass('source-only cashier can request across branch without destination grant',async()=>{
    const requested=await scopedG16Tx(shopId,tx=>transfers.g16RequestTransferTx(
      tx,sourceOnly,testKey(),{sourceLocationId:source,destinationLocationId:destination,
        reason:'Independent source branch request',lines:[{productId,requestedBase:1}]}));
    const listing=await scopedApp(shopId,tx=>transfers.g16TransfersTx(tx,sourceOnly));
    assert.ok((listing.transfers as {id:string}[]).some(x=>x.id===requested.transferId));
    const detail=await scopedApp(shopId,tx=>transfers.g16TransferDetailTx(
      tx,sourceOnly,requested.transferId));
    assert.equal(detail.canDispatch,true);
    assert.equal(detail.canReceive,false);
    assert.equal(detail.canRecoverOrigin,true);
    const directory=await scopedApp(shopId,tx=>authority.g16ListLocationsTx(tx,sourceOnly));
    assert.equal((directory.locations as {id:string}[]).some(x=>x.id===destination),false,
      'Other branch must not leak into physical stock location view');
    assert.ok(directory.transferDestinations.some(x=>x.id===destination),
      'Minimal transfer destination metadata must support source-only cashier');
    assert.equal(directory.transferDestinations.some(x=>x.id===quarantine),false,
      'Quarantine locations must never be offered as transfer destinations');
    await assert.rejects(scopedApp(shopId,tx=>authority.g16StockByLocationTx(
      tx,sourceOnly,destination)),hasCode('G16_BRANCH_GRANT_REQUIRED'));
    await scopedG16Tx(shopId,tx=>transfers.g16CancelTransferTx(
      tx,owner,testKey(),requested.transferId,{expectedRevision:requested.revision,
        reason:'Synthetic standalone request cancelled'}));
  });
  await pass('independent source dispatch and destination partial receipt conserve exact original stock',async()=>{
    // This SKU is isolated from later checkout/warehouse fixtures. Verify two
    // different real cashier grants can close the original physical custody.
    const requested=await scopedG16Tx(shopId,tx=>transfers.g16RequestTransferTx(
      tx,sourceOnly,testKey(),{sourceLocationId:source,destinationLocationId:destination,
        reason:'Two independent custodians verify physical handover',
        lines:[{productId:custodyProductId,requestedBase:4}]}));
    const original=await scopedApp(shopId,tx=>
      transfers.g16TransferDetailTx(tx,sourceOnly,requested.transferId));
    const custodyLine=original.lines[0].id;
    const approved=await scopedG16Tx(shopId,tx=>transfers.g16ApproveTransferTx(
      tx,owner,testKey(),requested.transferId,{expectedRevision:requested.revision,
        lines:[{lineId:custodyLine,approvedBase:4}]}));
    await assert.rejects(scopedG16Tx(shopId,tx=>transfers.g16DispatchTransferTx(
      tx,destOnly,testKey(),requested.transferId,{expectedRevision:approved.revision,
        lines:[{lineId:custodyLine,dispatchBase:1}]})),hasCode('G16_BRANCH_GRANT_REQUIRED'));
    const dispatchKey=testKey(),dispatchBody={expectedRevision:approved.revision,
      lines:[{lineId:custodyLine,dispatchBase:4}]};
    const dispatched=await scopedG16Tx(shopId,tx=>transfers.g16DispatchTransferTx(
      tx,sourceOnly,dispatchKey,requested.transferId,dispatchBody));
    assert.equal(dispatched.status,'DISPATCHED');
    const dispatchAgain=await scopedG16Tx(shopId,tx=>transfers.g16DispatchTransferTx(
      tx,sourceOnly,dispatchKey,requested.transferId,dispatchBody));
    assert.equal(dispatchAgain.replayed,true);
    let positions=await admin.query<{location_id:string;physical_base:string}>(`
      SELECT location_id,physical_base::text FROM location_stock
      WHERE shop_id=$1 AND product_id=$2`,[shopId,custodyProductId]);
    assert.equal(positions.rows.find(x=>x.location_id===source)?.physical_base,'2');
    assert.equal(positions.rows.find(x=>x.location_id===destination)?.physical_base,'0');
    await assert.rejects(scopedG16Tx(shopId,tx=>transfers.g16ReceiveTransferTx(
      tx,sourceOnly,testKey(),requested.transferId,{
        expectedRevision:dispatched.revision,
        lines:[{lineId:custodyLine,acceptedBase:1,quarantinedBase:0,lostBase:0,returnedBase:0}],
        inspectionEvidence:'Unauthorized source cannot accept destination goods'
      })),hasCode('G16_BRANCH_GRANT_REQUIRED'));
    const receiptKey=testKey(),receiptBody={expectedRevision:dispatched.revision,
      lines:[{lineId:custodyLine,acceptedBase:3,quarantinedBase:0,lostBase:0,returnedBase:1}],
      inspectionEvidence:'Three received, one separately returned to source'};
    const received=await scopedG16Tx(shopId,tx=>transfers.g16ReceiveTransferTx(
      tx,destOnly,receiptKey,requested.transferId,receiptBody));
    assert.equal(received.status,'PARTIALLY_RECEIVED');
    const receiveAgain=await scopedG16Tx(shopId,tx=>transfers.g16ReceiveTransferTx(
      tx,destOnly,receiptKey,requested.transferId,receiptBody));
    assert.equal(receiveAgain.replayed,true);
    const custody=await scopedApp(shopId,tx=>
      transfers.g16TransferDetailTx(tx,sourceOnly,requested.transferId));
    assert.equal(custody.lines[0].returnInTransitBase,1);
    assert.equal(custody.lines[0].forwardInTransitBase,0);
    const origin=await scopedG16Tx(shopId,tx=>transfers.g16ReceiveReturnAtOriginTx(
      tx,sourceOnly,testKey(),requested.transferId,{expectedRevision:received.revision,
        inspectionEvidence:'Original source physically recounted the returned item',
        lines:[{lineId:custodyLine,receivedBackBase:1}]}));
    assert.equal(origin.status,'RECEIVED');
    positions=await admin.query<{location_id:string;physical_base:string}>(`
      SELECT location_id,physical_base::text FROM location_stock
      WHERE shop_id=$1 AND product_id=$2`,[shopId,custodyProductId]);
    assert.equal(positions.rows.find(x=>x.location_id===source)?.physical_base,'3');
    assert.equal(positions.rows.find(x=>x.location_id===destination)?.physical_base,'3');
    const global=await admin.query<{stock_on_hand:string;reserved_pieces:string}>(`
      SELECT stock_on_hand::text,reserved_pieces::text FROM catalog_products
      WHERE shop_id=$1 AND id=$2`,[shopId,custodyProductId]);
    assert.deepEqual(global.rows[0],{stock_on_hand:'6',reserved_pieces:'0'});
    const movements=await admin.query<{source_kind:string;qty:string}>(`
      SELECT source_kind,delta_physical_base::text AS qty FROM location_stock_events
      WHERE shop_id=$1 AND product_id=$2`,[shopId,custodyProductId]);
    assert.deepEqual(movements.rows.map(x=>x.qty).sort(),['-4','1','3']);
  });
  await pass('request, self-approval restriction, approved qty',async()=>{
    const r=await scopedG16Tx(shopId,tx=>transfers.g16RequestTransferTx(
      tx,cashier,testKey(),{sourceLocationId:source,destinationLocationId:destination,
        reason:'Move 80 to second branch',lines:[{productId,requestedBase:90}]}));
    transferId=r.transferId;revision=r.revision;
    const details=await scopedApp(shopId,tx=>transfers.g16TransferDetailTx(tx,cashier,transferId));
    lineId=details.lines[0].id;
    await assert.rejects(scopedG16Tx(shopId,tx=>transfers.g16ApproveTransferTx(
      tx,cashier,testKey(),transferId,{expectedRevision:revision,
        lines:[{lineId,approvedBase:90}]})),hasCode('G16_OWNER_ONLY'));
    const approved=await scopedG16Tx(shopId,tx=>transfers.g16ApproveTransferTx(
      tx,owner,testKey(),transferId,{expectedRevision:revision,
        lines:[{lineId,approvedBase:90}]}));
    revision=approved.revision;
  });
  await pass('inconsistent location balance fails closed and rolls back transfer',async()=>{
    const before=await admin.query<{count:string}>(`SELECT count(*)::text AS count
      FROM location_stock_events WHERE shop_id=$1`,[shopId]);
    await scopedAdmin(shopId,tx=>tx.query(`UPDATE location_stock
      SET physical_base=physical_base-1 WHERE shop_id=$1 AND location_id=$2
      AND product_id=$3`,[shopId,source,productId]));
    try{
      await assert.rejects(scopedG16Tx(shopId,tx=>transfers.g16DispatchTransferTx(
        tx,cashier,testKey(),transferId,{expectedRevision:revision,
          lines:[{lineId,dispatchBase:1}]})),
        hasCode('G16_SHOP_LOCATION_CONSERVATION_MISMATCH'));
      const events=await admin.query<{count:string}>(`SELECT count(*)::text AS count
        FROM location_stock_events WHERE shop_id=$1`,[shopId]);
      assert.equal(events.rows[0].count,before.rows[0].count,
        'failed transfer must append no movement');
    }finally{
      await scopedAdmin(shopId,tx=>tx.query(`UPDATE location_stock
        SET physical_base=physical_base+1 WHERE shop_id=$1 AND location_id=$2
        AND product_id=$3`,[shopId,source,productId]));
    }
  });
  await pass('reserved inventory prevents over-dispatch and negative stock',async()=>{
    await assert.rejects(scopedG16Tx(shopId,tx=>transfers.g16DispatchTransferTx(
      tx,cashier,testKey(),transferId,{expectedRevision:revision,
        lines:[{lineId,dispatchBase:90}]})),
      hasCode('G16_RESERVED_OR_INSUFFICIENT_STOCK'));
    const r=await admin.query('SELECT physical_base FROM location_stock WHERE shop_id=$1 AND location_id=$2 AND product_id=$3',[shopId,source,productId]);
    assert.equal(Number(r.rows[0].physical_base),100);
  });
  const dispatchReplayKey=testKey();
  const dispatchReplayBody={expectedRevision:revision,lines:[{lineId,dispatchBase:80}]};
  await pass('dispatch 80, in-transit conserved',async()=>{
    const r=await scopedG16Tx(shopId,tx=>transfers.g16DispatchTransferTx(
      tx,cashier,dispatchReplayKey,transferId,dispatchReplayBody));
    const replay=await scopedG16Tx(shopId,tx=>transfers.g16DispatchTransferTx(
      tx,cashier,dispatchReplayKey,transferId,dispatchReplayBody));
    assert.deepEqual(replay,{...r,replayed:true});
    revision=r.revision;
    const d=await scopedApp(shopId,tx=>transfers.g16TransferDetailTx(tx,cashier,transferId));
    assert.equal(d.lines[0].inTransitBase,80);
    const onHand=await admin.query('SELECT stock_on_hand FROM catalog_products WHERE id=$1',[productId]);
    assert.equal(Number(onHand.rows[0].stock_on_hand),100);
  });
  await pass('destination-only cashier sees incoming receipt, not source dispatch',async()=>{
    const list=await scopedApp(shopId,tx=>transfers.g16TransfersTx(tx,destOnly));
    assert.ok((list.transfers as {id:string}[]).some(x=>x.id===transferId));
    assert.equal((list.originRecoveries as {id:string}[]).some(x=>x.id===transferId),false);
    const detail=await scopedApp(shopId,tx=>transfers.g16TransferDetailTx(tx,destOnly,transferId));
    assert.equal(detail.canReceive,true);
    assert.equal(detail.canDispatch,false);
    assert.equal(detail.canRecoverOrigin,false);
    await assert.rejects(scopedG16Tx(shopId,tx=>transfers.g16DispatchTransferTx(
      tx,destOnly,testKey(),transferId,{expectedRevision:revision,
        lines:[{lineId,dispatchBase:1}]})),hasCode('G16_BRANCH_GRANT_REQUIRED'));
    await assert.rejects(scopedApp(shopId,tx=>authority.g16StockByLocationTx(
      tx,destOnly,source)),hasCode('G16_BRANCH_GRANT_REQUIRED'));
  });
  const receiptReplayKey=testKey();
  const receiptReplayBody={expectedRevision:revision,
    lines:[{lineId,acceptedBase:40,quarantinedBase:10,lostBase:0,returnedBase:5}],
    quarantineLocationId:quarantine,inspectionEvidence:'Synthetic 55 physical units inspected'};
  await pass('destination-only cashier posts atomic partial receipt and replays once',async()=>{
    const r=await scopedG16Tx(shopId,tx=>transfers.g16ReceiveTransferTx(
      tx,destOnly,receiptReplayKey,transferId,receiptReplayBody));
    const replay=await scopedG16Tx(shopId,tx=>transfers.g16ReceiveTransferTx(
      tx,destOnly,receiptReplayKey,transferId,receiptReplayBody));
    assert.deepEqual(replay,{...r,replayed:true});
    revision=r.revision;
    const d=await scopedApp(shopId,tx=>transfers.g16TransferDetailTx(tx,cashier,transferId));
    assert.equal(d.lines[0].forwardInTransitBase,25);
    assert.equal(d.lines[0].returnInTransitBase,5);
    assert.equal(d.lines[0].inTransitBase,30);
    const r2=await admin.query(`SELECT coalesce(sum(physical_base),0)::int AS physical
      FROM location_stock WHERE shop_id=$1 AND product_id=$2`,[shopId,productId]);
    assert.equal(r2.rows[0].physical+30,100);
    const sourceBalance=await admin.query(`SELECT physical_base FROM location_stock
      WHERE shop_id=$1 AND location_id=$2 AND product_id=$3`,[shopId,source,productId]);
    assert.equal(Number(sourceBalance.rows[0].physical_base),20,
      'destination cannot credit origin before physical receipt');
  });
  const reverseReplayKey=testKey();
  const reverseReplayBody={expectedRevision:revision,
    inspectionEvidence:'Three of five return units physically counted',
    lines:[{lineId,receivedBackBase:3}]};
  await pass('origin return requires independent physical receipt and supports partial',async()=>{
    await assert.rejects(scopedG16Tx(shopId,tx=>transfers.g16ReceiveReturnAtOriginTx(
      tx,cashier,testKey(),transferId,{expectedRevision:revision,
        inspectionEvidence:'Origin physical inspection documented',
        lines:[{lineId,receivedBackBase:6}]})),hasCode('G16_OVER_RETURN_RECEIPT'));
    const restored=await scopedG16Tx(shopId,tx=>transfers.g16ReceiveReturnAtOriginTx(
      tx,cashier,reverseReplayKey,transferId,reverseReplayBody));
    const retry=await scopedG16Tx(shopId,tx=>transfers.g16ReceiveReturnAtOriginTx(
      tx,cashier,reverseReplayKey,transferId,reverseReplayBody));
    assert.deepEqual(retry,{...restored,replayed:true});
    revision=restored.revision;
    const d=await scopedApp(shopId,tx=>transfers.g16TransferDetailTx(tx,cashier,transferId));
    assert.equal(d.lines[0].forwardInTransitBase,25);
    assert.equal(d.lines[0].returnInTransitBase,2);
    assert.equal(d.lines[0].inTransitBase,27);
    const sourceBalance=await admin.query(`SELECT physical_base FROM location_stock
      WHERE shop_id=$1 AND location_id=$2 AND product_id=$3`,[shopId,source,productId]);
    assert.equal(Number(sourceBalance.rows[0].physical_base),23);
  });
  await pass('over-receipt and cross-shop RLS blocked',async()=>{
    await assert.rejects(scopedG16Tx(shopId,tx=>transfers.g16ReceiveTransferTx(
      tx,cashier,testKey(),transferId,{
        expectedRevision:revision,inspectionEvidence:'Synthetic duplicate receipt',
        lines:[{lineId,acceptedBase:26,quarantinedBase:0,lostBase:0,returnedBase:0}]})),
      hasCode('G16_OVER_RECEIPT'));
    await assert.rejects(scopedG16Tx(shopB,tx=>transfers.g16TransferDetailTx(
      tx,other,transferId)),hasCode('G16_TRANSFER_NOT_FOUND'));
  });
  await pass('revoked cashier cannot perform new receipt',async()=>{
    await scopedG16Tx(shopId,tx=>authority.g16GrantTx(tx,owner,testKey(),
      {branchId:destBranch,userId:cashierId,active:false,expectedRevision:3}));
    await assert.rejects(scopedG16Tx(shopId,tx=>transfers.g16ReceiveTransferTx(
      tx,cashier,testKey(),transferId,{
        expectedRevision:revision,inspectionEvidence:'After permission revoked',
        lines:[{lineId,acceptedBase:1,quarantinedBase:0,lostBase:0,returnedBase:0}]})),
      hasCode('G16_BRANCH_GRANT_REQUIRED'));
    // Losing the destination grant must not prevent replay of a previously
    // committed SOURCE dispatch, nor let the recipient bypass its revoked grant.
    const before=await admin.query('SELECT COUNT(*)::int AS n FROM location_stock_events WHERE shop_id=$1',[shopId]);
    const dispatchReplay=await scopedG16Tx(shopId,tx=>transfers.g16DispatchTransferTx(
      tx,cashier,dispatchReplayKey,transferId,dispatchReplayBody));
    assert.equal(dispatchReplay.replayed,true);
    await scopedG16Tx(shopId,tx=>authority.g16GrantTx(tx,owner,testKey(),
      {branchId:destBranch,userId:destOnlyId,active:false,expectedRevision:1}));
    await assert.rejects(scopedG16Tx(shopId,tx=>transfers.g16ReceiveTransferTx(
      tx,destOnly,receiptReplayKey,transferId,receiptReplayBody)),hasCode('G16_BRANCH_GRANT_REQUIRED'));
    const after=await admin.query('SELECT COUNT(*)::int AS n FROM location_stock_events WHERE shop_id=$1',[shopId]);
    assert.equal(after.rows[0].n,before.rows[0].n);
  });
  await pass('owner loss creates canonical shop movement once',async()=>{
    const r=await scopedG16Tx(shopId,tx=>transfers.g16ReceiveTransferTx(
      tx,owner,testKey(),transferId,{
        expectedRevision:revision,inspectionEvidence:'Verified five units irrecoverably lost',
        lines:[{lineId,acceptedBase:20,quarantinedBase:0,lostBase:5,returnedBase:0}]}));
    revision=r.revision;
    const moved=await admin.query(`SELECT kind,delta_pieces FROM stock_movements
      WHERE shop_id=$1 AND product_id=$2 AND kind='OUT'`,[shopId,productId]);
    assert.equal(moved.rows.length,1);
    assert.equal(Number(moved.rows[0].delta_pieces),-5);
    const cat=await admin.query('SELECT stock_on_hand FROM catalog_products WHERE id=$1',[productId]);
    assert.equal(Number(cat.rows[0].stock_on_hand),95);
  });
  await pass('reverse transit only closes on final source receipt',async()=>{
    const d=await scopedG16Tx(shopId,tx=>transfers.g16ReceiveReturnAtOriginTx(
      tx,owner,testKey(),transferId,{expectedRevision:revision,
        inspectionEvidence:'Remaining two returns verified on original shelf',
        lines:[{lineId,receivedBackBase:2}]}));
    revision=d.revision;
    const details=await scopedApp(shopId,tx=>transfers.g16TransferDetailTx(tx,owner,transferId));
    assert.equal(details.lines[0].returnInTransitBase,0);
    assert.equal(details.lines[0].inTransitBase,0);
    const stock=await admin.query(`SELECT coalesce(sum(physical_base),0)::int AS physical
      FROM location_stock WHERE shop_id=$1 AND product_id=$2`,[shopId,productId]);
    assert.equal(stock.rows[0].physical,95);
  });
  await pass('owner shortage reconciliation preserves approved evidence',async()=>{
    const reconciled=await scopedG16Tx(shopId,tx=>transfers.g16ReconcileShortageTx(
      tx,owner,testKey(),transferId,{expectedRevision:revision,
        reason:'Source has insufficient free stock; physical remaining fully accounted'}));
    assert.equal(reconciled.status,'RECONCILIATION_REQUIRED');
    assert.equal(reconciled.undeliveredApprovedBase,10);
    revision=reconciled.revision;
    const lines=await admin.query(`SELECT approved_base,dispatched_base FROM branch_transfer_lines
      WHERE shop_id=$1 AND transfer_id=$2`,[shopId,transferId]);
    assert.equal(Number(lines.rows[0].approved_base),90);
    assert.equal(Number(lines.rows[0].dispatched_base),80);
  });
  await pass('terminal receipt rollback does not duplicate stock',async()=>{
    const b=await admin.query(`SELECT count(*)::int AS c FROM location_stock_events
      WHERE shop_id=$1`,[shopId]);
    await assert.rejects(scopedG16Tx(shopId,tx=>transfers.g16ReceiveTransferTx(
      tx,owner,testKey(),transferId,{
        expectedRevision:revision,inspectionEvidence:'Already completed',
        lines:[{lineId,acceptedBase:1,quarantinedBase:0,lostBase:0,returnedBase:0}]})),
      hasCode('G16_NOT_DISPATCHED'));
    const a=await admin.query(`SELECT count(*)::int AS c FROM location_stock_events
      WHERE shop_id=$1`,[shopId]);
    assert.equal(a.rows[0].c,b.rows[0].c);
  });
  await pass('other shop still uses original single-branch writer',async()=>{
    const r=await scopedApp(shopB,tx=>tx.query(`UPDATE catalog_products
      SET stock_on_hand=stock_on_hand-1 WHERE shop_id=$1 AND id=$2
      RETURNING stock_on_hand`,[shopB,foreignProductId]));
    assert.equal(Number(r.rows[0].stock_on_hand),98);
  });
  await pass('concurrent dispatches cannot double-sell stock or go negative',async()=>{
    const productConcurrent=randomUUID();
    await scopedAdmin(shopId,async tx=>{
      const active=await tx.query("SELECT mode FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE' FOR UPDATE",[shopId]);
      if(active.rowCount)await tx.query("UPDATE g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1 AND mode='ACTIVE'",[shopId]);
      try{
        await tx.query(`INSERT INTO catalog_products(
          shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces)
          VALUES($1,$2,'Concurrent QA SKU',100,true,true,60,0)`,
          [shopId,productConcurrent]);
        await tx.query(`INSERT INTO location_stock(
          shop_id,location_id,product_id,physical_base,reserved_base)
          VALUES($1,$2,$4,60,0),($1,$3,$4,0,0)`,
          [shopId,source,destination,productConcurrent]);
        await tx.query(`INSERT INTO location_stock_events(
          shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,
          after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
          VALUES($1,$2,$3,'CUTOVER',$4,0,60,60,0,0,0,$5)`,
          [shopId,source,productConcurrent,randomUUID(),ownerId]);
      }finally{
        if(active.rowCount)await tx.query("UPDATE g16_shop_authority SET mode='ACTIVE' WHERE shop_id=$1 AND mode='SHADOW'",[shopId]);
      }
    });
    await scopedG16Tx(shopId,tx=>authority.g16GrantTx(tx,owner,testKey(),
      {branchId:destBranch,userId:cashierId,active:true,expectedRevision:4}));
    const transferIds:string[]=[];
    const lineIds:string[]=[];
    for(let i=0;i<2;i++){
      const created=await scopedG16Tx(shopId,tx=>transfers.g16RequestTransferTx(
        tx,cashier,testKey(),{sourceLocationId:source,destinationLocationId:destination,
          reason:'Concurrent dispatch conservation QA',
          lines:[{productId:productConcurrent,requestedBase:40}]}));
      const detail=await scopedApp(shopId,tx=>transfers.g16TransferDetailTx(
        tx,cashier,created.transferId));
      await scopedG16Tx(shopId,tx=>transfers.g16ApproveTransferTx(
        tx,owner,testKey(),created.transferId,{expectedRevision:created.revision,
          lines:[{lineId:detail.lines[0].id,approvedBase:40}]}));
      transferIds.push(created.transferId);
      lineIds.push(detail.lines[0].id);
    }
    const results=await Promise.allSettled(transferIds.map((id,i)=>
      scopedG16Tx(shopId,tx=>transfers.g16DispatchTransferTx(
        tx,cashier,testKey(),id,{expectedRevision:2,
          lines:[{lineId:lineIds[i],dispatchBase:40}]}))));
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(results.filter(r=>r.status==='rejected').length,1);
    const quantities=await admin.query(`SELECT l.location_id,l.physical_base,
      l.reserved_base,p.stock_on_hand
      FROM location_stock l JOIN catalog_products p ON p.shop_id=l.shop_id
        AND p.id=l.product_id
      WHERE l.shop_id=$1 AND l.product_id=$2`,[shopId,productConcurrent]);
    const physical=quantities.rows.reduce((sum,row)=>sum+Number(row.physical_base),0);
    const inTransit=await admin.query(`SELECT COALESCE(SUM(dispatched_base-
      accepted_base-quarantined_base-lost_base-returned_base),0)::int AS qty
      FROM branch_transfer_lines WHERE shop_id=$1 AND product_id=$2`,[shopId,productConcurrent]);
    assert.equal(physical,20);
    assert.equal(inTransit.rows[0].qty,40);
    assert.equal(physical+inTransit.rows[0].qty,60);
    assert.ok(quantities.rows.every(r=>r.physical_base>=r.reserved_base));
    assert.ok(quantities.rows.every(r=>Number(r.stock_on_hand)===60));
  });
  await pass('real legacy checkout stock engine racing warehouse dispatch is fenced and conserved',async()=>{
    const {applyReservationAwareImmediateSale}=await import('../src/order-stock-engine.js');
    const product=randomUUID(),invoiceLineId=randomUUID();
    await scopedAdmin(shopId,async tx=>{
      const active=await tx.query("SELECT mode FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE' FOR UPDATE",[shopId]);
      if(active.rowCount)await tx.query("UPDATE g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1 AND mode='ACTIVE'",[shopId]);
      try{
        await tx.query(`INSERT INTO catalog_products(
          shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces)
          VALUES($1,$2,'Checkout Transfer Race SKU',100,true,true,50,0)`,[shopId,product]);
        await tx.query(`INSERT INTO location_stock(
          shop_id,location_id,product_id,physical_base,reserved_base)
          VALUES($1,$2,$4,50,0),($1,$3,$4,0,0)`,[shopId,source,destination,product]);
        await tx.query(`INSERT INTO location_stock_events(
          shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,
          after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
          VALUES($1,$2,$3,'CUTOVER',$4,0,50,50,0,0,0,$5)`,[shopId,source,product,randomUUID(),ownerId]);
      }finally{
        if(active.rowCount)await tx.query("UPDATE g16_shop_authority SET mode='ACTIVE' WHERE shop_id=$1 AND mode='SHADOW'",[shopId]);
      }
    });
    const transfer=await scopedG16Tx(shopId,tx=>transfers.g16RequestTransferTx(
      tx,cashier,testKey(),{sourceLocationId:source,destinationLocationId:destination,
        reason:'Actual canonical checkout stock writer race',
        lines:[{productId:product,requestedBase:30}]}));
    const detail=await scopedApp(shopId,tx=>transfers.g16TransferDetailTx(
      tx,cashier,transfer.transferId));
    const approved=await scopedG16Tx(shopId,tx=>transfers.g16ApproveTransferTx(
      tx,owner,testKey(),transfer.transferId,{expectedRevision:transfer.revision,
        lines:[{lineId:detail.lines[0].id,approvedBase:30}]}));
    const outcomes=await Promise.allSettled([
      scopedApp(shopId,tx=>applyReservationAwareImmediateSale(tx,shopId,cashierId,[{
        productId:product,description:'Checkout Transfer Race SKU',
        quantity:'30',invoiceLineId
      }])),
      scopedG16Tx(shopId,tx=>transfers.g16DispatchTransferTx(
        tx,cashier,testKey(),transfer.transferId,{expectedRevision:approved.revision,
          lines:[{lineId:detail.lines[0].id,dispatchBase:30}]}))
    ]);
    assert.equal(outcomes[0].status,'rejected','ACTIVE checkout must not bypass location ledger');
    assert.ok(hasCode('G16_LEGACY_STOCK_WRITER_FENCED')(
      (outcomes[0] as PromiseRejectedResult).reason));
    assert.equal(outcomes[1].status,'fulfilled','transfer remains independently available');
    const counts=await admin.query(`SELECT
      (SELECT stock_on_hand FROM catalog_products WHERE shop_id=$1 AND id=$2) AS shop_total,
      (SELECT COALESCE(SUM(physical_base),0) FROM location_stock
        WHERE shop_id=$1 AND product_id=$2) AS at_locations,
      (SELECT COALESCE(SUM(dispatched_base-accepted_base-quarantined_base-lost_base-returned_base),0)
        FROM branch_transfer_lines WHERE shop_id=$1 AND product_id=$2) AS in_transit,
      (SELECT count(*) FROM stock_movements WHERE shop_id=$1 AND product_id=$2) AS movements`,
      [shopId,product]);
    assert.equal(String(counts.rows[0].shop_total),'50');
    assert.equal(BigInt(counts.rows[0].at_locations)+BigInt(counts.rows[0].in_transit),50n);
    assert.equal(String(counts.rows[0].movements),'0');
  });
  await pass('ACTIVE canonical immediate sale commits original invoice, branch, payment and location stock together',async()=>{
    const {maybePostG16ImmediateSaleTx,stampG16OriginalPaymentTx,
      prepareG16ImmediateFinanceSourceTx}=
      await import('../src/branch/g16-immediate-sale.js');
    const product=randomUUID();
    await scopedAdmin(shopId,async tx=>{
      const active=await tx.query("SELECT mode FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE' FOR UPDATE",[shopId]);
      if(active.rowCount)await tx.query("UPDATE g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1 AND mode='ACTIVE'",[shopId]);
      try{
        await tx.query(`INSERT INTO catalog_products(
          shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces)
          VALUES($1,$2,'G16 Authenticated PCS SKU',100,true,true,50,0)`,
          [shopId,product]);
        await tx.query(`INSERT INTO location_stock(
          shop_id,location_id,product_id,physical_base,reserved_base)
          VALUES($1,$2,$3,50,0),($1,$4,$3,0,0)`,
          [shopId,source,product,destination]);
        await tx.query(`INSERT INTO location_stock_events(
          shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,
          after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
          VALUES($1,$2,$3,'CUTOVER',$4,0,50,50,0,0,0,$5)`,[shopId,source,product,randomUUID(),ownerId]);
      }finally{
        if(active.rowCount)await tx.query("UPDATE g16_shop_authority SET mode='ACTIVE' WHERE shop_id=$1 AND mode='SHADOW'",[shopId]);
      }
    });
    const former=process.env.OZZYL_G16_RUNTIME_ENABLED;
    process.env.OZZYL_G16_RUNTIME_ENABLED='true';
    try{
      const result=await scopedApp(shopId,async tx=>{
        const origin=await prepareG16ImmediateFinanceSourceTx(
          tx,shopId,cashier.actor,cashier.sessionHash,source);
        assert.equal(origin?.branchId,sourceBranch);
        const inv=await tx.query<{id:string}>(`INSERT INTO invoices
          (shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,issue_branch_id)
          VALUES($1,987650,$2,1000,1000,$3) RETURNING id`,[shopId,cashierId,origin!.branchId]);
        const invoiceId=inv.rows[0].id;
        const line=await tx.query<{id:string}>(`INSERT INTO invoice_lines(
          shop_id,invoice_id,line_no,description,quantity,unit_price_minor,
          total_minor,product_id,unit_code)
          VALUES($1,$2,1,'G16 Authenticated PCS SKU',10,100,1000,$3,'PCS')
          RETURNING id`,[shopId,invoiceId,product]);
        const lineId=line.rows[0].id;
        const ctx=await maybePostG16ImmediateSaleTx(tx,shopId,cashier.actor,
          cashier.sessionHash,invoiceId,source,[{invoiceLineId:lineId,productId:product}]);
        assert.ok(ctx,'ACTIVE shop must choose verified location stock writer');
        const payment=await tx.query<{id:string}>(`INSERT INTO invoice_payments(
          shop_id,invoice_id,method,amount_minor,collected_branch_id)
          VALUES($1,$2,'CASH',1000,$3) RETURNING id`,[shopId,invoiceId,origin!.branchId]);
        await stampG16OriginalPaymentTx(tx,shopId,payment.rows[0].id,ctx);
        return {invoiceId,lineId,paymentId:payment.rows[0].id};
      });
      const facts=await scopedAdmin(shopId,async tx=>{
        const r=await tx.query(`SELECT i.issue_branch_id,
          il.source_location_id,p.collected_branch_id,
          i.total_minor::text AS total,p.amount_minor::text AS collected,
          m.delta_pieces::text AS sold,m.location_id AS movement_location,
          (SELECT physical_base::text FROM location_stock
           WHERE shop_id=$1 AND location_id=$5 AND product_id=$4) AS physical,
          (SELECT stock_on_hand::text FROM catalog_products
           WHERE shop_id=$1 AND id=$4) AS global
          FROM invoices i JOIN invoice_lines il ON il.shop_id=i.shop_id AND il.invoice_id=i.id
          JOIN invoice_payments p ON p.shop_id=i.shop_id AND p.invoice_id=i.id
          JOIN stock_movements m ON m.shop_id=il.shop_id AND m.invoice_line_id=il.id
          WHERE i.shop_id=$1 AND i.id=$2 AND il.id=$3`,
          [shopId,result.invoiceId,result.lineId,product,source]);
        return r.rows[0];
      });
      assert.deepEqual([facts.issue_branch_id,facts.source_location_id,
        facts.collected_branch_id,facts.total,facts.collected,facts.sold,
        facts.movement_location,facts.physical,facts.global],
        [sourceBranch,source,sourceBranch,'1000','1000','-10',source,'40','40']);
      const event=await admin.query(`SELECT count(*)::int AS n FROM location_stock_events
        WHERE shop_id=$1 AND source_kind='SALE' AND source_id=$2`,[shopId,result.lineId]);
      assert.equal(event.rows[0].n,1);
      // COGS is an original derived sidecar, not a second cash or profit
      // writer. A valid sale must create exactly one event even where cost is
      // UNKNOWN. This catches the hidden poster-role SQLSTATE 42501 regression.
      const cogs=await admin.query(`SELECT e.unknown_reason,e.cost_minor,
        e.on_hand_before::text AS before,e.on_hand_after::text AS after,
        v.on_hand_base::text AS balance
        FROM cogs_stock_events e
        JOIN stock_movements m ON m.shop_id=e.shop_id
          AND m.id=e.stock_movement_id
        JOIN cogs_product_valuations v ON v.shop_id=e.shop_id
          AND v.product_id=e.product_id
        WHERE e.shop_id=$1 AND m.invoice_line_id=$2`,[shopId,result.lineId]);
      assert.equal(cogs.rows.length,1,'one original sale must have one COGS event');
      assert.equal(cogs.rows[0].cost_minor,null,'no fabricated cost for unknown opening');
      assert.equal(cogs.rows[0].unknown_reason,'MIXED_UNKNOWN_STOCK');
      assert.deepEqual([cogs.rows[0].before,cogs.rows[0].after,
        cogs.rows[0].balance],['50','40','40']);
      const cogsAcl=await admin.query(`SELECT
        has_table_privilege('ozzyl_g16_bill_poster','cogs_product_valuations','SELECT') AS can_read,
        has_table_privilege('ozzyl_g16_bill_poster','cogs_product_valuations','DELETE') AS can_delete,
        has_table_privilege('ozzyl_g16_bill_poster','cogs_stock_events','INSERT') AS can_append,
        has_table_privilege('ozzyl_g16_bill_poster','cogs_stock_events','UPDATE') AS can_rewrite`);
      assert.deepEqual(cogsAcl.rows[0],
        {can_read:true,can_delete:false,can_append:true,can_rewrite:false});
      await assert.rejects(scopedApp(shopId,tx=>tx.query(`UPDATE catalog_products
        SET stock_on_hand=stock_on_hand-1 WHERE shop_id=$1 AND id=$2`,
        [shopId,product])),hasCode('G16_LEGACY_STOCK_WRITER_FENCED'));
      const policy=await admin.query(`SELECT
        has_table_privilege('ozzyl_app','location_stock','UPDATE') AS app_loc,
        has_table_privilege('ozzyl_app','invoice_payments','UPDATE') AS app_money,
        has_column_privilege('ozzyl_g16_bill_poster','location_stock','physical_base','UPDATE') AS definer_loc`);
      assert.deepEqual(policy.rows[0],{app_loc:false,app_money:false,definer_loc:true});
    }finally{
      if(former===undefined)delete process.env.OZZYL_G16_RUNTIME_ENABLED;
      else process.env.OZZYL_G16_RUNTIME_ENABLED=former;
    }
  });
  await pass('real concurrent SUCCESSFUL ACTIVE bill vs warehouse dispatch conserves source, in-transit and original money',async()=>{
    const product=randomUUID(),name='G16 Successful Race PCS SKU';
    await scopedAdmin(shopId,async tx=>{
      const active=await tx.query("SELECT mode FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE' FOR UPDATE",[shopId]);
      if(active.rowCount)await tx.query("UPDATE g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1 AND mode='ACTIVE'",[shopId]);
      try{
        await tx.query(`INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,
          active,track_stock,stock_on_hand,reserved_pieces)
          VALUES($1,$2,$3,100,true,true,60,0)`,[shopId,product,name]);
        await tx.query(`INSERT INTO location_stock(shop_id,location_id,product_id,
          physical_base,reserved_base) VALUES($1,$2,$3,60,0),($1,$4,$3,0,0)`,
          [shopId,source,product,destination]);
        await tx.query(`INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
          VALUES($1,$2,$3,'CUTOVER',$4,0,60,60,0,0,0,$5)`,[shopId,source,product,randomUUID(),ownerId]);
      }finally{
        if(active.rowCount)await tx.query("UPDATE g16_shop_authority SET mode='ACTIVE' WHERE shop_id=$1 AND mode='SHADOW'",[shopId]);
      }
    });
    const requested=await scopedG16Tx(shopId,tx=>transfers.g16RequestTransferTx(
      tx,cashier,testKey(),{sourceLocationId:source,destinationLocationId:destination,
      reason:'True checkout and warehouse dispatch concurrent success',
      lines:[{productId:product,requestedBase:30}]}));
    const tDetail=await scopedApp(shopId,tx=>transfers.g16TransferDetailTx(
      tx,cashier,requested.transferId));
    const approved=await scopedG16Tx(shopId,tx=>transfers.g16ApproveTransferTx(
      tx,owner,testKey(),requested.transferId,{expectedRevision:requested.revision,
      lines:[{lineId:tDetail.lines[0].id,approvedBase:30}]}));
    const former=process.env.OZZYL_G16_RUNTIME_ENABLED;
    process.env.OZZYL_G16_RUNTIME_ENABLED='true';
    try{
      const outcomes=await Promise.allSettled([
        postActiveTestInvoice(product,name,20,987651),
        scopedG16Tx(shopId,tx=>transfers.g16DispatchTransferTx(tx,cashier,testKey(),
          requested.transferId,{expectedRevision:approved.revision,
          lines:[{lineId:tDetail.lines[0].id,dispatchBase:30}]}))
      ]);
      assert.equal(outcomes[0].status,'fulfilled',
        'Canonical location-aware checkout must SUCCEED during real transfer');
      assert.equal(outcomes[1].status,'fulfilled',
        'Warehouse dispatch must SUCCEED when both transactions fit stock');
      const evidence=await admin.query(`SELECT
        (SELECT stock_on_hand::text FROM catalog_products WHERE shop_id=$1 AND id=$2) AS global,
        (SELECT physical_base::text FROM location_stock
          WHERE shop_id=$1 AND location_id=$3 AND product_id=$2) AS source,
        (SELECT COALESCE(SUM(physical_base),0)::text FROM location_stock
          WHERE shop_id=$1 AND product_id=$2) AS at_locations,
        (SELECT COALESCE(SUM(dispatched_base-accepted_base-quarantined_base-
          lost_base-return_received_base),0)::text FROM branch_transfer_lines
          WHERE shop_id=$1 AND product_id=$2) AS transit,
        (SELECT count(*)::int FROM stock_movements
          WHERE shop_id=$1 AND product_id=$2 AND kind='SALE') AS sales,
        (SELECT count(*)::int FROM location_stock_events
          WHERE shop_id=$1 AND product_id=$2 AND source_kind='SALE') AS location_sales,
        (SELECT count(*)::int FROM invoices
          WHERE shop_id=$1 AND invoice_no=987651 AND issue_branch_id=$4) AS bills,
        (SELECT COALESCE(SUM(p.amount_minor),0)::text FROM invoice_payments p
          JOIN invoices i ON i.shop_id=p.shop_id AND i.id=p.invoice_id
          WHERE i.shop_id=$1 AND i.invoice_no=987651 AND p.collected_branch_id=$4) AS paid`,
        [shopId,product,source,sourceBranch]);
      assert.deepEqual([evidence.rows[0].global,evidence.rows[0].source,
        evidence.rows[0].at_locations,evidence.rows[0].transit,
        evidence.rows[0].sales,evidence.rows[0].location_sales,
        evidence.rows[0].bills,evidence.rows[0].paid],
        ['40','10','10','30',1,1,1,'2000']);
    }finally{
      if(former===undefined)delete process.env.OZZYL_G16_RUNTIME_ENABLED;
      else process.env.OZZYL_G16_RUNTIME_ENABLED=former;
    }
  });
  await pass('real concurrent overdraw allows exactly one ACTIVE sale or transfer; never duplicates money or stock',async()=>{
    const product=randomUUID(),name='G16 Exclusive Race PCS SKU';
    await scopedAdmin(shopId,async tx=>{
      const active=await tx.query("SELECT mode FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE' FOR UPDATE",[shopId]);
      if(active.rowCount)await tx.query("UPDATE g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1 AND mode='ACTIVE'",[shopId]);
      try{
        await tx.query(`INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,
          active,track_stock,stock_on_hand,reserved_pieces)
          VALUES($1,$2,$3,100,true,true,50,0)`,[shopId,product,name]);
        await tx.query(`INSERT INTO location_stock(shop_id,location_id,product_id,
          physical_base,reserved_base) VALUES($1,$2,$3,50,0),($1,$4,$3,0,0)`,
          [shopId,source,product,destination]);
        await tx.query(`INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
          VALUES($1,$2,$3,'CUTOVER',$4,0,50,50,0,0,0,$5)`,[shopId,source,product,randomUUID(),ownerId]);
      }finally{
        if(active.rowCount)await tx.query("UPDATE g16_shop_authority SET mode='ACTIVE' WHERE shop_id=$1 AND mode='SHADOW'",[shopId]);
      }
    });
    const req=await scopedG16Tx(shopId,tx=>transfers.g16RequestTransferTx(
      tx,cashier,testKey(),{sourceLocationId:source,destinationLocationId:destination,
      reason:'Exclusive financial and stock race',
      lines:[{productId:product,requestedBase:30}]}));
    const t=await scopedApp(shopId,tx=>transfers.g16TransferDetailTx(
      tx,cashier,req.transferId));
    const approved=await scopedG16Tx(shopId,tx=>transfers.g16ApproveTransferTx(
      tx,owner,testKey(),req.transferId,{expectedRevision:req.revision,
      lines:[{lineId:t.lines[0].id,approvedBase:30}]}));
    const former=process.env.OZZYL_G16_RUNTIME_ENABLED;
    process.env.OZZYL_G16_RUNTIME_ENABLED='true';
    try{
      const outcomes=await Promise.allSettled([
        postActiveTestInvoice(product,name,30,987652),
        scopedG16Tx(shopId,tx=>transfers.g16DispatchTransferTx(tx,cashier,testKey(),
          req.transferId,{expectedRevision:approved.revision,
          lines:[{lineId:t.lines[0].id,dispatchBase:30}]}))
      ]);
      assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
      const sold=outcomes[0].status==='fulfilled';
      const evidence=await admin.query(`SELECT
        (SELECT stock_on_hand::bigint FROM catalog_products
          WHERE shop_id=$1 AND id=$2) AS global,
        (SELECT COALESCE(SUM(physical_base),0)::bigint FROM location_stock
          WHERE shop_id=$1 AND product_id=$2) AS physical,
        (SELECT COALESCE(SUM(dispatched_base-accepted_base-quarantined_base-
          lost_base-return_received_base),0)::bigint FROM branch_transfer_lines
          WHERE shop_id=$1 AND product_id=$2) AS transit,
        (SELECT count(*)::int FROM stock_movements
          WHERE shop_id=$1 AND product_id=$2 AND kind='SALE') AS sales,
        (SELECT count(*)::int FROM invoices WHERE shop_id=$1
          AND invoice_no=987652) AS bills,
        (SELECT COALESCE(SUM(p.amount_minor),0)::bigint FROM invoice_payments p
          JOIN invoices i ON i.shop_id=p.shop_id AND i.id=p.invoice_id
          WHERE i.shop_id=$1 AND i.invoice_no=987652) AS cash`,
        [shopId,product]);
      const s=evidence.rows[0];
      assert.equal(BigInt(s.global),BigInt(s.physical)+BigInt(s.transit),
        'SUM(location stock + in transit) must exactly match shop stock');
      assert.equal(String(s.global),sold?'20':'50');
      assert.equal(s.sales,sold?1:0);
      assert.equal(s.bills,sold?1:0);
      assert.equal(String(s.cash),sold?'3000':'0');
    }finally{
      if(former===undefined)delete process.env.OZZYL_G16_RUNTIME_ENABLED;
      else process.env.OZZYL_G16_RUNTIME_ENABLED=former;
    }
  });
  await pass('ACTIVE sale rejects unproven reservations, invalid sessions, omitted location and quarantine; all original money rolls back',async()=>{
    const product=randomUUID(),name='G16 Unproven Existing Reservation';
    await scopedAdmin(shopId,async tx=>{
      const active=await tx.query("SELECT mode FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE' FOR UPDATE",[shopId]);
      if(active.rowCount)await tx.query("UPDATE g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1 AND mode='ACTIVE'",[shopId]);
      try{
        await tx.query(`INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,
          active,track_stock,stock_on_hand,reserved_pieces)
          VALUES($1,$2,$3,100,true,true,40,5)`,[shopId,product,name]);
        await tx.query(`INSERT INTO location_stock(shop_id,location_id,product_id,
          physical_base,reserved_base) VALUES($1,$2,$3,40,5),($1,$4,$3,0,0),($1,$5,$3,0,0)`,
          [shopId,source,product,destination,quarantine]);
        // Intentionally no CUTOVER provenance: test asserts unproven reservation rejection.
      }finally{
        if(active.rowCount)await tx.query("UPDATE g16_shop_authority SET mode='ACTIVE' WHERE shop_id=$1 AND mode='SHADOW'",[shopId]);
      }
    });
    const former=process.env.OZZYL_G16_RUNTIME_ENABLED;
    process.env.OZZYL_G16_RUNTIME_ENABLED='true';
    try{
      await assert.rejects(postActiveTestInvoice(product,name,1,987653),
        hasCode('G16_BILL_OPENING_STOCK_OR_RESERVATION_UNPROVEN'));
      await assert.rejects(postActiveTestInvoice(product,name,1,987654,
        {sessionHash:'made-up-unverified-session-123456789'}),
        hasCode('G16_SESSION_REVOKED'));
      await assert.rejects(postActiveTestInvoice(product,name,1,987655,
        {location:null}),hasCode('G16_LOCATION_AND_SESSION_REQUIRED'));
      await assert.rejects(postActiveTestInvoice(product,name,1,987656,
        {location:quarantine}),
        hasCode('G16_BILL_SALEABLE_LOCATION_REQUIRED'));
      const untouched=await admin.query(`SELECT
        (SELECT stock_on_hand::int FROM catalog_products
          WHERE shop_id=$1 AND id=$2) AS physical,
        (SELECT reserved_pieces::int FROM catalog_products
          WHERE shop_id=$1 AND id=$2) AS reserved,
        (SELECT count(*)::int FROM invoices
          WHERE shop_id=$1 AND invoice_no BETWEEN 987653 AND 987656) AS invoices,
        (SELECT count(*)::int FROM location_stock_events
          WHERE shop_id=$1 AND product_id=$2 AND source_kind='SALE') AS sales`,
        [shopId,product]);
      assert.deepEqual(untouched.rows[0],
        {physical:40,reserved:5,invoices:0,sales:0});
    }finally{
      if(former===undefined)delete process.env.OZZYL_G16_RUNTIME_ENABLED;
      else process.env.OZZYL_G16_RUNTIME_ENABLED=former;
    }
  });
  await pass('authenticated Fastify HTTP G16 ACTIVE checkout and idempotent replay keep source, invoice and cash branch atomic',async()=>{
    const product=randomUUID(),name='G16 HTTP Authenticated Product';
    const token=randomUUID()+randomUUID();
    await scopedAdmin(shopId,async tx=>{
      await tx.query(`UPDATE users SET email_verified_at=now() WHERE id=$1`,[cashierId]);
      await tx.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
        VALUES($1,$2,now()+interval '1 day')`,
        [createHash('sha256').update(token).digest('hex'),cashierId]);
      const active=await tx.query("SELECT mode FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE' FOR UPDATE",[shopId]);
      if(active.rowCount)await tx.query("UPDATE g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1 AND mode='ACTIVE'",[shopId]);
      try{
        await tx.query(`INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,
          active,track_stock,stock_on_hand,reserved_pieces)
          VALUES($1,$2,$3,100,true,true,30,0)`,[shopId,product,name]);
        await tx.query(`INSERT INTO location_stock(shop_id,location_id,product_id,
          physical_base,reserved_base) VALUES($1,$2,$3,30,0),($1,$4,$3,0,0)`,
          [shopId,source,product,destination]);
        await tx.query(`INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
          VALUES($1,$2,$3,'CUTOVER',$4,0,30,30,0,0,0,$5)`,[shopId,source,product,randomUUID(),ownerId]);
      }finally{
        if(active.rowCount)await tx.query("UPDATE g16_shop_authority SET mode='ACTIVE' WHERE shop_id=$1 AND mode='SHADOW'",[shopId]);
      }
    });
    const former=process.env.OZZYL_G16_RUNTIME_ENABLED;
    process.env.OZZYL_G16_RUNTIME_ENABLED='true';
    const {buildApp}=await import('../src/app.js');
    const fastify=await buildApp();
    try{
      await fastify.ready();
      const shiftKey=testKey();
      const shiftPost=(payload:object,key:string)=>fastify.inject({
        method:'POST',url:'/api/shops/'+shopId+'/cash-shifts/open',
        headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1',
          'idempotency-key':key},payload
      });
      const missing=await shiftPost({openingFloatMinor:'0'},testKey());
      assert.equal(missing.statusCode,422,'ACTIVE shift cannot omit branch');
      const unauthorized=await shiftPost({openingFloatMinor:'0',branchId:randomUUID()},testKey());
      assert.equal(unauthorized.statusCode,403,'Unrelated branch must be denied');
      const opened=await shiftPost({openingFloatMinor:'0',branchId:sourceBranch},shiftKey);
      assert.equal(opened.statusCode,201,'G16 cash shift opening: '+opened.body);
      const shiftId=opened.json().shiftId;
      const shiftCurrent=await fastify.inject({
        method:'GET',url:'/api/shops/'+shopId+'/cash-shifts/current',
        headers:{cookie:'ozzyl_session='+token}
      });
      assert.equal(shiftCurrent.statusCode,200,'ACTIVE shift read: '+shiftCurrent.body);
      assert.equal(shiftCurrent.json().g16Active,true,
        'Branch-aware Web client must receive authoritative ACTIVE shop mode');
      const shiftBranches=await fastify.inject({
        method:'GET',url:'/api/shops/'+shopId+'/branches',
        headers:{cookie:'ozzyl_session='+token}
      });
      assert.equal(shiftBranches.statusCode,200,'Branch picker access: '+shiftBranches.body);
      assert.ok(shiftBranches.json().branches.some((b:{id:string})=>b.id===sourceBranch));
      const replayedShift=await shiftPost({openingFloatMinor:'0',branchId:sourceBranch},shiftKey);
      assert.equal(replayedShift.statusCode,200,'Open shift replay: '+replayedShift.body);
      assert.equal(replayedShift.json().shiftId,shiftId);
      const body={sourceLocationId:source,
        customer:{name:'Branch Checkout QA',phone:'01712345678'},
        lines:[{description:name,quantity:'5',unitPriceMinor:100,productId:product}],
        payments:[{method:'CASH',amountMinor:500}]};
      const idem=testKey();
      const post=(payload:object,key:string)=>fastify.inject({
        method:'POST',url:'/api/shops/'+shopId+'/bills',
        headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1',
          'idempotency-key':key},payload
      });
      const original=await post(body,idem);
      assert.equal(original.statusCode,201,'Original live Fastify checkout: '+original.body);
      const originalId=original.json().id;
      const retry=await post(body,idem);
      assert.equal(retry.statusCode,200,'Original same-key request replay: '+retry.body);
      assert.equal(retry.json().id,originalId);
      const drift=await post({...body,sourceLocationId:destination},idem);
      assert.equal(drift.statusCode,409,'Idempotency key must reject a changed source location');
      const noLocation=await post({...body,sourceLocationId:undefined},testKey());
      assert.equal(noLocation.statusCode,403,'ACTIVE bill must not fall back to LEGACY');
      const invalid=await post({...body,sourceLocationId:quarantine},testKey());
      assert.equal(invalid.statusCode,403,'Quarantine cannot be an active sale location');
      const shiftFacts=await scopedAdmin(shopId,async tx=>(await tx.query(`SELECT
        s.branch_id AS shift_branch,d.branch_id AS drawer_branch,
        p.collected_branch_id AS payment_branch,d.amount_minor::text AS cash,
        COUNT(*) OVER(PARTITION BY d.invoice_payment_id)::int AS event_count
        FROM cash_drawer_events d JOIN cash_shifts s ON s.shop_id=d.shop_id AND s.id=d.shift_id
        JOIN invoice_payments p ON p.shop_id=d.shop_id AND p.id=d.invoice_payment_id
        WHERE d.shop_id=$1 AND d.shift_id=$2 AND p.invoice_id=$3`,
        [shopId,shiftId,originalId])).rows[0]);
      assert.deepEqual([shiftFacts.shift_branch,shiftFacts.drawer_branch,
        shiftFacts.payment_branch,shiftFacts.cash,shiftFacts.event_count],
        [sourceBranch,sourceBranch,sourceBranch,'500',1]);
      const ownerToken=randomUUID()+randomUUID();
      await scopedAdmin(shopId,async tx=>{
        await tx.query(`UPDATE users SET email_verified_at=now() WHERE id=$1`,[ownerId]);
        await tx.query(`INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')`,[createHash('sha256').update(ownerToken).digest('hex'),ownerId]);
      });
      const badClose=await fastify.inject({method:'POST',url:'/api/shops/'+shopId+'/cash-shifts/'+shiftId+'/close',headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':testKey()},payload:{countedCashMinor:'500',closingNote:'Invalid receiver must rollback',handoverToUserId:randomUUID()}});
      assert.equal(badClose.statusCode,403,badClose.body);
      const closeKey=testKey(),closeBody={countedCashMinor:'500',
        closingNote:'G16 combined physical cash verification',handoverToUserId:ownerId};
      const closeOnce=()=>fastify.inject({
        method:'POST',url:'/api/shops/'+shopId+'/cash-shifts/'+shiftId+'/close',
        headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1',
          'idempotency-key':closeKey},payload:closeBody
      });
      const closePair=await Promise.all([closeOnce(),closeOnce()]);
      assert.deepEqual(closePair.map(x=>x.statusCode).sort(),[200,201],
        'Concurrent close must serialize idempotently');
      const receive=(who:string,openingFloatMinor:string,key:string)=>fastify.inject({method:'POST',url:'/api/shops/'+shopId+'/cash-shifts/open',headers:{cookie:'ozzyl_session='+who,'x-ozzyl-client':'1','idempotency-key':key},payload:{openingFloatMinor,branchId:sourceBranch,handoverFromShiftId:shiftId}});
      assert.equal((await receive(token,'500',testKey())).statusCode,403,'Wrong recipient must not open shift');
      assert.equal((await receive(ownerToken,'499',testKey())).statusCode,409,'Count mismatch must rollback opening');
      const receiveKey=testKey();
      const received=await Promise.all([receive(ownerToken,'500',receiveKey),receive(ownerToken,'500',receiveKey)]);
      assert.deepEqual(received.map(x=>x.statusCode).sort(),[200,201],received.map(x=>x.body).join('\n'));
      const nextShift=received[0].json().shiftId;
      const evidence=await scopedAdmin(shopId,async tx=>(await tx.query(`SELECT o.counted_minor::text AS amount,o.offered_by,o.receiver_user_id,r.destination_shift_id,r.accepted_by FROM g16_cash_shift_handover_offers o JOIN g16_cash_shift_handover_receipts r USING(shop_id,source_shift_id) WHERE o.shop_id=$1 AND o.source_shift_id=$2`,[shopId,shiftId])).rows);
      assert.deepEqual(evidence,[{amount:'500',offered_by:cashierId,receiver_user_id:ownerId,destination_shift_id:nextShift,accepted_by:ownerId}]);
      const nextClose=await fastify.inject({method:'POST',url:'/api/shops/'+shopId+'/cash-shifts/'+nextShift+'/close',headers:{cookie:'ozzyl_session='+ownerToken,'x-ozzyl-client':'1','idempotency-key':testKey()},payload:{countedCashMinor:'500',closingNote:'Handover continuity verified'}});
      assert.equal(nextClose.statusCode,201,nextClose.body);
      const checked=await scopedAdmin(shopId,async tx=>{
        const r=await tx.query(`SELECT i.total_minor::text AS total,
          i.issue_branch_id,l.source_location_id,p.collected_branch_id,
          p.amount_minor::text AS paid,m.delta_pieces::text AS movement,
          m.location_id AS movement_location,
          (SELECT physical_base::text FROM location_stock
           WHERE shop_id=$1 AND location_id=$3 AND product_id=$4) AS at_source,
          (SELECT stock_on_hand::text FROM catalog_products
           WHERE shop_id=$1 AND id=$4) AS shop_stock,
          (SELECT count(*)::int FROM location_stock_events
           WHERE shop_id=$1 AND source_kind='SALE' AND product_id=$4) AS events,
          (SELECT count(*)::int FROM invoices WHERE shop_id=$1
           AND cashier_user_id=$5 AND created_at>=transaction_timestamp()-interval '5 minutes'
           AND total_minor=500 AND issue_branch_id=$6) AS bills
          FROM invoices i JOIN invoice_lines l ON l.shop_id=i.shop_id AND l.invoice_id=i.id
          JOIN invoice_payments p ON p.shop_id=i.shop_id AND p.invoice_id=i.id
          JOIN stock_movements m ON m.shop_id=l.shop_id AND m.invoice_line_id=l.id
          WHERE i.shop_id=$1 AND i.id=$2`,
          [shopId,originalId,source,product,cashierId,sourceBranch]);
        return r.rows[0];
      });
      assert.deepEqual([checked.total,checked.paid,checked.issue_branch_id,
        checked.source_location_id,checked.collected_branch_id,
        checked.movement,checked.movement_location,checked.at_source,
        checked.shop_stock,checked.events,checked.bills],
        ['500','500',sourceBranch,source,sourceBranch,'-5',source,'25','25',1,1]);
    }finally{
      await fastify.close();
      if(former===undefined)delete process.env.OZZYL_G16_RUNTIME_ENABLED;
      else process.env.OZZYL_G16_RUNTIME_ENABLED=former;
    }
  });
  await pass('combined ACTIVE Finance guards reject unstamped original money writers atomically',async()=>{
    const existing=await scopedApp(shopId,async tx=>{
      const r=await tx.query<{id:string}>(`SELECT id FROM invoices
        WHERE shop_id=$1 AND issue_branch_id=$2 ORDER BY created_at DESC LIMIT 1`,
        [shopId,sourceBranch]);
      return r.rows[0].id;
    });
    const before=await scopedAdmin(shopId,tx=>tx.query(`SELECT
      (SELECT COUNT(*)::int FROM invoices WHERE shop_id=$1) AS invoices,
      (SELECT COUNT(*)::int FROM invoice_payments WHERE shop_id=$1) AS payments,
      (SELECT COUNT(*)::int FROM refund_records WHERE shop_id=$1) AS refunds,
      (SELECT COUNT(*)::int FROM cash_shifts WHERE shop_id=$1) AS shifts`,[shopId]));
    await assert.rejects(scopedApp(shopId,tx=>tx.query(`INSERT INTO invoices(
      shop_id,invoice_no,cashier_user_id,total_minor,paid_minor)
      VALUES($1,999761,$2,100,0)`,[shopId,cashierId])),
      hasCode('G16_FIN_ISSUE_BRANCH_REQUIRED'));
    await assert.rejects(scopedApp(shopId,tx=>tx.query(`INSERT INTO invoice_payments(
      shop_id,invoice_id,method,amount_minor) VALUES($1,$2,'CASH',1)`,
      [shopId,existing])),hasCode('G16_FIN_MONEY_EVENT_BRANCH_REQUIRED'));
    await assert.rejects(scopedApp(shopId,tx=>tx.query(`INSERT INTO refund_records(
      shop_id,invoice_id,actor_user_id,original_cashier_user_id,amount_minor,method,reason)
      VALUES($1,$2,$3,$3,1,'CASH','Unattributed refund rejected')`,
      [shopId,existing,cashierId])),hasCode('G16_FIN_MONEY_EVENT_BRANCH_REQUIRED'));
    await assert.rejects(scopedApp(shopId,tx=>tx.query(`INSERT INTO cash_shifts(
      shop_id,cashier_user_id,opened_by,opening_float_minor)
      VALUES($1,$2,$2,0)`,[shopId,cashierId])),
      hasCode('G16_FIN_SHIFT_BRANCH_REQUIRED'));
    const after=await scopedAdmin(shopId,tx=>tx.query(`SELECT
      (SELECT COUNT(*)::int FROM invoices WHERE shop_id=$1) AS invoices,
      (SELECT COUNT(*)::int FROM invoice_payments WHERE shop_id=$1) AS payments,
      (SELECT COUNT(*)::int FROM refund_records WHERE shop_id=$1) AS refunds,
      (SELECT COUNT(*)::int FROM cash_shifts WHERE shop_id=$1) AS shifts`,[shopId]));
    assert.deepEqual(after.rows[0],before.rows[0],
      'Rejected writers must add no invoice, payment, refund or shift');
  });
  await pass('restricted original CASH refund payout binds its actual shift branch before guard; duplicate denied',async()=>{
    // Exactly the original 038 financial authority; no surrogate drawer ledger.
    const payoutRole='g16_fin_refund_qa';
    await admin.query(`DO $$ BEGIN
      CREATE ROLE ${payoutRole} LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;`);
    await admin.query(`GRANT ozzyl_cash_refund_executor TO ${payoutRole} WITH INHERIT TRUE`);
    const sourceEvent=await scopedAdmin(shopId,async tx=>{
      // 232 harness-only fixture: this synthetic CASH-refund fixture tests
      // restricted physical payout binding, not original immediate-sale
      // restoration. Suspend ACTIVE only inside this disposable fixture tx so
      // the 232 g16_immediate_refund_complete guard does not require original
      // immediate-refund evidence; ACTIVE is restored before any payout check.
      // Business assertions below are unchanged.
      await tx.query("UPDATE public.g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1 AND mode='ACTIVE'",[shopId]);
      const invoice=await tx.query<{id:string}>(`INSERT INTO invoices(
        shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,
        issue_branch_id,status) VALUES($1,999762,$2,500,500,$3,'REFUNDED')
        RETURNING id`,[shopId,cashierId,sourceBranch]);
      const invoiceId=invoice.rows[0].id;
      await tx.query(`INSERT INTO invoice_payments(
        shop_id,invoice_id,method,amount_minor,collected_branch_id)
        VALUES($1,$2,'CASH',500,$3)`,[shopId,invoiceId,sourceBranch]);
      const refund=await tx.query<{id:string}>(`INSERT INTO refund_records(
        shop_id,invoice_id,actor_user_id,original_cashier_user_id,
        amount_minor,method,reason,refund_branch_id)
        VALUES($1,$2,$3,$4,500,'CASH','Verified synthetic physical refund',$5)
        RETURNING id`,[shopId,invoiceId,ownerId,cashierId,sourceBranch]);
      return {invoiceId,refundId:refund.rows[0].id};
    });
    // Restore original ACTIVE authority before any original writer / payout check.
    await admin.query("UPDATE public.g16_shop_authority SET mode='ACTIVE' WHERE shop_id=$1 AND mode='SHADOW'",[shopId]);
    // 232 harness-only: restricted original CASH refund principal requires a
    // real 64-hex owner session bound in app.g16_cash_refund_session_hash.
    // This adds no money/stock; it only satisfies the unchanged principal guard.
    const payoutSessionHash=createHash('sha256').update('g16-test35-payout-'+randomUUID()).digest('hex');
    await admin.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
      VALUES($1,$2,now()+interval '1 hour')`,[payoutSessionHash,ownerId]);
    // Open through the original authenticated writer; ACTIVE direct DML is forbidden.
    const shift=await scopedApp(shopId,tx=>tx.query<{id:string}>(
      'SELECT id FROM public.g16_open_original_cash_shift($1,$2,$3,$4,$5,700,NULL)',
      [shopId,ownerId,owner.sessionHash,owner.actor.role,destBranch]));
    const sourceWithShift={...sourceEvent,shiftId:shift.rows[0].id};
    const {g16FinanceSummaryTx}=await import('../src/branch/g16-finance-report.js');
    const beforeRefund=await scopedApp(shopId,tx=>g16FinanceSummaryTx(tx,owner,sourceBranch));
    const beforeDrawer=await scopedApp(shopId,tx=>g16FinanceSummaryTx(tx,owner,destBranch));
    assert.equal(beforeRefund.cashRefundRecordedMinor,'500');
    assert.equal(beforeRefund.cashRefundPayableMinor,'500');
    assert.equal(beforeDrawer.cashRefundDisbursedMinor,'0');
    const executor=new pg.Pool({connectionString:'postgres://'+payoutRole+'@'+target,max:1});
    const doPayout=async()=>{
      const c=await executor.connect();
      try{
        await c.query('BEGIN');
        await c.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
        await c.query("SELECT set_config('app.g16_cash_refund_session_hash',$1,true)",[payoutSessionHash]);
        const posted=await c.query<{payout_id:string}>(`
          SELECT payout_id FROM confirm_physical_cash_refund(
            $1,$2,$3,$4,$5::bigint,$6,$7)`,
          [shopId,sourceEvent.refundId,sourceWithShift.shiftId,ownerId,500,
            'Physically returned from authorized branch drawer',null]);
        await c.query('COMMIT');
        return posted.rows[0].payout_id;
      }catch(e){await c.query('ROLLBACK').catch(()=>undefined);throw e;}
      finally{c.release();}
    };
    try{
      await assert.rejects(scopedApp(shopId,tx=>tx.query(`
        SELECT confirm_physical_cash_refund($1,$2,$3,$4,$5::bigint,$6,$7)`,
        [shopId,sourceEvent.refundId,sourceWithShift.shiftId,ownerId,500,
          'Unauthorized generic app payout',null])),
        (e:unknown)=>(e as {code?:string}).code==='42501');
      const payoutId=await doPayout();
      await assert.rejects(doPayout(),
        (e:unknown)=>(e as {code?:string}).code==='23505');
      const original=await scopedAdmin(shopId,async tx=>tx.query(`SELECT
        i.issue_branch_id,r.refund_branch_id,s.branch_id AS shift_branch,
        d.branch_id AS drawer_branch,d.amount_minor::text AS amount,
        (SELECT count(*)::int FROM cash_drawer_events e
          WHERE e.shop_id=$1 AND e.id=$5) AS events,
        (SELECT count(*)::int FROM cash_refund_payouts p
          WHERE p.shop_id=$1 AND p.refund_record_id=$2) AS payouts
        FROM refund_records r
        JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
        JOIN cash_refund_payouts p ON p.shop_id=r.shop_id AND p.refund_record_id=r.id
        JOIN cash_shifts s ON s.shop_id=p.shop_id AND s.id=p.shift_id
        JOIN cash_drawer_events d ON d.shop_id=p.shop_id AND d.id=p.id
        WHERE r.shop_id=$1 AND r.id=$2 AND s.id=$3 AND i.id=$4`,
        [shopId,sourceEvent.refundId,sourceWithShift.shiftId,sourceEvent.invoiceId,payoutId]));
      assert.deepEqual(original.rows[0],{
        issue_branch_id:sourceBranch,refund_branch_id:sourceBranch,
        shift_branch:destBranch,drawer_branch:destBranch,amount:'500',
        events:1,payouts:1
      },'physical cash payout belongs to the shift branch, not the original invoice');
      const afterRefund=await scopedApp(shopId,tx=>g16FinanceSummaryTx(tx,owner,sourceBranch));
      const afterDrawer=await scopedApp(shopId,tx=>g16FinanceSummaryTx(tx,owner,destBranch));
      assert.equal(afterRefund.cashRefundRecordedMinor,'500');
      assert.equal(afterRefund.cashRefundPayableMinor,'0');
      assert.equal(afterRefund.cashRefundDisbursedMinor,'0');
      assert.equal(afterDrawer.cashRefundDisbursedMinor,'500');
    }finally{await endPoolOnce(executor);}
  });
  await pass('original ACTIVE service issue, cross-branch cash collection and unpaid void carry actual event source',async()=>{
    const former=process.env.OZZYL_G16_RUNTIME_ENABLED;
    process.env.OZZYL_G16_RUNTIME_ENABLED='true';
    const {createOrder,collectOrder,cancelOrder,orderIdempotent}=await import(
      '../src/order-delivery-repository.js');
    const stock=await import('../src/order-stock-engine.js');
    const today=new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
    const shift=await scopedAdmin(shopId,tx=>tx.query<{id:string}>(`
      SELECT id FROM cash_shifts WHERE shop_id=$1 AND cashier_user_id=$2
        AND branch_id=$3 AND status='OPEN'`,[shopId,ownerId,destBranch]));
    assert.equal(shift.rows.length,1,'must reference existing real physical payout shift');
    const body={branchId:sourceBranch,
      customer:{name:'Branch Service Credit QA',phone:'+8801712345678'},
      lines:[{description:'Service without stock',quantity:'1',
        unitPriceMinor:1000,requiresDelivery:false}],
      handoverMethod:'TAKE_NOW' as const,
      initialPayments:[{amountMinor:300,method:'MANUAL_BANK' as const,
        receivedOn:today,branchId:destBranch}]};
    try{
      const {g16FinanceSummaryTx}=await import('../src/branch/g16-finance-report.js');
      const beforeFinance=await scopedApp(shopId,tx=>g16FinanceSummaryTx(tx,owner,destBranch));
      const created=await scopedApp(shopId,tx=>createOrder(
        tx,shopId,ownerId,body,stock,owner.actor,owner));
      const id=created.order.invoiceId;
      assert.equal(created.order.dueMinor,700);
      await assert.rejects(scopedApp(shopId,tx=>collectOrder(tx,shopId,ownerId,id,
        {amountMinor:700,method:'CASH',receivedOn:today,branchId:sourceBranch,
          cashShiftId:shift.rows[0].id},owner)),hasCode('G16_FIN_SHIFT_BRANCH_MISMATCH'));
      const pay={amountMinor:700,method:'CASH' as const,receivedOn:today,
        branchId:destBranch,cashShiftId:shift.rows[0].id};
      const collectionKey=testKey();
      const collected=await scopedApp(shopId,tx=>orderIdempotent(tx,shopId,
        ownerId,collectionKey,'original_late_cash:'+id,pay,
        ()=>collectOrder(tx,shopId,ownerId,id,pay,owner)));
      const replay=await scopedApp(shopId,tx=>orderIdempotent(tx,shopId,
        ownerId,collectionKey,'original_late_cash:'+id,pay,
        ()=>collectOrder(tx,shopId,ownerId,id,pay,owner)));
      assert.equal(collected.replayed,false);
      assert.equal(replay.replayed,true);
      assert.equal(collected.order.dueMinor,0);
      const afterFinance=await scopedApp(shopId,tx=>g16FinanceSummaryTx(tx,owner,destBranch));
      assert.equal(BigInt(afterFinance.cashCollectionRecordedMinor)-BigInt(beforeFinance.cashCollectionRecordedMinor),700n);
      assert.equal(BigInt(afterFinance.manualNoncashCollectionRecordedMinor)-BigInt(beforeFinance.manualNoncashCollectionRecordedMinor),300n);
      assert.equal(BigInt(afterFinance.cashDrawerCollectedMinor)-BigInt(beforeFinance.cashDrawerCollectedMinor),700n);
      assert.equal(afterFinance.bankSettlementVerified,false);
      const parity=await scopedAdmin(shopId,tx=>tx.query(`SELECT
        i.issue_branch_id,i.paid_minor::text AS paid,
        (SELECT count(*)::int FROM invoice_payments p
          WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id
            AND p.collected_branch_id=$3) AS collected_at_dest,
        (SELECT count(*)::int FROM cash_drawer_events d
          JOIN invoice_payments p ON p.shop_id=d.shop_id AND p.id=d.invoice_payment_id
          WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id AND d.branch_id=$3
            AND d.event_kind='CASH_COLLECTION') AS cash_events
        FROM invoices i WHERE i.shop_id=$1 AND i.id=$2`,[shopId,id,destBranch]));
      assert.deepEqual(parity.rows[0],{
        issue_branch_id:sourceBranch,paid:'1000',collected_at_dest:2,cash_events:1});
      const unpaid=await scopedApp(shopId,tx=>createOrder(
        tx,shopId,ownerId,{...body,initialPayments:[]},stock,owner.actor,owner));
      const cancelled=await scopedApp(shopId,tx=>cancelOrder(
        tx,shopId,ownerId,unpaid.order.invoiceId,
        'Unpaid original branch service cancellation',stock,owner,destBranch));
      assert.equal(cancelled.order.status,'VOIDED');
      const voidSource=await scopedAdmin(shopId,tx=>tx.query(`SELECT
        issue_branch_id,void_branch_id FROM invoices WHERE shop_id=$1 AND id=$2`,
        [shopId,unpaid.order.invoiceId]));
      assert.deepEqual(voidSource.rows[0],
        {issue_branch_id:sourceBranch,void_branch_id:destBranch});
      await assert.rejects(scopedApp(shopId,tx=>createOrder(
        tx,shopId,ownerId,{...body,branchId:undefined},
        stock,owner.actor,owner)),hasCode('G16_FIN_EVENT_BRANCH_REQUIRED'));
    }finally{
      if(former===undefined)delete process.env.OZZYL_G16_RUNTIME_ENABLED;
      else process.env.OZZYL_G16_RUNTIME_ENABLED=former;
    }
  });
  await pass('grant revocation serializes with an already-authorized read',async()=>{
    const reader=await app.connect();
    let readerOpen=true;
    try{
      await reader.query('BEGIN');
      await reader.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
      await (await import('../src/branch/g16-common.js')).g16PrincipalTx(reader,cashier);
      await (await import('../src/branch/g16-common.js')).g16BranchTx(
        reader,cashier,destBranch,'VIEW');
      let revoked=false;
      const revokePromise=scopedG16Tx(shopId,tx=>authority.g16GrantTx(tx,owner,testKey(),
        {branchId:destBranch,userId:cashierId,active:false,expectedRevision:5}))
        .then(response=>{revoked=true;return response;});
      await new Promise(resolve=>setTimeout(resolve,75));
      assert.equal(revoked,false,'grant UPDATE must wait for held read-lock');
      await reader.query('COMMIT');readerOpen=false;
      const response=await revokePromise;
      assert.equal(response.active,false);
      await assert.rejects(scopedApp(shopId,tx=>authority.g16StockByLocationTx(
        tx,cashier,destination)),hasCode('G16_BRANCH_GRANT_REQUIRED'));
    }finally{
      if(readerOpen)await reader.query('ROLLBACK').catch(()=>undefined);
      reader.release();
    }
  });
  await pass('G16 executor cannot mutate invoice money or cross-shop balances',async()=>{
    await assert.rejects(scopedG16Tx(shopId,tx=>tx.query(
      'UPDATE invoice_payments SET amount_minor=0 WHERE shop_id=$1',[shopId])
      .then(()=>undefined)),e=>Boolean(e&&typeof e==='object'&&'code' in e&&e.code==='42501'));
    const scope=await scopedApp(shopB,tx=>tx.query(
      'SELECT location_id FROM location_stock WHERE shop_id=$1',[shopId]));
    assert.equal(scope.rowCount,0);
  });
  await pass('real authenticated Fastify HTTP owner, tenant and revoked-grant access',async()=>{
    // Exercise the actual route/auth/RLS stack over an ephemeral loopback socket,
    // not synthetic mock responses or a production listener.
    process.env.OZZYL_G16_RUNTIME_ENABLED='true';
    await scopedG16Tx(shopId,tx=>authority.g16GrantTx(tx,owner,testKey(),
      {branchId:destBranch,userId:destOnlyId,active:true,expectedRevision:2}));
    const ownerToken='g16-http-'+randomUUID();
    const cashierToken='g16-http-'+randomUUID();
    const sourceOnlyToken='g16-http-'+randomUUID();
    const destOnlyToken='g16-http-'+randomUUID();
    await admin.query(`UPDATE users SET email_verified_at=now()
      WHERE id=ANY($1::uuid[])`,[[ownerId,cashierId,sourceOnlyId,destOnlyId]]);
    for(const [userId,token] of [[ownerId,ownerToken],[cashierId,cashierToken],
      [sourceOnlyId,sourceOnlyToken],[destOnlyId,destOnlyToken]]){
      await admin.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
        VALUES($1,$2,now()+interval '1 hour')`,
        [createHash('sha256').update(token).digest('hex'),userId]);
    }
    const {buildApp}=await import('../src/app.js');
    const api=await buildApp();
    try{
      const root=await api.listen({host:'127.0.0.1',port:0});
      const read=async(path:string,token?:string)=>fetch(root+path,{
        headers:token?{cookie:'ozzyl_session='+token}:{}
      });
      const permitted=await read('/api/shops/'+shopId+'/branches',ownerToken);
      assert.equal(permitted.status,200,'owner must read real branches');
      const data=await permitted.json() as {branches:{id:string}[]};
      assert.equal(data.branches.length,2);
      assert.equal((await read('/api/shops/'+shopId+'/branches')).status,401);
      assert.equal((await read('/api/shops/'+shopB+'/branches',ownerToken)).status,403);
      // Authenticated Fastify proof of a two-cashier original transfer.
      const transferPath='/api/shops/'+shopId+'/inventory-transfers';
      const postTransfer=(token:string,suffix:string,payload:object,key=testKey())=>fetch(
        root+transferPath+suffix,{method:'POST',
        headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1',
          'idempotency-key':key,'content-type':'application/json'},
        body:JSON.stringify(payload)});
      const submitted=await postTransfer(sourceOnlyToken,'',{
        sourceLocationId:source,destinationLocationId:destination,
        reason:'Independent actual HTTP custodianship transfer',
        lines:[{productId:custodyProductId,requestedBase:1}]});
      assert.equal(submitted.status,200,await submitted.clone().text());
      const httpRequest=await submitted.json() as {transferId:string;revision:number};
      const readSource=await read(transferPath+'/'+httpRequest.transferId,sourceOnlyToken);
      assert.equal(readSource.status,200,await readSource.clone().text());
      const sourceSnapshot=await readSource.json() as {
        canDispatch:boolean;canReceive:boolean;lines:{id:string}[]};
      assert.equal(sourceSnapshot.canDispatch,true);
      assert.equal(sourceSnapshot.canReceive,false);
      const httpLine=sourceSnapshot.lines[0].id;
      const readDest=await read(transferPath+'/'+httpRequest.transferId,destOnlyToken);
      assert.equal(readDest.status,200,await readDest.clone().text());
      const destSnapshot=await readDest.json() as {canDispatch:boolean;canReceive:boolean};
      assert.equal(destSnapshot.canDispatch,false);
      assert.equal(destSnapshot.canReceive,true);
      const httpApproval=await postTransfer(ownerToken,'/'+httpRequest.transferId+'/approve',{
        expectedRevision:httpRequest.revision,lines:[{lineId:httpLine,approvedBase:1}]});
      assert.equal(httpApproval.status,200,await httpApproval.clone().text());
      const approvedHttp=await httpApproval.json() as {revision:number};
      const httpDispatchBody={expectedRevision:approvedHttp.revision,
        lines:[{lineId:httpLine,dispatchBase:1}]};
      assert.equal((await postTransfer(destOnlyToken,
        '/'+httpRequest.transferId+'/dispatch',httpDispatchBody)).status,403);
      const httpDispatchKey=testKey();
      const dispatchedHttp=await postTransfer(sourceOnlyToken,
        '/'+httpRequest.transferId+'/dispatch',httpDispatchBody,httpDispatchKey);
      assert.equal(dispatchedHttp.status,200,await dispatchedHttp.clone().text());
      const dispatchedData=await dispatchedHttp.json() as {revision:number};
      const replayedHttpDispatch=await postTransfer(sourceOnlyToken,
        '/'+httpRequest.transferId+'/dispatch',httpDispatchBody,httpDispatchKey);
      assert.equal(replayedHttpDispatch.status,200);
      assert.equal((await replayedHttpDispatch.json() as {replayed:boolean}).replayed,true);
      const httpReceiveBody={expectedRevision:dispatchedData.revision,
        inspectionEvidence:'One unit independently verified at receiving shelf',
        lines:[{lineId:httpLine,acceptedBase:1,quarantinedBase:0,lostBase:0,returnedBase:0}]};
      assert.equal((await postTransfer(sourceOnlyToken,
        '/'+httpRequest.transferId+'/receipts',httpReceiveBody)).status,403);
      const httpReceiptKey=testKey();
      const httpReceipt=await postTransfer(destOnlyToken,
        '/'+httpRequest.transferId+'/receipts',httpReceiveBody,httpReceiptKey);
      assert.equal(httpReceipt.status,200,await httpReceipt.clone().text());
      assert.equal((await httpReceipt.json() as {status:string}).status,'RECEIVED');
      const httpReceiptReplay=await postTransfer(destOnlyToken,
        '/'+httpRequest.transferId+'/receipts',httpReceiveBody,httpReceiptKey);
      assert.equal(httpReceiptReplay.status,200);
      assert.equal((await httpReceiptReplay.json() as {replayed:boolean}).replayed,true);
      const httpTotals=await admin.query<{physical:string;global:string}>(`
        SELECT (SELECT COALESCE(SUM(physical_base),0)::text FROM location_stock
          WHERE shop_id=$1 AND product_id=$2) AS physical,
          (SELECT stock_on_hand::text FROM catalog_products
          WHERE shop_id=$1 AND id=$2) AS global`,[shopId,custodyProductId]);
      assert.deepEqual(httpTotals.rows[0],{physical:'6',global:'6'});
      assert.equal((await read('/api/shops/'+shopId+
        '/inventory-locations/'+destination+'/stock',sourceOnlyToken)).status,403);
      const availabilityPath='/api/shops/'+shopId+'/inventory-availability/'+productId;
      type AvailabilityRow={locationId:string;branchId:string|null;kind:string;physicalBase:string|null;reservedBase:string|null;unreservedUsableBase:string|null;evidence:string};
      const availability=async(token:string)=>{
        const response=await read(availabilityPath,token);
        assert.equal(response.status,200,await response.clone().text());
        const data=await response.json() as {locations:AvailabilityRow[];reservationGuaranteed:boolean};
        assert.equal(data.reservationGuaranteed,false);
        return data.locations;
      };
      const ownerAvailability=await availability(ownerToken);
      const cashierAvailability=await availability(cashierToken);
      assert.ok(ownerAvailability.some(l=>l.locationId===source));
      assert.ok(ownerAvailability.some(l=>l.locationId===destination));
      assert.ok(cashierAvailability.some(l=>l.locationId===source));
      assert.ok(cashierAvailability.every(l=>l.branchId===sourceBranch));
      const physical=await admin.query('SELECT location_id,physical_base::text,reserved_base::text FROM location_stock WHERE shop_id=$1 AND product_id=$2',[shopId,productId]);
      for(const l of ownerAvailability){
        const s=physical.rows.find(x=>x.location_id===l.locationId);
        assert.equal(l.physicalBase,s?.physical_base??null);
        assert.equal(l.reservedBase,s?.reserved_base??null);
        assert.equal(l.unreservedUsableBase,!s?null:l.kind==='QUARANTINE'?'0':String(BigInt(s.physical_base)-BigInt(s.reserved_base)));
      }
      assert.equal((await read(availabilityPath)).status,401);
      assert.equal((await read('/api/shops/'+shopId+'/inventory-availability/'+foreignProductId,ownerToken)).status,404);
      assert.equal((await read('/api/shops/'+shopB+'/inventory-availability/'+foreignProductId,ownerToken)).status,403);
      const denied=await read('/api/shops/'+shopId+'/branches/'+destBranch+'/access',cashierToken);
      assert.equal(denied.status,403,'revoked cashier grant must block branch');
      const visibleTransfers=await read('/api/shops/'+shopId+'/inventory-transfers',cashierToken);
      assert.equal(visibleTransfers.status,200);
      assert.ok((await visibleTransfers.json() as {transfers:{id:string}[]}).transfers.some(t=>t.id===transferId),
        'Source custodian must retain visibility after losing destination grant');
      const sourceDetail=await read('/api/shops/'+shopId+'/inventory-transfers/'+transferId,cashierToken);
      assert.equal(sourceDetail.status,200,await sourceDetail.clone().text());
      const sourceRights=await sourceDetail.json() as {canDispatch:boolean;canReceive:boolean};
      assert.equal(sourceRights.canDispatch,true);
      assert.equal(sourceRights.canReceive,false);
      const ownerTransfers=await read('/api/shops/'+shopId+'/inventory-transfers',ownerToken);
      assert.ok((await ownerTransfers.json() as {transfers:{id:string}[]}).transfers.some(t=>t.id===transferId));
      const replayPost=(suffix:string,key:string,body:object)=>fetch(root+'/api/shops/'+shopId+'/inventory-transfers/'+transferId+'/'+suffix,{
        method:'POST',headers:{cookie:'ozzyl_session='+cashierToken,'x-ozzyl-client':'1',
          'idempotency-key':key,'content-type':'application/json'},body:JSON.stringify(body)});
      const beforeReplay=await admin.query('SELECT COUNT(*)::int AS n FROM location_stock_events WHERE shop_id=$1',[shopId]);
      const permittedDispatch=await replayPost('dispatch',dispatchReplayKey,dispatchReplayBody);
      assert.equal(permittedDispatch.status,200,await permittedDispatch.clone().text());
      assert.equal((await permittedDispatch.json() as {replayed:boolean}).replayed,true);
      // This transfer is terminal after independent loss/shortage reconciliation.
      // A fresh receipt must be rejected on state before any branch mutation.
      const terminalReceipt=await replayPost('receipts',testKey(),{...receiptReplayBody,expectedRevision:revision});
      assert.equal(terminalReceipt.status,409,await terminalReceipt.clone().text());
      assert.equal((await terminalReceipt.json() as {code:string}).code,'G16_NOT_DISPATCHED');
      const originReplay=await replayPost('return-receipts',reverseReplayKey,reverseReplayBody);
      assert.equal(originReplay.status,200,await originReplay.clone().text());
      assert.equal((await originReplay.json() as {replayed:boolean}).replayed,true);
      await scopedG16Tx(shopId,tx=>authority.g16GrantTx(tx,owner,testKey(),
        {branchId:sourceBranch,userId:cashierId,active:false,expectedRevision:1}));
      const deniedOrigin=await replayPost('return-receipts',reverseReplayKey,reverseReplayBody);
      assert.equal(deniedOrigin.status,403,await deniedOrigin.text());
      const afterReplay=await admin.query('SELECT COUNT(*)::int AS n FROM location_stock_events WHERE shop_id=$1',[shopId]);
      assert.equal(afterReplay.rows[0].n,beforeReplay.rows[0].n);
      const originalLoc=await admin.query('SELECT id,code,name,kind,branch_id,active,revision::text FROM inventory_locations WHERE shop_id=$1 AND id=$2',[shopId,source]);
      const originalStock=await admin.query('SELECT * FROM location_stock WHERE shop_id=$1 AND location_id=$2 ORDER BY product_id',[shopId,source]);
      const renameKey=testKey(), renameBody={name:'Renamed source location',expectedRevision:Number(originalLoc.rows[0].revision)};
      const rename=(token:string,loc:string,key:string,body:object)=>fetch(root+'/api/shops/'+shopId+'/inventory-locations/'+loc,{
        method:'PATCH',headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key,'content-type':'application/json'},
        body:JSON.stringify(body)});
      assert.equal((await rename(cashierToken,source,testKey(),renameBody)).status,403);
      assert.equal((await rename(ownerToken,randomUUID(),testKey(),renameBody)).status,404);
      const renamed=await rename(ownerToken,source,renameKey,renameBody);
      assert.equal(renamed.status,200,await renamed.clone().text());
      const renamedReplay=await rename(ownerToken,source,renameKey,renameBody);
      assert.equal(renamedReplay.status,200);
      assert.equal((await renamedReplay.json() as {replayed:boolean}).replayed,true);
      assert.equal((await rename(ownerToken,source,testKey(),{...renameBody,name:'Stale rename'})).status,409);
      assert.equal((await rename(ownerToken,source,testKey(),{...renameBody,branchId:destBranch})).status,422);
      const newLoc=await admin.query('SELECT id,code,name,kind,branch_id,active,revision::text FROM inventory_locations WHERE shop_id=$1 AND id=$2',[shopId,source]);
      assert.deepEqual(newLoc.rows[0],{...originalLoc.rows[0],name:renameBody.name,revision:String(renameBody.expectedRevision+1)});
      assert.deepEqual((await admin.query('SELECT * FROM location_stock WHERE shop_id=$1 AND location_id=$2 ORDER BY product_id',[shopId,source])).rows,originalStock.rows);
      // Configuration changes must preserve the original physical identity.
      const empty=await scopedG16Tx(shopId,tx=>authority.g16CreateLocationTx(tx,owner,testKey(),
        {branchId:sourceBranch,code:'EMPTY-WH',name:'Unused warehouse',kind:'WAREHOUSE'}));
      const unknownBalance=(await availability(ownerToken)).find(l=>l.locationId===empty.locationId);
      assert.equal(unknownBalance?.evidence,'NO_BALANCE');
      assert.equal(unknownBalance?.physicalBase,null);
      assert.equal(unknownBalance?.unreservedUsableBase,null);
      assert.deepEqual(await availability(cashierToken),[],'Both grants revoked');
      const state=(token:string,loc:string,key:string,body:object)=>fetch(root+'/api/shops/'+shopId+'/inventory-locations/'+loc+'/state',{
        method:'PATCH',headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key,'content-type':'application/json'},
        body:JSON.stringify(body)});
      const deactivate={active:false,expectedRevision:1,reason:'Unused warehouse temporarily closed'};
      assert.equal((await state(cashierToken,empty.locationId,testKey(),deactivate)).status,403);
      const stocked=await state(ownerToken,source,testKey(),{...deactivate,expectedRevision:renameBody.expectedRevision+1});
      assert.equal(stocked.status,409,await stocked.clone().text());
      assert.equal((await stocked.json() as {code:string}).code,'G16_LOCATION_STOCK_BLOCKS_DEACTIVATION');
      // An unreviewed optional custody relation must not be interpreted as empty.
      await admin.query(`CREATE TABLE public.g16_qa_unknown_custody (
        shop_id uuid NOT NULL, location_id uuid NOT NULL,
        FOREIGN KEY(shop_id,location_id) REFERENCES public.inventory_locations(shop_id,id));
        ALTER TABLE public.g16_qa_unknown_custody ENABLE ROW LEVEL SECURITY;
        ALTER TABLE public.g16_qa_unknown_custody FORCE ROW LEVEL SECURITY;
        CREATE POLICY g16_qa_unknown_scope ON public.g16_qa_unknown_custody USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
        GRANT SELECT(shop_id,location_id) ON public.g16_qa_unknown_custody TO ozzyl_g16_executor;`);
      try{
        const unknown=await state(ownerToken,empty.locationId,testKey(),deactivate);
        assert.equal(unknown.status,409,await unknown.clone().text());
        assert.equal((await unknown.json() as {code:string}).code,'G16_LOCATION_CUSTODY_CHECK_NOT_CERTIFIED');
      }finally{await admin.query('DROP TABLE public.g16_qa_unknown_custody');}
      const stateKey=testKey();
      const closed=await state(ownerToken,empty.locationId,stateKey,deactivate);
      assert.equal(closed.status,200,await closed.clone().text());
      assert.equal((await closed.json() as {active:boolean}).active,false);
      assert.ok(!(await availability(ownerToken)).some(l=>l.locationId===empty.locationId));
      const closedReplay=await state(ownerToken,empty.locationId,stateKey,deactivate);
      assert.equal(closedReplay.status,200);
      assert.equal((await closedReplay.json() as {replayed:boolean}).replayed,true);
      assert.equal((await read('/api/shops/'+shopId+'/inventory-locations/'+empty.locationId+'/stock',ownerToken)).status,403);
      assert.equal((await state(ownerToken,empty.locationId,testKey(),{...deactivate,active:true})).status,409);
      const resumed=await state(ownerToken,empty.locationId,testKey(),{active:true,expectedRevision:2,reason:'Warehouse reopened for operation'});
      assert.equal(resumed.status,200,await resumed.clone().text());
      const originalEmpty=await admin.query('SELECT code,kind,branch_id,active,revision::text FROM inventory_locations WHERE shop_id=$1 AND id=$2',[shopId,empty.locationId]);
      assert.deepEqual(originalEmpty.rows[0],{code:'EMPTY-WH',kind:'WAREHOUSE',branch_id:sourceBranch,active:true,revision:'3'});
      const pendingTransfer=await scopedG16Tx(shopId,tx=>transfers.g16RequestTransferTx(tx,owner,testKey(),
        {sourceLocationId:source,destinationLocationId:empty.locationId,reason:'Pending empty warehouse transfer',lines:[{productId,requestedBase:1}]}));
      const blocked=await state(ownerToken,empty.locationId,testKey(),{...deactivate,expectedRevision:3});
      assert.equal(blocked.status,409);
      assert.equal((await blocked.json() as {code:string}).code,'G16_LOCATION_OPEN_TRANSFER_BLOCKS_DEACTIVATION');
      await scopedG16Tx(shopId,tx=>transfers.g16CancelTransferTx(tx,owner,testKey(),pendingTransfer.transferId,{expectedRevision:pendingTransfer.revision,reason:'Cancel synthetic request'}));
      const historyBlocked=await state(ownerToken,empty.locationId,testKey(),{...deactivate,expectedRevision:3});
      assert.equal(historyBlocked.status,409);
      assert.equal((await historyBlocked.json() as {code:string}).code,'G16_LOCATION_CUSTODY_HISTORY_BLOCKS_DEACTIVATION');
      const posted=await fetch(root+'/api/shops/'+shopId+'/inventory-transfers',{
        method:'POST',headers:{cookie:'ozzyl_session='+ownerToken,
          'x-ozzyl-client':'1','idempotency-key':testKey(),
          'content-type':'application/json'},
        body:JSON.stringify({sourceLocationId:source,destinationLocationId:destination,
          reason:'Authenticated HTTP request only',
          lines:[{productId,requestedBase:1}]})
      });
      assert.equal(posted.status,200,
        'authenticated owner must create real transfer request');
      const day=new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
      const orderHeaders=()=>({cookie:'ozzyl_session='+ownerToken,
        'x-ozzyl-client':'1','idempotency-key':testKey(),
        'content-type':'application/json'});
      const service=await fetch(root+'/api/shops/'+shopId+'/orders',{
        method:'POST',headers:orderHeaders(),
        body:JSON.stringify({branchId:sourceBranch,
          customer:{name:'Authenticated Finance Service',phone:'01712345678'},
          lines:[{description:'No-stock branch service',quantity:'1',
            unitPriceMinor:1200,requiresDelivery:false}],
          handoverMethod:'TAKE_NOW',initialPayments:[]})
      });
      assert.equal(service.status,201,'ACTIVE service source must be HTTP-accepted: '+await service.clone().text());
      const id=(await service.json() as {order:{invoiceId:string}}).order.invoiceId;
      const collection=await fetch(root+'/api/shops/'+shopId+'/orders/'+id+'/payments',{
        method:'POST',headers:orderHeaders(),
        body:JSON.stringify({amountMinor:1200,method:'MANUAL_BANK',receivedOn:day,
          branchId:destBranch})
      });
      assert.equal(collection.status,200,'cross-branch original collection via HTTP: '+await collection.clone().text());
      const result=await collection.json() as {order:{dueMinor:number}};
      assert.equal(result.order.dueMinor,0);
    }finally{await api.close();}
  });
  console.log('G16 PG18:',count,'/',count,'PASS');
}finally{
  await endG16Pool().catch(()=>undefined);
  await endPoolOnce(admin);await endPoolOnce(app);
}}
await main();
