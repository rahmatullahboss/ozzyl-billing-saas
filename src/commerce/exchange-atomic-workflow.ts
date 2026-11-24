/**
 * G10 one-transaction orchestration boundary. NOT registered by Fastify.
 *
 * The existing tracked partial-return, retail full-refund, tracked checkout,
 * payment and stock writers are the only allowed implementations of the ports.
 * This orchestrator never opens a second transaction or writes financial rows.
 *
 * IMPORTANT: until A00 certifies an internal-credit posting contract across
 * BOTH existing refund and checkout writers, OZZYL_G10_EXCHANGE_ENABLED must
 * remain OFF and no HTTP route may call this module.
 */
import type {PoolClient} from 'pg';
import {z} from 'zod';
import type {ShopActor} from '../auth.js';
import {orderIdempotent,recheckOrderActor} from '../order-delivery-repository.js';
import {orderDate} from '../order-delivery-schema.js';
import {reconcileExchangeEmiInTx} from './exchange-emi-settlement.js';
import {previewVerifiedExchange,exchangeIntent,type VerifiedExchangeEvidence}
  from './exchange-preflight.js';
import {quotePartialExchangeSettlement} from './agent06-preflight.js';
import type {ExchangeSerialReceipt} from './exchange-serial-evidence.js';

const uuid=z.string().uuid();
const minor=z.string().regex(/^(?:0|[1-9][0-9]{0,15})$/);
const signedEmiTerms=z.strictObject({frequency:z.enum(['WEEKLY','MONTHLY']),
  firstDueOn:orderDate,installmentCount:z.number().int().min(1).max(60),
  reason:z.string().trim().min(8).max(300)});
const postingRequest=z.strictObject({
  intent:exchangeIntent,
  // Additional physical collection or recorded manual refund, NOT a transfer.
  collectedNowMinor:minor.default('0'),
  collectionMethod:z.enum(['CASH','MANUAL_MOBILE','MANUAL_BANK']).optional(),
  recordedManualRefundNowMinor:minor.default('0'),
  // Physical CASH downgrade requires an OPEN drawer and Owner handover attestation.
  // Actual payout still passes the restricted canonical 038 executor.
  physicalCashShiftId:uuid.optional(),
  ownerConfirmedPhysicalCashHandover:z.literal(true).optional(),
  physicalCashRefundReference:z.string().trim().min(1).max(120).optional(),
  returnRestockable:z.boolean(),
  originalReturnInspected:z.literal(true),
  // Explicit signed original/replacement EMI revisions. Never transfer old
  // invoice payments; canonical original receivable and credit are separate.
  emi:z.strictObject({originalReschedule:signedEmiTerms.optional(),
    replacementAgreement:signedEmiTerms.optional()}).optional(),
  // Coupon on the replacement is NOT compatible with tracked checkout.
  replacementCouponCode:z.never().optional(),
  replacementTaxConfirmation:z.never().optional()
});
export type AtomicExchangeRequest=z.infer<typeof postingRequest>;

export type LockedExchangeEvidence=VerifiedExchangeEvidence&{
  /** Locks held through the entire outer transaction. */
  originalInvoiceLocked:true;
  replacementStockLocked:true;
  taxEnabled:boolean;
  replacementCouponUnsupported:boolean;
  actualOriginalCoupon?:boolean;
};
export type PostedOriginalReturn={
  returnEventId:string;creditMinor:string;originalInvoiceId:string;
};
export type PostedReplacement={
  replacementInvoiceId:string;replacementTotalMinor:string;
};
export type ExchangeSettlement={
  /** Must equal the smaller of the return credit and replacement total. */
  internalCreditAppliedMinor:string;
  /** Verified collection events from the existing payment writer only. */
  collectedNowMinor:string;
  /** Recorded-only external refund evidence in canonical refund_records. */
  recordedManualRefundNowMinor:string;
  collectionEventIds:string[];
  refundEventIds:string[];
  /** Exact evidence from cash_refund_payouts, not a recorded-only refund. */
  physicalCashPayoutId?:string;
  physicallyDisbursedCashMinor?:string;
  serialEvidence?:ExchangeSerialReceipt;
};
/**
 * Adapter MUST be implemented by the existing writers, never a new cash/
 * refund/checkout ledger. All methods receive the EXACT same PoolClient.
 */
export interface ExistingExchangeWriterPorts{
  readLockedEvidence(tx:PoolClient,actor:ShopActor,request:AtomicExchangeRequest):
    Promise<LockedExchangeEvidence>;
  postOriginalReturn(tx:PoolClient,actor:ShopActor,request:AtomicExchangeRequest,
    creditMinor:string):Promise<PostedOriginalReturn>;
  createReplacement(tx:PoolClient,actor:ShopActor,request:AtomicExchangeRequest,
    replacementTotalMinor:string):Promise<PostedReplacement>;
  settleThroughExistingWriters(tx:PoolClient,actor:ShopActor,
    params:{
      request:AtomicExchangeRequest;
      postedReturn:PostedOriginalReturn;
      replacement:PostedReplacement;
      internalCreditMinor:string;
      additionalCollectionMinor:string;
      manualRefundDueMinor:string;
    }):Promise<ExchangeSettlement>;
}

export class ExchangeAtomicError extends Error{
  constructor(readonly code:string,readonly statusCode=409){
    super(code);this.name='ExchangeAtomicError';
  }
}
function exact(raw:string):bigint{
  if(!/^(?:0|[1-9]\d*)$/.test(raw))
    throw new ExchangeAtomicError('EXCHANGE_AMOUNT_INVALID',422);
  const n=BigInt(raw);
  if(n>BigInt(Number.MAX_SAFE_INTEGER))
    throw new ExchangeAtomicError('EXCHANGE_AMOUNT_OVERFLOW',422);
  return n;
}
const verifiedUuid=(value:string)=>{
  if(!uuid.safeParse(value).success)
    throw new ExchangeAtomicError('EXCHANGE_WRITER_EVIDENCE_INVALID');
  return value;
};
function assertValidPorts(ports:ExistingExchangeWriterPorts|undefined){
  if(!ports||['readLockedEvidence','postOriginalReturn','createReplacement',
    'settleThroughExistingWriters'].some(name=>
      typeof ports[name as keyof ExistingExchangeWriterPorts]!=='function'))
    throw new ExchangeAtomicError('EXCHANGE_FINANCIAL_PORT_UNAVAILABLE',503);
}
/**
 * Caller MUST be inside the one existing g11CouponAwareInvoiceTx/shop-scoped
 * transaction. Every throw rejects the outer transaction; no partial success.
 * Actual users cannot enable this by changing a request body.
 */
export async function executeAtomicExchangeInTx(
  tx:PoolClient,actor:ShopActor,raw:unknown,key:string,
  ports:ExistingExchangeWriterPorts|undefined
){
  if(process.env.OZZYL_G10_EXCHANGE_ENABLED!=='true')
    throw new ExchangeAtomicError('EXCHANGE_NOT_ACTIVE',503);
  assertValidPorts(ports);
  const body=postingRequest.parse(raw);
  if(!/^[A-Za-z0-9_-]{16,100}$/.test(key))
    throw new ExchangeAtomicError('IDEMPOTENCY_REQUIRED',422);
  await recheckOrderActor(tx,actor,true,true);
  const requestHashPayload={
    intent:body.intent,collectedNowMinor:body.collectedNowMinor,
    collectionMethod:body.collectionMethod??null,
    recordedManualRefundNowMinor:body.recordedManualRefundNowMinor,
    physicalCashShiftId:body.physicalCashShiftId??null,
    ownerConfirmedPhysicalCashHandover:body.ownerConfirmedPhysicalCashHandover??false,
    physicalCashRefundReference:body.physicalCashRefundReference??null,
    returnRestockable:body.returnRestockable,
    originalReturnInspected:body.originalReturnInspected,
    emi:body.emi??null
  };
  return orderIdempotent(tx,actor.shopId,actor.id,key,
    'g10_exchange:'+body.intent.originalInvoiceId,requestHashPayload,
    async()=>{
      const evidence=await ports!.readLockedEvidence(tx,actor,body);
      if(!evidence.originalInvoiceLocked||!evidence.replacementStockLocked||
        evidence.taxEnabled!==false||!evidence.replacementCouponUnsupported)
        throw new ExchangeAtomicError('EXCHANGE_WRITER_LOCK_OR_POLICY_MISSING');
      const quote=previewVerifiedExchange(body.intent,evidence);
      const applied=exact(quote.returnedCreditMinor)<exact(quote.replacementTotalMinor)
        ?exact(quote.returnedCreditMinor):exact(quote.replacementTotalMinor);
      const partial=quotePartialExchangeSettlement({
        returnedCreditMinor:quote.returnedCreditMinor,
        replacementTotalMinor:quote.replacementTotalMinor,
        verifiedCollectedSoFarMinor:body.collectedNowMinor,
        verifiedRefundRecordedSoFarMinor:body.recordedManualRefundNowMinor
      });
      const returned=await ports!.postOriginalReturn(tx,actor,body,
        quote.returnedCreditMinor);
      if(verifiedUuid(returned.returnEventId)===undefined||
        returned.originalInvoiceId!==body.intent.originalInvoiceId||
        exact(returned.creditMinor)!==exact(quote.returnedCreditMinor))
        throw new ExchangeAtomicError('EXCHANGE_RETURN_POST_MISMATCH');
      const replacement=await ports!.createReplacement(tx,actor,body,
        quote.replacementTotalMinor);
      verifiedUuid(replacement.replacementInvoiceId);
      if(exact(replacement.replacementTotalMinor)!==exact(quote.replacementTotalMinor)||
        replacement.replacementInvoiceId===returned.originalInvoiceId)
        throw new ExchangeAtomicError('EXCHANGE_REPLACEMENT_POST_MISMATCH');
      const settled=await ports!.settleThroughExistingWriters(tx,actor,{
        request:body,postedReturn:returned,replacement,
        internalCreditMinor:applied.toString(),
        additionalCollectionMinor:quote.difference.additionalCollectionMinor,
        manualRefundDueMinor:quote.difference.manualRefundDueMinor
      });
      if(exact(settled.internalCreditAppliedMinor)!==applied||
        exact(settled.collectedNowMinor)!==exact(body.collectedNowMinor)||
        exact(settled.recordedManualRefundNowMinor)!==exact(body.recordedManualRefundNowMinor)||
         (exact(body.recordedManualRefundNowMinor)>0n&&
           (!settled.physicalCashPayoutId||
            exact(settled.physicallyDisbursedCashMinor??'0')!==exact(body.recordedManualRefundNowMinor)))||
        !Array.isArray(settled.collectionEventIds)||!Array.isArray(settled.refundEventIds)||
        settled.collectionEventIds.some(id=>!uuid.safeParse(id).success)||
        settled.refundEventIds.some(id=>!uuid.safeParse(id).success)||
        settled.collectionEventIds.length!==(exact(body.collectedNowMinor)>0n?1:0)||
        settled.refundEventIds.length!==(exact(body.recordedManualRefundNowMinor)>0n?1:0)||
        settled.collectionEventIds.some(id=>settled.refundEventIds.includes(id)))
        throw new ExchangeAtomicError('EXCHANGE_SETTLEMENT_POST_MISMATCH');
      // Execute original EMI event writers only after canonical financial
      // and stock settlement, in the caller's existing outer transaction.
      const emi=await reconcileExchangeEmiInTx(tx,actor,{
        originalInvoiceId:returned.originalInvoiceId,
        replacementInvoiceId:replacement.replacementInvoiceId,
        ...(body.emi??{})
      });
      await tx.query(
        "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) "+
        "VALUES($1,$2,'EXCHANGE_ATOMIC_POSTED',$3,$4::jsonb)",
        [actor.shopId,actor.id,returned.originalInvoiceId,JSON.stringify({
          returnEventId:returned.returnEventId,
          replacementInvoiceId:replacement.replacementInvoiceId,
          creditMinor:quote.returnedCreditMinor,
          replacementTotalMinor:quote.replacementTotalMinor,
          internalCreditMinor:applied.toString(),
          collectedNowMinor:settled.collectedNowMinor,
          recordedManualRefundNowMinor:settled.recordedManualRefundNowMinor,
          remainingCollectionMinor:partial.remainingCollectionMinor,
          remainingManualRefundDueMinor:partial.remainingRefundDueMinor,
          collectionEventIds:settled.collectionEventIds,
          refundEventIds:settled.refundEventIds,
           physicalCashPayoutId:settled.physicalCashPayoutId??null,
           physicallyDisbursedCashMinor:settled.physicallyDisbursedCashMinor??'0',
          ...(settled.serialEvidence?{serialEvidence:settled.serialEvidence}:{}),
          emi,financialWriter:'EXISTING_RETAIL_ORDER_REFUND_AND_CHECKOUT'
        })]
      );
      return {
        originalInvoiceId:returned.originalInvoiceId,
        originalReturnEventId:returned.returnEventId,
        replacementInvoiceId:replacement.replacementInvoiceId,
        ...partial,
        internalCreditAppliedMinor:applied.toString(),
        collectionEventIds:settled.collectionEventIds,
        refundEventIds:settled.refundEventIds,
        ...(settled.serialEvidence?{serialEvidence:settled.serialEvidence}:{}),
        emi,recordedOnly:!settled.physicalCashPayoutId,externalReversalExecuted:false as const,
         physicalCashPayoutId:settled.physicalCashPayoutId??null,
         physicallyDisbursedCashMinor:settled.physicallyDisbursedCashMinor??'0'
      };
    });
}
