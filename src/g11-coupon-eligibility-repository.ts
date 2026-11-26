/**
 * Optional G11 coupon targeting sidecar. This is NOT a second discount or
 * invoice engine. A00 must reserve/deploy the unnumbered SQL and wire only
 * canonical server-computed lines into the existing coupon quote.
 */
import type {PoolClient} from 'pg';
import {
  eligibleG11CouponMinor,G11_ALL_ITEMS_SCOPE,G11CouponScopeError,
  type G11CouponScope,type G11CouponEligibleLine,type G11CouponScopeMode
} from '../shared/g11-coupon-eligibility.js';

type Tx=Pick<PoolClient,'query'>;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const CODE=/^[A-Z0-9_-]{2,32}$/;
const MONEY=/^(0|[1-9][0-9]*)$/;
const ready=()=>process.env.G11_COUPON_ELIGIBILITY_SCHEMA_PRESENT==='true';
export type AuthoritativeCouponLine=Readonly<{productId:string|null;lineTotalMinor:string}>;
export type CouponScopeDraft=Readonly<{
  mode:G11CouponScopeMode;
  productIds:readonly string[];
  categoryIds:readonly string[];
  seasonCode:string|null;
  seasonStartsAt:string|null;
  seasonEndsAt:string|null;
}>;
export async function readG11CouponScopeTx(
  tx:Tx,shopId:string,offerId:string
):Promise<G11CouponScope>{
  if(!ready())return G11_ALL_ITEMS_SCOPE;
  // Caller of a mutation/quote already serializes on the parent offer row.
  // This read must not acquire a row lock: PostgreSQL FOR SHARE requires
  // UPDATE privilege, intentionally denied on immutable scope metadata.
  const r=await tx.query(`SELECT scope_mode,season_code,season_starts_at,season_ends_at
    FROM g11_coupon_offer_scopes WHERE shop_id=$1 AND offer_id=$2`,[shopId,offerId]);
  if(!r.rows[0])return G11_ALL_ITEMS_SCOPE;
  // PoolClient is a single transaction connection; never multiplex its queries.
  const products=await tx.query(`SELECT product_id FROM g11_coupon_scope_products
    WHERE shop_id=$1 AND offer_id=$2 ORDER BY product_id`,[shopId,offerId]);
  const categories=await tx.query(`SELECT category_id FROM g11_coupon_scope_categories
    WHERE shop_id=$1 AND offer_id=$2 ORDER BY category_id`,[shopId,offerId]);
  const rule=r.rows[0];
  return {
    mode:rule.scope_mode,
    productIds:products.rows.map(x=>String(x.product_id)),
    categoryIds:categories.rows.map(x=>String(x.category_id)),
    seasonCode:rule.season_code??null,
    seasonStartsAt:rule.season_starts_at?new Date(rule.season_starts_at).toISOString():null,
    seasonEndsAt:rule.season_ends_at?new Date(rule.season_ends_at).toISOString():null
  };
}
/** Only callable by the Owner-authorized coupon management route, while DRAFT. */
export async function configureG11CouponScopeTx(tx:Tx,shopId:string,offerId:string,
  input:CouponScopeDraft):Promise<G11CouponScope>{
  if(!ready())throw new G11CouponScopeError('G11_SCOPE_NOT_ACTIVATED');
  if(!UUID.test(shopId)||!UUID.test(offerId)||
     !['ALL','PRODUCT','CATEGORY','PRODUCT_OR_CATEGORY'].includes(input.mode)||
     !Array.isArray(input.productIds)||!Array.isArray(input.categoryIds)||
     input.productIds.length>100||input.categoryIds.length>100||
     input.productIds.some(x=>!UUID.test(x))||
     input.categoryIds.some(x=>!UUID.test(x))||
     new Set(input.productIds).size!==input.productIds.length||
     new Set(input.categoryIds).size!==input.categoryIds.length||
     input.seasonCode!==null&&(!CODE.test(input.seasonCode))||
     (input.seasonStartsAt===null)!==(input.seasonEndsAt===null)||
     (input.seasonCode===null)!==(input.seasonStartsAt===null))
    throw new G11CouponScopeError('G11_SCOPE_INVALID_RULE');
  // Validate every rule with the same pure predicate used to price checkout.
  eligibleG11CouponMinor(input,[{productId:null,categoryId:null,lineTotalMinor:'0'}],
    input.seasonStartsAt??'2026-01-01T00:00:00.000Z');
  const offer=await tx.query(`SELECT active,ever_activated FROM g11_coupon_offers
    WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[shopId,offerId]);
  if(!offer.rows[0]||offer.rows[0].active||offer.rows[0].ever_activated)
    throw new G11CouponScopeError('G11_SCOPE_OFFER_LOCKED');
  const product=await tx.query(`SELECT id FROM catalog_products
    WHERE shop_id=$1 AND id=ANY($2::uuid[]) AND active ORDER BY id FOR SHARE`,
    [shopId,input.productIds]);
  const category=await tx.query(`SELECT id FROM catalog_categories
    WHERE shop_id=$1 AND id=ANY($2::uuid[]) AND archived_at IS NULL ORDER BY id FOR SHARE`,
    [shopId,input.categoryIds]);
  if(product.rowCount!==input.productIds.length||
     category.rowCount!==input.categoryIds.length)
    throw new G11CouponScopeError('G11_SCOPE_TARGET_NOT_FOUND');
  await tx.query('DELETE FROM g11_coupon_offer_scopes WHERE shop_id=$1 AND offer_id=$2',
    [shopId,offerId]);
  if(input.mode!=='ALL'||input.seasonCode!==null){
    await tx.query(`INSERT INTO g11_coupon_offer_scopes
      (shop_id,offer_id,scope_mode,season_code,season_starts_at,season_ends_at)
      VALUES($1,$2,$3,$4,$5,$6)`,[shopId,offerId,input.mode,input.seasonCode,
       input.seasonStartsAt,input.seasonEndsAt]);
    for(const id of input.productIds)
      await tx.query(`INSERT INTO g11_coupon_scope_products(shop_id,offer_id,product_id)
        VALUES($1,$2,$3)`,[shopId,offerId,id]);
    for(const id of input.categoryIds)
      await tx.query(`INSERT INTO g11_coupon_scope_categories(shop_id,offer_id,category_id)
        VALUES($1,$2,$3)`,[shopId,offerId,id]);
  }
  return readG11CouponScopeTx(tx,shopId,offerId);
}
export async function authoritativeG11EligibleSubtotalTx(
  tx:Tx,shopId:string,scope:G11CouponScope,
  lines:readonly AuthoritativeCouponLine[],subtotalMinor:string,asOf:string
):Promise<string>{
  if(!Array.isArray(lines)||lines.length===0||lines.length>80||
    lines.some(l=>(l.productId!==null&&!UUID.test(l.productId))||
      !MONEY.test(l.lineTotalMinor)))
    throw new G11CouponScopeError('G11_SCOPE_INVALID_LINE');
  const total=lines.reduce((sum,line)=>sum+BigInt(line.lineTotalMinor),0n);
  if(!MONEY.test(subtotalMinor)||total!==BigInt(subtotalMinor))
    throw new G11CouponScopeError('G11_SCOPE_SUBTOTAL_MISMATCH');
  const ids=[...new Set(lines.flatMap(l=>l.productId?[l.productId]:[]))].sort();
  const catalog=ids.length?await tx.query(`SELECT id,category_id,active
    FROM catalog_products WHERE shop_id=$1 AND id=ANY($2::uuid[])
    ORDER BY id FOR SHARE`,[shopId,ids]):{rows:[],rowCount:0};
  if(catalog.rowCount!==ids.length||catalog.rows.some(r=>!r.active))
    throw new G11CouponScopeError('G11_SCOPE_PRODUCT_UNAVAILABLE');
  const categories=new Map(catalog.rows.map(r=>[String(r.id),r.category_id===null?null:String(r.category_id)]));
  const resolved:G11CouponEligibleLine[]=lines.map(line=>({
    productId:line.productId,
    categoryId:line.productId?categories.get(line.productId)??null:null,
    lineTotalMinor:line.lineTotalMinor
  }));
  return eligibleG11CouponMinor(scope,resolved,asOf);
}
