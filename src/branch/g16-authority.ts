import type {G16Tx,G16Principal} from './g16-common.js';
import {g16PrincipalTx,g16BranchTx,g16LocationTx,g16AuthorityTx,
  g16Fail,g16Once,g16Audit} from './g16-common.js';
import {g16AssertCutoverEvidence,type G16CutoverEvidence} from '../../shared/g16-branch-warehouse-contract.js';
import {g16CertifiedOpeningProofTx,g16OpeningEpochLockTx} from './g16-opening-certification.js';

export async function g16BranchesTx(tx:G16Tx,principal:G16Principal){
  await g16PrincipalTx(tx,principal);
  const shopId=principal.actor.shopId;
  const list=await tx.query(`SELECT b.id,b.code,b.name,b.active,b.revision::text AS revision
    FROM branches b
    WHERE b.shop_id=$1 AND (
      $3='OWNER' OR (b.active AND EXISTS (
        SELECT 1 FROM branch_memberships g
        WHERE g.shop_id=b.shop_id AND g.branch_id=b.id
          AND g.user_id=$2 AND g.active=true)))
    ORDER BY b.code LIMIT 200`,[shopId,principal.actor.id,principal.actor.role]);
  return {branches:list.rows};
}
export async function g16CreateBranchTx(tx:G16Tx,principal:G16Principal,key:string,
  body:{code:string;name:string}){
  await g16PrincipalTx(tx,principal,true);
  return g16Once(tx,principal,'G16_BRANCH_CREATE',key,body,async()=>{
    const created=await tx.query<{id:string;revision:string}>(`INSERT INTO branches(
      shop_id,code,name,created_by) VALUES($1,$2,$3,$4)
      RETURNING id,revision::text`,[principal.actor.shopId,body.code,body.name,principal.actor.id]);
    const branch=created.rows[0];
    await tx.query(`INSERT INTO g16_branch_access_events(
      shop_id,branch_id,actor_user_id,action,prior_revision,new_revision,detail)
      VALUES($1,$2,$3,'CREATE',0,1,$4::jsonb)`,
      [principal.actor.shopId,branch.id,principal.actor.id,JSON.stringify(body)]);
    await g16Audit(tx,principal,'G16_BRANCH_CREATED',branch.id,body);
    return {branchId:branch.id,revision:branch.revision};
  });
}
export async function g16UpdateBranchTx(tx:G16Tx,principal:G16Principal,key:string,
  branchId:string,body:{name?:string;active?:boolean;expectedRevision:number}){
  await g16PrincipalTx(tx,principal,true);
  return g16Once(tx,principal,'G16_BRANCH_UPDATE',key,{branchId,...body},async()=>{
    const r=await tx.query<{name:string;active:boolean;revision:string}>(`
      SELECT name,active,revision::text FROM branches
      WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[principal.actor.shopId,branchId]);
    if(!r.rows[0])g16Fail('G16_BRANCH_NOT_FOUND',404);
    const before=r.rows[0];
    if(Number(before.revision)!==body.expectedRevision)g16Fail('G16_STALE_BRANCH_REVISION');
    if(body.active===false&&before.active){
      const open=await tx.query(`SELECT 1 FROM branch_transfers t
        JOIN inventory_locations l ON l.shop_id=t.shop_id
          AND l.id IN(t.source_location_id,t.destination_location_id)
        WHERE t.shop_id=$1 AND l.branch_id=$2
          AND t.status NOT IN('RECEIVED','CANCELLED') LIMIT 1`,
        [principal.actor.shopId,branchId]);
      if(open.rowCount)g16Fail('G16_OPEN_TRANSFER_BLOCKS_DEACTIVATION');
      const stocked=await tx.query(`SELECT 1 FROM location_stock s
        JOIN inventory_locations l ON l.shop_id=s.shop_id AND l.id=s.location_id
        WHERE s.shop_id=$1 AND l.branch_id=$2
          AND (s.physical_base>0 OR s.reserved_base>0) LIMIT 1`,
        [principal.actor.shopId,branchId]);
      if(stocked.rowCount)g16Fail('G16_NONEMPTY_LOCATION_BLOCKS_DEACTIVATION');
      const shift=await tx.query(`SELECT 1 FROM cash_shifts
        WHERE shop_id=$1 AND status='OPEN'
          AND (branch_id=$2 OR branch_id IS NULL) LIMIT 1`,
        [principal.actor.shopId,branchId]);
      if(shift.rowCount)g16Fail('G16_OPEN_SHIFT_BLOCKS_DEACTIVATION');
    }
    const changedName=body.name!==undefined&&body.name!==before.name;
    const changedActive=body.active!==undefined&&body.active!==before.active;
    if(!changedName&&!changedActive)g16Fail('G16_NO_BRANCH_CHANGE',422);
    const saved=await tx.query<{revision:string}>(`UPDATE branches
      SET name=$3,active=$4,revision=revision+1
      WHERE shop_id=$1 AND id=$2 AND revision=$5 RETURNING revision::text`,
      [principal.actor.shopId,branchId,body.name??before.name,
       body.active??before.active,before.revision]);
    if(saved.rowCount!==1)g16Fail('G16_STALE_BRANCH_REVISION');
    const action=changedActive?(body.active?'ACTIVATE':'DEACTIVATE'):'RENAME';
    await tx.query(`INSERT INTO g16_branch_access_events(
      shop_id,branch_id,actor_user_id,action,prior_revision,new_revision,detail)
      VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`,
      [principal.actor.shopId,branchId,principal.actor.id,action,
       before.revision,saved.rows[0].revision,JSON.stringify(body)]);
    await g16Audit(tx,principal,'G16_BRANCH_UPDATED',branchId,{action,...body});
    return {branchId,revision:saved.rows[0].revision};
  });
}
export async function g16GrantTx(tx:G16Tx,principal:G16Principal,key:string,body:{
  branchId:string;userId:string;active:boolean;expectedRevision:number
}){
  await g16PrincipalTx(tx,principal,true);
  return g16Once(tx,principal,'G16_BRANCH_GRANT',key,body,async()=>{
    await g16BranchTx(tx,principal,body.branchId,'ADMIN');
    try{
      await tx.query('SELECT public.g16_assert_target_cashier($1,$2)',
        [principal.actor.shopId,body.userId]);
    }catch(error){
      if((error as {code?:string}).code==='42501')g16Fail('G16_TARGET_NOT_ACTIVE_CASHIER',403);
      throw error;
    }
    const prior=await tx.query<{active:boolean;grant_revision:string}>(`
      SELECT active,grant_revision::text FROM branch_memberships
      WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3 FOR UPDATE`,
      [principal.actor.shopId,body.branchId,body.userId]);
    let revision=1;
    if(!prior.rowCount){
      if(body.expectedRevision!==0)g16Fail('G16_STALE_GRANT_REVISION');
      if(!body.active)g16Fail('G16_NONEXISTENT_GRANT_REVOKE');
      await tx.query(`INSERT INTO branch_memberships(
        shop_id,branch_id,user_id,active,granted_by,grant_revision)
        VALUES($1,$2,$3,true,$4,1)`,
        [principal.actor.shopId,body.branchId,body.userId,principal.actor.id]);
    }else{
      const previous=prior.rows[0];
      if(Number(previous.grant_revision)!==body.expectedRevision)g16Fail('G16_STALE_GRANT_REVISION');
      if(previous.active===body.active)g16Fail('G16_UNCHANGED_GRANT',422);
      revision=Number(previous.grant_revision)+1;
      await tx.query(`UPDATE branch_memberships SET active=$4,grant_revision=$5,
        granted_by=$6,granted_at=now(),revoked_at=CASE WHEN $4 THEN NULL ELSE now() END
        WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3`,
        [principal.actor.shopId,body.branchId,body.userId,body.active,revision,principal.actor.id]);
    }
    await tx.query(`INSERT INTO g16_branch_access_events(
      shop_id,branch_id,target_user_id,actor_user_id,action,
      prior_revision,new_revision,detail)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
      [principal.actor.shopId,body.branchId,body.userId,principal.actor.id,
       body.active?'GRANT':'REVOKE',body.expectedRevision,revision,
       JSON.stringify({active:body.active})]);
    await g16Audit(tx,principal,body.active?'G16_ACCESS_GRANTED':'G16_ACCESS_REVOKED',
      body.branchId,{targetUserId:body.userId,revision});
    return {branchId:body.branchId,userId:body.userId,active:body.active,revision};
  });
}
export async function g16ListGrantsTx(tx:G16Tx,principal:G16Principal,branchId:string){
  await g16PrincipalTx(tx,principal,true);
  await g16BranchTx(tx,principal,branchId,'ADMIN');
  const rows=await tx.query<{userId:string;active:boolean;revision:string}>(`
    SELECT user_id AS "userId",active,grant_revision::text AS revision
    FROM branch_memberships WHERE shop_id=$1 AND branch_id=$2
    ORDER BY user_id LIMIT 500`,[principal.actor.shopId,branchId]);
  return {branchId,grants:rows.rows};
}
export async function g16ListLocationsTx(tx:G16Tx,principal:G16Principal){
  await g16PrincipalTx(tx,principal);
  const rows=await tx.query(`SELECT l.id,l.branch_id AS "branchId",
    l.code,l.name,l.kind,l.active,l.revision::text AS revision,
    br.name AS "branchName",br.active AS "branchActive"
    FROM inventory_locations l LEFT JOIN branches br ON br.shop_id=l.shop_id AND br.id=l.branch_id
    WHERE l.shop_id=$1 AND ($3='OWNER' OR
      (l.active AND l.branch_id IS NOT NULL AND EXISTS(
        SELECT 1 FROM branch_memberships b
        JOIN branches br ON br.shop_id=b.shop_id AND br.id=b.branch_id AND br.active=true
         WHERE b.shop_id=l.shop_id AND b.branch_id=l.branch_id
          AND b.user_id=$2 AND b.active=true)))
    ORDER BY l.code LIMIT 500`,
    [principal.actor.shopId,principal.actor.id,principal.actor.role]);
  // Counterparty discovery is minimal routing metadata, NOT a branch grant or
  // physical stock listing. Cashiers need an active grant somewhere to plan an
  // outbound transfer, but cannot inspect another branch's stock through this.
  const destinations=await tx.query<{id:string;branchId:string|null;code:string;name:string;kind:string}>(`
    SELECT l.id,l.branch_id AS "branchId",l.code,l.name,l.kind
    FROM inventory_locations l
    LEFT JOIN branches b ON b.shop_id=l.shop_id AND b.id=l.branch_id
    WHERE l.shop_id=$1 AND l.active AND l.kind<>'QUARANTINE'
      AND (l.branch_id IS NULL OR b.active)
      AND ($3='OWNER' OR (
        l.branch_id IS NOT NULL AND EXISTS(
          SELECT 1 FROM branch_memberships m
          JOIN branches granted ON granted.shop_id=m.shop_id
            AND granted.id=m.branch_id AND granted.active
          WHERE m.shop_id=$1 AND m.user_id=$2 AND m.active
        )))
    ORDER BY l.code LIMIT 500`,
    [principal.actor.shopId,principal.actor.id,principal.actor.role]);
  const capability=await tx.query<{multiLocationOrderReady:boolean;crossBranchOrderReady:boolean;splitOrderReady:boolean;cashierRemotePickupReady:boolean;allRemoteIssueReady:boolean;reservationExpiryReady:boolean;reservationAutoExpiryReady:boolean}>(`SELECT
    ($1='OWNER' AND to_regprocedure('public.g16_cross_branch_order_admitted()') IS NOT NULL) AS "crossBranchOrderReady",
    ($1='OWNER' AND to_regprocedure('public.g16_cross_branch_order_admitted()') IS NOT NULL AND to_regprocedure('public.g16_cross_branch_partial_return_ready()') IS NOT NULL) AS "splitOrderReady",
    ($1='CASHIER' AND to_regprocedure('public.g16_cashier_remote_pickup_ready()') IS NOT NULL) AS "cashierRemotePickupReady",
    ($1='OWNER' AND to_regprocedure('public.g16_all_remote_issue_ready()') IS NOT NULL AND to_regprocedure('public.g16_cross_branch_order_admitted()') IS NOT NULL AND to_regprocedure('public.g16_cross_branch_partial_return_ready()') IS NOT NULL) AS "allRemoteIssueReady",
    to_regprocedure('public.g16_restore_original_multilocation_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)') IS NOT NULL AS "multiLocationOrderReady",
    to_regprocedure('public.g16_set_original_reservation_expiry(uuid,uuid,uuid,text,date)') IS NOT NULL AS "reservationExpiryReady",
    (to_regprocedure('public.g16_authorize_original_auto_expiry(uuid,uuid,uuid,text)') IS NOT NULL AND to_regprocedure('public.g16_assert_expiry_worker_scope(uuid)') IS NOT NULL) AS "reservationAutoExpiryReady"`,[principal.actor.role]);
  return {locations:rows.rows,transferDestinations:destinations.rows,...capability.rows[0],reservationAutoExpiryReady:process.env.OZZYL_G16_AUTO_EXPIRY_ENABLED==='true'&&capability.rows[0]?.reservationAutoExpiryReady===true};
}
export async function g16CreateLocationTx(tx:G16Tx,principal:G16Principal,key:string,body:{
  branchId:string|null;code:string;name:string;kind:'SALEABLE'|'WAREHOUSE'|'QUARANTINE'
}){
  await g16PrincipalTx(tx,principal,true);
  return g16Once(tx,principal,'G16_LOCATION_CREATE',key,body,async()=>{
    if(body.branchId)await g16BranchTx(tx,principal,body.branchId,'ADMIN');
    const r=await tx.query<{id:string}>(`INSERT INTO inventory_locations(
      shop_id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
      [principal.actor.shopId,body.branchId,body.code,body.name,body.kind,principal.actor.id]);
    await g16Audit(tx,principal,'G16_LOCATION_CREATED',r.rows[0].id,body);
    return {locationId:r.rows[0].id};
  });
}
/** Metadata correction only: the original physical location identity stays immutable. */
export async function g16RenameLocationTx(tx:G16Tx,principal:G16Principal,key:string,
  locationId:string,body:{name:string;expectedRevision:number}){
  await g16PrincipalTx(tx,principal,true);
  const name=body.name.trim();
  if(name.length<2||name.length>120)g16Fail('G16_INVALID_LOCATION_NAME',422);
  return g16Once(tx,principal,'G16_LOCATION_RENAME',key,{locationId,...body},async()=>{
    const shopId=principal.actor.shopId;
    const prior=await tx.query<{name:string;revision:string}>(`SELECT name,revision::text
      FROM inventory_locations WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[shopId,locationId]);
    if(!prior.rows[0])g16Fail('G16_LOCATION_NOT_FOUND',404);
    const before=prior.rows[0];
    if(Number(before.revision)!==body.expectedRevision)g16Fail('G16_STALE_LOCATION_REVISION');
    if(before.name===name)g16Fail('G16_NO_LOCATION_CHANGE',422);
    const saved=await tx.query<{revision:string}>(`UPDATE inventory_locations SET name=$3,revision=revision+1
      WHERE shop_id=$1 AND id=$2 AND revision=$4 RETURNING revision::text`,
      [shopId,locationId,name,before.revision]);
    if(saved.rowCount!==1)g16Fail('G16_STALE_LOCATION_REVISION');
    await g16Audit(tx,principal,'G16_LOCATION_RENAMED',locationId,{
      originalName:before.name,name,priorRevision:before.revision,newRevision:saved.rows[0].revision
    });
    return {locationId,revision:saved.rows[0].revision};
  });
}
/**
 * Change availability, never delete or move a physical identity. Retiring a
 * previously used location is intentionally blocked until all delegated
 * historical-return/service authorities certify a relocation workflow.
 */
export async function g16SetLocationActiveTx(tx:G16Tx,principal:G16Principal,key:string,
  locationId:string,body:{active:boolean;expectedRevision:number;reason:string}){
  await g16PrincipalTx(tx,principal,true);
  const reason=body.reason.trim();
  if(reason.length<12||reason.length>300)g16Fail('G16_LOCATION_STATE_REASON_REQUIRED',422);
  return g16Once(tx,principal,'G16_LOCATION_STATE',key,{locationId,...body},async()=>{
    const shop=principal.actor.shopId;
    const prior=await tx.query<{active:boolean;branch_id:string|null;revision:string}>(`SELECT active,branch_id,revision::text
      FROM inventory_locations WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[shop,locationId]);
    const loc=prior.rows[0];
    if(!loc)g16Fail('G16_LOCATION_NOT_FOUND',404);
    if(Number(loc.revision)!==body.expectedRevision)g16Fail('G16_STALE_LOCATION_REVISION');
    if(loc.active===body.active)g16Fail('G16_NO_LOCATION_CHANGE',422);
    if(body.active&&loc.branch_id)await g16BranchTx(tx,principal,loc.branch_id,'ADMIN');
    if(!body.active){
      // Existing writers lock the original location before appending custody.
      // Reject retired historical sources rather than stranding a later return.
      const stock=await tx.query(`SELECT 1 FROM location_stock WHERE shop_id=$1
        AND location_id=$2 AND (physical_base>0 OR reserved_base>0) LIMIT 1`,[shop,locationId]);
      if(stock.rowCount)g16Fail('G16_LOCATION_STOCK_BLOCKS_DEACTIVATION');
      const transfers=await tx.query(`SELECT 1 FROM branch_transfers WHERE shop_id=$1
        AND (source_location_id=$2 OR destination_location_id=$2)
        AND status NOT IN('RECEIVED','CANCELLED') LIMIT 1`,[shop,locationId]);
      if(transfers.rowCount)g16Fail('G16_LOCATION_OPEN_TRANSFER_BLOCKS_DEACTIVATION');
      // Check every physical FK reference, including future optional custody
      // candidates, without granting access to serial numbers or customer data.
      // Unknown schema or privileges means HOLD, not "empty".
      const references=await tx.query<{schema_name:string;table_name:string;shop_column:string|null;location_column:string|null;readable:boolean;tenant_scoped:boolean}>(`
        SELECT n.nspname AS schema_name,c.relname AS table_name,
          a_shop.attname AS shop_column,a_loc.attname AS location_column,
          (has_column_privilege(current_user,c.oid,a_shop.attnum,'SELECT')
           AND has_column_privilege(current_user,c.oid,a_loc.attnum,'SELECT')) AS readable,
          (c.relrowsecurity AND c.relforcerowsecurity) AS tenant_scoped
        FROM pg_constraint f
        JOIN pg_class c ON c.oid=f.conrelid
        JOIN pg_namespace n ON n.oid=c.relnamespace
        LEFT JOIN pg_attribute a_shop ON a_shop.attrelid=c.oid
          AND a_shop.attnum=f.conkey[array_position(f.confkey,(SELECT attnum FROM pg_attribute
            WHERE attrelid=f.confrelid AND attname='shop_id' AND NOT attisdropped))]
        LEFT JOIN pg_attribute a_loc ON a_loc.attrelid=c.oid
          AND a_loc.attnum=f.conkey[array_position(f.confkey,(SELECT attnum FROM pg_attribute
            WHERE attrelid=f.confrelid AND attname='id' AND NOT attisdropped))]
        WHERE f.contype='f' AND f.confrelid='public.inventory_locations'::regclass
        ORDER BY n.nspname,c.relname,a_loc.attname`);
      const certifiedSources=new Set([
        'location_stock:location_id','branch_transfers:source_location_id','branch_transfers:destination_location_id',
        'invoice_lines:source_location_id','stock_movements:location_id','g16_opening_counts:location_id',
        'g16_pcs_quarantine_events:source_location_id','g16_pcs_quarantine_events:destination_location_id',
        'electronics_serial_units:custody_location_id','electronics_serial_events:inspection_source_id',
        'electronics_serial_events:inspection_destination_id','electronics_serial_events:nonstock_location_id',
        'electronics_serial_events:nonstock_destination_id',
        'electronics_serial_pack_containers:location_id','electronics_serial_pack_containers:origin_location_id',
        'electronics_serial_pack_memberships:location_id','electronics_serial_pack_memberships:origin_location_id',
        'electronics_serial_pack_invoice_groups:location_id','warranty_claim_events:service_location_id',
        'g16_immediate_refund_lines:location_id','g16_pharmacy_transfer_lot_receipts:location_id',
        'pharmacy_g16_held_relocations:source_location_id','pharmacy_g16_held_relocations:destination_location_id',
        'pharmacy_g16_reservation_evidence:location_id','pharmacy_lot_custody_actions:location_id',
        'purchase_supplier_returns:damaged_quarantine_location_id',
        // REST-09 prepared food consumes source-location custody. Its immutable
        // batch must never be orphaned by deactivating that location.
        'restaurant_preparation_batches:source_location_id'
      ]);
      const quote=(s:string)=>'"'+s.replaceAll('"','""')+'"';
      for(const ref of references.rows){
        if(ref.schema_name!=='public'||ref.shop_column!=='shop_id'||!ref.location_column||!ref.readable||!ref.tenant_scoped||
          !certifiedSources.has(ref.table_name+':'+ref.location_column))
          g16Fail('G16_LOCATION_CUSTODY_CHECK_NOT_CERTIFIED');
        const existing=await tx.query('SELECT 1 FROM '+quote(ref.schema_name)+'.'+quote(ref.table_name)+
          ' WHERE '+quote(ref.shop_column!)+'=$1 AND '+quote(ref.location_column!)+'=$2 LIMIT 1',[shop,locationId]);
        if(existing.rowCount)g16Fail('G16_LOCATION_CUSTODY_HISTORY_BLOCKS_DEACTIVATION');
      }
      // Early schema versions do not attach a FK to every event table.
      const history=await tx.query(`SELECT 1 FROM location_stock_events WHERE shop_id=$1 AND location_id=$2 LIMIT 1`,[shop,locationId]);
      if(history.rowCount)g16Fail('G16_LOCATION_CUSTODY_HISTORY_BLOCKS_DEACTIVATION');
    }
    const changed=await tx.query<{revision:string}>(`UPDATE inventory_locations SET active=$3,revision=revision+1
      WHERE shop_id=$1 AND id=$2 AND revision=$4 RETURNING revision::text`,[shop,locationId,body.active,loc.revision]);
    if(changed.rowCount!==1)g16Fail('G16_STALE_LOCATION_REVISION');
    await g16Audit(tx,principal,body.active?'G16_LOCATION_ACTIVATED':'G16_LOCATION_DEACTIVATED',locationId,{
      reason,priorActive:loc.active,active:body.active,priorRevision:loc.revision,newRevision:changed.rows[0].revision});
    return {locationId,active:body.active,revision:changed.rows[0].revision};
  });
}
export async function g16StockByLocationTx(tx:G16Tx,principal:G16Principal,locationId:string){
  await g16PrincipalTx(tx,principal);
  const loc=await g16LocationTx(tx,principal,locationId,'VIEW');
  const stock=await tx.query(`SELECT s.product_id AS "productId",p.name AS "productName",
      s.physical_base::text AS "physicalBase",s.reserved_base::text AS "reservedBase",
      (CASE WHEN l.kind='QUARANTINE' THEN 0
        ELSE s.physical_base-s.reserved_base END)::text AS "availableBase",
      s.revision::text AS revision
    FROM location_stock s JOIN catalog_products p ON p.shop_id=s.shop_id AND p.id=s.product_id
    JOIN inventory_locations l ON l.shop_id=s.shop_id AND l.id=s.location_id
    WHERE s.shop_id=$1 AND s.location_id=$2 ORDER BY p.name,s.product_id LIMIT 1000`,
    [principal.actor.shopId,locationId]);
  return {location:{id:loc.id,code:loc.code,kind:loc.kind},stock:stock.rows};
}
/** Common fresh validation for SHADOW and the gated activation candidate. */
export async function g16VerifyCanonicalCutoverTx(tx:G16Tx,shopId:string,evidence:G16CutoverEvidence){
  // Independently verify the current canonical totals; counts are NOT
  // accepted merely because the client provided matching numbers.
  const canonical=await tx.query<{id:string;stock_on_hand:string;reserved_pieces:string;track_stock:boolean}>(`
    SELECT id,stock_on_hand::text,reserved_pieces::text,track_stock
    FROM catalog_products WHERE shop_id=$1 ORDER BY id FOR UPDATE`,
    [shopId]);
  if(canonical.rows.length!==evidence.products.length)g16Fail('G16_INCOMPLETE_SKU_COUNT');
  const mapping=new Map(evidence.products.map(p=>[p.productId,p]));
  for(const product of canonical.rows){
    const planned=mapping.get(product.id);
    if(!planned||planned.tracked!==product.track_stock||
      planned.legacyPhysicalBase!==Number(product.stock_on_hand)||
      planned.legacyReservedBase!==Number(product.reserved_pieces))
      g16Fail('G16_LEGACY_BALANCE_CHANGED');
  }
  for(const product of evidence.products){
    const open=await tx.query<{id:string;reserved_pieces:string}>(`
      SELECT l.id,l.reserved_pieces::text FROM invoice_lines l
      JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
      WHERE l.shop_id=$1 AND l.product_id=$2 AND l.reserved_pieces>0
        AND i.status='POSTED' ORDER BY l.id`,
      [shopId,product.productId]);
    if(open.rows.length!==product.openReservations.length)g16Fail('G16_RESERVATION_LINEAGE_MISSING');
    const byLine=new Map(product.openReservations.map(r=>[r.invoiceLineId,r]));
    for(const line of open.rows){
      if(!byLine.has(line.id)||byLine.get(line.id)?.reservedBase!==Number(line.reserved_pieces))
        g16Fail('G16_RESERVED_LINE_INCONSISTENT');
    }
    for(const loc of product.locationCounts){
      const exists=await tx.query<{kind:string}>(`SELECT kind FROM inventory_locations
        WHERE shop_id=$1 AND id=$2 AND active=true FOR SHARE`,
        [shopId,loc.locationId]);
      if(exists.rows[0]?.kind!==loc.kind)g16Fail('G16_UNVERIFIED_LOCATION');
    }
  }
  return canonical.rows;
}

/**
 * Owner-submitted physical counts only stage a SHADOW. Legacy writers do not
 * all acquire the G16 epoch fence yet, so ACTIVE cutover is intentionally
 * impossible here. This is reviewable opening evidence, not activation.
 */
export async function g16StageCutoverTx(tx:G16Tx,principal:G16Principal,key:string,
  evidence:G16CutoverEvidence){
  await g16PrincipalTx(tx,principal,true);
  return g16Once(tx,principal,'G16_SHADOW_COUNT',key,evidence,async()=>{
    if(evidence.shopId!==principal.actor.shopId)g16Fail('G16_CROSS_SHOP_CUTOVER');
    const verified=g16AssertCutoverEvidence(evidence);
    await g16OpeningEpochLockTx(tx,principal.actor.shopId);
    const authority=await tx.query<{mode:string;epoch:string}>(`
      SELECT mode,epoch::text FROM g16_shop_authority WHERE shop_id=$1 FOR UPDATE`,
      [principal.actor.shopId]);
    if(authority.rows[0]?.mode==='ACTIVE')g16Fail('G16_ALREADY_ACTIVE');
    await g16VerifyCanonicalCutoverTx(tx,principal.actor.shopId,evidence);
    // A browser checkbox and owner-supplied SHA are not independent evidence.
    // Require a second, currently authorized physical witness and verify all
    // original stock movements again under the locked canonical SKU rows.
    const revised=Number(authority.rows[0]?.epoch??0)+1;
    if(evidence.authorityEpoch!==revised)g16Fail('G16_OPENING_EPOCH_STALE');
    const certified=await g16CertifiedOpeningProofTx(tx,principal.actor.shopId,revised,evidence);
    if(certified.physicalCountEvidenceDigest!==evidence.physicalCountEvidenceDigest||
       certified.sourceEventWatermark!==evidence.sourceEventWatermark)
      g16Fail('G16_OPENING_SOURCE_ATTESTATION_MISMATCH');
    const id=principal.actor.shopId;
    // Evidence is recorded, but no location stock created and no writer
    // switched; a retry of legacy inventory after this stage remains legal.
    await tx.query(`INSERT INTO g16_shop_authority(
      shop_id,mode,epoch,source_watermark,count_digest,approved_by,approved_at)
      VALUES($1,'SHADOW',$2,$3,$4,$5,now())
      ON CONFLICT(shop_id) DO UPDATE SET mode='SHADOW',epoch=excluded.epoch,
      source_watermark=excluded.source_watermark,count_digest=excluded.count_digest,
      approved_by=excluded.approved_by,approved_at=excluded.approved_at,
      updated_at=now()`,
      [id,revised,evidence.sourceEventWatermark,
       evidence.physicalCountEvidenceDigest,principal.actor.id]);
    await g16Audit(tx,principal,'G16_SHADOW_CUTOVER_EVIDENCE',id,{
      epoch:revised,sourceWatermark:evidence.sourceEventWatermark,
      evidenceDigest:evidence.physicalCountEvidenceDigest,
      productCount:verified.productCount,active:false
    });
    return {mode:'SHADOW' as const,epoch:revised,productCount:verified.productCount,
      activationBlocked:true};
  });
}
