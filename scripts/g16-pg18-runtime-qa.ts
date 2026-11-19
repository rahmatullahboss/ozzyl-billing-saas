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
const admin=new pg.Pool({connectionString:ownerUrl,max:5});
const app=new pg.Pool({connectionString:appUrl,max:4});
const [shopId,shopB]=[randomUUID(),randomUUID()];
const [ownerId,cashierId,ownerB]=[randomUUID(),randomUUID(),randomUUID()];
const productId=randomUUID(),foreignProductId=randomUUID();
const testKey=()=>randomUUID().replaceAll('-','');
const principal=(shop:string,id:string,role:'OWNER'|'CASHIER')=>({
  actor:{id,shopId:shop,role,shopName:'Synthetic',
    activeUntil:new Date('2100-01-01'),subscriptionMode:'FIXED' as const,
    subscriptionDisabledAt:null,email:'qa@example.invalid',name:'Synthetic'} as any,
  sessionHash:'fixture-'+id
});
const owner=principal(shopId,ownerId,'OWNER');
const cashier=principal(shopId,cashierId,'CASHIER');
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
async function main(){
try{
  const proof=await admin.query('SELECT current_database() AS db,inet_server_port() AS port');
  assert.equal(proof.rows[0].db,'g16qa');
  assert.equal(proof.rows[0].port,5432);
  await admin.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
  await migrate();
  const sql=await readFile(new URL('../sql/candidates/g16_location_runtime_UNNUMBERED.sql',
    import.meta.url),'utf8');
  await scopedAdmin(shopId,async tx=>{
    await tx.query(sql);
    await tx.query('CREATE ROLE g16_writer LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE');
    await tx.query('GRANT ozzyl_g16_executor TO g16_writer WITH INHERIT TRUE');
    await tx.query('GRANT USAGE ON SCHEMA public TO g16_writer');
  });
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
  for(const [i,id] of [ownerId,cashierId,ownerB].entries()){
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
    VALUES($1,$3,'OWNER',true),($1,$4,'CASHIER',true),($2,$5,'OWNER',true)`,
    [shopId,shopB,ownerId,cashierId,ownerB]);
  await admin.query(`INSERT INTO catalog_products(
    shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces)
    VALUES($1,$2,'QA SKU',100,true,true,100,20),
          ($3,$4,'Foreign SKU',100,true,true,99,0)`,
    [shopId,productId,shopB,foreignProductId]);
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
    assert.equal(ownerReport.authority.certified,false);
    assert.equal(ownerReport.unapportionedHistory?.historicInvoices,'0');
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
    const r=await admin.query('SELECT physical_base FROM location_stock WHERE location_id=$1',[source]);
    assert.equal(Number(r.rows[0].physical_base),100);
  });
  await pass('dispatch 80, in-transit conserved',async()=>{
    const r=await scopedG16Tx(shopId,tx=>transfers.g16DispatchTransferTx(
      tx,cashier,testKey(),transferId,{expectedRevision:revision,
        lines:[{lineId,dispatchBase:80}]}));
    revision=r.revision;
    const d=await scopedApp(shopId,tx=>transfers.g16TransferDetailTx(tx,cashier,transferId));
    assert.equal(d.lines[0].inTransitBase,80);
    const onHand=await admin.query('SELECT stock_on_hand FROM catalog_products WHERE id=$1',[productId]);
    assert.equal(Number(onHand.rows[0].stock_on_hand),100);
  });
  await pass('partial receipt, quarantine and return-to-origin',async()=>{
    const r=await scopedG16Tx(shopId,tx=>transfers.g16ReceiveTransferTx(
      tx,cashier,testKey(),transferId,{
        expectedRevision:revision,quarantineLocationId:quarantine,
        inspectionEvidence:'Synthetic 55 physical units inspected',
        lines:[{lineId,acceptedBase:40,quarantinedBase:10,lostBase:0,returnedBase:5}]}));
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
  await pass('origin return requires independent physical receipt and supports partial',async()=>{
    await assert.rejects(scopedG16Tx(shopId,tx=>transfers.g16ReceiveReturnAtOriginTx(
      tx,cashier,testKey(),transferId,{expectedRevision:revision,
        inspectionEvidence:'Origin physical inspection documented',
        lines:[{lineId,receivedBackBase:6}]})),hasCode('G16_OVER_RETURN_RECEIPT'));
    const restored=await scopedG16Tx(shopId,tx=>transfers.g16ReceiveReturnAtOriginTx(
      tx,cashier,testKey(),transferId,{expectedRevision:revision,
        inspectionEvidence:'Three of five return units physically counted',
        lines:[{lineId,receivedBackBase:3}]}));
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
      await tx.query(`INSERT INTO catalog_products(
        shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces)
        VALUES($1,$2,'Concurrent QA SKU',100,true,true,60,0)`,
        [shopId,productConcurrent]);
      await tx.query(`INSERT INTO location_stock(
        shop_id,location_id,product_id,physical_base,reserved_base)
        VALUES($1,$2,$4,60,0),($1,$3,$4,0,0)`,
        [shopId,source,destination,productConcurrent]);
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
      await tx.query(`INSERT INTO catalog_products(
        shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces)
        VALUES($1,$2,'Checkout Transfer Race SKU',100,true,true,50,0)`,[shopId,product]);
      await tx.query(`INSERT INTO location_stock(
        shop_id,location_id,product_id,physical_base,reserved_base)
        VALUES($1,$2,$4,50,0),($1,$3,$4,0,0)`,[shopId,source,destination,product]);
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
    const ownerToken='g16-http-'+randomUUID();
    const cashierToken='g16-http-'+randomUUID();
    await admin.query(`UPDATE users SET email_verified_at=now()
      WHERE id=ANY($1::uuid[])`,[[ownerId,cashierId]]);
    for(const [userId,token] of [[ownerId,ownerToken],[cashierId,cashierToken]]){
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
      const denied=await read('/api/shops/'+shopId+'/branches/'+destBranch+'/access',cashierToken);
      assert.equal(denied.status,403,'revoked cashier grant must block branch');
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
    }finally{await api.close();}
  });
  console.log('G16 PG18:',count,'/',count,'PASS');
}finally{
  await endG16Pool().catch(()=>undefined);
  await admin.end();await app.end();
}}
await main();
