/**
 * Agent 09-L: optional G11 customer rewards in the EXISTING checkout transaction.
 * No invoice, payment, stock, refund, subscription, or separate financial writer.
 * Tables must be deployed together via A00-reserved forward-only migrations.
 */
import {randomBytes} from 'node:crypto';
import type {PoolClient} from 'pg';
import {
  LoyaltyPolicyError,exactNonnegative,pointsEarned,pointsDiscount,tierDiscountedUnitPrice,
  allocateRedeemedPoints,type CustomerTier,type CustomerGroup,
  type LoyaltyPricingMode
} from '../shared/g11-loyalty-contract.js';

type Tx=Pick<PoolClient,'query'>;
export type LoyaltyActor=Readonly<{shopId:string;userId:string;role:'OWNER'|'CASHIER'}>;
export const loyaltySchemaPresent=()=>process.env.G11_LOYALTY_SCHEMA_PRESENT==='true';
export const loyaltyPostingEnabled=()=>loyaltySchemaPresent()&&process.env.G11_LOYALTY_POSTING_ENABLED==='true';
export const loyaltyManagementEnabled=()=>loyaltySchemaPresent()&&process.env.G11_LOYALTY_MANAGEMENT_ENABLED==='true';
const invalid=(code:string):never=>{throw new LoyaltyPolicyError(code);};
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const CODE=/^[A-Z2-9]{10,18}$/;
const iso=(date:unknown)=>new Date(String(date)).toISOString();
const points=(value:unknown)=>exactNonnegative(String(value)).toString();
function assertUuid(value:string){if(!UUID.test(value))invalid('LOYALTY_INVALID_ID');}
export type LoyaltyPolicy=Readonly<{
  enabled:boolean;earnUnitMinor:string;redeemMinorPerPoint:string;
  referralBonusPoints:string;referralMinInvoiceMinor:string;expiryDays:number
}>;
export type LoyaltyMembership=Readonly<{
  customerId:string;tier:CustomerTier;customerGroup:CustomerGroup;
  pointsMultiplierBps:number;tierDiscountBps:number
}>;
export type LoyaltyPriceLine=Readonly<{
  productId:string;listUnitPriceMinor:string;appliedUnitPriceMinor:string;
  pricingMode:'WHOLESALE'|'TIER';tier:CustomerTier;customerGroup:CustomerGroup
}>;
export type LoyaltyRedemption=Readonly<{
  customerId:string;points:string;discountMinor:string;
  allocation:ReadonlyArray<{sourceEventId:string;points:string}>;
}>;
const defaultPolicy:LoyaltyPolicy=Object.freeze({
  enabled:false,earnUnitMinor:'10000',redeemMinorPerPoint:'100',
  referralBonusPoints:'10',referralMinInvoiceMinor:'10000',expiryDays:365
});
function mapPolicy(r:Record<string,unknown>|undefined):LoyaltyPolicy{
  if(!r)return defaultPolicy;
  return {enabled:r.enabled===true,earnUnitMinor:String(r.earn_unit_minor),
    redeemMinorPerPoint:String(r.redeem_minor_per_point),
    referralBonusPoints:String(r.referral_bonus_points),
    referralMinInvoiceMinor:String(r.referral_min_invoice_minor),
    expiryDays:Number(r.expiry_days)};
}
function mapMembership(r:Record<string,unknown>):LoyaltyMembership{
  return {customerId:String(r.customer_id),tier:r.tier as CustomerTier,
    customerGroup:r.customer_group as CustomerGroup,
    pointsMultiplierBps:Number(r.points_multiplier_bps),
    tierDiscountBps:Number(r.tier_discount_bps)};
}
export async function assertLoyaltyActorTx(tx:Tx,actor:LoyaltyActor,ownerOnly=false){
  assertUuid(actor.shopId);assertUuid(actor.userId);
  if(!['OWNER','CASHIER'].includes(actor.role))invalid('LOYALTY_INVALID_ACTOR');
  const r=await tx.query(`SELECT m.role,m.active,m.invite_revoked_at,
    s.subscription_disabled_at,s.active_until,s.subscription_mode
    FROM memberships m JOIN shops s ON s.id=m.shop_id
    WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE OF m,s`,
    [actor.shopId,actor.userId]);
  const x=r.rows[0];
  if(!x||!x.active||x.invite_revoked_at||x.role!==actor.role||
     (ownerOnly&&x.role!=='OWNER'))invalid('LOYALTY_PERMISSION_REVOKED');
  if(x.subscription_disabled_at||
    (x.subscription_mode!=='ONGOING'&&new Date(x.active_until)<=new Date()))
    invalid('LOYALTY_SUBSCRIPTION_EXPIRED');
}
export async function readLoyaltyPolicyTx(tx:Tx,shopId:string):Promise<LoyaltyPolicy>{
  const r=await tx.query('SELECT * FROM g11_loyalty_policies WHERE shop_id=$1',[shopId]);
  return mapPolicy(r.rows[0]);
}
export async function setLoyaltyPolicyTx(tx:Tx,actor:LoyaltyActor,policy:LoyaltyPolicy){
  await assertLoyaltyActorTx(tx,actor,true);
  const earn=exactNonnegative(policy.earnUnitMinor),redeem=exactNonnegative(policy.redeemMinorPerPoint);
  const referral=exactNonnegative(policy.referralBonusPoints),minimum=exactNonnegative(policy.referralMinInvoiceMinor);
  if(earn<1n||earn>100000000n||redeem<1n||redeem>1000000n||
     referral>100000n||minimum<1n||minimum>100000000000n||
     !Number.isInteger(policy.expiryDays)||policy.expiryDays<1||policy.expiryDays>3650)
    invalid('LOYALTY_POLICY_INVALID');
  await tx.query(`INSERT INTO g11_loyalty_policies(shop_id,updated_by) VALUES($1,$2)
    ON CONFLICT(shop_id) DO NOTHING`,[actor.shopId,actor.userId]);
  // The shop row lock in assertLoyaltyActorTx makes config+sale interleaving explicit.
  const r=await tx.query(`UPDATE g11_loyalty_policies SET enabled=$3,
    earn_unit_minor=$4,redeem_minor_per_point=$5,referral_bonus_points=$6,
    referral_min_invoice_minor=$7,expiry_days=$8,updated_by=$2,updated_at=clock_timestamp()
    WHERE shop_id=$1 RETURNING *`,[
      actor.shopId,actor.userId,policy.enabled,earn.toString(),redeem.toString(),
      referral.toString(),minimum.toString(),policy.expiryDays]);
  await tx.query(`INSERT INTO audit_events(shop_id,user_id,action,detail)
    VALUES($1,$2,'G11_LOYALTY_POLICY_CHANGED',$3::jsonb)`,
    [actor.shopId,actor.userId,JSON.stringify({enabled:policy.enabled,
      earnUnitMinor:earn.toString(),redeemMinorPerPoint:redeem.toString(),
      expiryDays:policy.expiryDays})]);
  return mapPolicy(r.rows[0]);
}
export async function readLoyaltyMembershipTx(tx:Tx,shopId:string,customerId:string):
  Promise<LoyaltyMembership|null>{
  assertUuid(customerId);
  const r=await tx.query('SELECT * FROM g11_customer_memberships WHERE shop_id=$1 AND customer_id=$2',
    [shopId,customerId]);
  return r.rowCount?mapMembership(r.rows[0]):null;
}
export async function changeLoyaltyMembershipTx(
  tx:Tx,actor:LoyaltyActor,customerId:string,body:Omit<LoyaltyMembership,'customerId'>
){
  await assertLoyaltyActorTx(tx,actor,true);assertUuid(customerId);
  if(!['SILVER','GOLD','VIP'].includes(body.tier)||
     !['RETAIL','WHOLESALE'].includes(body.customerGroup)||
     !Number.isInteger(body.pointsMultiplierBps)||body.pointsMultiplierBps<0||
     body.pointsMultiplierBps>30000||
     !Number.isInteger(body.tierDiscountBps)||body.tierDiscountBps<0||
     body.tierDiscountBps>3000)invalid('LOYALTY_MEMBERSHIP_INVALID');
  const c=await tx.query('SELECT active FROM customers WHERE shop_id=$1 AND id=$2 FOR UPDATE',
    [actor.shopId,customerId]);
  if(!c.rows[0]?.active)invalid('LOYALTY_CUSTOMER_INACTIVE');
  const previous=await readLoyaltyMembershipTx(tx,actor.shopId,customerId);
  await tx.query(`INSERT INTO g11_customer_memberships
    (shop_id,customer_id,tier,customer_group,points_multiplier_bps,tier_discount_bps,changed_by)
    VALUES($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT(shop_id,customer_id) DO UPDATE SET
      tier=EXCLUDED.tier,customer_group=EXCLUDED.customer_group,
      points_multiplier_bps=EXCLUDED.points_multiplier_bps,
      tier_discount_bps=EXCLUDED.tier_discount_bps,
      changed_by=EXCLUDED.changed_by,changed_at=clock_timestamp()`,
    [actor.shopId,customerId,body.tier,body.customerGroup,body.pointsMultiplierBps,
      body.tierDiscountBps,actor.userId]);
  await tx.query(`INSERT INTO g11_points_accounts(shop_id,customer_id) VALUES($1,$2)
    ON CONFLICT DO NOTHING`,[actor.shopId,customerId]);
  await tx.query(`INSERT INTO g11_customer_membership_events(shop_id,customer_id,actor_user_id,
    before_tier,after_tier,before_group,after_group,before_points_multiplier_bps,
    after_points_multiplier_bps,before_tier_discount_bps,after_tier_discount_bps)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,[
      actor.shopId,customerId,actor.userId,previous?.tier??null,body.tier,
      previous?.customerGroup??null,body.customerGroup,
      previous?.pointsMultiplierBps??null,body.pointsMultiplierBps,
      previous?.tierDiscountBps??null,body.tierDiscountBps]);
  return {customerId,...body};
}
export async function upsertLoyaltyPriceRuleTx(
  tx:Tx,actor:LoyaltyActor,input:{
    productId:string;ruleKind:'TIER'|'WHOLESALE';segment:string;
    unitPriceMinor:string;active:boolean
  }){
  await assertLoyaltyActorTx(tx,actor,true);
  assertUuid(input.productId);
  const price=exactNonnegative(input.unitPriceMinor);
  if(price>10000000000n||
    (input.ruleKind==='WHOLESALE'&&input.segment!=='WHOLESALE')||
    (input.ruleKind==='TIER'&&!['SILVER','GOLD','VIP'].includes(input.segment))||
    !['TIER','WHOLESALE'].includes(input.ruleKind))
    invalid('LOYALTY_PRICE_RULE_INVALID');
  const product=await tx.query('SELECT active FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR SHARE',
    [actor.shopId,input.productId]);
  if(!product.rows[0])invalid('LOYALTY_PRODUCT_NOT_FOUND');
  const prior=await tx.query(`SELECT unit_price_minor::text,active FROM g11_customer_price_rules
    WHERE shop_id=$1 AND product_id=$2 AND rule_kind=$3 AND segment=$4 FOR UPDATE`,
    [actor.shopId,input.productId,input.ruleKind,input.segment]);
  await tx.query(`INSERT INTO g11_customer_price_rules
    (shop_id,product_id,rule_kind,segment,unit_price_minor,active,changed_by)
    VALUES($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT(shop_id,product_id,rule_kind,segment) DO UPDATE SET
    unit_price_minor=EXCLUDED.unit_price_minor,active=EXCLUDED.active,
    changed_by=EXCLUDED.changed_by,changed_at=clock_timestamp()`,
    [actor.shopId,input.productId,input.ruleKind,input.segment,price.toString(),
      input.active,actor.userId]);
  await tx.query(`INSERT INTO g11_price_rule_events
    (shop_id,product_id,rule_kind,segment,actor_user_id,before_price_minor,
     after_price_minor,before_active,after_active)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[
      actor.shopId,input.productId,input.ruleKind,input.segment,actor.userId,
      prior.rows[0]?.unit_price_minor??null,price.toString(),
      prior.rows[0]?.active??null,input.active]);
  return {productId:input.productId,ruleKind:input.ruleKind,segment:input.segment,
    unitPriceMinor:price.toString(),active:input.active};
}
export async function listLoyaltyPriceRulesTx(tx:Tx,shopId:string){
  const rows=await tx.query(`SELECT r.product_id AS "productId",p.name AS "productName",
    r.rule_kind AS "ruleKind",r.segment,r.unit_price_minor::text AS "unitPriceMinor",
    r.active FROM g11_customer_price_rules r
    JOIN catalog_products p ON p.shop_id=r.shop_id AND p.id=r.product_id
    WHERE r.shop_id=$1 ORDER BY p.name,r.rule_kind,r.segment LIMIT 300`,[shopId]);
  return rows.rows;
}
/** All line prices returned by the existing server catalog, never client-configured. */
export async function quoteLoyaltyProductPricesTx(tx:Tx,shopId:string,
  customerId:string,mode:'TIER'|'WHOLESALE',productIds:readonly string[]):Promise<LoyaltyPriceLine[]>{
  if(!productIds.length||productIds.length>50||productIds.some(x=>!UUID.test(x))||
     new Set(productIds).size!==productIds.length)invalid('LOYALTY_PRICE_ITEMS_INVALID');
  const policy=await readLoyaltyPolicyTx(tx,shopId);
  if(!policy.enabled)throw new LoyaltyPolicyError('LOYALTY_DISABLED');
  const member=await readLoyaltyMembershipTx(tx,shopId,customerId);
  if(!member)throw new LoyaltyPolicyError('LOYALTY_MEMBERSHIP_REQUIRED');
  if(mode==='WHOLESALE'&&member.customerGroup!=='WHOLESALE'||
    mode==='TIER'&&member.customerGroup!=='RETAIL')
    invalid('LOYALTY_PRICE_GROUP_DENIED');
  const segment=mode==='WHOLESALE'?'WHOLESALE':member.tier;
  // Lock the shop's explicit rule BEFORE reading catalog prices to freeze
  // owner tier/wholesale prices. A missing tier rule may use the enrolled
  // customer's configured tier discount, rounded exactly in poisha.
  const rules=await tx.query(`SELECT product_id,unit_price_minor::text AS price_minor,active
    FROM g11_customer_price_rules WHERE shop_id=$1 AND product_id=ANY($2::uuid[])
      AND rule_kind=$3 AND segment=$4 ORDER BY product_id FOR SHARE`,
    [shopId,productIds,mode,segment]);
  const catalog=await tx.query(`SELECT id,active,unit_price_minor::text AS list_minor
    FROM catalog_products WHERE shop_id=$1 AND id=ANY($2::uuid[])
      ORDER BY id FOR SHARE`,[shopId,productIds]);
  if(catalog.rowCount!==productIds.length||catalog.rows.some(r=>!r.active))
    invalid('LOYALTY_PRICE_RULE_UNAVAILABLE');
  return productIds.map(id=>{
    const row=catalog.rows.find(r=>r.id===id)!;
    const rule=rules.rows.find(r=>r.product_id===id);
    if(rule&&!rule.active)throw new LoyaltyPolicyError('LOYALTY_PRICE_RULE_UNAVAILABLE');
    const applied=rule?String(rule.price_minor):mode==='TIER'&&member.tierDiscountBps>0
      ?tierDiscountedUnitPrice(String(row.list_minor),member.tierDiscountBps):null;
    if(applied===null)throw new LoyaltyPolicyError('LOYALTY_PRICE_RULE_UNAVAILABLE');
    return {productId:id,listUnitPriceMinor:String(row.list_minor),
      appliedUnitPriceMinor:applied,pricingMode:mode,
      tier:member.tier,customerGroup:member.customerGroup};
  });
}
type LotRow={id:string;remaining:string;expires_at:Date|string;
  expired:boolean;points_delta:string};
async function lockAccountTx(tx:Tx,shopId:string,customerId:string){
  await tx.query(`INSERT INTO g11_points_accounts(shop_id,customer_id)
    SELECT $1,$2 WHERE EXISTS(SELECT 1 FROM g11_customer_memberships
      WHERE shop_id=$1 AND customer_id=$2) ON CONFLICT DO NOTHING`,[shopId,customerId]);
  const lock=await tx.query(`SELECT customer_id FROM g11_points_accounts
    WHERE shop_id=$1 AND customer_id=$2 FOR UPDATE`,[shopId,customerId]);
  if(!lock.rowCount)invalid('LOYALTY_MEMBERSHIP_REQUIRED');
}
async function lotsTx(tx:Tx,shopId:string,customerId:string):Promise<LotRow[]>{
  const result=await tx.query<LotRow>(`SELECT e.id,e.points_delta::text,e.expires_at,
    (e.expires_at<=transaction_timestamp()) AS expired,
    (e.points_delta+COALESCE((
      SELECT sum(d.points_delta)::bigint FROM g11_points_events d
      WHERE d.shop_id=e.shop_id AND d.source_event_id=e.id
        AND d.kind IN ('REDEEM','EXPIRE','REVERSE_EARN')),0))::text AS remaining
    FROM g11_points_events e
    WHERE e.shop_id=$1 AND e.customer_id=$2
      AND e.kind IN ('EARN','REFERRAL','RESTORE_REDEEM')
    ORDER BY e.expires_at ASC,e.id ASC`,[shopId,customerId]);
  return result.rows;
}
async function expireDueTx(tx:Tx,actor:LoyaltyActor,customerId:string){
  const lots=await lotsTx(tx,actor.shopId,customerId);
  for(const lot of lots){
    if(!lot.expired||BigInt(lot.remaining)<=0n)continue;
    await tx.query(`INSERT INTO g11_points_events
      (shop_id,customer_id,actor_user_id,kind,points_delta,source_event_id)
      VALUES($1,$2,$3,'EXPIRE',$4,$5) ON CONFLICT DO NOTHING`,
      [actor.shopId,customerId,actor.userId,(-BigInt(lot.remaining)).toString(),lot.id]);
  }
}
export async function balanceLoyaltyPointsTx(tx:Tx,shopId:string,customerId:string){
  const lots=await lotsTx(tx,shopId,customerId);
  let raw=0n,expired=0n;
  for(const lot of lots){
    const remaining=BigInt(lot.remaining);
    if(lot.expired){
      if(remaining<0n)raw+=remaining;else expired+=remaining;
    }else raw+=remaining;
  }
  return {availablePoints:(raw>0n?raw:0n).toString(),
    debtPoints:(raw<0n?-raw:0n).toString(),expiredUnpostedPoints:expired.toString(),
    lots:lots.filter(lot=>!lot.expired&&BigInt(lot.remaining)>0n)
      .map(lot=>({id:lot.id,remaining:lot.remaining,expiresAt:iso(lot.expires_at)}))};
}
/** Caller retains SAME existing POS transaction until after invoice and events. */
export async function planLoyaltyRedemptionTx(
  tx:Tx,actor:LoyaltyActor,customerId:string,redeemPoints:string,subtotalMinor:string
):Promise<LoyaltyRedemption>{
  await assertLoyaltyActorTx(tx,actor);
  await lockAccountTx(tx,actor.shopId,customerId);
  const policy=await readLoyaltyPolicyTx(tx,actor.shopId);
  if(!policy.enabled)invalid('LOYALTY_DISABLED');
  await expireDueTx(tx,actor,customerId);
  const balance=await balanceLoyaltyPointsTx(tx,actor.shopId,customerId);
  const needed=exactNonnegative(redeemPoints,'LOYALTY_POINTS_INVALID');
  if(needed===0n||needed>BigInt(balance.availablePoints))
    invalid('LOYALTY_INSUFFICIENT_POINTS');
  const discount=pointsDiscount(redeemPoints,policy.redeemMinorPerPoint,subtotalMinor);
  // PostgreSQL's transaction timestamp, not a second device/browser clock,
  // determines the exact expiry boundary for both balance and allocation.
  const pgTime=await tx.query('SELECT transaction_timestamp() AS as_of');
  const allocation=allocateRedeemedPoints(balance.lots,redeemPoints,
    new Date(pgTime.rows[0].as_of));
  return {customerId,points:needed.toString(),discountMinor:discount,allocation};
}
/** Write receipt events after canonical POSTED invoice, before commit. */
export async function recordLoyaltyCheckoutTx(tx:Tx,actor:LoyaltyActor,
  input:{invoiceId:string;customerId:string;netPaidMinor:string;
    redemption?:LoyaltyRedemption|null;referralCode?:string|null}
){
  await assertLoyaltyActorTx(tx,actor);
  // Resolve immutable referral identity BEFORE acquiring customer account locks.
  // Sorted locks prevent two simultaneous reciprocal referrals from deadlocking.
  let referrer:string|null=null;
  if(input.referralCode){
    if(!CODE.test(input.referralCode))invalid('LOYALTY_REFERRAL_CODE_INVALID');
    const ref=await tx.query(`SELECT customer_id FROM g11_referral_codes
      WHERE shop_id=$1 AND code=$2`,[actor.shopId,input.referralCode]);
    if(!ref.rows[0])invalid('LOYALTY_REFERRAL_CODE_INVALID');
    referrer=String(ref.rows[0].customer_id);
    if(referrer===input.customerId)invalid('LOYALTY_SELF_REFERRAL');
  }
  for(const id of [...new Set([input.customerId,...(referrer?[referrer]:[])])].sort())
    await lockAccountTx(tx,actor.shopId,id);
  // Revalidate the canonical posted invoice, not a caller's asserted amount.
  // This is the SAME checkout PoolClient; no second payment/invoice writer.
  const invoice=await tx.query(`SELECT customer_id,status,total_minor::text,paid_minor::text,
    discount_minor::text,discount_mode FROM invoices WHERE shop_id=$1 AND id=$2`,
    [actor.shopId,input.invoiceId]);
  const posted=invoice.rows[0];
  if(!posted||posted.customer_id!==input.customerId||posted.status!=='POSTED'||
     posted.total_minor!==input.netPaidMinor||posted.paid_minor!==input.netPaidMinor)
    invalid('LOYALTY_INVOICE_MISMATCH');
  if(input.redemption&&(posted.discount_mode!=='FIXED'||
      posted.discount_minor!==input.redemption.discountMinor))
    invalid('LOYALTY_REDEMPTION_INVOICE_MISMATCH');
  const policy=await readLoyaltyPolicyTx(tx,actor.shopId);
  if(!policy.enabled)invalid('LOYALTY_DISABLED');
  const m=await readLoyaltyMembershipTx(tx,actor.shopId,input.customerId);
  if(!m)throw new LoyaltyPolicyError('LOYALTY_MEMBERSHIP_REQUIRED');
  await expireDueTx(tx,actor,input.customerId);
  let redeemed='0';
  if(input.redemption){
    if(input.redemption.customerId!==input.customerId)invalid('LOYALTY_REDEEM_CUSTOMER_MISMATCH');
    const current=await balanceLoyaltyPointsTx(tx,actor.shopId,input.customerId);
    if(BigInt(current.availablePoints)<BigInt(input.redemption.points))
      invalid('LOYALTY_INSUFFICIENT_POINTS');
    // The original lot allocation is rechecked within this same locked
    // transaction, and a deferred SQL trigger verifies invoice discount.
    for(const allocation of input.redemption.allocation){
      await tx.query(`INSERT INTO g11_points_events
        (shop_id,customer_id,actor_user_id,kind,points_delta,
         source_invoice_id,source_event_id,redeem_minor_per_point)
        VALUES($1,$2,$3,'REDEEM',$4,$5,$6,$7)`,[
          actor.shopId,input.customerId,actor.userId,(-BigInt(allocation.points)).toString(),
          input.invoiceId,allocation.sourceEventId,policy.redeemMinorPerPoint]);
    }
    redeemed=input.redemption.points;
  }
  const earned=pointsEarned(input.netPaidMinor,policy.earnUnitMinor,m.pointsMultiplierBps);
  if(BigInt(earned)>0n){
    await tx.query(`INSERT INTO g11_points_events
      (shop_id,customer_id,actor_user_id,kind,points_delta,source_invoice_id,expires_at)
      VALUES($1,$2,$3,'EARN',$4,$5,
        transaction_timestamp()+($6::int * interval '1 day'))`,[
          actor.shopId,input.customerId,actor.userId,earned,input.invoiceId,policy.expiryDays]);
  }
  let referralRewarded=false;
  if(input.referralCode&&referrer){
    const claim=await tx.query(`INSERT INTO g11_referral_claims
      (shop_id,referred_customer_id,referrer_customer_id,qualifying_invoice_id,
       referral_code,actor_user_id)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[
        actor.shopId,input.customerId,referrer,input.invoiceId,input.referralCode,actor.userId]);
    if(claim.rowCount&&BigInt(policy.referralBonusPoints)>0n){
      await tx.query(`INSERT INTO g11_points_events
        (shop_id,customer_id,actor_user_id,kind,points_delta,source_invoice_id,expires_at)
        VALUES($1,$2,$3,'REFERRAL',$4,$5,
          transaction_timestamp()+($6::int * interval '1 day'))`,[
            actor.shopId,referrer,actor.userId,policy.referralBonusPoints,
            input.invoiceId,policy.expiryDays]);
      referralRewarded=true;
    }
  }
  return {pointsEarned:earned,pointsRedeemed:redeemed,referralRewarded};
}
export async function compensateLoyaltyInvoiceTx(tx:Tx,actor:LoyaltyActor,invoiceId:string){
  if(!loyaltySchemaPresent())return {reversed:0};
  await assertLoyaltyActorTx(tx,actor);
  const original=await tx.query(`SELECT id,customer_id,kind,points_delta::text,
    source_event_id FROM g11_points_events WHERE shop_id=$1 AND source_invoice_id=$2
      AND kind IN ('EARN','REFERRAL','REDEEM') ORDER BY customer_id,id`,[actor.shopId,invoiceId]);
  if(!original.rowCount)return {reversed:0};
  const customers=[...new Set(original.rows.map(r=>String(r.customer_id)))].sort();
  for(const customer of customers)await lockAccountTx(tx,actor.shopId,customer);
  let reversed=0;
  for(const e of original.rows){
    const kind=e.kind==='REDEEM'?'RESTORE_REDEEM':'REVERSE_EARN';
    // Preserve original PostgreSQL microseconds. Sending TIMESTAMPTZ through
    // JavaScript Date loses sub-millisecond precision, which fails the
    // immutable RESTORE_REDEEM expiry-equality constraint on real HTTP void.
    // The expiry event already withdrew unused points. Reversing a later
    // refunded earn must NOT withdraw those expired points twice. Previously
    // redeemed benefits remain a negative carry-forward debt.
    const expired=e.kind==='REDEEM'?0n:BigInt((await tx.query(
      `SELECT COALESCE(SUM(points_delta),0)::text AS amount
       FROM g11_points_events WHERE shop_id=$1 AND source_event_id=$2 AND kind='EXPIRE'`,
      [actor.shopId,e.id])).rows[0]?.amount??'0');
    const reversalDelta=-BigInt(e.points_delta)-expired;
    const row=await tx.query(`INSERT INTO g11_points_events
      (shop_id,customer_id,actor_user_id,kind,points_delta,
       source_invoice_id,source_event_id,expires_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,
        CASE WHEN $4='RESTORE_REDEEM' THEN (
          SELECT lot.expires_at FROM g11_points_events redeemed
          JOIN g11_points_events lot ON lot.shop_id=redeemed.shop_id
            AND lot.id=redeemed.source_event_id
          WHERE redeemed.shop_id=$1 AND redeemed.id=$7
        ) ELSE NULL END)
      ON CONFLICT DO NOTHING RETURNING id`,[
        actor.shopId,e.customer_id,actor.userId,kind,reversalDelta.toString(),
        invoiceId,e.id]);
    if(row.rowCount)reversed++;
  }
  return {reversed};
}
export async function issueLoyaltyReferralCodeTx(tx:Tx,actor:LoyaltyActor,customerId:string){
  await assertLoyaltyActorTx(tx,actor,true);assertUuid(customerId);
  const previous=await tx.query(`SELECT code FROM g11_referral_codes
    WHERE shop_id=$1 AND customer_id=$2`,[actor.shopId,customerId]);
  if(previous.rows[0])return {code:previous.rows[0].code,replayed:true};
  const member=await tx.query(`SELECT active FROM customers
    WHERE shop_id=$1 AND id=$2 FOR SHARE`,[actor.shopId,customerId]);
  if(!member.rows[0]?.active)invalid('LOYALTY_CUSTOMER_INACTIVE');
  if(!await readLoyaltyMembershipTx(tx,actor.shopId,customerId))
    invalid('LOYALTY_MEMBERSHIP_REQUIRED');
  // Unpredictable, shop-local code. No mobile number in referral identity.
  const code=randomBytes(10).toString('hex').toUpperCase().replace(/[01]/g,'A').slice(0,16);
  const result=await tx.query(`INSERT INTO g11_referral_codes
    (shop_id,customer_id,code,created_by) VALUES($1,$2,$3,$4)
    ON CONFLICT(shop_id,customer_id) DO NOTHING RETURNING code`,[
      actor.shopId,customerId,code,actor.userId]);
  const output=result.rows[0]?.code??(await tx.query(`SELECT code FROM g11_referral_codes
    WHERE shop_id=$1 AND customer_id=$2`,[actor.shopId,customerId])).rows[0].code;
  return {code:output,replayed:!result.rowCount};
}

/** Owner-only, shop-isolated read model. Points are NOT cash or revenue.
 * Snapshot must be read inside the caller's existing REPEATABLE READ scope.
 */
export async function loyaltyOwnerDashboardTx(tx:Tx,shopId:string){
  assertUuid(shopId);
  const tiers=await tx.query(`SELECT
    count(*)::text AS customers,
    count(*) FILTER (WHERE m.tier='SILVER')::text AS silver,
    count(*) FILTER (WHERE m.tier='GOLD')::text AS gold,
    count(*) FILTER (WHERE m.tier='VIP')::text AS vip,
    count(*) FILTER (WHERE m.customer_group='WHOLESALE')::text AS wholesale
    FROM g11_customer_memberships m
    JOIN customers c ON c.shop_id=m.shop_id AND c.id=m.customer_id
    WHERE m.shop_id=$1 AND c.active`,[shopId]);
  const points=await tx.query(`WITH lots AS (
    SELECT e.customer_id,e.expires_at,
      e.points_delta::numeric+COALESCE((
        SELECT sum(d.points_delta::numeric) FROM g11_points_events d
        WHERE d.shop_id=e.shop_id AND d.source_event_id=e.id
          AND d.kind IN ('REDEEM','EXPIRE','REVERSE_EARN')),0) AS remaining
    FROM g11_points_events e WHERE e.shop_id=$1
      AND e.kind IN ('EARN','REFERRAL','RESTORE_REDEEM')
  ), per_customer AS (
    SELECT customer_id,
      SUM(remaining) FILTER (WHERE expires_at>transaction_timestamp()) AS active_points,
      SUM(GREATEST(remaining,0)) FILTER
        (WHERE expires_at<=transaction_timestamp()) AS expired_pending
    FROM lots GROUP BY customer_id
  ) SELECT
    COALESCE(SUM(GREATEST(COALESCE(active_points,0),0)),0)::text AS available,
    COALESCE(SUM(GREATEST(-COALESCE(active_points,0),0)),0)::text AS debt,
    COALESCE(SUM(COALESCE(expired_pending,0)),0)::text AS expired_pending
    FROM per_customer`,[shopId]);
  const events=await tx.query(`SELECT
    COALESCE(SUM(points_delta) FILTER (WHERE kind='EARN'),0)::text AS earned,
    COALESCE(SUM(points_delta) FILTER (WHERE kind='REFERRAL'),0)::text AS referral_earned,
    COALESCE(SUM(-points_delta) FILTER (WHERE kind='REDEEM'),0)::text AS redeemed,
    COALESCE(SUM(-points_delta) FILTER (WHERE kind='EXPIRE'),0)::text AS expired
    FROM g11_points_events WHERE shop_id=$1`,[shopId]);
  const claims=await tx.query(`SELECT count(*)::text AS referrals
    FROM g11_referral_claims WHERE shop_id=$1`,[shopId]);
  return {
    members:{customers:String(tiers.rows[0].customers),silver:String(tiers.rows[0].silver),
      gold:String(tiers.rows[0].gold),vip:String(tiers.rows[0].vip),
      wholesale:String(tiers.rows[0].wholesale)},
    points:{available:String(points.rows[0].available),debt:String(points.rows[0].debt),
      expiredPending:String(points.rows[0].expired_pending),
      earned:String(events.rows[0].earned),referralEarned:String(events.rows[0].referral_earned),
      redeemed:String(events.rows[0].redeemed),expired:String(events.rows[0].expired)},
    referrals:String(claims.rows[0].referrals)
  };
}

export async function loyaltyCustomerOverviewTx(tx:Tx,shopId:string,customerId:string){
  // A scopedTx owns ONE PostgreSQL connection. Run commands sequentially;
  // Promise.all(client.query(...)) triggers a pg@9 incompatibility warning and
  // cannot provide parallel database execution over the same connection.
  const membership=await readLoyaltyMembershipTx(tx,shopId,customerId);
  const policy=await readLoyaltyPolicyTx(tx,shopId);
  const balance=await balanceLoyaltyPointsTx(tx,shopId,customerId);
  const history=await tx.query(`SELECT kind,points_delta::text AS "pointsDelta",
    source_invoice_id AS "invoiceId",expires_at AS "expiresAt",recorded_at AS "recordedAt"
    FROM g11_points_events WHERE shop_id=$1 AND customer_id=$2
    ORDER BY recorded_at DESC,id DESC LIMIT 100`,[shopId,customerId]);
  const ref=await tx.query('SELECT code FROM g11_referral_codes WHERE shop_id=$1 AND customer_id=$2',
    [shopId,customerId]);
  return {membership,policy,balance,history:history.rows,referralCode:ref.rows[0]?.code??null};
}
