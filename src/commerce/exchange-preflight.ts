/**
 * G10: server-proven, read-only exchange preflight.
 * This does NOT write return/payment/stock/invoice events. A00 must provide the
 * existing one-transaction posting hook; no parallel checkout writer is allowed.
 */
import {z} from 'zod';
import {calculateLines} from '../money.js';
import {quantityToBaseUnits,type UnitCode} from '../../shared/quantity-units.js';
import {quoteExchangeDifference,type ExchangeDifferenceQuote} from './agent06-preflight.js';

const positiveQuantity=z.string().regex(/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/)
  .refine(v=>/\S/.test(v)&&Number(v)>0);
export const exchangeIntent=z.strictObject({
  originalInvoiceId:z.string().uuid(),
  originalInvoiceLineId:z.string().uuid(),
  expectedReturnCreditBeforeMinor:z.string().regex(/^(?:0|[1-9][0-9]{0,15})$/),
  returnedQuantity:positiveQuantity,
  replacementProductId:z.string().uuid(),
  replacementQuantity:positiveQuantity,
  expectedReplacementUnitPriceMinor:z.number().int().safe().nonnegative(),
  confirmed:z.literal(true),
  reason:z.string().trim().min(8).max(300),
  originalSerialNumbers:z.array(z.string().trim().min(4).max(120)).max(50).optional(),
  replacementSerialNumbers:z.array(z.string().trim().min(4).max(120)).max(50).optional(),
  warrantyReplacement:z.strictObject({claimId:z.string().uuid(),coveragePolicy:z.enum(['NEW_SALE_TERMS','REMAINING_ORIGINAL_TERMS']),customerAgreedSubstituteOrUpgrade:z.literal(true).optional()}).optional()
});
export type ExchangeIntent=z.infer<typeof exchangeIntent>;

/** Only authoritative data from scoped transaction reads / existing return quote. */
export type VerifiedExchangeEvidence={
  requestShopId:string;
  originalShopId:string;
  originalInvoiceId:string;
  originalInvoiceLineId:string;
  originalStatus:'POSTED'|'REFUNDED'|'VOIDED';
  originalPaidMinor:string;
  originalTotalMinor:string;
  originalCreditBeforeMinor:string;
  originalRefundBeforeMinor:string;
  originalUnitCode:UnitCode;
  originalDeliveredBaseUnits:number;
  originalPreviouslyReturnedBaseUnits:number;
  originalReturnable:boolean;
  /** Existing discounted-line return preview; never supplied by the client. */
  verifiedReturnedCreditMinor:string;
  replacementShopId:string;
  replacementProductId:string;
  replacementActive:boolean;
  replacementUnitCode:UnitCode;
  replacementUnitPriceMinor:number;
  replacementStockTracked:boolean;
  replacementAvailableBaseUnits:number;
};

export type ExchangePreflightCode=
  'EXCHANGE_SCOPE_DENIED'|'EXCHANGE_ORIGINAL_UNAVAILABLE'|'EXCHANGE_ORIGINAL_NOT_SETTLED'|
  'EXCHANGE_ALREADY_ADJUSTED'|'EXCHANGE_STALE_RETURN'|'EXCHANGE_RETURN_QUANTITY'|
  'EXCHANGE_REPLACEMENT_UNAVAILABLE'|'EXCHANGE_STALE_PRICE'|
  'EXCHANGE_STOCK_SHORTAGE'|'EXCHANGE_FINANCIAL_EVIDENCE_INVALID';
export class ExchangePreflightError extends Error{
  constructor(public readonly code:ExchangePreflightCode){super(code);this.name='ExchangePreflightError';}
}
function minor(raw:string):bigint{
  if(!/^(?:0|[1-9][0-9]*)$/.test(raw)||BigInt(raw)>BigInt(Number.MAX_SAFE_INTEGER))
    throw new ExchangePreflightError('EXCHANGE_FINANCIAL_EVIDENCE_INVALID');
  return BigInt(raw);
}
/**
 * P0 first exchange per line on an original fully-paid/received item.
 * The caller must hold original invoice and sorted replacement stock locks.
 * Intent is never sufficient proof of payment, physical receipt or availability.
 */
export function previewVerifiedExchange(
  untrustedIntent:unknown,
  evidence:VerifiedExchangeEvidence
):{
  postingAllowed:false;atomicPostingRequired:true;
  originalInvoiceId:string;originalInvoiceLineId:string;replacementProductId:string;
  returnedCreditMinor:string;replacementTotalMinor:string;
  difference:ExchangeDifferenceQuote
}{
  const input=exchangeIntent.parse(untrustedIntent);
  if(!evidence.requestShopId||evidence.requestShopId!==evidence.originalShopId||
     evidence.requestShopId!==evidence.replacementShopId)
    throw new ExchangePreflightError('EXCHANGE_SCOPE_DENIED');
  if(input.originalInvoiceId!==evidence.originalInvoiceId||
     input.originalInvoiceLineId!==evidence.originalInvoiceLineId||
     evidence.originalStatus!=='POSTED'||!evidence.originalReturnable)
    throw new ExchangePreflightError('EXCHANGE_ORIGINAL_UNAVAILABLE');
  const paid=minor(evidence.originalPaidMinor),total=minor(evidence.originalTotalMinor);
  if(total<=0n||paid!==total)
    throw new ExchangePreflightError('EXCHANGE_ORIGINAL_NOT_SETTLED');
  // Previously completed partial returns are immutable historical events, not
  // permission to reset the cumulative credit. Fully-paid originals must have
  // refunded each prior credit before another exchange can proceed.
  const priorCredit=minor(evidence.originalCreditBeforeMinor);
  const priorRefund=minor(evidence.originalRefundBeforeMinor);
  if(priorCredit>total||priorRefund>paid||priorRefund!==priorCredit||
     !Number.isSafeInteger(evidence.originalPreviouslyReturnedBaseUnits)||
     evidence.originalPreviouslyReturnedBaseUnits<0)
    throw new ExchangePreflightError('EXCHANGE_ALREADY_ADJUSTED');
  if(minor(input.expectedReturnCreditBeforeMinor)!==priorCredit)
    throw new ExchangePreflightError('EXCHANGE_STALE_RETURN');
  let returnedBase:number;
  try{returnedBase=quantityToBaseUnits(input.returnedQuantity,evidence.originalUnitCode);}
  catch{throw new ExchangePreflightError('EXCHANGE_RETURN_QUANTITY');}
  if(!Number.isSafeInteger(evidence.originalDeliveredBaseUnits)||
     evidence.originalPreviouslyReturnedBaseUnits>evidence.originalDeliveredBaseUnits||
     returnedBase<=0||
     returnedBase>evidence.originalDeliveredBaseUnits-evidence.originalPreviouslyReturnedBaseUnits)
    throw new ExchangePreflightError('EXCHANGE_RETURN_QUANTITY');
  if(input.replacementProductId!==evidence.replacementProductId||!evidence.replacementActive)
    throw new ExchangePreflightError('EXCHANGE_REPLACEMENT_UNAVAILABLE');
  if(!Number.isSafeInteger(evidence.replacementUnitPriceMinor)||
     evidence.replacementUnitPriceMinor<0||
     input.expectedReplacementUnitPriceMinor!==evidence.replacementUnitPriceMinor)
    throw new ExchangePreflightError('EXCHANGE_STALE_PRICE');
  let replacementBase:number;
  try{replacementBase=quantityToBaseUnits(input.replacementQuantity,evidence.replacementUnitCode);}
  catch{throw new ExchangePreflightError('EXCHANGE_STOCK_SHORTAGE');}
  if(replacementBase<=0||
     (evidence.replacementStockTracked&&
       (!Number.isSafeInteger(evidence.replacementAvailableBaseUnits)||
        evidence.replacementAvailableBaseUnits<replacementBase)))
    throw new ExchangePreflightError('EXCHANGE_STOCK_SHORTAGE');
  const replacementTotal=calculateLines([{
    description:'Verified replacement',quantity:input.replacementQuantity,
    unitPriceMinor:evidence.replacementUnitPriceMinor
  }]).totalMinor;
  const credit=minor(evidence.verifiedReturnedCreditMinor);
  if(credit<=0n||credit>total)
    throw new ExchangePreflightError('EXCHANGE_FINANCIAL_EVIDENCE_INVALID');
  const difference=quoteExchangeDifference({
    returnedCreditMinor:credit.toString(),replacementTotalMinor:String(replacementTotal)
  });
  return {
    postingAllowed:false,atomicPostingRequired:true,
    originalInvoiceId:input.originalInvoiceId,
    originalInvoiceLineId:input.originalInvoiceLineId,
    replacementProductId:input.replacementProductId,
    returnedCreditMinor:credit.toString(),replacementTotalMinor:String(replacementTotal),
    difference
  };
}
