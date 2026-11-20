/**
 * SERIAL-P0 physical membership metadata. NOT a second serial stock ledger.
 * Invoke ONLY inside the original GRN or MUS-03 scopedTx. The original
 * electronics_serial_units remains the immutable physical serial authority.
 *
 * Candidate SQL is intentionally NOT numbered/registered. Feature defaults OFF.
 */
import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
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
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY=/^[a-zA-Z0-9:_-]{16,120}$/;
const fail=(code:string):never=>{throw new SerialIntegrityError(code,code);};
const digest=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export const serialPackPersistenceEnabled=()=>process.env.OZZYL_SERIAL_PACK_PERSISTENCE_ENABLED==='true';
const enabled=serialPackPersistenceEnabled;
export async function serialPackWritersReadyTx(tx:Tx):Promise<boolean>{
  if(!enabled())return false;
  const r=await tx.query<{ready:boolean}>(`SELECT
    to_regprocedure('public.electronics_pack_post_original_sealed_grn(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,jsonb)') IS NOT NULL AND
    to_regprocedure('public.electronics_pack_apply_operation(uuid,uuid,uuid,uuid,text,bigint,text,uuid,uuid[],text,text)') IS NOT NULL AS ready`);
  return r.rows[0]?.ready===true;
}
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

/** Exact GRN-supplied membership. No default or inferred carton/box IDs.
 * This is called after original serial insertion and before original COMMIT.
 */
export async function capturePhysicalSerialPackReceiptTx(
  tx:Tx,shopId:string,productId:string,receiptLineId:string,
  originalSerials:readonly string[],pack:ExplicitSerialPackReceipt,actorId:string,
  authorization?:{sessionHash:string;authorityEpoch:string}
):Promise<{eventId:string;containers:number;pieces:number}>{
  if(!enabled())fail('SERIAL_PACK_PERSISTENCE_DISABLED');
  if(!authorization?.sessionHash||!authorization.authorityEpoch)
    fail('SERIAL_PACK_TRUSTED_WRITER_REQUIRED');
  scope(shopId,productId,pack.locationId);ensureUuid(receiptLineId);
  if(!Array.isArray(pack.cartons)||!Array.isArray(pack.boxes)||
    !Array.isArray(pack.looseSerialNumbers))fail('SERIAL_PACK_EXPLICIT_MAPPING_REQUIRED');
  const sealed=pack.cartons.length>0||pack.boxes.length>0;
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
  const hash=digest({shopId,productId,receiptLineId,pack});
  // The generic app database role has SELECT-only provenance access. The
  // restricted NOLOGIN executor independently rechecks the genuine original
  // GRN, exact session, current transaction ID, serial units and location.
  try{
    const posted=await tx.query<{event_id:string}>(`
      SELECT public.${sealed?'electronics_pack_post_original_sealed_grn':'electronics_pack_post_original_loose_grn'}(
        $1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::text,
        $7::bigint,$8::uuid,$9::text,$10::jsonb) AS event_id`,
      [shopId,productId,receiptLineId,pack.locationId,actorId,
        authorization!.sessionHash,authorization!.authorityEpoch,eventId,
        hash,JSON.stringify(snapshot)]);
    if(posted.rows[0]?.event_id!==eventId)fail('SERIAL_PACK_TRUSTED_POST_MISSING');
  }catch(error){
    const e=error as {code?:string;message?:string};
    if(e instanceof SerialIntegrityError)throw e;
    if(e.code==='42883')fail('SERIAL_PACK_TRUSTED_WRITER_REQUIRED');
    if(e.code==='42501')fail('SERIAL_PACK_TRUSTED_WRITER_DENIED');
    if(e.code==='23505'||e.code==='23514')
      fail('SERIAL_PACK_TRUSTED_SOURCE_CONFLICT');
    throw error;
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
    WHERE shop_id=$1 AND product_id=$2 AND location_id=$3 ORDER BY id`,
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
    ORDER BY m.unit_id`,[shopId,productId,locationId]);
  const snapshot={shopId,productId,locationId,containers:cs.rows,pieces:ps.rows};
  assertSerialPackSnapshot(snapshot);
  return snapshot;
}
export async function executePersistedSerialPackOperationTx(
  tx:Tx,actor:ShopActor,productId:string,raw:PersistedSerialPackRequest,
  authorization?:{sessionHash:string;authorityEpoch:string;reason:string}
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
  if(!authorization?.sessionHash||!authorization.authorityEpoch)
    fail('SERIAL_PACK_TRUSTED_WRITER_REQUIRED');
  await verifyOwner(tx,actor);
  await lockProduct(tx,actor.shopId,productId);
  await schema(tx);
  const selected=raw.kind==='REPACK_BOX'?raw.unitIds:raw.kind==='REPACK_CARTON'?raw.boxIds:[];
  try{
    const result=await tx.query<{outcome:{eventId:string;plan:SerialPackPlan;replayed:boolean}}>(
      'SELECT public.electronics_pack_apply_operation($1,$2,$3,$4,$5,$6::bigint,$7,$8,$9::uuid[],$10,$11) AS outcome',
      [actor.shopId,productId,raw.locationId,actor.id,authorization!.sessionHash,
        authorization!.authorityEpoch,raw.kind,raw.containerId,selected,raw.idempotencyKey,authorization!.reason]);
    const outcome=result.rows[0]?.outcome;
    if(!outcome?.eventId)fail('SERIAL_PACK_TRUSTED_POST_MISSING');
    const expected=planSerialPackOperation(outcome.plan.before,raw);
    if(!isDeepStrictEqual(expected,outcome.plan))fail('SERIAL_PACK_MUS_RECLASSIFICATION_MISMATCH');
    return outcome;
  }catch(error){
    const e=error as {code?:string;message?:string};
    if(e.code==='42883')fail('SERIAL_PACK_TRUSTED_WRITER_REQUIRED');
    if(e.code==='42501'||e.code==='23514'||e.code==='23505')
      fail(e.message&&/^SERIAL_PACK_[A-Z0-9_]+$/.test(e.message)?e.message:'SERIAL_PACK_TRUSTED_SOURCE_CONFLICT');
    throw error;
  }
}
