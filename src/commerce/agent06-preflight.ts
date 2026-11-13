/**
 * Agent 06 non-posting contract helpers. They do not authorize money or stock writes.
 * Financial values must be re-quoted under the authenticated PostgreSQL transaction.
 * This module is intentionally NOT registered as a route or checkout handler.
 */
export type ExchangeDifference='EVEN'|'EXTRA_COLLECTION'|'MANUAL_REFUND_DUE';

export type ExchangeDifferenceQuote={
  differenceMinor:string;
  additionalCollectionMinor:string;
  manualRefundDueMinor:string;
  action:ExchangeDifference;
};

export type CommercePreflightCode=
  'INVALID_MINOR_AMOUNT'|'EXCHANGE_CREDIT_REQUIRED'|'REPLACEMENT_REQUIRED'|
  'DRAFT_NOT_FOUND'|'DRAFT_FORBIDDEN'|'DRAFT_EXPIRED'|
  'DRAFT_STALE_VERSION'|'DRAFT_VERSION_INVALID'|'EXCHANGE_SETTLEMENT_MISMATCH';

export class CommercePreflightError extends Error{
  constructor(public readonly code:CommercePreflightCode,message:string){
    super(message);
    this.name='CommercePreflightError';
  }
}

const MAX_SAFE=BigInt(Number.MAX_SAFE_INTEGER);
function exactMinor(input:string):bigint{
  // JSON decimal strings, not floats, avoid accidental precision loss.
  if(typeof input!=='string'||!/^(?:0|[1-9][0-9]*)$/.test(input))
    throw new CommercePreflightError('INVALID_MINOR_AMOUNT','Amount must be a non-negative integer minor-unit string');
  const amount=BigInt(input);
  if(amount>MAX_SAFE)
    throw new CommercePreflightError('INVALID_MINOR_AMOUNT','Amount exceeds safe application minor-unit limit');
  return amount;
}

/**
 * Computes a quote difference from server-verified credit and a server-priced
 * replacement. This function deliberately never creates a refund/payment.
 * Caller must validate original invoice/return, stock and authorization inside
 * one transaction; manual refund here is a liability, not a payout assertion.
 */
export function quoteExchangeDifference(input:{
  returnedCreditMinor:string;
  replacementTotalMinor:string;
}):ExchangeDifferenceQuote{
  const credit=exactMinor(input.returnedCreditMinor);
  const replacement=exactMinor(input.replacementTotalMinor);
  if(credit===0n)
    throw new CommercePreflightError('EXCHANGE_CREDIT_REQUIRED','No eligible original return credit');
  if(replacement===0n)
    throw new CommercePreflightError('REPLACEMENT_REQUIRED','Replacement invoice cannot be empty');
  const difference=replacement-credit;
  return {
    differenceMinor:difference.toString(),
    additionalCollectionMinor:(difference>0n?difference:0n).toString(),
    manualRefundDueMinor:(difference<0n?-difference:0n).toString(),
    action:difference>0n?'EXTRA_COLLECTION':difference<0n?'MANUAL_REFUND_DUE':'EVEN'
  };
}

/**
 * Read-only G10 partial settlement projection from authoritative event totals.
 * The old invoice credit and current replacement price must be read under the
 * original transaction; these numbers MUST NOT be trusted from client payloads.
 * No payments, refunds, stock, cash ledger or PSP calls occur here.
 */
export function quotePartialExchangeSettlement(input:{
  returnedCreditMinor:string;
  replacementTotalMinor:string;
  verifiedCollectedSoFarMinor:string;
  verifiedRefundRecordedSoFarMinor:string;
}){
  const quoted=quoteExchangeDifference(input);
  const collected=exactMinor(input.verifiedCollectedSoFarMinor);
  const refunded=exactMinor(input.verifiedRefundRecordedSoFarMinor);
  const collectDue=exactMinor(quoted.additionalCollectionMinor);
  const refundDue=exactMinor(quoted.manualRefundDueMinor);
  if(collected>collectDue||refunded>refundDue)
    throw new CommercePreflightError('EXCHANGE_SETTLEMENT_MISMATCH',
      'Exchange settlement exceeds the verified price difference');
  return {
    ...quoted,
    collectedSoFarMinor:collected.toString(),
    recordedRefundSoFarMinor:refunded.toString(),
    remainingCollectionMinor:(collectDue-collected).toString(),
    remainingRefundDueMinor:(refundDue-refunded).toString(),
    settled:collected===collectDue&&refunded===refundDue,
    recordedOnly:true as const,
    postingAllowed:false as const,
    atomicPostingRequired:true as const
  };
}

export type HeldDraftRevisionContext={
  actorShopId:string;
  actorUserId:string;
  actorRole:'OWNER'|'CASHIER';
  draftShopId:string;
  draftOwnerUserId:string;
  currentRevision:number;
  expectedRevision:number;
  expiresAt:string;
  now:string;
};

/**
 * Optimistic-concurrency preflight for G12, NOT a substitute for RLS, membership
 * recheck, SELECT ... FOR UPDATE and SQL CAS (revision=expectedRevision).
 * A 409 must preserve the existing remote draft; never silently last-write-wins.
 */
export function checkHeldDraftRevision(ctx:HeldDraftRevisionContext):{nextRevision:number}{
  if(!ctx.actorShopId||!ctx.draftShopId||ctx.actorShopId!==ctx.draftShopId)
    throw new CommercePreflightError('DRAFT_NOT_FOUND','Draft not found');
  if(!ctx.actorUserId||
    (ctx.actorRole!=='OWNER'&&ctx.actorRole!=='CASHIER')||
    (ctx.actorRole==='CASHIER'&&ctx.actorUserId!==ctx.draftOwnerUserId))
    throw new CommercePreflightError('DRAFT_FORBIDDEN','Draft belongs to another cashier');
  const now=Date.parse(ctx.now),expiry=Date.parse(ctx.expiresAt);
  if(!Number.isFinite(now)||!Number.isFinite(expiry))
    throw new CommercePreflightError('DRAFT_EXPIRED','Draft expiry is invalid');
  if(expiry<=now)
    throw new CommercePreflightError('DRAFT_EXPIRED','Draft has expired');
  if(!Number.isSafeInteger(ctx.currentRevision)||ctx.currentRevision<1||
     !Number.isSafeInteger(ctx.expectedRevision)||ctx.expectedRevision<1||
     ctx.currentRevision===Number.MAX_SAFE_INTEGER)
    throw new CommercePreflightError('DRAFT_VERSION_INVALID','Draft revision is invalid');
  if(ctx.currentRevision!==ctx.expectedRevision)
    throw new CommercePreflightError('DRAFT_STALE_VERSION','Draft was changed on another device');
  return {nextRevision:ctx.currentRevision+1};
}
