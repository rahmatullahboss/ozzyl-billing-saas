/**
 * SERIAL-P0 physical membership metadata. NOT a second serial stock ledger.
 * Invoke ONLY inside the original GRN or MUS-03 scopedTx. The original
 * electronics_serial_units remains the immutable physical serial authority.
 *
 * Candidate SQL is intentionally NOT numbered/registered. Feature defaults OFF.
 */
import {createHash,randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {ShopActor} from '../auth.js';
import {normalizeSerialNumber,SerialIntegrityError} from '../electronics-serial-domain.js';
import {
  assertSerialPackSnapshot,planSerialPackOperation,
  type PackContainer,type PackPiece,type SerialPackOperation,
  type SerialPackPlan,type SerialPackSnapshot
} from '../../shared/serial-physical-pack-plan.js';

type Tx=Pick<PoolClient,'query'>;
type BoxInput={id:string;serialNumbers:string[]};
export type ExplicitSerialPackReceipt={
  locationId:string;batchKey?:string|null;expiryDate?:string|null;
  cartons:{id:string;boxes:BoxInput[]}[];
  boxes:BoxInput[];
  looseSerialNumbers:string[];
};
export type PersistedSerialPackRequest=SerialPackOperation&{
  locationId:string;idempotencyKey:string;
};
type StoredPackEvent={
  id:string;kind:SerialPackOperation['kind'];
  request_hash:string;before_state:SerialPackSnapshot;after_state:SerialPackSnapshot;
  affected_container_ids:string[];affected_unit_ids:string[]
};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY=/^[a-zA-Z0-9:_-]{16,120}$/;
const fail=(code:string):never=>{throw new SerialIntegrityError(code,code);};
const digest=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const enabled=()=>process.env.OZZYL_SERIAL_PACK_PERSISTENCE_ENABLED==='true';
const ensureUuid=(id:string)=>{if(!UUID.test(id))fail('SERIAL_PACK_ID_INVALID');};
function scope(shopId:string,productId:string,locationId:string){
  ensureUuid(shopId);ensureUuid(productId);ensureUuid(locationId);
}
function sameIds(a:readonly string[],b:readonly string[]):boolean{
  return a.length===b.length&&[...a].sort().every((x,i)=>x===[...b].sort()[i]);
}
async function schema(tx:Tx){
  const row=await tx.query<{ready:boolean}>(`SELECT
    to_regclass('public.electronics_serial_pack_containers') IS NOT NULL AND
    to_regclass('public.electronics_serial_pack_memberships') IS NOT NULL AND
    to_regclass('public.electronics_serial_pack_events') IS NOT NULL AND
    to_regprocedure('public.electronics_pack_lock_source(uuid,uuid,boolean)') IS NOT NULL AS ready`);
  if(row.rows[0]?.ready!==true)fail('SERIAL_PACK_SCHEMA_NOT_APPROVED');
}
async function lockProduct(tx:Tx,shopId:string,productId:string){
  const p=await tx.query<{track_stock:boolean;unit_code:string}>(`
    SELECT track_stock,unit_code FROM catalog_products
    WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[shopId,productId]);
  if(!p.rows[0]?.track_stock||p.rows[0].unit_code!=='PCS')
    fail('SERIAL_PACK_TRACKED_PIECES_REQUIRED');
  const cfg=await tx.query<{serial_tracking_enabled:boolean}>(`
    SELECT serial_tracking_enabled FROM electronics_product_profiles
    WHERE shop_id=$1 AND product_id=$2 FOR SHARE`,[shopId,productId]);
  if(cfg.rows[0]?.serial_tracking_enabled!==true)
    fail('SERIAL_PACK_SERIAL_TRACKING_REQUIRED');
}
async function lockLocation(tx:Tx,shopId:string,locationId:string,isGrn:boolean){
  // Original G16 location/authority tables are SELECT-only for the app role.
  // Narrow definer guard takes row locks under verified tenant and original Tx.
  await tx.query('SELECT public.electronics_pack_lock_source($1,$2,$3)',
    [shopId,locationId,isGrn]);
}
async function verifyOwner(tx:Tx,actor:ShopActor){
  if(actor.role!=='OWNER')fail('SERIAL_PACK_OWNER_REQUIRED');
  const r=await tx.query<{
    active:boolean;role:string;invite_revoked_at:Date|null;
    subscription_disabled_at:Date|null;subscription_mode:string;active_until:Date;
  }>(`SELECT m.active,m.role,m.invite_revoked_at,
    s.subscription_disabled_at,s.subscription_mode,s.active_until
    FROM memberships m JOIN shops s ON s.id=m.shop_id
    WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE OF m,s`,
    [actor.shopId,actor.id]);
  const a=r.rows[0];
  if(!a?.active||a.role!=='OWNER'||a.invite_revoked_at)
    fail('SERIAL_PACK_OWNER_REQUIRED');
  if(a.subscription_disabled_at||(a.subscription_mode!=='ONGOING'&&
    new Date(a.active_until).getTime()<=Date.now()))fail('SERIAL_PACK_SUBSCRIPTION_REQUIRED');
}
/** G16 ACTIVE has a separate original source location authority, currently
 * not integrated with the legacy MUS-03 aggregate pack reclassification.
 * Keep that existing safety fence until independent STOCK-P0 review. */
async function refuseUnsupportedG16(tx:Tx,shopId:string,locationId:string){
  await lockLocation(tx,shopId,locationId,false);
}

/** Exact GRN-supplied membership. No default or inferred carton/box IDs.
 * This is called after original serial insertion and before original COMMIT.
 */
export async function capturePhysicalSerialPackReceiptTx(
  tx:Tx,shopId:string,productId:string,receiptLineId:string,
  originalSerials:readonly string[],pack:ExplicitSerialPackReceipt,actorId:string
):Promise<{eventId:string;containers:number;pieces:number}>{
  if(!enabled())fail('SERIAL_PACK_PERSISTENCE_DISABLED');
  scope(shopId,productId,pack.locationId);ensureUuid(receiptLineId);
  if(!Array.isArray(pack.cartons)||!Array.isArray(pack.boxes)||
    !Array.isArray(pack.looseSerialNumbers))fail('SERIAL_PACK_EXPLICIT_MAPPING_REQUIRED');
  const source=await tx.query<{received_base_units:string}>(`
    SELECT received_base_units::text FROM purchase_receipt_lines
    WHERE shop_id=$1 AND id=$2 AND product_id=$3`,
    // Original receipt is append-only for ozzyl_app. No UPDATE permission
    // is conferred merely to use FOR SHARE on immutable source evidence.
    [shopId,receiptLineId,productId]);
  if(!source.rows[0])fail('SERIAL_PACK_RECEIPT_SOURCE_MISSING');
  // The original GRN already locked the product; lock again here for callers
  // entering from other canonical adapter paths.
  await lockProduct(tx,shopId,productId);
  await schema(tx);
  await lockLocation(tx,shopId,pack.locationId,true);
  const batch=pack.batchKey??'';
  const expiry=pack.expiryDate??null;
  if(batch.length>120|| (expiry!==null&&!/^\d{4}-\d{2}-\d{2}$/.test(expiry)))
    fail('SERIAL_PACK_LOT_INVALID');
  const containers:PackContainer[]=[];
  const pieces:Array<{serialKey:string;boxId:string|null}>=[];
  const addBox=(b:BoxInput,parentCartonId:string|null)=>{
    ensureUuid(b.id);
    if(!b.serialNumbers.length||b.serialNumbers.length>500)
      fail('SERIAL_PACK_BOX_SIZE_INVALID');
    containers.push({id:b.id,shopId,productId,locationId:pack.locationId,
      receiptLineId,batchKey:batch||null,expiryDate:expiry,kind:'BOX',
      state:'SEALED',capacity:b.serialNumbers.length,parentCartonId});
    for(const serial of b.serialNumbers)
      pieces.push({serialKey:normalizeSerialNumber(serial),boxId:b.id});
  };
  for(const carton of pack.cartons){
    ensureUuid(carton.id);
    if(!carton.boxes.length||carton.boxes.length>500)
      fail('SERIAL_PACK_CARTON_SIZE_INVALID');
    containers.push({id:carton.id,shopId,productId,locationId:pack.locationId,
      receiptLineId,batchKey:batch||null,expiryDate:expiry,kind:'CARTON',
      state:'SEALED',capacity:carton.boxes.length,parentCartonId:null});
    for(const box of carton.boxes)addBox(box,carton.id);
  }
  for(const box of pack.boxes)addBox(box,null);
  for(const serial of pack.looseSerialNumbers)
    pieces.push({serialKey:normalizeSerialNumber(serial),boxId:null});
  if(new Set(containers.map(c=>c.id)).size!==containers.length)
    fail('SERIAL_PACK_DUPLICATE_CONTAINER');
  if(new Set(pieces.map(p=>p.serialKey)).size!==pieces.length)
    fail('SERIAL_PACK_DUPLICATE_SERIAL');
  const originals=originalSerials.map(normalizeSerialNumber);
  if(!sameIds(pieces.map(p=>p.serialKey),originals))
    fail('SERIAL_PACK_GRN_EXACT_MEMBERSHIP_REQUIRED');
  if(BigInt(originals.length)!==BigInt(source.rows[0].received_base_units))
    fail('SERIAL_PACK_GRN_COUNT_MISMATCH');
  const units=await tx.query<{id:string;serial_key:string;state:PackPiece['state']}>(`
    SELECT id,serial_key,state FROM electronics_serial_units
    WHERE shop_id=$1 AND product_id=$2 AND receipt_line_id=$3
    ORDER BY id FOR UPDATE`,[shopId,productId,receiptLineId]);
  if(!sameIds(units.rows.map(u=>u.serial_key),originals)||
    units.rows.some(u=>u.state!=='AVAILABLE'))
    fail('SERIAL_PACK_ORIGINAL_UNITS_MISMATCH');
  const ids=new Map(units.rows.map(x=>[x.serial_key,x.id]));
  const snapshot:SerialPackSnapshot={
    shopId,productId,locationId:pack.locationId,containers,
    pieces:pieces.map(p=>({unitId:ids.get(p.serialKey)!,serialKey:p.serialKey,
      shopId,productId,locationId:pack.locationId,receiptLineId,
      batchKey:batch||null,expiryDate:expiry,boxId:p.boxId,state:'AVAILABLE'}))
  };
  assertSerialPackSnapshot(snapshot);
  const eventId=randomUUID();
  const key='grn:'+receiptLineId;
  const hash=digest({shopId,productId,receiptLineId,pack});
  await tx.query(`
    INSERT INTO electronics_serial_pack_events
      (shop_id,id,product_id,actor_user_id,kind,idempotency_key,request_hash,
       receipt_line_id,before_state,after_state,affected_container_ids,affected_unit_ids)
    VALUES($1,$2,$3,$4,'GRN',$5,$6,$7,'{}'::jsonb,$8::jsonb,$9::uuid[],$10::uuid[])`,
    [shopId,eventId,productId,actorId,key,hash,receiptLineId,
      JSON.stringify(snapshot),containers.map(c=>c.id),
      snapshot.pieces.map(p=>p.unitId)]);
  for(const c of containers){
    const result=await tx.query(`
      INSERT INTO electronics_serial_pack_containers
      (shop_id,id,product_id,receipt_line_id,location_id,batch_key,expiry_date,
        kind,state,capacity,parent_carton_id,last_event_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [shopId,c.id,productId,receiptLineId,pack.locationId,batch,expiry,
        c.kind,c.state,c.capacity,c.parentCartonId,eventId]);
    if(result.rowCount!==1)fail('SERIAL_PACK_CONTAINER_INSERT_FAILED');
  }
  for(const p of snapshot.pieces){
    const result=await tx.query(`
      INSERT INTO electronics_serial_pack_memberships
      (shop_id,unit_id,product_id,receipt_line_id,location_id,batch_key,expiry_date,
       box_id,last_event_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING unit_id`,
      [shopId,p.unitId,productId,receiptLineId,pack.locationId,batch,expiry,
       p.boxId,eventId]);
    if(result.rowCount!==1)fail('SERIAL_PACK_PIECE_INSERT_FAILED');
  }
  return {eventId,containers:containers.length,pieces:snapshot.pieces.length};
}

export async function loadPhysicalSerialPackSnapshotTx(
  tx:Tx,shopId:string,productId:string,locationId:string
):Promise<SerialPackSnapshot>{
  scope(shopId,productId,locationId);
  const cs=await tx.query<PackContainer>(`
    SELECT id,shop_id AS "shopId",product_id AS "productId",
      location_id AS "locationId",receipt_line_id AS "receiptLineId",
      NULLIF(batch_key,'') AS "batchKey",expiry_date::text AS "expiryDate",
      kind,state,capacity,parent_carton_id AS "parentCartonId"
    FROM electronics_serial_pack_containers
    WHERE shop_id=$1 AND product_id=$2 AND location_id=$3 ORDER BY id FOR UPDATE`,
    [shopId,productId,locationId]);
  const ps=await tx.query<PackPiece>(`
    SELECT m.unit_id AS "unitId",u.serial_key AS "serialKey",
      m.shop_id AS "shopId",m.product_id AS "productId",
      m.location_id AS "locationId",m.receipt_line_id AS "receiptLineId",
      NULLIF(m.batch_key,'') AS "batchKey",m.expiry_date::text AS "expiryDate",
      m.box_id AS "boxId",u.state
    FROM electronics_serial_pack_memberships m
    JOIN electronics_serial_units u ON u.shop_id=m.shop_id AND u.id=m.unit_id
    WHERE m.shop_id=$1 AND m.product_id=$2 AND m.location_id=$3
    ORDER BY m.unit_id FOR UPDATE OF m,u`,[shopId,productId,locationId]);
  const snapshot={shopId,productId,locationId,containers:cs.rows,pieces:ps.rows};
  assertSerialPackSnapshot(snapshot);
  return snapshot;
}
export async function executePersistedSerialPackOperationTx(
  tx:Tx,actor:ShopActor,productId:string,raw:PersistedSerialPackRequest
):Promise<{eventId:string;plan:SerialPackPlan;replayed:boolean}>{
  if(!enabled())fail('SERIAL_PACK_PERSISTENCE_DISABLED');
  scope(actor.shopId,productId,raw.locationId);
  ensureUuid(raw.containerId);
  if(!KEY.test(raw.idempotencyKey))fail('SERIAL_PACK_IDEMPOTENCY_REQUIRED');
  if(raw.kind==='REPACK_BOX'){
    for(const id of raw.unitIds)ensureUuid(id);
  }else if(raw.kind==='REPACK_CARTON'){
    for(const id of raw.boxIds)ensureUuid(id);
  }
  // Canonical product locks BEFORE pack and serial membership locks.
  await verifyOwner(tx,actor);
  await lockProduct(tx,actor.shopId,productId);
  await schema(tx);
  await refuseUnsupportedG16(tx,actor.shopId,raw.locationId);
  const request={shopId:actor.shopId,actorId:actor.id,productId,...raw};
  const requestHash=digest(request);
  const prior=await tx.query<StoredPackEvent>(`
    SELECT id,kind,request_hash,before_state,after_state,
      affected_container_ids,affected_unit_ids
    FROM electronics_serial_pack_events
    WHERE shop_id=$1 AND idempotency_key=$2 FOR UPDATE`,
    [actor.shopId,raw.idempotencyKey]);
  if(prior.rows[0]){
    const old=prior.rows[0];
    if(old.request_hash!==requestHash)fail('SERIAL_PACK_IDEMPOTENCY_MISMATCH');
    const plan:SerialPackPlan={
      kind:old.kind,containerId:raw.containerId,before:old.before_state,
      after:old.after_state,affectedContainerIds:old.affected_container_ids,
      affectedUnitIds:old.affected_unit_ids,canonicalStockDelta:'0'
    };
    return {eventId:old.id,plan,replayed:true};
  }
  const before=await loadPhysicalSerialPackSnapshotTx(
    tx,actor.shopId,productId,raw.locationId);
  const plan=planSerialPackOperation(before,raw);
  const eventId=randomUUID();
  await tx.query(`
    INSERT INTO electronics_serial_pack_events
    (shop_id,id,product_id,actor_user_id,kind,idempotency_key,request_hash,
     before_state,after_state,affected_container_ids,affected_unit_ids)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::uuid[],$11::uuid[])`,
    [actor.shopId,eventId,productId,actor.id,raw.kind,raw.idempotencyKey,
      requestHash,JSON.stringify(plan.before),JSON.stringify(plan.after),
      plan.affectedContainerIds,plan.affectedUnitIds]);
  const wasContainer=new Map(plan.before.containers.map(c=>[c.id,c]));
  const wasPiece=new Map(plan.before.pieces.map(p=>[p.unitId,p]));
  for(const c of plan.after.containers){
    const old=wasContainer.get(c.id)!;
    if(c.state===old.state&&c.parentCartonId===old.parentCartonId)continue;
    const updated=await tx.query(`
      UPDATE electronics_serial_pack_containers
      SET state=$4,parent_carton_id=$5,last_event_id=$6
      WHERE shop_id=$1 AND product_id=$2 AND id=$3 AND location_id=$7
        AND state=$8 AND parent_carton_id IS NOT DISTINCT FROM $9
      RETURNING id`,
      [actor.shopId,productId,c.id,c.state,c.parentCartonId,eventId,
       raw.locationId,old.state,old.parentCartonId]);
    if(updated.rowCount!==1)fail('SERIAL_PACK_CONTAINER_CONCURRENT_CHANGE');
  }
  for(const p of plan.after.pieces){
    const old=wasPiece.get(p.unitId)!;
    if(p.boxId===old.boxId)continue;
    const updated=await tx.query(`
      UPDATE electronics_serial_pack_memberships
      SET box_id=$4,last_event_id=$5
      WHERE shop_id=$1 AND product_id=$2 AND unit_id=$3 AND location_id=$6
        AND box_id IS NOT DISTINCT FROM $7 RETURNING unit_id`,
      [actor.shopId,productId,p.unitId,p.boxId,eventId,raw.locationId,old.boxId]);
    if(updated.rowCount!==1)fail('SERIAL_PACK_PIECE_CONCURRENT_CHANGE');
  }
  return {eventId,plan,replayed:false};
}
