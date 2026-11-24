/**
 * Original G16 paid-backed warranty *source allocation*, not a payment/credit
 * issuer. Must be invoked after a genuine original G10 same-transaction
 * internal pair (and optional real original 038 CASH payout) and before
 * resolution, on exactly the SAME authenticated ozzyl_app PoolClient.
 *
 * No COMMIT, no customer cash/bank transfer, no independent money ledger,
 * and no bypass of the original G16/G10 restricted issuer authority.
 */
import type {PoolClient} from 'pg';
import type {ShopActor} from '../auth.js';

export class G16FundedSourceError extends Error {
  readonly statusCode=409;
  constructor(readonly code:string){super(code);}
}
const reject=(code:string):never=>{throw new G16FundedSourceError(code);};
const amount=(raw:unknown)=>{
  const v=String(raw);
  if(!/^[1-9]\d*$/.test(v)||BigInt(v)>BigInt(Number.MAX_SAFE_INTEGER))
    reject('G16_FUNDED_SOURCE_UNSAFE_AMOUNT');
  return v;
};
type AllocatorResult={
  claimId:string;originalReturnId:string;refundId:string;
  originalInvoiceId:string;allocatedMinor:number|string;
  sourcePayments:Array<{paymentId:string;amountMinor:number|string}>;
  cashPayoutRecordVerified:boolean;
  providerSettlementVerified:boolean
};
type SourceProof={
  claimId:string;originalInvoiceId:string;originalReturnId:string;
  originalRefundId:string;expectedAmountMinor:string;
  expectedInternalCreditMinor:string;
  /** Exact original G10 receipt emitted by the restricted money issuer. */
  originalInternalAllocationId:string;
};

export async function allocateG16WarrantyOriginalPaidSourceTx(
  tx:PoolClient,actor:ShopActor,sessionHash:string|null,proof:SourceProof
){
  if(actor.role!=='OWNER'||!sessionHash||sessionHash.length<16||
    !proof?.claimId||!proof.originalInvoiceId||
    !proof.originalReturnId||!proof.originalRefundId||
    !proof.originalInternalAllocationId)
    reject('G16_FUNDED_SOURCE_APPROVED_OWNER_AND_ISSUER_REQUIRED');
  const expected=amount(proof.expectedAmountMinor);
  const internalExpected=amount(proof.expectedInternalCreditMinor);
  const pair=await tx.query<{allocated:string;refund_id:string}>(`
    SELECT a.allocated_minor::text AS allocated,a.original_refund_id AS refund_id
    FROM g10_exchange_allocations a
    WHERE a.shop_id=$1 AND a.id=$2 AND a.original_invoice_id=$3
      AND a.original_return_id=$4 AND a.actor_user_id=$5
      AND a.xmin::text=pg_current_xact_id()::text`,[
      actor.shopId,proof.originalInternalAllocationId,
      proof.originalInvoiceId,proof.originalReturnId,actor.id
    ]);
  if(pair.rowCount!==1||pair.rows[0].allocated!==internalExpected||
    (proof.originalRefundId===pair.rows[0].refund_id&&expected!==internalExpected))
    reject('G16_FUNDED_SOURCE_G10_ISSUER_RECEIPT_MISSING');
  const saved=await tx.query<{receipt:AllocatorResult}>(`
    SELECT public.g16_allocate_original_warranty_paid_source(
      $1,$2,$3,$4,$5,$6) AS receipt`,[
      actor.shopId,proof.claimId,proof.originalReturnId,
      proof.originalRefundId,actor.id,sessionHash
    ]);
  const result=saved.rows[0]?.receipt;
  if(!result||result.claimId!==proof.claimId||
    result.originalInvoiceId!==proof.originalInvoiceId||
    result.originalReturnId!==proof.originalReturnId||
    result.refundId!==proof.originalRefundId||
    String(result.allocatedMinor)!==expected||
    !Array.isArray(result.sourcePayments)||
    result.sourcePayments.length===0||
    result.sourcePayments.some(p=>!p.paymentId||!p.amountMinor)||
    result.providerSettlementVerified!==false)
    reject('G16_FUNDED_SOURCE_ORIGINAL_RECEIPT_MISMATCH');
  const linked=await tx.query<{total:string;count:string}>(`
    SELECT COALESCE(sum(amount_minor),0)::text AS total,
      count(*)::text AS count
    FROM g16_refund_payment_allocations
    WHERE shop_id=$1 AND invoice_id=$2 AND refund_id=$3
      AND actor_user_id=$4 AND xmin::text=pg_current_xact_id()::text`,[
      actor.shopId,proof.originalInvoiceId,proof.originalRefundId,actor.id
    ]);
  if(linked.rows[0]?.total!==expected||
    BigInt(linked.rows[0].count)!==BigInt(result.sourcePayments.length))
    reject('G16_FUNDED_SOURCE_ORIGINAL_RECEIPT_NOT_POSTED');
  return Object.freeze({
    claimId:proof.claimId,originalReturnId:proof.originalReturnId,
    refundId:proof.originalRefundId,
    allocatedMinor:expected,
    originalPaymentSourceCount:result.sourcePayments.length,
    cashPayoutRecordVerified:result.cashPayoutRecordVerified,
    providerSettlementVerified:false as const,
    postingAllowed:false as const,commitCertified:false as const
  });
}
