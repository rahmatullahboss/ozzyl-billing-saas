/**
 * G12 review-only PostgreSQL repository candidate.
 *
 * Registered behind the default-OFF G12 rollout flag. Table `commerce_held_carts`
 * does not exist on
 * main until A00 assigns and approves an additive schema migration.
 * It never writes invoices, payments, reservations, stock or delivery.
 * All methods require an already-open shop-scoped `scopedTx` transaction.
 */
import type {PoolClient} from 'pg';
import {z} from 'zod';
import type {ShopActor} from '../auth.js';
import {recheckOrderActor} from '../order-delivery-repository.js';
import {checkHeldDraftRevision} from './agent06-preflight.js';
import {parseHeldCartEditor,assessHeldCartRestore,type HeldCartEditor} from './held-cart-contract.js';

type HeldCartTx=PoolClient;
type HeldCartRow={
  shop_id:string;id:string;owner_user_id:string;revision:number|string;
  editor_json:unknown;created_at:Date|string;updated_at:Date|string;
  expires_at:Date|string;db_now:Date|string;same_payload?:boolean
};
export type DurableHeldCart={
  shopId:string;id:string;ownerUserId:string;revision:number;
  editor:HeldCartEditor;createdAt:string;updatedAt:string;expiresAt:string;
  financialState:'DRAFT_ONLY';postingAllowed:false
};
export class HeldCartError extends Error{
  constructor(public readonly statusCode:number,public readonly code:string,message=code){
    super(message);
    this.name='HeldCartError';
  }
}
const uuid=z.string().uuid();
/**
 * Server-only retention policy. Never accept a TTL supplied in a browser draft.
 * The provisional G12 schema caps expiry at seven days; deployments may shorten
 * retention to 1-168 hours without a database migration.
 */
export function heldCartTtlHours(raw=process.env.OZZYL_G12_DRAFT_TTL_HOURS):number{
  if(raw===undefined||raw==='')return 168;
  if(!/^[1-9][0-9]{0,2}$/.test(raw)||Number(raw)>168)
    throw new HeldCartError(503,'DRAFT_TTL_CONFIGURATION_INVALID');
  return Number(raw);
}
const safeRevision=(revision:number|string)=>{
  const n=typeof revision==='number'?revision:Number(revision);
  if(!Number.isSafeInteger(n)||n<1)
    throw new HeldCartError(409,'DRAFT_VERSION_INVALID');
  return n;
};
const asIso=(value:Date|string)=>new Date(value).toISOString();
const fresh=(row:HeldCartRow)=>new Date(row.expires_at).getTime()>new Date(row.db_now).getTime();
const toDto=(row:HeldCartRow):DurableHeldCart=>({
  shopId:row.shop_id,id:row.id,ownerUserId:row.owner_user_id,
  revision:safeRevision(row.revision),editor:parseHeldCartEditor(row.editor_json),
  createdAt:asIso(row.created_at),updatedAt:asIso(row.updated_at),expiresAt:asIso(row.expires_at),
  financialState:'DRAFT_ONLY',postingAllowed:false
});
const audit=async(tx:HeldCartTx,actor:ShopActor,action:string,draftId:string,revision:number)=>{
  await tx.query(
    'INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,$3,$4,$5::jsonb)',
    [actor.shopId,actor.id,action,draftId,JSON.stringify({revision,kind:'NON_FINANCIAL_DRAFT'})]);
};
async function roleInTx(tx:HeldCartTx,actor:ShopActor,write:boolean){
  if(!uuid.safeParse(actor.shopId).success||!uuid.safeParse(actor.id).success)
    throw new HeldCartError(403,'FORBIDDEN');
  // Verify the current membership in the very same transaction as the data operation.
  // The HTTP's original membership object alone is not authoritative.
  const role=await recheckOrderActor(tx,actor,write,false);
  if((role!=='OWNER'&&role!=='CASHIER')||role!==actor.role)
    throw new HeldCartError(403,'FORBIDDEN');
  return role;
}
async function rowForActor(tx:HeldCartTx,actor:ShopActor,id:string,role:'OWNER'|'CASHIER',writeLock:boolean){
  const result=await tx.query<HeldCartRow>(
    'SELECT shop_id,id,owner_user_id,revision,editor_json,created_at,updated_at,expires_at,clock_timestamp() AS db_now FROM commerce_held_carts WHERE shop_id=$1 AND id=$2 AND ($3=\'OWNER\' OR owner_user_id=$4)'+(writeLock?' FOR UPDATE':''),
    [actor.shopId,id,role,actor.id]);
  const row=result.rows[0];
  // Cashier cannot enumerate another cashier's hidden cart ID.
  if(!row||(role==='CASHIER'&&row.owner_user_id!==actor.id))
    throw new HeldCartError(404,'DRAFT_NOT_FOUND');
  return row;
}
function verifyRevision(row:HeldCartRow,actor:ShopActor,role:'OWNER'|'CASHIER',expectedRevision:number){
  checkHeldDraftRevision({
    actorShopId:actor.shopId,actorUserId:actor.id,actorRole:role,
    draftShopId:row.shop_id,draftOwnerUserId:row.owner_user_id,
    currentRevision:safeRevision(row.revision),expectedRevision,
    expiresAt:asIso(row.expires_at),now:asIso(row.db_now)
  });
}
export async function listDurableHeldCarts(tx:HeldCartTx,actor:ShopActor):Promise<DurableHeldCart[]>{
  const role=await roleInTx(tx,actor,false);
  const results=await tx.query<HeldCartRow>(
    `SELECT shop_id,id,owner_user_id,revision,editor_json,created_at,updated_at,expires_at,
      clock_timestamp() AS db_now FROM commerce_held_carts
      WHERE shop_id=$1 AND expires_at>clock_timestamp()
        AND ($2='OWNER' OR owner_user_id=$3)
      ORDER BY updated_at DESC,id LIMIT 100`,
    [actor.shopId,role,actor.id]);
  return results.rows.map(toDto);
}
export async function readDurableHeldCart(tx:HeldCartTx,actor:ShopActor,id:string):Promise<DurableHeldCart>{
  uuid.parse(id);
  const role=await roleInTx(tx,actor,false);
  const row=await rowForActor(tx,actor,id,role,false);
  if(!fresh(row))throw new HeldCartError(410,'DRAFT_EXPIRED');
  return toDto(row);
}
/**
 * Single-shop authoritative, bounded product lookup for Hold resume.
 * Do not use paginated /products (cashiers can have thousands of items).
 * This snapshot is advisory; final checkout must lock/reprice again.
 */
export async function readG15ReconnectProducts(
  tx:HeldCartTx,actor:ShopActor,untrustedIds:unknown
){
  // Source of truth is the same authenticated transaction and shop RLS as G12.
  await roleInTx(tx,actor,false);
  const ids=z.array(uuid).min(1).max(50).parse(untrustedIds);
  if(new Set(ids).size!==ids.length)
    throw new HeldCartError(422,'G15_DUPLICATE_PRODUCT_ID');
  const result=await tx.query<{
    id:string;name:string;unit_code:string;unit_price_minor:string;
    active:boolean;track_stock:boolean;stock_on_hand:string;reserved_pieces:string
  }>(
    `SELECT id,name,unit_code,unit_price_minor::text,active,track_stock,
      stock_on_hand::text,reserved_pieces::text FROM catalog_products
      WHERE shop_id=$1 AND id=ANY($2::uuid[]) ORDER BY id`,
    [actor.shopId,ids]
  );
  const products=result.rows.map(row=>{
    const price=Number(row.unit_price_minor),stock=Number(row.stock_on_hand),
      reserved=Number(row.reserved_pieces);
    if(!Number.isSafeInteger(price)||price<0||!Number.isSafeInteger(stock)||
      !Number.isSafeInteger(reserved)||stock<0||reserved<0)
      throw new HeldCartError(409,'PRODUCT_EVIDENCE_INVALID');
    return {
      shopId:actor.shopId,id:row.id,name:row.name,active:row.active,
      unitCode:row.unit_code as import('../../shared/quantity-units.js').UnitCode,
      unitPriceMinor:price,trackStock:row.track_stock,stockOnHand:stock,
      reservedPieces:reserved,availableBaseUnits:stock-reserved
    };
  });
  return products;
}

export async function readDurableHeldCartRestore(tx:HeldCartTx,actor:ShopActor,id:string){
  const draft=await readDurableHeldCart(tx,actor,id);
  const ids=[...new Set(draft.editor.rows.flatMap(row=>row.productId?[row.productId]:[]))].sort();
  const products=ids.length?await readG15ReconnectProducts(tx,actor,ids):[];
  const review=assessHeldCartRestore(draft.editor,actor.shopId,products);
  const unitRows=draft.editor.rows.filter(row=>row.sellingUnitId);
  if(unitRows.length){
    // MUS tables may not have been activated yet. Fail the advisory review
    // closed instead of returning HTTP 500 for an otherwise valid old Hold.
    const exists=await tx.query<{present:boolean}>(
      "SELECT to_regclass('public.product_selling_units') IS NOT NULL AS present");
    const known=new Map<string,{id:string;product_id:string;active:boolean;version:number}>();
    if(exists.rows[0]?.present){
      const keys=[...new Set(unitRows.map(row=>row.sellingUnitId!))].sort();
      const records=await tx.query<{id:string;product_id:string;active:boolean;version:number}>(
        'SELECT id,product_id,active,version FROM product_selling_units WHERE shop_id=$1 AND id=ANY($2::uuid[])',
        [actor.shopId,keys]);
      for(const row of records.rows)known.set(row.id,row);
    }
    for(const row of unitRows){
      const unit=known.get(row.sellingUnitId!);
      if(!unit?.active||unit.product_id!==row.productId)
        review.issues.push({code:'UNIT_UNAVAILABLE',rowId:row.id,productId:row.productId});
      else if(row.sellingUnitRevision!==undefined&&unit.version!==row.sellingUnitRevision)
        review.issues.push({code:'UNIT_VERSION_CHANGED',rowId:row.id,productId:row.productId});
    }
  }
  const bundleRows=draft.editor.rows.filter(row=>row.bundleRecipeId);
  if(bundleRows.length){
    const exists=await tx.query<{present:boolean}>(
      "SELECT to_regclass('public.product_bundle_recipes') IS NOT NULL AS present");
    const known=new Map<string,{id:string;version:number;active:boolean}>();
    if(exists.rows[0]?.present){
      const ids=[...new Set(bundleRows.map(row=>row.bundleRecipeId!))].sort();
      const found=await tx.query<{id:string;version:number;active:boolean}>(
        `SELECT id,version,active FROM product_bundle_recipes
         WHERE shop_id=$1 AND id=ANY($2::uuid[])`,[actor.shopId,ids]);
      for(const row of found.rows)known.set(row.id+'|'+String(row.version),row);
    }
    for(const row of bundleRows){
      const recipe=known.get(row.bundleRecipeId+'|'+row.bundleRecipeVersion);
      if(!recipe?.active)review.issues.push({code:'BUNDLE_UNAVAILABLE',rowId:row.id});
    }
  }
  return {draft,products,review};
}

export async function createDurableHeldCart(
  tx:HeldCartTx,actor:ShopActor,id:string,untrustedEditor:unknown
):Promise<{draft:DurableHeldCart;replayed:boolean}>{
  uuid.parse(id);
  const editor=parseHeldCartEditor(untrustedEditor);
  const ttlHours=heldCartTtlHours();
  await roleInTx(tx,actor,true);
  // Within the caller's scopedTx, serialize the cashier's two-device creates
  // to enforce the 5-current-draft quota in the presence of concurrent requests.
  await tx.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('g12:held-cart:'||$1||':'||$2,0))",
    [actor.shopId,actor.id]);
  const body=JSON.stringify(editor);
  const prior=await tx.query<HeldCartRow>(
    'SELECT shop_id,id,owner_user_id,revision,editor_json,created_at,updated_at,expires_at,clock_timestamp() AS db_now,editor_json=$3::jsonb AS same_payload FROM commerce_held_carts WHERE shop_id=$1 AND id=$2 FOR UPDATE',
    [actor.shopId,id,body]);
  if(prior.rowCount){
    const row=prior.rows[0];
    if(row.owner_user_id!==actor.id||!fresh(row)||row.same_payload!==true)
      throw new HeldCartError(409,'DRAFT_ID_COLLISION');
    return {draft:toDto(row),replayed:true};
  }
  // No live row: the original G12 create might have committed then been
  // discarded OR deleted by authorized retention. Persistent, append-only
  // shop-scoped audit events form a terminal same-UUID fence. Query AFTER the
  // current-row replay check, under the same actor lock used by discard.
  const tombstone=await tx.query<{action:string}>(
    "SELECT action FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action IN ('HELD_CART_DISCARDED','HELD_CART_CREATED') ORDER BY CASE WHEN action='HELD_CART_DISCARDED' THEN 0 ELSE 1 END LIMIT 1",
    [actor.shopId,id]);
  if(tombstone.rowCount)
    throw new HeldCartError(409,tombstone.rows[0].action==='HELD_CART_DISCARDED'
      ?'DRAFT_ID_DISCARDED':'DRAFT_ID_RETIRED');
  const count=await tx.query<{active_count:string}>(
    'SELECT count(*)::text AS active_count FROM commerce_held_carts WHERE shop_id=$1 AND owner_user_id=$2 AND expires_at>clock_timestamp()',
    [actor.shopId,actor.id]);
  if(Number(count.rows[0]?.active_count??0)>=5)
    throw new HeldCartError(409,'DRAFT_LIMIT_REACHED');
  const created=await tx.query<HeldCartRow>(
    `INSERT INTO commerce_held_carts(shop_id,id,owner_user_id,revision,editor_json,expires_at)
      VALUES($1,$2,$3,1,$4::jsonb,clock_timestamp()+make_interval(hours => $5::int))
      ON CONFLICT(shop_id,id) DO NOTHING
      RETURNING shop_id,id,owner_user_id,revision,editor_json,created_at,updated_at,expires_at,
        clock_timestamp() AS db_now`,
    [actor.shopId,id,actor.id,body,ttlHours]);
  if(!created.rowCount)
    throw new HeldCartError(409,'DRAFT_ID_COLLISION');
  await audit(tx,actor,'HELD_CART_CREATED',id,1);
  return {draft:toDto(created.rows[0]),replayed:false};
}
export async function updateDurableHeldCart(
  tx:HeldCartTx,actor:ShopActor,id:string,expectedRevision:number,untrustedEditor:unknown
):Promise<DurableHeldCart>{
  uuid.parse(id);
  const editor=parseHeldCartEditor(untrustedEditor);
  const role=await roleInTx(tx,actor,true);
  const row=await rowForActor(tx,actor,id,role,true);
  verifyRevision(row,actor,role,expectedRevision);
  const updated=await tx.query<HeldCartRow>(
    `UPDATE commerce_held_carts
      SET editor_json=$4::jsonb,revision=revision+1,updated_at=clock_timestamp()
      WHERE shop_id=$1 AND id=$2 AND revision=$3 AND expires_at>clock_timestamp()
      RETURNING shop_id,id,owner_user_id,revision,editor_json,created_at,updated_at,expires_at,
        clock_timestamp() AS db_now`,
    [actor.shopId,id,expectedRevision,JSON.stringify(editor)]);
  if(!updated.rowCount)throw new HeldCartError(409,'DRAFT_STALE_VERSION');
  const result=toDto(updated.rows[0]);
  await audit(tx,actor,'HELD_CART_UPDATED',id,result.revision);
  return result;
}
export async function discardDurableHeldCart(
  tx:HeldCartTx,actor:ShopActor,id:string,expectedRevision:number
):Promise<{discarded:true;draftId:string;revision:number}>{
  uuid.parse(id);
  const role=await roleInTx(tx,actor,true);
  // Determine actual draft owner without locking the row; OWNER may discard a
  // cashier's Hold. Acquire the SAME owner advisory lock as create BEFORE row
  // FOR UPDATE to avoid lock inversion/deadlock with concurrent create retries.
  const visible=await rowForActor(tx,actor,id,role,false);
  await tx.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('g12:held-cart:'||$1||':'||$2,0))",
    [actor.shopId,visible.owner_user_id]);
  const row=await rowForActor(tx,actor,id,role,true);
  verifyRevision(row,actor,role,expectedRevision);
  const deleted=await tx.query(
    'DELETE FROM commerce_held_carts WHERE shop_id=$1 AND id=$2 AND revision=$3 AND expires_at>clock_timestamp() RETURNING id',
    [actor.shopId,id,expectedRevision]);
  if(!deleted.rowCount)throw new HeldCartError(409,'DRAFT_STALE_VERSION');
  await audit(tx,actor,'HELD_CART_DISCARDED',id,expectedRevision);
  return {discarded:true,draftId:id,revision:expectedRevision};
}
