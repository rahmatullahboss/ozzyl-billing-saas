/**
 * MUS-03 optional physical-pack command adapter.
 * Caller MUST supply its EXISTING scopedTx (transaction-local app.shop_id).
 * A00 owns the numbered PG migration and canonical stock loss writer.
 * Not mounted as a route and OFF until A00 certifies schema/permissions.
 */
import {createHash,randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {ShopActor} from '../auth.js';
import {
  planPhysicalPackOperation,type PhysicalPackAction,type PhysicalPackPlan,
  type PriorPackEvent
} from '../../shared/physical-pack-operations.js';
import type {PackAllocationState} from '../../shared/physical-pack-allocations.js';
import {assertPhysicalPackWriterSafeTx} from './mus03-pack-safety.js';

type Tx=Pick<PoolClient,'query'>;
type DbProduct={id:string;track_stock:boolean;stock_on_hand:string;reserved_pieces:string};
type DbAllocation={sealed_pack_count:string;loose_base_units:string;base_units_per_sealed_pack:string;revision:string;enabled:boolean};
type SavedEvent={id:string;request_hash:string;result_json:PhysicalPackPlan;kind:string;pack_count:string;
  before_state:PackAllocationState;after_state:PackAllocationState};
export class PackCommandError extends Error{
  constructor(public readonly code:string,public readonly statusCode=409){super(code);}
}
function fail(code:string,status=409):never{throw new PackCommandError(code,status);}
function normInput(input:{
  productId:string;kind:PhysicalPackAction;packCount:string;reason:string;
  idempotencyKey:string;originalEventId?:string;
}){
  if(!/^[0-9a-f-]{36}$/i.test(input.productId))fail('PACK_PRODUCT_ID_INVALID',422);
  if(typeof input.idempotencyKey!=='string'||input.idempotencyKey.length<16||
     input.idempotencyKey.length>120||!/^[a-zA-Z0-9:_-]+$/.test(input.idempotencyKey))
    fail('PACK_IDEMPOTENCY_KEY_INVALID',422);
  if(input.kind==='REVERSE'&&!input.originalEventId)fail('PACK_ORIGINAL_EVENT_REQUIRED',422);
  return {...input,productId:input.productId.toLowerCase(),originalEventId:input.originalEventId??null};
}
export type CanonicalLossWriter=(tx:Tx,input:{
  shopId:string;productId:string;actorId:string;
  expectedPhysicalBefore:string;expectedPhysicalAfter:string;
  baseUnitsLost:string;reason:string;eventId:string
})=>Promise<{movementId:string}>;
/** Never COMMIT here. Returned data only becomes durable with outer invoice/stock txn. */
export async function executePhysicalPackCommand(
  tx:Tx,actor:ShopActor,
  raw:{
    productId:string;kind:PhysicalPackAction;packCount:string;reason:string;
    idempotencyKey:string;originalEventId?:string;
  },
  canonicalLossWriter?:CanonicalLossWriter
):Promise<{eventId:string;plan:PhysicalPackPlan;replayed:boolean}>{
  const request=normInput(raw);
  const shop=actor.shopId;
  // Strong in-transaction authorization; no client-supplied shop ID.
  const membership=await tx.query<{
    role:string;active:boolean;subscription_mode:string;active_until:Date;
    subscription_disabled_at:Date|null
  }>(`SELECT m.role,m.active,s.subscription_mode,s.active_until,s.subscription_disabled_at
      FROM memberships m JOIN shops s ON s.id=m.shop_id
      WHERE m.shop_id=$1 AND m.user_id=$2 AND m.invite_revoked_at IS NULL
      FOR SHARE OF m,s`,[shop,actor.id]);
  const member=membership.rows[0];
  if(!member||!member.active||member.role!=='OWNER')
    fail('PACK_OWNER_REQUIRED',403);
  if(member.subscription_disabled_at||
    (member.subscription_mode!=='ONGOING'&&new Date(member.active_until).getTime()<=Date.now()))
    fail('PACK_SUBSCRIPTION_EXPIRED',403);

  // Lock canonical physical row FIRST, then allocation, then prior journal rows.
  const pr=await tx.query<DbProduct>(
    'SELECT id,track_stock,stock_on_hand::text,reserved_pieces::text FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',
    [shop,request.productId]);
  const product=pr.rows[0];
  if(!product||!product.track_stock)fail('PACK_PRODUCT_NOT_TRACKED',422);
  await assertPhysicalPackWriterSafeTx(tx,shop,request.productId);
  const ar=await tx.query<DbAllocation>(
    `SELECT sealed_pack_count::text,loose_base_units::text,
      base_units_per_sealed_pack::text,revision::text,enabled
      FROM product_pack_allocations WHERE shop_id=$1 AND product_id=$2 FOR UPDATE`,
    [shop,request.productId]);
  const allocation=ar.rows[0];
  if(!allocation?.enabled)fail('PACK_ALLOCATION_DISABLED',409);
  const state:PackAllocationState={
    physicalBaseUnits:product.stock_on_hand,reservedBaseUnits:product.reserved_pieces,
    sealedPackCount:allocation.sealed_pack_count,looseBaseUnits:allocation.loose_base_units,
    baseUnitsPerSealedPack:allocation.base_units_per_sealed_pack
  };
  const hash=createHash('sha256').update(JSON.stringify({shop,actorId:actor.id,request})).digest('hex');
  const previous=await tx.query<SavedEvent>(
    'SELECT id,request_hash,result_json FROM product_pack_events WHERE shop_id=$1 AND idempotency_key=$2',
    [shop,request.idempotencyKey]);
  if(previous.rows[0]){
    if(previous.rows[0].request_hash!==hash)fail('PACK_IDEMPOTENCY_MISMATCH');
    return {eventId:previous.rows[0].id,plan:previous.rows[0].result_json,replayed:true};
  }
  let prior:PriorPackEvent|undefined;
  if(request.kind==='REVERSE'){
    const found=await tx.query<SavedEvent>(
      `SELECT id,kind,pack_count::text,before_state,after_state
       FROM product_pack_events WHERE shop_id=$1 AND product_id=$2 AND id=$3`,
      [shop,request.productId,request.originalEventId]);
    const e=found.rows[0];
    if(!e||!(e.kind==='OPEN'||e.kind==='REPACK'))fail('PACK_REVERSAL_ORIGINAL_INVALID');
    const reversed=await tx.query<{id:string}>(
      `SELECT id FROM product_pack_events
        WHERE shop_id=$1 AND reverses_event_id=$2`,
      [shop,e.id]);
    if(reversed.rowCount)fail('PACK_ALREADY_REVERSED');
    prior={kind:e.kind,packCount:e.pack_count,before:e.before_state,after:e.after_state};
  }
  const plan=planPhysicalPackOperation({
    state,kind:request.kind,packCount:request.packCount,
    reason:request.reason,prior
  });
  const eventId=randomUUID();
  let movementId:string|null=null;
  if(plan.requiresCanonicalLossWriter){
    if(!canonicalLossWriter)fail('PACK_CANONICAL_LOSS_WRITER_REQUIRED');
    const posted=await canonicalLossWriter(tx,{
      shopId:shop,productId:request.productId,actorId:actor.id,
      expectedPhysicalBefore:plan.before.physicalBaseUnits,
      expectedPhysicalAfter:plan.after.physicalBaseUnits,
      baseUnitsLost:(-BigInt(plan.stockBaseDelta)).toString(),
      reason:plan.reason,eventId
    });
    if(!posted.movementId)fail('PACK_LOSS_MOVEMENT_MISSING');
    const reconciled=await tx.query<{stock_on_hand:string}>(
      'SELECT stock_on_hand::text FROM catalog_products WHERE shop_id=$1 AND id=$2',
      [shop,request.productId]);
    if(reconciled.rows[0]?.stock_on_hand!==plan.after.physicalBaseUnits)
      fail('PACK_CANONICAL_WRITER_DRIFT');
    const movement=await tx.query<{id:string}>(
      `SELECT id FROM stock_movements WHERE shop_id=$1 AND id=$2 AND product_id=$3
        AND delta_pieces=$4`,
      [shop,posted.movementId,request.productId,plan.stockBaseDelta]);
    if(!movement.rows[0])fail('PACK_CANONICAL_MOVEMENT_MISMATCH');
    movementId=posted.movementId;
  }
  if(plan.requiresCanonicalLossWriter){
    // The canonical stock UPDATE fired mus03_follow_stock in this SAME transaction.
    // Double-writing sealed allocation here would damage reconciliation.
    const actual=await tx.query<{sealed_pack_count:string;loose_base_units:string;revision:string}>(
      `SELECT sealed_pack_count::text,loose_base_units::text,revision::text
       FROM product_pack_allocations WHERE shop_id=$1 AND product_id=$2 FOR UPDATE`,
      [shop,request.productId]);
    if(!actual.rows[0]||actual.rows[0].sealed_pack_count!==plan.after.sealedPackCount||
       actual.rows[0].loose_base_units!==plan.after.looseBaseUnits||
       BigInt(actual.rows[0].revision)!==BigInt(allocation.revision)+1n)
      fail('PACK_CANONICAL_ALLOCATION_DRIFT');
  }else{
    const saved=await tx.query<{revision:string}>(
      `UPDATE product_pack_allocations
         SET sealed_pack_count=$3,loose_base_units=$4,revision=revision+1,updated_at=now()
         WHERE shop_id=$1 AND product_id=$2 AND enabled=true AND revision=$5
         RETURNING revision::text`,
      [shop,request.productId,plan.after.sealedPackCount,plan.after.looseBaseUnits,allocation.revision]);
    if(saved.rowCount!==1)fail('PACK_CONCURRENT_REVISION');
  }
  await tx.query(
    `INSERT INTO product_pack_events
      (id,shop_id,product_id,actor_id,idempotency_key,request_hash,kind,
       pack_count,reason,before_state,after_state,stock_base_delta,
       canonical_movement_id,reverses_event_id,result_json)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14,$15::jsonb)`,
    [eventId,shop,request.productId,actor.id,request.idempotencyKey,hash,
     plan.kind,plan.packCount,plan.reason,JSON.stringify(plan.before),
     JSON.stringify(plan.after),plan.stockBaseDelta,movementId,
     request.originalEventId,JSON.stringify(plan)]
  );
  return {eventId,plan,replayed:false};
}
