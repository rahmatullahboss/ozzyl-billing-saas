/**
 * G11-M1: UNWIRED coupon redemption and return compensation orchestration.
 * This is a port contract, NOT a registered route or a PostgreSQL adapter.
 * The adapter must use the EXISTING invoice posting/return transaction, same
 * pg client, shop-local FORCE RLS, row locks, membership and idempotency.
 * It must NEVER commit a coupon claim independently from the invoice.
 */
import {createHash} from 'node:crypto';
import {quoteCouponDiscount, type CouponQuoteInput} from '../shared/g11-coupon-quote.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[A-Z0-9][A-Z0-9_-]{3,31}$/;
const KEY = /^[A-Za-z0-9_-]{16,100}$/;
const MINOR = /^(0|[1-9][0-9]*)$/;
export type CouponActor = Readonly<{
  shopId: string; userId: string; role: 'OWNER' | 'CASHIER';
}>;
export type CouponCheckoutCommand = Readonly<{
  shopId: string; customerId: string; code: string; idempotencyKey: string;
}>;
export type CouponOfferSnapshot = Readonly<{
  id: string; shopId: string; code: string; active: boolean;
  discountMode: CouponQuoteInput['mode']; discountValue: string;
  minimumSubtotalMinor: string; maximumCouponDiscountMinor: string | null;
  startsAt: string; endsAt: string; campaignUseLimit: string;
  customerUseLimit: string; stackingPolicy: 'EXCLUSIVE';
}>;
export type CouponCheckoutPricing = Readonly<{
  subtotalMinor: string; eligibleSubtotalMinor: string;
  existingManualDiscountMinor: string; asOf: string;
}>;
export type CouponInvoiceEvidence = Readonly<{
  shopId: string; invoiceId: string; customerId: string;
  couponDiscountMinor: string;
}>;
export type CouponRedemptionReceipt = Readonly<{
  shopId: string; offerId: string; code: string; customerId: string;
  invoiceId: string; discountMinor: string; requestFingerprint: string;
}>;
export type CouponCheckoutResult = Readonly<{
  invoiceId: string; couponDiscountMinor: string; replayed: boolean;
}>;

export class CouponPostingError extends Error {
  constructor(readonly code: string, message = code) {super(message); this.name = 'CouponPostingError';}
}

/**
 * One and the same existing POS checkout transaction, never nested.
 * In particular lockCoupon must serialize coupon use counters across buyers;
 * unique (shop, offer, invoice, idempotency) enforce exactly-once DB writes.
 * The trusted checkout/eligible basket and current DB timestamp must be
 * sourced on server inside this transaction, not accepted from the client.
 */
export interface CouponPostingTransaction {
  assertActiveCheckoutActor(actor: CouponActor): Promise<void>;
  lockCoupon(code: string): Promise<CouponOfferSnapshot | null>;
  loadRedemptionByKey(key: string): Promise<CouponRedemptionReceipt | null>;
  authoritativeCheckoutPricing(customerId: string): Promise<CouponCheckoutPricing>;
  readLockedUsage(offerId: string, customerId: string): Promise<{
    campaignUses: string; customerUses: string;
  }>;
  /** MUST call existing invoice/stock/payment/audit/idempotency posting logic. */
  postExistingInvoiceWithCoupon(discountMinor: string): Promise<CouponInvoiceEvidence>;
  appendImmutableRedemption(receipt: CouponRedemptionReceipt): Promise<void>;
}
export interface CouponPostingPort {
  withExistingCheckoutTransaction<T>(shopId: string, work: (tx: CouponPostingTransaction) => Promise<T>): Promise<T>;
}
function assertScope(actor: CouponActor, input: CouponCheckoutCommand): void {
  if (!UUID.test(input.shopId) || !UUID.test(input.customerId) ||
      !UUID.test(actor.userId) || actor.shopId !== input.shopId ||
      (actor.role !== 'OWNER' && actor.role !== 'CASHIER'))
    throw new CouponPostingError('COUPON_ACTOR_SCOPE_DENIED');
  if (!CODE.test(input.code)) throw new CouponPostingError('COUPON_CODE_INVALID');
  if (!KEY.test(input.idempotencyKey)) throw new CouponPostingError('COUPON_IDEMPOTENCY_REQUIRED');
}
function fingerprint(input: CouponCheckoutCommand, actor: CouponActor): string {
  return createHash('sha256').update(JSON.stringify({
    shopId: input.shopId, customerId: input.customerId, code: input.code,
    idempotencyKey: input.idempotencyKey, actorId: actor.userId
  })).digest('hex');
}
function assertReceipt(receipt: CouponRedemptionReceipt, input: CouponCheckoutCommand,
  actor: CouponActor, offer: CouponOfferSnapshot): void {
  if (receipt.shopId !== input.shopId || receipt.code !== input.code ||
      receipt.customerId !== input.customerId || receipt.offerId !== offer.id ||
      receipt.requestFingerprint !== fingerprint(input, actor) ||
      !UUID.test(receipt.invoiceId) || !MINOR.test(receipt.discountMinor) ||
      BigInt(receipt.discountMinor) <= 0n)
    throw new CouponPostingError('COUPON_IDEMPOTENCY_CONFLICT');
}

/**
 * This routine cannot be reached by the public API until A00 implements
 * the real PG port AND binds it into the existing checkout transaction.
 * A failed/missing coupon must not mutate an ordinary (coupon-free) bill.
 */
export async function redeemCouponInsideCheckout(
  port: CouponPostingPort, actor: CouponActor, command: CouponCheckoutCommand
): Promise<CouponCheckoutResult> {
  assertScope(actor, command);
  return port.withExistingCheckoutTransaction(command.shopId, async tx => {
    await tx.assertActiveCheckoutActor(actor);
    // Lock first: every competing redemption for this coupon serializes here.
    const offer = await tx.lockCoupon(command.code);
    if (!offer || offer.shopId !== command.shopId ||
        offer.code !== command.code || !UUID.test(offer.id))
      throw new CouponPostingError('COUPON_NOT_AVAILABLE');
    // Historical idempotent replay is still valid after an offer is disabled.
    // It never consumes another use or recalculates the original invoice.
    const prior = await tx.loadRedemptionByKey(command.idempotencyKey);
    if (prior) {
      assertReceipt(prior, command, actor, offer);
      return {invoiceId: prior.invoiceId, couponDiscountMinor: prior.discountMinor, replayed: true};
    }
    if (!offer.active) throw new CouponPostingError('COUPON_NOT_AVAILABLE');
    const pricing = await tx.authoritativeCheckoutPricing(command.customerId);
    const counts = await tx.readLockedUsage(offer.id, command.customerId);
    const quote = quoteCouponDiscount({
      ...pricing, mode: offer.discountMode, discountValue: offer.discountValue,
      minimumSubtotalMinor: offer.minimumSubtotalMinor,
      maximumCouponDiscountMinor: offer.maximumCouponDiscountMinor,
      startsAt: offer.startsAt, endsAt: offer.endsAt,
      priorCampaignUses: counts.campaignUses, campaignUseLimit: offer.campaignUseLimit,
      priorCustomerUses: counts.customerUses, customerUseLimit: offer.customerUseLimit,
      stackingPolicy: offer.stackingPolicy
    });
    if (!quote.eligible) throw new CouponPostingError('COUPON_' + quote.reason);
    const posted = await tx.postExistingInvoiceWithCoupon(quote.discountMinor);
    if (!UUID.test(posted.invoiceId) || posted.shopId !== command.shopId ||
        posted.customerId !== command.customerId ||
        posted.couponDiscountMinor !== quote.discountMinor)
      throw new CouponPostingError('COUPON_INVOICE_INTEGRITY');
    await tx.appendImmutableRedemption({
      shopId: command.shopId, offerId: offer.id, code: offer.code,
      customerId: command.customerId, invoiceId: posted.invoiceId,
      discountMinor: quote.discountMinor, requestFingerprint: fingerprint(command, actor)
    });
    return {invoiceId: posted.invoiceId, couponDiscountMinor: quote.discountMinor, replayed: false};
  });
}

/**
 * Return/void handlers must call this in THEIR existing financial tx AFTER
 * verifying the original refund/void event and BEFORE COMMIT. Not a standalone
 * mutation endpoint. A partial return does not restore usage unless the
 * original invoice and coupon discount have now been fully reversed.
 */
export type CouponCompensationEvidence = Readonly<{
  shopId: string; originalInvoiceId: string; originalCouponDiscountMinor: string;
  /** Reversal identity must identify a canonical immutable refund/return event. */
  reversalEventId: string; reversalType: 'VOID' | 'FULL_RETURN' | 'PARTIAL_RETURN';
  /** Coupon-specific credit verified from existing proportional refund logic. */
  couponCreditMinor: string; priorCreditedMinor: string;
  invoiceFullyReversed: boolean;
}>;
export type CouponCompensationPlan = Readonly<{
  creditedMinor: string; restoredUsage: boolean; remainingDiscountMinor: string;
  originalInvoiceId: string; reversalEventId: string;
}>;
function checkedMinor(raw: string): bigint {
  if (typeof raw !== 'string' || !MINOR.test(raw) ||
      BigInt(raw) > 9_007_199_254_740_991n)
    throw new CouponPostingError('COUPON_MONEY_INVALID');
  return BigInt(raw);
}
export function planCouponCompensation(e: CouponCompensationEvidence): CouponCompensationPlan {
  if (!UUID.test(e.shopId) || !UUID.test(e.originalInvoiceId) ||
      !UUID.test(e.reversalEventId) ||
      !['VOID','FULL_RETURN','PARTIAL_RETURN'].includes(e.reversalType))
    throw new CouponPostingError('COUPON_REVERSAL_EVIDENCE_INVALID');
  const original = checkedMinor(e.originalCouponDiscountMinor);
  const previous = checkedMinor(e.priorCreditedMinor);
  const current = checkedMinor(e.couponCreditMinor);
  if (original === 0n || current === 0n || previous >= original ||
      previous + current > original)
    throw new CouponPostingError('COUPON_REVERSAL_OVER_CREDIT');
  const completed = previous + current === original;
  if (e.reversalType !== 'PARTIAL_RETURN' && (!completed || !e.invoiceFullyReversed))
    throw new CouponPostingError('COUPON_FULL_REVERSAL_INCOMPLETE');
  if (e.reversalType === 'PARTIAL_RETURN' && e.invoiceFullyReversed && !completed)
    throw new CouponPostingError('COUPON_REVERSAL_INTEGRITY');
  return {
    creditedMinor: current.toString(),
    restoredUsage: completed && e.invoiceFullyReversed,
    remainingDiscountMinor: (original - previous - current).toString(),
    originalInvoiceId: e.originalInvoiceId, reversalEventId: e.reversalEventId
  };
}
