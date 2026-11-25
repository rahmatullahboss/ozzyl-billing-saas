/**
 * INTERNAL Agent 2 physical-only ACTIVE G16 warranty exchange handoff.
 *
 * NO route, no settlement or detached commit. Reuses the original protected
 * G16 partial return writer through an unadmitted additive SQL candidate.
 * The SQL's deferred original/financed/replacement receipt fence MUST reject
 * COMMIT until Agent 1+3+A00 admit the genuine one-transaction money writer.
 */
import type {PoolClient} from 'pg';
import type {ShopActor} from '../auth.js';
import type {lockG16WarrantyProtectedSourcesTx} from './exchange-g16-warranty-preflight.js';

export class G16WarrantyOriginalReturnError extends Error {
  readonly statusCode=409;
  constructor(readonly code:string){super(code);}
}
const deny=(code:string):never=>{throw new G16WarrantyOriginalReturnError(code);};
type LockedSources=Awaited<ReturnType<typeof lockG16WarrantyProtectedSourcesTx>>;
type OriginalReceipt={
  returnId:string;originalInvoiceId:string;claimId:string;originalUnitId:string;
  sourceLockProof:{claimId:string;originalInvoiceId:string;originalUnitId:string;
    replacementUnitId:string;originalLocationId:string;replacementLocationId:string;
    authorityEpoch:number;postingAllowed:boolean};
  originalReturnEffects:{effects:Array<{invoiceLineId:string;creditMinor:string;
    returnedQuantity:string;restockedPieces:number}>};
  originalRefundId?:string|null;paidBackedMinor?:number|string;
  cashRefundId?:string|null;cashRefundMinor?:number|string;
  postingAllowed:boolean;commitUncertified:boolean;
};
const positive=(value:string):bigint=>{
  if(!/^[1-9][0-9]*$/.test(value))deny('G16_WARRANTY_RETURN_CREDIT_UNSAFE');
  const n=BigInt(value);
  if(n>BigInt(Number.MAX_SAFE_INTEGER))deny('G16_WARRANTY_RETURN_CREDIT_UNSAFE');
  return n;
};

/**
 * Must be called after lockG16WarrantyExchangeEvidenceTx AND
 * lockG16WarrantyProtectedSourcesTx on the SAME original owner-scoped tx.
 * This is *only* a partial physical step: no success is implied by its receipt.
 * The caller MUST finish real original money/replacement/claim/EMI evidence
 * before attempting COMMIT, which remains blocked by the SQL deferrable gate.
 */
export async function writeOriginalApprovedWarrantyNonstockTx(
 tx:PoolClient,actor:ShopActor,sessionHash:string|null,
 proof:LockedSources,reason:string
){
 if(actor.role!=='OWNER'||!sessionHash||sessionHash.length<16||
   proof.originalProtectedLocationRowsLocked!==true||
   proof.protectedPhysicalPostingWriterStillRequired!==true||
   proof.restrictedMoneyAuthorityStillRequired!==true||
   proof.postingAllowed!==false||proof.originalInvoiceId.length===0||
   !/^[1-9][0-9]*$/.test(proof.observedAuthorityEpoch??'')||
   reason.trim().length<12||reason.trim().length>300)
   deny('G16_WARRANTY_ORIGINAL_PROTECTED_EVIDENCE_REQUIRED');
 const credit=positive(proof.financialPosition.returnedCreditMinor);
 // Original partial return can release only unpaid receivable without a real
 // refund. Paid-backed credits cannot be phantom physical customer refunds;
 // a complete multi-source noncash allocation still awaits original Finance.
 const remainingDue=proof.financialPosition.originalRemainingDueAfterMinor;
 if(!/^(0|[1-9][0-9]*)$/.test(remainingDue)||
    BigInt(remainingDue)>BigInt(Number.MAX_SAFE_INTEGER))
   deny('G16_WARRANTY_ORIGINAL_DUE_INVALID');
 // Original deferred fence still forbids commit until the real 038 payout
 // and exact source allocation are written in the same transaction.
 const ready=await tx.query<{ready:boolean}>(`
   SELECT to_regprocedure(
   'public.g16_apply_approved_warranty_nonstock_return(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,bigint,text)'
   ) IS NOT NULL AS ready`);
 if(ready.rows[0]?.ready!==true)
   deny('G16_WARRANTY_ORIGINAL_NONSTOCK_SQL_NOT_ADMITTED');
 const result=await tx.query<{receipt:OriginalReceipt}>(`
   SELECT public.g16_apply_approved_warranty_nonstock_return(
    $1,$2,$3,$4,$5,$6,$7,$8,$9::bigint,$10::bigint,$11) AS receipt`,[
   actor.shopId,proof.claimId,proof.originalSerialUnitId,
   proof.replacementSerialUnitId,proof.originalReturnLocationId,
   proof.replacementSaleableLocationId,actor.id,sessionHash,
   proof.observedAuthorityEpoch,credit.toString(),reason.trim()
 ]);
 const r=result.rows[0]?.receipt;
 if(!r||!r.returnId||r.claimId!==proof.claimId||
   r.originalInvoiceId!==proof.originalInvoiceId||
   r.originalUnitId!==proof.originalSerialUnitId||
   r.sourceLockProof?.claimId!==proof.claimId||
   r.sourceLockProof?.originalInvoiceId!==proof.originalInvoiceId||
   r.sourceLockProof?.originalUnitId!==proof.originalSerialUnitId||
   r.sourceLockProof?.replacementUnitId!==proof.replacementSerialUnitId||
   r.sourceLockProof?.originalLocationId!==proof.originalReturnLocationId||
   r.sourceLockProof?.replacementLocationId!==proof.replacementSaleableLocationId||
   String(r.sourceLockProof.authorityEpoch)!==proof.observedAuthorityEpoch||
   r.sourceLockProof.postingAllowed!==false||
   r.originalReturnEffects?.effects?.length!==1||
   r.originalReturnEffects.effects[0].invoiceLineId!==proof.originalInvoiceLineId||
   r.originalReturnEffects.effects[0].creditMinor!==credit.toString()||
   Number(r.originalReturnEffects.effects[0].returnedQuantity)!==1||
   Number(r.originalReturnEffects.effects[0].restockedPieces)!==0||
   String(r.paidBackedMinor??'0')!==proof.financialPosition.refundablePaidBackingMinor||
   (proof.financialPosition.refundablePaidBackingMinor!=='0'&&
     !r.originalRefundId)||
   String(r.cashRefundMinor??'0')!==proof.financialPosition.physicalRefundPossibleMinor||
   (proof.financialPosition.physicalRefundPossibleMinor!=='0'&&!r.cashRefundId)||
   r.postingAllowed!==false||r.commitUncertified!==true)
   deny('G16_WARRANTY_ORIGINAL_NONSTOCK_RECEIPT_UNPROVEN');
 return Object.freeze({returnId:r.returnId,originalInvoiceId:r.originalInvoiceId,
   originalUnitId:r.originalUnitId,claimId:r.claimId,
   sourceLockProof:r.sourceLockProof,originalReturnEffects:r.originalReturnEffects,
   originalRefundId:r.originalRefundId??null,
   cashRefundId:r.cashRefundId??null,cashRefundMinor:String(r.cashRefundMinor??'0'),
   originalPaidBackingMinor:String(r.paidBackedMinor??'0'),
   physicalStepExecutedInOpenTransaction:true as const,
   postingAllowed:false as const,commitCertified:false as const});
}
