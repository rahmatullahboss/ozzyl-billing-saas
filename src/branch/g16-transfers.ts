import type {G16Tx,G16Principal,G16Location} from './g16-common.js';
import {g16PrincipalTx,g16LocationTx,g16AuthorityTx,g16Once,g16Fail,
  g16Audit,positiveBase} from './g16-common.js';
import {g16AssertTransferRoute,g16NextTransferStatus,
  type G16TransferStatus} from '../../shared/g16-branch-warehouse-contract.js';
import {g16PlanDispatch,g16PlanReceipt,g16AssertProgress,
  type G16TransferProgress} from '../../shared/g16-location-transfer-guards.js';
import {postG16LocationMovementTx,postG16RecognizedLossTx}
  from '../stock-repository.js';

export type G16TransferLine={id:string;product_id:string;unit_code_snapshot:string;
  requested_base:string;approved_base:string;dispatched_base:string;
  accepted_base:string;quarantined_base:string;lost_base:string;returned_base:string;
  return_received_base:string};
export type G16Transfer={id:string;shop_id:string;source_location_id:string;
  destination_location_id:string;requested_by:string;approved_by:string|null;
  status:G16TransferStatus;revision:string;reason:string;requested_at:string};
export type G16ReceiptLine={lineId:string;acceptedBase:number;quarantinedBase:number;
  lostBase:number;returnedBase:number;acceptedSerialIds?:string[];quarantinedSerialIds?:string[];
  lostSerialIds?:string[];returnedSerialIds?:string[];acceptedBatchIds?:string[];returnedBatchIds?:string[];quarantinedBatchIds?:string[];lostBatchIds?:string[]};
const n=(raw:string)=>Number(raw);
const returnPending=(line:G16TransferLine)=>{
  const value=n(line.returned_base)-n(line.return_received_base);
  if(!Number.isSafeInteger(value)||value<0)g16Fail('G16_RETURN_RECEIPT_INCONSISTENT');
  return value;
};
const totalTransit=(line:G16TransferLine)=>g16AssertProgress(progression(line))+returnPending(line);
const progression=(line:G16TransferLine):G16TransferProgress=>({
  requestedBase:n(line.requested_base),approvedBase:n(line.approved_base),
  dispatchedBase:n(line.dispatched_base),acceptedBase:n(line.accepted_base),
  quarantinedBase:n(line.quarantined_base),lostBase:n(line.lost_base),
  returnedBase:n(line.returned_base)
});
function afterState(lines:G16TransferLine[],previous:G16TransferStatus):G16TransferStatus{
  if(previous==='RECEIVED'||previous==='CANCELLED'||previous==='RECONCILIATION_REQUIRED')
    g16Fail('G16_TERMINAL_TRANSFER');
  const progress=lines.map(progression);
  progress.forEach(p=>g16AssertProgress(p));
  if(progress.every((p,i)=>p.approvedBase===p.dispatchedBase&&
      p.dispatchedBase===p.acceptedBase+p.quarantinedBase+p.lostBase+p.returnedBase&&
      returnPending(lines[i])===0))
    return 'RECEIVED';
  if(progress.some(p=>p.acceptedBase+p.quarantinedBase+p.lostBase+p.returnedBase>0))
    return 'PARTIALLY_RECEIVED';
  return progress.some(p=>p.dispatchedBase>0)?'DISPATCHED':'APPROVED';
}
async function transfer(tx:G16Tx,shopId:string,id:string,lock=true):Promise<{
  header:G16Transfer;lines:G16TransferLine[]
}>{
  const h=await tx.query<G16Transfer>(`SELECT * FROM branch_transfers
    WHERE shop_id=$1 AND id=$2`+(lock?' FOR UPDATE':''),
    [shopId,id]);
  if(!h.rows[0])g16Fail('G16_TRANSFER_NOT_FOUND',404);
  const lines=await tx.query<G16TransferLine>(`SELECT * FROM branch_transfer_lines
    WHERE shop_id=$1 AND transfer_id=$2 ORDER BY product_id`+(lock?' FOR UPDATE':''),
    [shopId,id]);
  return {header:h.rows[0],lines:lines.rows};
}
const mapLines=(lines:G16TransferLine[],input:{lineId:string}[]):Map<string,number>=>{
  const index=new Map(lines.map((l,i)=>[l.id,i]));
  if(input.length!==new Set(input.map(l=>l.lineId)).size)g16Fail('G16_DUPLICATE_TRANSFER_LINE');
  for(const l of input)if(index.get(l.lineId)===undefined)g16Fail('G16_UNKNOWN_TRANSFER_LINE');
  return index;
};
const verifyRevision=(head:G16Transfer,revision:number)=>{
  if(Number(head.revision)!==revision)g16Fail('G16_STALE_TRANSFER_REVISION');
};
/** Verify the opposite physical endpoint without granting access to its branch.
 * Only the acting custodian needs an active branch grant; the other endpoint
 * must still exist, be active, and belong to this tenant. */
async function transferCounterpartyTx(tx:G16Tx,principal:G16Principal,locationId:string){
  const r=await tx.query<G16Location&{branch_active:boolean|null}>(`
    SELECT l.*,b.active AS branch_active FROM inventory_locations l
    LEFT JOIN branches b ON b.shop_id=l.shop_id AND b.id=l.branch_id
    WHERE l.shop_id=$1 AND l.id=$2`,[principal.actor.shopId,locationId]);
  const loc=r.rows[0];
  if(!loc||!loc.active)g16Fail('G16_LOCATION_INACTIVE',403);
  if(loc.branch_id&&loc.branch_active!==true)g16Fail('G16_BRANCH_INACTIVE',403);
  if(!loc.branch_id&&principal.actor.role!=='OWNER')
    g16Fail('G16_SHARED_WAREHOUSE_OWNER_ONLY',403);
  return loc;
}
async function permittedLocations(tx:G16Tx,principal:G16Principal,head:G16Transfer,
  side:'SOURCE'|'DESTINATION',action:'TRANSFER_REQUEST'|'TRANSFER_DISPATCH'|'TRANSFER_RECEIVE'|'VIEW'){
  const source=side==='SOURCE'
    ?await g16LocationTx(tx,principal,head.source_location_id,action)
    :await transferCounterpartyTx(tx,principal,head.source_location_id);
  const dest=side==='DESTINATION'
    ?await g16LocationTx(tx,principal,head.destination_location_id,action)
    :await transferCounterpartyTx(tx,principal,head.destination_location_id);
  g16AssertTransferRoute({
    shopId:principal.actor.shopId,sourceShopId:source.shop_id,destinationShopId:dest.shop_id,
    sourceLocationId:source.id,destinationLocationId:dest.id,
    sourceKind:source.kind,destinationKind:dest.kind,
    sourceActive:source.active,destinationActive:dest.active
  });
  return {source,dest};
}
/**
 * Every G16 movement must conserve the existing shop-wide canonical balance.
 * Both the SKU row and transfer rows are read after acquiring the SKU lock.
 * Other G16 stock writers take that same lock; legacy writers remain fenced
 * while the shop authority is ACTIVE. No opening stock is inferred here.
 */
async function assertShopConservationTx(tx:G16Tx,shopId:string,productId:string){
  const canonical=await tx.query<{stock_on_hand:string;reserved_pieces:string}>(`
    SELECT stock_on_hand::text,reserved_pieces::text
    FROM catalog_products WHERE shop_id=$1 AND id=$2`,[shopId,productId]);
  if(canonical.rowCount!==1)g16Fail('G16_PRODUCT_NOT_FOUND');
  const locations=await tx.query<{physical:string;reserved:string;rows:string}>(`
    SELECT COALESCE(SUM(physical_base),0)::text AS physical,
      COALESCE(SUM(reserved_base),0)::text AS reserved,
      COUNT(*)::text AS rows FROM location_stock
    WHERE shop_id=$1 AND product_id=$2`,[shopId,productId]);
  const transit=await tx.query<{pending:string;rows:string}>(`
    SELECT COALESCE(SUM(dispatched_base-accepted_base-quarantined_base-
      lost_base-return_received_base),0)::text AS pending,
      COUNT(*)::text AS rows FROM branch_transfer_lines
    WHERE shop_id=$1 AND product_id=$2`,[shopId,productId]);
  const loc=locations.rows[0],movement=transit.rows[0],shop=canonical.rows[0];
  if(!loc||!movement||BigInt(loc.rows)===0n)
    g16Fail('G16_OPENING_LOCATION_UNPROVEN');
  const pending=BigInt(movement.pending);
  if(pending<0n||BigInt(loc.reserved)>BigInt(loc.physical)||
     BigInt(loc.reserved)!==BigInt(shop.reserved_pieces)||
     BigInt(loc.physical)+pending!==BigInt(shop.stock_on_hand))
    g16Fail('G16_SHOP_LOCATION_CONSERVATION_MISMATCH');
}
async function productLocks(tx:G16Tx,shopId:string,productIds:string[]){
  const sorted=[...new Set(productIds)].sort();
  for(const id of sorted){
    const r=await tx.query<{id:string;track_stock:boolean;active:boolean;unit_code:string}>(`
      SELECT id,track_stock,active,unit_code FROM catalog_products
      WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[shopId,id]);
    if(!r.rows[0]?.track_stock||!r.rows[0]?.active)
      g16Fail('G16_TRACKED_ACTIVE_PRODUCT_REQUIRED');
  }
  for(const id of sorted)await assertShopConservationTx(tx,shopId,id);
}
async function assertProductsConservedTx(tx:G16Tx,shopId:string,productIds:string[]){
  for(const id of [...new Set(productIds)].sort())
    await assertShopConservationTx(tx,shopId,id);
}
async function locationLocks(tx:G16Tx,shopId:string,locations:{
  productId:string;locationId:string;allowOpening:boolean
}[]){
  const keys=new Map<string,{productId:string;locationId:string;allowOpening:boolean}>();
  for(const x of locations){
    const k=x.productId+':'+x.locationId;
    const old=keys.get(k);
    keys.set(k,{...x,allowOpening:Boolean(old?.allowOpening||x.allowOpening)});
  }
  for(const x of [...keys.values()].sort((a,b)=>
    (a.productId+':'+a.locationId).localeCompare(b.productId+':'+b.locationId))){
    if(x.allowOpening)await tx.query(`INSERT INTO location_stock(shop_id,location_id,product_id)
      VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,[shopId,x.locationId,x.productId]);
    const r=await tx.query(`SELECT 1 FROM location_stock
      WHERE shop_id=$1 AND location_id=$2 AND product_id=$3 FOR UPDATE`,
      [shopId,x.locationId,x.productId]);
    if(r.rowCount!==1)g16Fail('G16_SOURCE_LOCATION_STOCK_UNPROVEN');
  }
}
async function locationBalance(tx:G16Tx,shopId:string,locationId:string,productId:string){
  const r=await tx.query<{physical_base:string;reserved_base:string}>(`
    SELECT physical_base::text,reserved_base::text FROM location_stock
    WHERE shop_id=$1 AND location_id=$2 AND product_id=$3`,[shopId,locationId,productId]);
  if(!r.rows[0])g16Fail('G16_STOCK_ROW_NOT_FOUND');
  return {physicalBase:n(r.rows[0].physical_base),reservedBase:n(r.rows[0].reserved_base)};
}
async function event(tx:G16Tx,principal:G16Principal,id:string,action:string,key:string,
  detail:object):Promise<string>{

  const e=await tx.query<{id:string}>(`INSERT INTO branch_transfer_events(
    shop_id,transfer_id,actor_user_id,action,request_key,event_detail)
    VALUES($1,$2,$3,$4,$5,$6::jsonb) RETURNING id`,
    [principal.actor.shopId,id,principal.actor.id,action,key,JSON.stringify(detail)]);
  return e.rows[0].id;
}
async function applySerialTransferTx(tx:G16Tx,principal:G16Principal,eventId:string){
  const r=await tx.query<{ready:boolean}>(`SELECT to_regprocedure('public.g16_serial_apply_exact_transfer(uuid,uuid,uuid,text,text)') IS NOT NULL AS ready`);
  if(!r.rows[0]?.ready)return; // prior database guard continues to reject serial movements
  try{
    await tx.query('SELECT public.g16_serial_apply_exact_transfer($1,$2,$3,$4,$5)',
      [principal.actor.shopId,eventId,principal.actor.id,principal.sessionHash,principal.actor.role]);
  }catch(error){
    const e=error as {code?:string;message?:string};
    if(e.code==='23514'&&(e.message?.startsWith('SERIAL_')||e.message?.startsWith('G16_PACK_SHORTAGE_')))g16Fail(e.message);
    if(e.code==='42501')g16Fail('G16_SERIAL_TRANSFER_DENIED',403);
    throw error;
  }
}
async function applyPharmacyTransferTx(tx:G16Tx,principal:G16Principal,eventId:string){
  const ready=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_pharmacy_apply_exact_transfer(uuid,uuid,uuid,text,text)') IS NOT NULL AS ready");
  if(!ready.rows[0]?.ready)return; // previous SQL custody guard remains fail closed
  try{await tx.query('SELECT public.g16_pharmacy_apply_exact_transfer($1,$2,$3,$4,$5)',
    [principal.actor.shopId,eventId,principal.actor.id,principal.sessionHash,principal.actor.role]);}
  catch(error){const e=error as {code?:string;message?:string};
    if(e.code==='23514'&&e.message?.startsWith('G16_PHARMACY_'))g16Fail(e.message);
    if(e.code==='42501')g16Fail('G16_PHARMACY_TRANSFER_DENIED',403);throw error;}
}
async function updateState(tx:G16Tx,shopId:string,id:string,fromRevision:number,
  status:G16TransferStatus){
  const u=await tx.query<{revision:string}>(`UPDATE branch_transfers
    SET status=$4,revision=revision+1,updated_at=now()
    WHERE shop_id=$1 AND id=$2 AND revision=$3 RETURNING revision::text`,
    [shopId,id,fromRevision,status]);
  if(u.rowCount!==1)g16Fail('G16_STALE_TRANSFER_REVISION');
  return Number(u.rows[0].revision);
}
export async function g16RequestTransferTx(tx:G16Tx,principal:G16Principal,key:string,
  body:{sourceLocationId:string;destinationLocationId:string;reason:string;
    lines:{productId:string;requestedBase:number}[]}){
  await g16PrincipalTx(tx,principal);
  await g16AuthorityTx(tx,principal.actor.shopId,'ACTIVE');
  const source=await g16LocationTx(tx,principal,body.sourceLocationId,'TRANSFER_REQUEST');
  const dest=await transferCounterpartyTx(tx,principal,body.destinationLocationId);
  g16AssertTransferRoute({
    shopId:principal.actor.shopId,sourceShopId:source.shop_id,destinationShopId:dest.shop_id,
    sourceLocationId:source.id,destinationLocationId:dest.id,
    sourceKind:source.kind,destinationKind:dest.kind,
    sourceActive:source.active,destinationActive:dest.active
  });
  return g16Once(tx,principal,'G16_TRANSFER_REQUEST',key,body,async()=>{
    const ids=body.lines.map(l=>l.productId);
    if(new Set(ids).size!==ids.length)g16Fail('G16_DUPLICATE_PRODUCT');
    await productLocks(tx,principal.actor.shopId,ids);
    const header=await tx.query<{id:string}>(`INSERT INTO branch_transfers(
      shop_id,source_location_id,destination_location_id,requested_by,reason)
      VALUES($1,$2,$3,$4,$5) RETURNING id`,
      [principal.actor.shopId,source.id,dest.id,principal.actor.id,body.reason]);
    const id=header.rows[0].id;
    for(const l of body.lines){
      positiveBase(l.requestedBase);
      await tx.query(`INSERT INTO branch_transfer_lines(
        shop_id,transfer_id,product_id,unit_code_snapshot,requested_base)
        SELECT $1,$2,id,unit_code,$4 FROM catalog_products
        WHERE shop_id=$1 AND id=$3 AND active=true AND track_stock=true`,
        [principal.actor.shopId,id,l.productId,l.requestedBase]);
    }
    await event(tx,principal,id,'REQUEST',key,{sourceLocationId:source.id,destinationLocationId:dest.id,
      reason:body.reason,lines:body.lines});
    await g16Audit(tx,principal,'G16_TRANSFER_REQUESTED',id,{lineCount:body.lines.length});
    return {transferId:id,status:'REQUESTED' as const,revision:1};
  });
}
export async function g16ApproveTransferTx(tx:G16Tx,principal:G16Principal,key:string,
  id:string,body:{expectedRevision:number;lines:{lineId:string;approvedBase:number}[]}){
  await g16PrincipalTx(tx,principal,true);
  await g16AuthorityTx(tx,principal.actor.shopId,'ACTIVE');
  return g16Once(tx,principal,'G16_TRANSFER_APPROVE',key,{id,...body},async()=>{
    const {header,lines}=await transfer(tx,principal.actor.shopId,id);
    verifyRevision(header,body.expectedRevision);
    if(header.status!=='REQUESTED')g16Fail('G16_NOT_REQUESTED');
    if(header.requested_by===principal.actor.id)g16Fail('G16_SELF_APPROVAL_DENIED',403);
    mapLines(lines,body.lines);
    if(lines.length!==body.lines.length)g16Fail('G16_INCOMPLETE_APPROVAL');
    const values=new Map(body.lines.map(l=>[l.lineId,l.approvedBase]));
    if(!body.lines.some(l=>l.approvedBase>0))g16Fail('G16_EMPTY_APPROVAL');
    for(const line of lines){
      const qty=values.get(line.id)!;
      if(!Number.isSafeInteger(qty)||qty<0||qty>n(line.requested_base))
        g16Fail('G16_INVALID_APPROVAL_QUANTITY',422);
      await tx.query(`UPDATE branch_transfer_lines SET approved_base=$4
        WHERE shop_id=$1 AND transfer_id=$2 AND id=$3`,
        [principal.actor.shopId,id,line.id,qty]);
    }
    await tx.query(`UPDATE branch_transfers SET approved_by=$3,approved_at=now()
      WHERE shop_id=$1 AND id=$2`,[principal.actor.shopId,id,principal.actor.id]);
    const revision=await updateState(tx,principal.actor.shopId,id,body.expectedRevision,'APPROVED');
    await event(tx,principal,id,'APPROVE',key,{lines:body.lines});
    await g16Audit(tx,principal,'G16_TRANSFER_APPROVED',id,{revision});
    return {transferId:id,status:'APPROVED' as const,revision};
  });
}
export async function g16DispatchTransferTx(tx:G16Tx,principal:G16Principal,key:string,
  id:string,body:{expectedRevision:number;lines:{lineId:string;dispatchBase:number;dispatchSerialIds?:string[];dispatchBatchIds?:string[]}[]}){
  await g16PrincipalTx(tx,principal);
  await g16AuthorityTx(tx,principal.actor.shopId,'ACTIVE');
  return g16Once(tx,principal,'G16_TRANSFER_DISPATCH',key,{id,...body},async()=>{
    const {header,lines}=await transfer(tx,principal.actor.shopId,id);
    verifyRevision(header,body.expectedRevision);
    if(!['APPROVED','DISPATCHED','PARTIALLY_RECEIVED'].includes(header.status))
      g16Fail('G16_TRANSFER_NOT_DISPATCHABLE');
    await permittedLocations(tx,principal,header,'SOURCE','TRANSFER_DISPATCH');
    if(header.requested_by===principal.actor.id&&principal.actor.role==='CASHIER'&&
       header.approved_by===principal.actor.id)g16Fail('G16_APPROVER_DISPATCH_CONFLICT',403);
    mapLines(lines,body.lines);
    await productLocks(tx,principal.actor.shopId,body.lines.map(x=>lines.find(l=>l.id===x.lineId)!.product_id));
    await locationLocks(tx,principal.actor.shopId,body.lines.map(x=>({
      productId:lines.find(l=>l.id===x.lineId)!.product_id,
      locationId:header.source_location_id,allowOpening:false
    })));
    const ev=await event(tx,principal,id,'DISPATCH',key,{lines:body.lines});
    await applySerialTransferTx(tx,principal,ev);
    await applyPharmacyTransferTx(tx,principal,ev);
    for(const lineRequest of body.lines){
      const line=lines.find(l=>l.id===lineRequest.lineId)!;
      const balance=await locationBalance(tx,principal.actor.shopId,header.source_location_id,line.product_id);
      const plan=g16PlanDispatch(progression(line),balance,positiveBase(lineRequest.dispatchBase));
      await postG16LocationMovementTx(tx,{
        shopId:principal.actor.shopId,locationId:header.source_location_id,
        productId:line.product_id,actorId:principal.actor.id,
        sourceKind:'TRANSFER_DISPATCH',sourceId:ev,
        physicalDelta:-BigInt(lineRequest.dispatchBase),reservedDelta:0n
      });
      line.dispatched_base=String(plan.progress.dispatchedBase);
      await tx.query(`UPDATE branch_transfer_lines SET dispatched_base=$4
        WHERE shop_id=$1 AND transfer_id=$2 AND id=$3`,
        [principal.actor.shopId,id,line.id,line.dispatched_base]);
    }
    await assertProductsConservedTx(tx,principal.actor.shopId,
      body.lines.map(x=>lines.find(l=>l.id===x.lineId)!.product_id));
    const status=afterState(lines,header.status);
    const revision=await updateState(tx,principal.actor.shopId,id,body.expectedRevision,status);
    await g16Audit(tx,principal,'G16_TRANSFER_DISPATCHED',id,{revision,lines:body.lines});
    return {transferId:id,status,revision};
  },async()=>{
    const {header}=await transfer(tx,principal.actor.shopId,id,false);
    await permittedLocations(tx,principal,header,'SOURCE','TRANSFER_DISPATCH');
  });
}
export async function g16ReceiveTransferTx(tx:G16Tx,principal:G16Principal,key:string,
  id:string,body:{expectedRevision:number;lines:G16ReceiptLine[];
    quarantineLocationId?:string;damagedShortageRootIds?:string[];inspectionEvidence:string}){
  await g16PrincipalTx(tx,principal);
  await g16AuthorityTx(tx,principal.actor.shopId,'ACTIVE');
  return g16Once(tx,principal,'G16_TRANSFER_RECEIVE',key,{id,...body},async()=>{
    const {header,lines}=await transfer(tx,principal.actor.shopId,id);
    verifyRevision(header,body.expectedRevision);
    if(!['DISPATCHED','PARTIALLY_RECEIVED'].includes(header.status))
      g16Fail('G16_NOT_DISPATCHED');
    const {source,dest}=await permittedLocations(tx,principal,header,'DESTINATION','TRANSFER_RECEIVE');
    // Returned items are still physically in reverse transit. They MUST NOT
    // be credited to source location until separately origin-confirmed.
    mapLines(lines,body.lines);
    if(body.lines.some(l=>l.lostBase>0)&&principal.actor.role!=='OWNER')
      g16Fail('G16_LOSS_REQUIRES_OWNER',403);
    let quarantine:G16Location|null=null;
    if(body.lines.some(l=>l.quarantinedBase>0)){
      const quarantineId=body.quarantineLocationId;
      if(!quarantineId)g16Fail('G16_QUARANTINE_LOCATION_REQUIRED',422);
      quarantine=await g16LocationTx(tx,principal,quarantineId as string,'TRANSFER_RECEIVE');
      if(quarantine.kind!=='QUARANTINE'||quarantine.id===source.id||quarantine.id===dest.id||quarantine.branch_id!==dest.branch_id)
        g16Fail('G16_INVALID_QUARANTINE_LOCATION');
    }
    const ids=body.lines.map(x=>lines.find(l=>l.id===x.lineId)!.product_id);
    await productLocks(tx,principal.actor.shopId,ids);
    const locKeys: {productId:string;locationId:string;allowOpening:boolean}[]=[];
    for(const lineInput of body.lines){
      const productId=lines.find(l=>l.id===lineInput.lineId)!.product_id;
      if(lineInput.acceptedBase>0)locKeys.push({productId,locationId:dest.id,allowOpening:true});
      if(lineInput.quarantinedBase>0)locKeys.push({productId,locationId:quarantine!.id,allowOpening:true});
    }
    await locationLocks(tx,principal.actor.shopId,locKeys);
    if(body.damagedShortageRootIds&&!(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_pack_shortage_partition(uuid,uuid,uuid)') IS NOT NULL AS ready")).rows[0]?.ready)g16Fail('G16_PACK_SHORTAGE_SCHEMA_PENDING');
    const ev=await event(tx,principal,id,'RECEIVE',key,{lines:body.lines,
      inspectionEvidence:body.inspectionEvidence,quarantineLocationId:quarantine?.id??null,...(body.damagedShortageRootIds?{damagedShortageRootIds:body.damagedShortageRootIds}:{})});
    await applySerialTransferTx(tx,principal,ev);
    await applyPharmacyTransferTx(tx,principal,ev);
    for(const item of body.lines){
      const line=lines.find(l=>l.id===item.lineId)!;
      for(const qty of [item.acceptedBase,item.quarantinedBase,item.lostBase,item.returnedBase])
        if(!Number.isSafeInteger(qty)||qty<0||qty>1000000000)
          g16Fail('G16_INVALID_DISPOSITION',422);
      if(item.lostBase>0&&body.inspectionEvidence.trim().length<12)
        g16Fail('G16_LOSS_REQUIRES_EVIDENCE',422);
      const destinationBalance=item.acceptedBase>0
        ?await locationBalance(tx,principal.actor.shopId,dest.id,line.product_id)
        :{physicalBase:0,reservedBase:0};
      const quarantineBalance=item.quarantinedBase>0
        ?await locationBalance(tx,principal.actor.shopId,quarantine!.id,line.product_id)
        :{physicalBase:0,reservedBase:0};
      const plan=g16PlanReceipt(progression(line),{
        acceptedBase:item.acceptedBase,quarantinedBase:item.quarantinedBase,
        lostBase:item.lostBase,returnedBase:item.returnedBase
      },destinationBalance,quarantineBalance);
      const effects=[
        {qty:item.acceptedBase,locationId:dest.id,kind:'TRANSFER_ACCEPT' as const},
        {qty:item.quarantinedBase,locationId:quarantine?.id??'',kind:'TRANSFER_QUARANTINE' as const}
      ];
      for(const effect of effects)if(effect.qty>0)
        await postG16LocationMovementTx(tx,{
          shopId:principal.actor.shopId,locationId:effect.locationId,
          productId:line.product_id,actorId:principal.actor.id,sourceId:ev,
          sourceKind:effect.kind,physicalDelta:BigInt(effect.qty),reservedDelta:0n
        });
      if(item.lostBase>0){
        try{await postG16RecognizedLossTx(tx,{
          shopId:principal.actor.shopId,productId:line.product_id,
          actorId:principal.actor.id,quantity:BigInt(item.lostBase),transferEventId:ev,sessionHash:principal.sessionHash
        });}catch(error){
          const e=error as {code?:string;message?:string};
          if(e.code==='42501'||e.code==='23514'||e.code==='23505')
            g16Fail(e.message?.startsWith('G16_')?e.message:'G16_LOSS_POSTING_CONFLICT',e.code==='42501'?403:409);
          throw error;
        }
      }
      line.accepted_base=String(plan.progress.acceptedBase);
      line.quarantined_base=String(plan.progress.quarantinedBase);
      line.lost_base=String(plan.progress.lostBase);
      line.returned_base=String(plan.progress.returnedBase);
      await tx.query(`UPDATE branch_transfer_lines SET
        accepted_base=$4,quarantined_base=$5,lost_base=$6,returned_base=$7
        WHERE shop_id=$1 AND transfer_id=$2 AND id=$3`,
        [principal.actor.shopId,id,line.id,line.accepted_base,
         line.quarantined_base,line.lost_base,line.returned_base]);
    }
    await assertProductsConservedTx(tx,principal.actor.shopId,ids);
    const status=afterState(lines,header.status);
    const revision=await updateState(tx,principal.actor.shopId,id,body.expectedRevision,status);
    await g16Audit(tx,principal,'G16_TRANSFER_RECEIVED',id,{revision,status,
      lineCount:body.lines.length});
    return {transferId:id,status,revision};
  },async()=>{
    const {header}=await transfer(tx,principal.actor.shopId,id,false);
    const {dest}=await permittedLocations(tx,principal,header,'DESTINATION','TRANSFER_RECEIVE');
    if(body.lines.some(l=>l.lostBase>0)&&principal.actor.role!=='OWNER')
      g16Fail('G16_LOSS_REQUIRES_OWNER',403);
    if(body.lines.some(l=>l.quarantinedBase>0)){
      if(!body.quarantineLocationId)g16Fail('G16_QUARANTINE_LOCATION_REQUIRED',422);
      const quarantine=await g16LocationTx(tx,principal,body.quarantineLocationId!,'TRANSFER_RECEIVE');
      if(quarantine.kind!=='QUARANTINE'||quarantine.branch_id!==dest.branch_id)
        g16Fail('G16_INVALID_QUARANTINE_LOCATION');
    }
  });
}
/**
 * The destination's "return to origin" disposition only starts reverse transit.
 * The original source custodian must independently receive the physical goods
 * before location_stock is credited. This closes the double-sale window.
 */
export async function g16ReceiveReturnAtOriginTx(
  tx:G16Tx,principal:G16Principal,key:string,id:string,
  body:{expectedRevision:number;inspectionEvidence:string;
    lines:{lineId:string;receivedBackBase:number;receivedBackSerialIds?:string[];receivedBackBatchIds?:string[]}[]}
){
  await g16PrincipalTx(tx,principal);
  await g16AuthorityTx(tx,principal.actor.shopId,'ACTIVE');
  return g16Once(tx,principal,'G16_TRANSFER_RETURN_RECEIVE',key,{id,...body},async()=>{
    const {header,lines}=await transfer(tx,principal.actor.shopId,id);
    verifyRevision(header,body.expectedRevision);
    if(!['DISPATCHED','PARTIALLY_RECEIVED'].includes(header.status))
      g16Fail('G16_NO_OPEN_REVERSE_TRANSIT');
    if(body.inspectionEvidence.trim().length<12)
      g16Fail('G16_RETURN_ORIGIN_EVIDENCE_REQUIRED',422);
    const src=await g16LocationTx(tx,principal,header.source_location_id,'TRANSFER_RECEIVE');
    if(src.kind==='QUARANTINE')g16Fail('G16_RETURN_NOT_SALEABLE');
    mapLines(lines,body.lines);
    const qtyInputs=body.lines.map(item=>({
      line:lines.find(l=>l.id===item.lineId)!,
      qty:positiveBase(item.receivedBackBase)
    }));
    await productLocks(tx,principal.actor.shopId,qtyInputs.map(x=>x.line.product_id));
    await locationLocks(tx,principal.actor.shopId,qtyInputs.map(x=>({
      productId:x.line.product_id,locationId:src.id,allowOpening:false
    })));
    const ev=await event(tx,principal,id,'RETURN_RECEIVE',key,{
      lines:body.lines,inspectionEvidence:body.inspectionEvidence,
      sourceLocationId:src.id
    });
    await applySerialTransferTx(tx,principal,ev);
    await applyPharmacyTransferTx(tx,principal,ev);
    for(const item of qtyInputs){
      const pending=returnPending(item.line);
      if(item.qty>pending)g16Fail('G16_OVER_RETURN_RECEIPT');
      await postG16LocationMovementTx(tx,{
        shopId:principal.actor.shopId,locationId:src.id,
        productId:item.line.product_id,actorId:principal.actor.id,
        sourceId:ev,sourceKind:'TRANSFER_RETURN',
        physicalDelta:BigInt(item.qty),reservedDelta:0n
      });
      item.line.return_received_base=String(n(item.line.return_received_base)+item.qty);
      await tx.query(`UPDATE branch_transfer_lines SET return_received_base=$4
        WHERE shop_id=$1 AND transfer_id=$2 AND id=$3`,
        [principal.actor.shopId,id,item.line.id,item.line.return_received_base]);
    }
    await assertProductsConservedTx(tx,principal.actor.shopId,
      qtyInputs.map(x=>x.line.product_id));
    const status=afterState(lines,header.status);
    const revision=await updateState(tx,principal.actor.shopId,id,body.expectedRevision,status);
    await g16Audit(tx,principal,'G16_TRANSFER_RETURN_ORIGIN_RECEIVED',id,{
      revision,status,sourceLocationId:src.id,lines:body.lines
    });
    return {transferId:id,status,revision};
  },async()=>{
    const {header}=await transfer(tx,principal.actor.shopId,id,false);
    const src=await g16LocationTx(tx,principal,header.source_location_id,'TRANSFER_RECEIVE');
    if(src.kind==='QUARANTINE')g16Fail('G16_RETURN_NOT_SALEABLE');
  });
}
export async function g16CancelTransferTx(tx:G16Tx,principal:G16Principal,key:string,
  id:string,body:{expectedRevision:number;reason:string}){
  await g16PrincipalTx(tx,principal,true);
  await g16AuthorityTx(tx,principal.actor.shopId,'ACTIVE');
  return g16Once(tx,principal,'G16_TRANSFER_CANCEL',key,{id,...body},async()=>{
    const {header,lines}=await transfer(tx,principal.actor.shopId,id);
    verifyRevision(header,body.expectedRevision);
    if(!['REQUESTED','APPROVED'].includes(header.status)||
      lines.some(l=>n(l.dispatched_base)>0))
      g16Fail('G16_PHYSICAL_TRANSFER_REQUIRES_REVERSAL');
    const revision=await updateState(tx,principal.actor.shopId,id,body.expectedRevision,'CANCELLED');
    await event(tx,principal,id,'CANCEL',key,body);
    await g16Audit(tx,principal,'G16_TRANSFER_CANCELLED',id,body);
    return {transferId:id,status:'CANCELLED' as const,revision};
  });
}
/**
 * Owner can close an unfulfilled approval ONLY as RECONCILIATION_REQUIRED.
 * Original requested/approved quantities and all physical events remain
 * immutable; this is not a false RECEIVED/fully-accounted certification.
 */
export async function g16ReconcileShortageTx(tx:G16Tx,principal:G16Principal,key:string,
  id:string,body:{expectedRevision:number;reason:string}){
  await g16PrincipalTx(tx,principal,true);
  await g16AuthorityTx(tx,principal.actor.shopId,'ACTIVE');
  return g16Once(tx,principal,'G16_TRANSFER_RECONCILE',key,{id,...body},async()=>{
    const {header,lines}=await transfer(tx,principal.actor.shopId,id);
    verifyRevision(header,body.expectedRevision);
    if(!['APPROVED','DISPATCHED','PARTIALLY_RECEIVED'].includes(header.status))
      g16Fail('G16_TRANSFER_NOT_RECONCILABLE');
    if(body.reason.trim().length<12)g16Fail('G16_SHORTAGE_EVIDENCE_REQUIRED',422);
    let pendingApproved=0,pendingTransit=0;
    for(const line of lines){
      const p=progression(line);
      pendingApproved+=p.approvedBase-p.dispatchedBase;
      pendingTransit+=totalTransit(line);
    }
    if(pendingApproved<=0||pendingTransit!==0)g16Fail('G16_SHORTAGE_NOT_CLOSED');
    const revision=await updateState(tx,principal.actor.shopId,id,body.expectedRevision,
      'RECONCILIATION_REQUIRED');
    await event(tx,principal,id,'RECONCILE',key,{reason:body.reason,pendingApproved,
      pendingTransit,originalApprovedPreserved:true});
    await g16Audit(tx,principal,'G16_TRANSFER_RECONCILIATION_REQUIRED',
      id,{reason:body.reason,pendingApproved,revision});
    return {transferId:id,status:'RECONCILIATION_REQUIRED' as const,
      revision,undeliveredApprovedBase:pendingApproved};
  });
}
type TransferOption={id:string;serialNumber:string;packKind?:'BOX'|'CARTON';memberIds?:string[];quarantineAllowed?:boolean;lossAllowed?:boolean;shortageAllowed?:boolean;members?:{unitId:string;serialNumber:string}[]};
/** A selectable group uses the original exact serial IDs, never an extra stock quantity.
 * Only full top-level sealed groups in the requested physical lane are offered. */
async function sealedTransferOptionsTx(tx:G16Tx,shopId:string,productId:string,sourceId:string,lineId:string,lane?:'dispatch'|'forward'|'reverse',exact?:string){
  const available=await tx.query<{ready:boolean;quarantineAllowed:boolean;lossAllowed:boolean;shortageAllowed:boolean}>("SELECT to_regprocedure('public.g16_exact_sealed_transfer_roots(uuid,uuid,uuid[],text)') IS NOT NULL AS ready,to_regprocedure('public.g16_open_quarantined_sealed_pack(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,text)') IS NOT NULL AS \"quarantineAllowed\",to_regprocedure('public.g16_whole_pack_loss_source(uuid,uuid,uuid,uuid,uuid)') IS NOT NULL AS \"lossAllowed\",to_regprocedure('public.g16_pack_shortage_partition(uuid,uuid,uuid)') IS NOT NULL AS \"shortageAllowed\"");
  if(!available.rows[0]?.ready)return [];
  const rows=await tx.query<TransferOption&{lane:'dispatch'|'forward'|'reverse'}>(`
    WITH members AS (
      SELECT c.id,c.kind,c.capacity,c.location_id,u.id AS unit_id,u.serial_number,
        CASE WHEN u.state<>'AVAILABLE' THEN NULL
             WHEN u.custody_phase IN ('ORIGIN','AT_LOCATION') AND coalesce(u.custody_location_id,m.location_id)=$3 AND c.location_id=$3 THEN 'dispatch'
             WHEN u.custody_transfer_line_id=$4 AND u.custody_phase='FORWARD_TRANSIT' THEN 'forward'
             WHEN u.custody_transfer_line_id=$4 AND u.custody_phase='REVERSE_TRANSIT' THEN 'reverse' END AS lane
      FROM electronics_serial_pack_containers c
      JOIN electronics_serial_pack_containers b ON b.shop_id=c.shop_id AND b.product_id=c.product_id
       AND (b.id=c.id AND c.kind='BOX' OR b.parent_carton_id=c.id AND c.kind='CARTON')
       AND b.kind='BOX' AND b.state='SEALED' AND b.location_id=c.location_id AND b.receipt_line_id=c.receipt_line_id
      JOIN electronics_serial_pack_memberships m ON m.shop_id=b.shop_id AND m.box_id=b.id
      JOIN electronics_serial_units u ON u.shop_id=m.shop_id AND u.id=m.unit_id AND u.product_id=m.product_id AND u.receipt_line_id=m.receipt_line_id
      WHERE c.shop_id=$1 AND c.product_id=$2 AND c.state='SEALED' AND c.parent_carton_id IS NULL
        AND ($5::text IS NULL OR upper(c.id::text)=upper($5))
    )
    SELECT id,id::text AS "serialNumber",kind AS "packKind",array_agg(unit_id ORDER BY unit_id) AS "memberIds",jsonb_agg(jsonb_build_object('unitId',unit_id,'serialNumber',serial_number) ORDER BY unit_id) AS members,min(lane) lane
    FROM members GROUP BY id,kind HAVING count(*) BETWEEN 1 AND 500 AND count(lane)=count(*) AND min(lane)=max(lane)
      AND ($6::text IS NULL OR min(lane)=$6)
    ORDER BY id LIMIT 500`,[shopId,productId,sourceId,lineId,exact??null,lane??null]);
  return rows.rows.map(row=>({...row,quarantineAllowed:available.rows[0]?.quarantineAllowed===true,lossAllowed:available.rows[0]?.lossAllowed===true,shortageAllowed:available.rows[0]?.shortageAllowed===true&&row.lane==='forward',members:available.rows[0]?.shortageAllowed===true&&row.lane==='forward'?row.members:undefined}));
}
type BatchTransferOption={id:string;batchNumber:string;expiresOn:string;pieces:string;recalled:boolean;canAccept:boolean};
export async function g16TransferDetailTx(tx:G16Tx,principal:G16Principal,id:string,originRecovery=false){
  await g16PrincipalTx(tx,principal);
  const info=await transfer(tx,principal.actor.shopId,id,false);
  let canDispatch=principal.actor.role==='OWNER';
  let canReceive=principal.actor.role==='OWNER';
  if(originRecovery){
    const ready=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_reverse_origin_custody_ready()') IS NOT NULL AS ready");
    if(!ready.rows[0]?.ready)g16Fail('G16_ORIGIN_RECOVERY_NOT_ADMITTED');
    const src=await g16LocationTx(tx,principal,info.header.source_location_id,'TRANSFER_RECEIVE');
    if(src.kind==='QUARANTINE'||!['DISPATCHED','PARTIALLY_RECEIVED'].includes(info.header.status))
      g16Fail('G16_NO_OPEN_REVERSE_TRANSIT');
    const mode=await tx.query<{mode:string}>('SELECT mode FROM g16_shop_authority WHERE shop_id=$1',[principal.actor.shopId]);
    if(mode.rows[0]?.mode!=='ACTIVE')g16Fail('G16_AUTHORITY_NOT_ACTIVE');
    info.lines=info.lines.filter(l=>returnPending(l)>0);
    if(!info.lines.length)g16Fail('G16_NO_OPEN_REVERSE_TRANSIT');
    canDispatch=false;
    canReceive=false;
  }else{
    if(principal.actor.role==='CASHIER'){
      // A receiver needs only the destination grant; a dispatcher needs only
      // the source grant. Recheck the selected active side under its DB lock.
      const grants=await tx.query<{id:string}>(`SELECT l.id FROM inventory_locations l
        JOIN branches b ON b.shop_id=l.shop_id AND b.id=l.branch_id AND b.active
        JOIN branch_memberships m ON m.shop_id=l.shop_id AND m.branch_id=b.id
          AND m.user_id=$3 AND m.active
        WHERE l.shop_id=$1 AND l.id=ANY($2::uuid[]) AND l.active`,
        [principal.actor.shopId,[info.header.source_location_id,info.header.destination_location_id],principal.actor.id]);
      const granted=new Set(grants.rows.map(x=>x.id));
      canDispatch=granted.has(info.header.source_location_id);
      canReceive=granted.has(info.header.destination_location_id);
    }
    if(!canDispatch&&!canReceive)g16Fail('G16_BRANCH_GRANT_REQUIRED',403);
    if(canDispatch)await permittedLocations(tx,principal,info.header,'SOURCE','VIEW');
    if(canReceive)await permittedLocations(tx,principal,info.header,'DESTINATION','VIEW');
  }
  const custody=await tx.query<{ready:boolean}>(`SELECT to_regprocedure('public.g16_serial_apply_exact_transfer(uuid,uuid,uuid,text,text)') IS NOT NULL AS ready`);
  const serialOptions=new Map<string,{tracked:boolean;dispatch:TransferOption[];forward:TransferOption[];reverse:TransferOption[]}>();
  if(custody.rows[0]?.ready&&['APPROVED','DISPATCHED','PARTIALLY_RECEIVED'].includes(info.header.status)){
    for(const line of info.lines){
      const tracked=await tx.query<{tracked:boolean}>(`SELECT EXISTS(SELECT 1 FROM electronics_product_profiles WHERE shop_id=$1 AND product_id=$2 AND serial_tracking_enabled) AS tracked`,[principal.actor.shopId,line.product_id]);
      if(!tracked.rows[0]?.tracked)continue;
      const opts=await tx.query<{id:string;serialNumber:string;lane:'dispatch'|'forward'|'reverse'}>(`SELECT u.id,u.serial_number AS "serialNumber",CASE WHEN u.custody_phase='FORWARD_TRANSIT' THEN 'forward' WHEN u.custody_phase='REVERSE_TRANSIT' THEN 'reverse' ELSE 'dispatch' END AS lane
        FROM electronics_serial_units u JOIN electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
        WHERE u.shop_id=$1 AND u.product_id=$2 AND u.state='AVAILABLE' AND m.box_id IS NULL AND
          ((u.custody_phase IN('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=$3)
          OR (u.custody_phase IN('FORWARD_TRANSIT','REVERSE_TRANSIT') AND u.custody_transfer_line_id=$4))
        AND (NOT $5::boolean OR (u.custody_phase='REVERSE_TRANSIT' AND u.custody_transfer_line_id=$4))
        ORDER BY CASE WHEN u.custody_transfer_line_id=$4 THEN 0 ELSE 1 END,u.serial_key LIMIT 1500`,[principal.actor.shopId,line.product_id,info.header.source_location_id,line.id,originRecovery]);
      const packs=await sealedTransferOptionsTx(tx,principal.actor.shopId,line.product_id,info.header.source_location_id,line.id,originRecovery?'reverse':undefined);
      const laneOptions=(lane:'dispatch'|'forward'|'reverse')=>[...opts.rows.filter(x=>x.lane===lane),...packs.filter(x=>x.lane===lane).map(({lane:_,...o})=>o)];
      serialOptions.set(line.id,{tracked:true,
        dispatch:canDispatch?laneOptions('dispatch'):[],
        forward:canReceive?laneOptions('forward'):[],
        reverse:originRecovery||canDispatch?laneOptions('reverse'):[]});
    }
  }
  const batchOptions=new Map<string,{tracked:boolean;dispatch:BatchTransferOption[];forward:BatchTransferOption[];reverse:BatchTransferOption[];quarantineReady:boolean;lossReady:boolean;truncated:boolean}>();
  const pharmacyReady=await tx.query<{ready:boolean;quarantine_ready:boolean;loss_ready:boolean}>("SELECT to_regclass('public.g16_pharmacy_transfer_lot_receipts') IS NOT NULL AS ready,to_regprocedure('public.g16_pharmacy_quarantine_admitted()') IS NOT NULL AS quarantine_ready,to_regprocedure('public.g16_pharmacy_loss_admitted()') IS NOT NULL AS loss_ready");
  if(pharmacyReady.rows[0]?.ready&&['APPROVED','DISPATCHED','PARTIALLY_RECEIVED'].includes(info.header.status)){
    for(const line of info.lines){
      const tracked=await tx.query<{tracked:boolean}>("SELECT EXISTS(SELECT 1 FROM pharmacy_product_controls WHERE shop_id=$1 AND product_id=$2) AS tracked",[principal.actor.shopId,line.product_id]);
      if(!tracked.rows[0]?.tracked)continue;
      const lots=await tx.query<BatchTransferOption&{lane:'dispatch'|'forward'|'reverse'}>(`SELECT b.id,b.batch_number AS "batchNumber",b.expires_on::text AS "expiresOn",v.saleable_pieces::text AS pieces,
       b.recalled,(NOT b.recalled AND b.expires_on>(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date) AS "canAccept",CASE WHEN v.transit_phase='FORWARD' THEN 'forward' WHEN v.transit_phase='REVERSE' THEN 'reverse' ELSE 'dispatch' END AS lane
       FROM g16_pharmacy_lot_location v JOIN pharmacy_batches b ON b.shop_id=v.shop_id AND b.id=v.batch_id AND b.product_id=v.product_id
       WHERE v.shop_id=$1 AND v.product_id=$2 AND v.location_proven AND v.saleable_pieces>0 AND v.quarantined_pieces=0
       AND ((v.transit_line_id=$4 AND v.transit_phase IN('FORWARD','REVERSE')) OR (v.transit_line_id IS NULL AND v.source_location_id=$3 AND NOT b.recalled AND b.expires_on>(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date))
       AND (NOT $5::boolean OR (v.transit_phase='REVERSE' AND v.transit_line_id=$4))
        ORDER BY b.expires_on,b.id LIMIT 501`,[principal.actor.shopId,line.product_id,info.header.source_location_id,line.id,originRecovery]);
      const options=(lane:'dispatch'|'forward'|'reverse')=>lots.rows.slice(0,500).filter(x=>x.lane===lane).map(({lane:_,...lot})=>lot);
      batchOptions.set(line.id,{tracked:true,
        dispatch:canDispatch?options('dispatch'):[],forward:canReceive?options('forward'):[],
        reverse:originRecovery||canDispatch?options('reverse'):[],
        quarantineReady:canReceive&&pharmacyReady.rows[0]?.quarantine_ready===true&&principal.actor.role==='OWNER',
        lossReady:canReceive&&pharmacyReady.rows[0]?.loss_ready===true&&principal.actor.role==='OWNER',
        truncated:lots.rows.length>500});
    }
  }
  if(originRecovery)return {
    originRecoveryOnly:true,canDispatch:false,canReceive:false,canRecoverOrigin:true,
    transfer:{id:info.header.id,status:info.header.status,revision:info.header.revision},
    lines:info.lines.map(l=>({id:l.id,productId:l.product_id,unitCode:l.unit_code_snapshot,
      ...(serialOptions.has(l.id)?{serialOptions:serialOptions.get(l.id)}:{}),
      ...(batchOptions.has(l.id)?{batchOptions:batchOptions.get(l.id)}:{}),
      progress:{requestedBase:0,approvedBase:0,dispatchedBase:0,acceptedBase:0,quarantinedBase:0,lostBase:0,returnedBase:0,returnReceivedBase:0},
      forwardInTransitBase:0,returnInTransitBase:returnPending(l),inTransitBase:returnPending(l)})),events:[]
  };
  const events=await tx.query(`SELECT id,action,actor_user_id AS "actorUserId",
    created_at AS "createdAt",event_detail AS "detail"
    FROM branch_transfer_events WHERE shop_id=$1 AND transfer_id=$2
    ORDER BY created_at,id`,[principal.actor.shopId,id]);
  return {transfer:info.header,canDispatch,canReceive,canRecoverOrigin:canDispatch,
    lines:info.lines.map(l=>({
      id:l.id,productId:l.product_id,unitCode:l.unit_code_snapshot,
      ...(serialOptions.has(l.id)?{serialOptions:serialOptions.get(l.id)}:{}),
      ...(batchOptions.has(l.id)?{batchOptions:batchOptions.get(l.id)}:{}),
      progress:{...progression(l),returnReceivedBase:n(l.return_received_base)},
      forwardInTransitBase:g16AssertProgress(progression(l)),
      returnInTransitBase:returnPending(l),inTransitBase:totalTransit(l)
    })),events:events.rows};
}
/** Exact scan outside the bounded transfer chooser. Read-only, bound to original line, revision and physical lane. */
export async function g16TransferSerialScanTx(tx:G16Tx,principal:G16Principal,id:string,body:{lineId:string;lane:'dispatch'|'forward'|'reverse';expectedRevision:number;serialNumber:string}){
  await g16PrincipalTx(tx,principal);
  const info=await transfer(tx,principal.actor.shopId,id,false);
  const reverseReady=body.lane==='reverse'&&(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_reverse_origin_custody_ready()') IS NOT NULL AS ready")).rows[0]?.ready;
  if(reverseReady){
    const src=await g16LocationTx(tx,principal,info.header.source_location_id,'TRANSFER_RECEIVE');
    if(src.kind==='QUARANTINE'||!info.lines.some(l=>l.id===body.lineId&&returnPending(l)>0))
      g16Fail('G16_NO_OPEN_REVERSE_TRANSIT');
    const mode=await tx.query<{mode:string}>('SELECT mode FROM g16_shop_authority WHERE shop_id=$1',[principal.actor.shopId]);
    if(mode.rows[0]?.mode!=='ACTIVE')g16Fail('G16_AUTHORITY_NOT_ACTIVE');
  }else await permittedLocations(tx,principal,info.header,body.lane==='forward'?'DESTINATION':'SOURCE',body.lane==='forward'?'TRANSFER_RECEIVE':body.lane==='dispatch'?'TRANSFER_DISPATCH':'TRANSFER_REQUEST');
  verifyRevision(info.header,body.expectedRevision);
  const ready=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_serial_apply_exact_transfer(uuid,uuid,uuid,text,text)') IS NOT NULL AS ready");
  if(!ready.rows[0]?.ready||!['APPROVED','DISPATCHED','PARTIALLY_RECEIVED'].includes(info.header.status))g16Fail('G16_SERIAL_TRANSFER_SCAN_UNAVAILABLE');
  const line=info.lines.find(l=>l.id===body.lineId);
  if(!line)return g16Fail('G16_UNKNOWN_TRANSFER_LINE',404);
  const checked=await tx.query<{id:string;serialNumber:string}>(`SELECT u.id,u.serial_number AS "serialNumber"
    FROM electronics_serial_units u
    JOIN electronics_product_profiles p ON p.shop_id=u.shop_id AND p.product_id=u.product_id AND p.serial_tracking_enabled
    JOIN electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
    WHERE u.shop_id=$1 AND u.product_id=$2 AND u.state='AVAILABLE' AND m.box_id IS NULL
      AND u.serial_key=upper(btrim($5))
      AND (($6='dispatch' AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=$3)
        OR ($6='forward' AND u.custody_phase='FORWARD_TRANSIT' AND u.custody_transfer_line_id=$4)
        OR ($6='reverse' AND u.custody_phase='REVERSE_TRANSIT' AND u.custody_transfer_line_id=$4))`,
    [principal.actor.shopId,line.product_id,info.header.source_location_id,line.id,body.serialNumber,body.lane]);
  const packs=checked.rows.length?[]:await sealedTransferOptionsTx(tx,principal.actor.shopId,line.product_id,info.header.source_location_id,line.id,body.lane,body.serialNumber.trim());
  return {transferId:id,lineId:line.id,revision:info.header.revision,lane:body.lane,units:checked.rows.length?checked.rows:packs.map(({lane:_,...o})=>o)};
}
export async function g16TransfersTx(tx:G16Tx,principal:G16Principal){
  await g16PrincipalTx(tx,principal);
  const r=await tx.query(`SELECT t.id,t.status,t.revision::text AS revision,
      t.requested_at AS "requestedAt",
      src.code AS "sourceCode",dst.code AS "destinationCode",
      COALESCE(SUM(l.dispatched_base-l.accepted_base-l.quarantined_base-
       l.lost_base-l.return_received_base),0)::text AS "inTransitBase"
    FROM branch_transfers t
    JOIN inventory_locations src ON src.shop_id=t.shop_id AND src.id=t.source_location_id
    JOIN inventory_locations dst ON dst.shop_id=t.shop_id AND dst.id=t.destination_location_id
    LEFT JOIN branch_transfer_lines l ON l.shop_id=t.shop_id AND l.transfer_id=t.id
    WHERE t.shop_id=$1 AND ($3='OWNER' OR
      (src.active AND dst.active AND src.branch_id IS NOT NULL AND dst.branch_id IS NOT NULL
       AND (EXISTS(SELECT 1 FROM branch_memberships m
         JOIN branches b ON b.shop_id=m.shop_id AND b.id=m.branch_id AND b.active
         WHERE m.shop_id=t.shop_id AND m.branch_id=src.branch_id AND m.user_id=$2 AND m.active)
       OR EXISTS(SELECT 1 FROM branch_memberships m
         JOIN branches b ON b.shop_id=m.shop_id AND b.id=m.branch_id AND b.active
         WHERE m.shop_id=t.shop_id AND m.branch_id=dst.branch_id AND m.user_id=$2 AND m.active))))
    GROUP BY t.shop_id,t.id,src.code,dst.code ORDER BY t.requested_at DESC LIMIT 100`,
    [principal.actor.shopId,principal.actor.id,principal.actor.role]);
  const recoveries=await tx.query(`SELECT t.id,t.status,t.revision::text AS revision,t.requested_at AS "requestedAt",
      src.code AS "sourceCode",NULL::text AS "destinationCode",
      SUM(l.returned_base-l.return_received_base)::text AS "inTransitBase",true AS "originRecoveryOnly"
    FROM branch_transfers t
    JOIN inventory_locations src ON src.shop_id=t.shop_id AND src.id=t.source_location_id
    JOIN inventory_locations dst ON dst.shop_id=t.shop_id AND dst.id=t.destination_location_id
    JOIN branch_transfer_lines l ON l.shop_id=t.shop_id AND l.transfer_id=t.id
    JOIN g16_shop_authority a ON a.shop_id=t.shop_id AND a.mode='ACTIVE'
    WHERE t.shop_id=$1 AND $3='CASHIER' AND to_regprocedure('public.g16_reverse_origin_custody_ready()') IS NOT NULL
      AND t.status IN('DISPATCHED','PARTIALLY_RECEIVED')
      AND src.active AND src.kind<>'QUARANTINE' AND l.returned_base>l.return_received_base
      AND EXISTS(SELECT 1 FROM branch_memberships m JOIN branches b ON b.shop_id=m.shop_id AND b.id=m.branch_id AND b.active
        WHERE m.shop_id=t.shop_id AND m.branch_id=src.branch_id AND m.user_id=$2 AND m.active)
      AND NOT (dst.active AND EXISTS(SELECT 1 FROM branch_memberships m JOIN branches b ON b.shop_id=m.shop_id AND b.id=m.branch_id AND b.active
        WHERE m.shop_id=t.shop_id AND m.branch_id=dst.branch_id AND m.user_id=$2 AND m.active))
    GROUP BY t.shop_id,t.id,src.code ORDER BY t.requested_at DESC LIMIT 100`,
    [principal.actor.shopId,principal.actor.id,principal.actor.role]);
  // Keep origin-only fallback for a revoked destination without duplicating
  // a transfer already visible through the source/destination grant.
  const visibleIds=new Set((r.rows as {id:string}[]).map(x=>x.id));
  return {transfers:r.rows,originRecoveries:(recoveries.rows as {id:string}[])
    .filter(x=>!visibleIds.has(x.id))};
}

/** Ordinary PCS quarantine only; no global stock or money posting. */
export async function g16PcsQuarantineTx(tx:G16Tx,p:G16Principal,key:string,body:{
  productId:string;sourceLocationId:string;destinationLocationId:string;
  action:'HOLD_DAMAGE'|'HOLD_EXPIRY'|'HOLD_INSPECTION'|'RELEASE'|'DISPOSE';quantityBase:number;
  sourceRevision:number;destinationRevision:number;originHoldId?:string;originTransferEventId?:string;inspectionEvidence:string
}){
  await g16PrincipalTx(tx,p,true);
  const shop=p.actor.shopId;
  await g16AuthorityTx(tx,shop,'ACTIVE');
  if(!(await tx.query("SELECT to_regclass('public.g16_pcs_quarantine_events') IS NOT NULL AS ready")).rows[0]?.ready)
    g16Fail('G16_QUARANTINE_NOT_ADMITTED',403);
  return g16Once(tx,p,'G16_PCS_QUARANTINE',key,body,async()=>{
    const source=await g16LocationTx(tx,p,body.sourceLocationId,'ADMIN');
    const dest=await g16LocationTx(tx,p,body.destinationLocationId,'ADMIN');
    if(body.action==='DISPOSE'){
      if(source.id!==dest.id||source.kind!=='QUARANTINE'||body.sourceRevision!==body.destinationRevision)
        g16Fail('G16_PCS_DISPOSAL_LOCATION_INVALID');
      if(!(await tx.query("SELECT to_regprocedure('public.g16_dispose_original_pcs_quarantine(uuid,uuid,text,uuid,uuid,bigint,bigint,uuid,uuid,text)') IS NOT NULL AS ready")).rows[0]?.ready)
        g16Fail('G16_PCS_DISPOSAL_NOT_ADMITTED',403);
      try{
        const r=await tx.query<{receipt:{eventId:string;action:'DISPOSE';quantityBase:number;stockMovementId:string;valuationStatus:string;moneyPosted:false}}>(
          'SELECT public.g16_dispose_original_pcs_quarantine($1,$2,$3,$4,$5,$6::bigint,$7::bigint,$8,$9,$10) AS receipt',
          [shop,p.actor.id,p.sessionHash,body.productId,source.id,body.sourceRevision,positiveBase(body.quantityBase),body.originHoldId??null,body.originTransferEventId??null,body.inspectionEvidence]);
        const receipt=r.rows[0]?.receipt;
        if(!receipt?.eventId||!receipt.stockMovementId||receipt.action!=='DISPOSE'||receipt.quantityBase!==body.quantityBase||receipt.moneyPosted!==false)
          g16Fail('G16_PCS_DISPOSAL_RECEIPT_INVALID');
        await g16Audit(tx,p,'G16_PCS_QUARANTINE_DISPOSE',receipt.eventId,{...body,...receipt});
        return receipt;
      }catch(error){
        const e=error as {code?:string;message?:string};
        if(e.code==='42501'||e.code==='23514'||e.code==='23505')
          g16Fail(e.message?.startsWith('G16_')?e.message:'G16_PCS_DISPOSAL_CONFLICT',e.code==='42501'?403:409);
        throw error;
      }
    }
    const release=body.action==='RELEASE';
    if(source.id===dest.id||source.branch_id!==dest.branch_id||
      (release?(source.kind!=='QUARANTINE'||dest.kind==='QUARANTINE'):(source.kind==='QUARANTINE'||dest.kind!=='QUARANTINE')))
      g16Fail('G16_QUARANTINE_ROUTE_INVALID');
    const qty=BigInt(positiveBase(body.quantityBase));
    await productLocks(tx,shop,[body.productId]);
    const eligible=await tx.query<{allowed:boolean}>(`SELECT p.unit_code='PCS'
      AND NOT EXISTS(SELECT 1 FROM electronics_product_profiles WHERE shop_id=p.shop_id AND product_id=p.id AND serial_tracking_enabled)
      AND NOT EXISTS(SELECT 1 FROM electronics_serial_units WHERE shop_id=p.shop_id AND product_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM catalog_product_variants WHERE shop_id=p.shop_id AND product_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM pharmacy_product_controls WHERE shop_id=p.shop_id AND product_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM product_pack_allocations WHERE shop_id=p.shop_id AND product_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM product_selling_units WHERE shop_id=p.shop_id AND product_id=p.id AND base_units_per_unit<>1)
      AND NOT EXISTS(SELECT 1 FROM product_bundle_components WHERE shop_id=p.shop_id AND product_id=p.id)
      AS allowed FROM catalog_products p WHERE p.shop_id=$1 AND p.id=$2`,[shop,body.productId]);
    if(eligible.rows[0]?.allowed!==true)g16Fail('G16_QUARANTINE_SPECIAL_CUSTODY_REQUIRED');
    await locationLocks(tx,shop,[{productId:body.productId,locationId:source.id,allowOpening:false},
      {productId:body.productId,locationId:dest.id,allowOpening:true}]);
    const rows=await tx.query<{location_id:string;physical_base:string;reserved_base:string;revision:string}>(`
      SELECT location_id,physical_base::text,reserved_base::text,revision::text FROM location_stock
      WHERE shop_id=$1 AND product_id=$2 AND location_id=ANY($3::uuid[])`,[shop,body.productId,[source.id,dest.id]]);
    const a=rows.rows.find(x=>x.location_id===source.id)!,b=rows.rows.find(x=>x.location_id===dest.id)!;
    if(Number(a.revision)!==body.sourceRevision||Number(b.revision)!==body.destinationRevision)
      g16Fail('G16_QUARANTINE_STALE_REVISION');
    if(BigInt(a.physical_base)-BigInt(a.reserved_base)<qty||BigInt(b.physical_base)+qty>1000000000n||
       (release?BigInt(a.reserved_base)!==0n:BigInt(b.reserved_base)!==0n))
      g16Fail('G16_QUARANTINE_STOCK_INSUFFICIENT');
    if(release&&Boolean(body.originHoldId)===Boolean(body.originTransferEventId))
      g16Fail('G16_QUARANTINE_EXACT_ORIGIN_REQUIRED');
    if(release&&body.originTransferEventId){
      const origin=await tx.query<{remaining:string}>(`SELECT
        (e.delta_physical_base-COALESCE((SELECT sum(r.quantity_base) FROM g16_pcs_quarantine_events r
          WHERE r.shop_id=e.shop_id AND r.product_id=e.product_id AND r.origin_transfer_event_id=t.id),0))::text AS remaining
        FROM location_stock_events e JOIN branch_transfer_events t ON t.shop_id=e.shop_id AND t.id=e.source_id
        JOIN branch_transfers h ON h.shop_id=t.shop_id AND h.id=t.transfer_id
        WHERE e.shop_id=$1 AND t.id=$2 AND e.product_id=$3 AND e.location_id=$4 AND h.destination_location_id=$5
          AND t.action='RECEIVE' AND e.source_kind='TRANSFER_QUARANTINE' AND e.delta_physical_base>0
          AND e.delta_reserved_base=0 AND e.actor_user_id=t.actor_user_id AND t.event_detail->>'quarantineLocationId'=e.location_id::text`,
        [shop,body.originTransferEventId,body.productId,source.id,dest.id]);
      if(!origin.rows[0]||BigInt(origin.rows[0].remaining)<qty)g16Fail('G16_QUARANTINE_ORIGIN_OR_QUANTITY_INVALID');
    }else if(release){
      // Release only a specific previous hold; never release expired or unknown custody.
      const origin=await tx.query<{remaining:string;action:string}>(`SELECT h.action,
        (h.quantity_base-COALESCE((SELECT sum(r.quantity_base) FROM g16_pcs_quarantine_events r
          WHERE r.shop_id=h.shop_id AND r.origin_hold_id=h.id AND r.action IN('RELEASE','DISPOSE')),0))::text AS remaining
        FROM g16_pcs_quarantine_events h
        WHERE h.shop_id=$1 AND h.id=$2 AND h.product_id=$3 AND h.destination_location_id=$4
        AND h.source_location_id=$5 AND h.action IN('HOLD_DAMAGE','HOLD_INSPECTION')
        AND EXISTS(SELECT 1 FROM location_stock_events e WHERE e.shop_id=h.shop_id AND e.source_id=h.id
          AND e.source_kind='ADJUST' AND e.location_id=h.destination_location_id AND e.product_id=h.product_id
          AND e.delta_physical_base=h.quantity_base AND e.delta_reserved_base=0)
        AND EXISTS(SELECT 1 FROM location_stock_events e WHERE e.shop_id=h.shop_id AND e.source_id=h.id
          AND e.source_kind='ADJUST' AND e.location_id=h.source_location_id AND e.product_id=h.product_id
          AND e.delta_physical_base=-h.quantity_base AND e.delta_reserved_base=0)`,
        [shop,body.originHoldId??null,body.productId,source.id,dest.id]);
      if(!origin.rows[0]||BigInt(origin.rows[0].remaining)<qty)g16Fail('G16_QUARANTINE_ORIGIN_OR_QUANTITY_INVALID');
    }else if(body.originHoldId||body.originTransferEventId)g16Fail('G16_QUARANTINE_ORIGIN_NOT_ALLOWED');
    const saved=await tx.query<{id:string}>(`INSERT INTO g16_pcs_quarantine_events(
      shop_id,product_id,source_location_id,destination_location_id,action,quantity_base,origin_hold_id,origin_transfer_event_id,actor_user_id,inspection_evidence)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [shop,body.productId,source.id,dest.id,body.action,qty.toString(),body.originHoldId??null,body.originTransferEventId??null,p.actor.id,body.inspectionEvidence]);
    const eventId=saved.rows[0].id;
    for(const [locationId,physicalDelta] of [[source.id,-qty],[dest.id,qty]] as const)
      await postG16LocationMovementTx(tx,{shopId:shop,locationId,productId:body.productId,actorId:p.actor.id,
        sourceKind:'ADJUST',sourceId:eventId,physicalDelta,reservedDelta:0n});
    await assertShopConservationTx(tx,shop,body.productId);
    await g16Audit(tx,p,'G16_PCS_QUARANTINE_'+body.action,eventId,body);
    return {eventId,action:body.action,quantityBase:body.quantityBase};
  });
}
export async function g16PcsQuarantineHistoryTx(tx:G16Tx,p:G16Principal){
  await g16PrincipalTx(tx,p,true);
  if(!(await tx.query("SELECT to_regclass('public.g16_pcs_quarantine_events') IS NOT NULL AS ready")).rows[0]?.ready)
    return {available:false,events:[],transferHolds:[]};
  const r=await tx.query(`SELECT e.id,e.product_id AS "productId",e.source_location_id AS "sourceLocationId",
    e.destination_location_id AS "destinationLocationId",e.action,e.quantity_base::text AS "quantityBase",
    e.origin_hold_id AS "originHoldId",e.origin_transfer_event_id AS "originTransferEventId",to_jsonb(e)->>'stock_movement_id' AS "stockMovementId",e.inspection_evidence AS "inspectionEvidence",e.recorded_at AS "recordedAt",
    (e.quantity_base-COALESCE((SELECT sum(x.quantity_base) FROM g16_pcs_quarantine_events x
      WHERE x.shop_id=e.shop_id AND x.origin_hold_id=e.id),0))::text AS "remainingBase"
    FROM g16_pcs_quarantine_events e WHERE e.shop_id=$1 ORDER BY e.recorded_at DESC,e.id LIMIT 200`,[p.actor.shopId]);
  const transferHolds=await tx.query(`SELECT t.id,e.product_id AS "productId",
    h.destination_location_id AS "sourceLocationId",e.location_id AS "destinationLocationId",
    'TRANSFER_HOLD' AS action,e.delta_physical_base::text AS "quantityBase",
    (e.delta_physical_base-COALESCE((SELECT sum(r.quantity_base) FROM g16_pcs_quarantine_events r
      WHERE r.shop_id=e.shop_id AND r.product_id=e.product_id AND r.origin_transfer_event_id=t.id),0))::text AS "remainingBase",
    t.created_at AS "recordedAt",t.event_detail->>'inspectionEvidence' AS "inspectionEvidence"
    FROM location_stock_events e JOIN branch_transfer_events t ON t.shop_id=e.shop_id AND t.id=e.source_id
    JOIN branch_transfers h ON h.shop_id=t.shop_id AND h.id=t.transfer_id
    JOIN inventory_locations l ON l.shop_id=e.shop_id AND l.id=e.location_id
    JOIN inventory_locations d ON d.shop_id=h.shop_id AND d.id=h.destination_location_id
    JOIN catalog_products p ON p.shop_id=e.shop_id AND p.id=e.product_id
    WHERE e.shop_id=$1 AND t.action='RECEIVE' AND e.source_kind='TRANSFER_QUARANTINE' AND e.delta_physical_base>0
      AND t.event_detail->>'quarantineLocationId'=e.location_id::text AND e.actor_user_id=t.actor_user_id AND e.delta_reserved_base=0
      AND l.branch_id IS NOT DISTINCT FROM d.branch_id AND p.unit_code='PCS'
      AND NOT EXISTS(SELECT 1 FROM electronics_product_profiles WHERE shop_id=p.shop_id AND product_id=p.id AND serial_tracking_enabled)
      AND NOT EXISTS(SELECT 1 FROM electronics_serial_units WHERE shop_id=p.shop_id AND product_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM pharmacy_product_controls WHERE shop_id=p.shop_id AND product_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM product_pack_allocations WHERE shop_id=p.shop_id AND product_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM catalog_product_variants WHERE shop_id=p.shop_id AND product_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM product_selling_units WHERE shop_id=p.shop_id AND product_id=p.id AND base_units_per_unit<>1)
      AND NOT EXISTS(SELECT 1 FROM product_bundle_components WHERE shop_id=p.shop_id AND product_id=p.id)
    ORDER BY t.created_at DESC,t.id,e.product_id LIMIT 200`,[p.actor.shopId]);
  const disposal=(await tx.query("SELECT to_regprocedure('public.g16_dispose_original_pcs_quarantine(uuid,uuid,text,uuid,uuid,bigint,bigint,uuid,uuid,text)') IS NOT NULL AS ready")).rows[0]?.ready===true;
  return {available:true,events:r.rows,transferHolds:transferHolds.rows,disposalAvailable:disposal};
}
