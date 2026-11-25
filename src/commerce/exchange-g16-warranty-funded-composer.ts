/**
 * REAL ORIGINAL paid-backed ACTIVE G16 warranty exchange (EQUAL / UPGRADE),
 * using ONE authenticated original application PoolClient and immutable
 * original G10 + G16 sources. No route, detached DB connection, new ledger,
 * actual bank settlement claim or premature release enablement.
 *
 * AGENT2 / A00 QA_ONLY: the claim-specific protected G10 issuer SQL and
 * Agent3 original paid-source allocator are unadmitted; A00 alone may review
 * them together and choose a forward migration. Source cannot be called
 * with production schema until that independent approval exists.
 *
 * CASH downgrade (positive physical payout) is intentionally forbidden here:
 * the original 038 dedicated real CASH executor must be integrated into the
 * SAME authorized transaction without impersonating the separate LOGIN.
 */
import {assertG16WarrantyFinancialWitness,type G16WarrantyFinancialWitness}
 from './exchange-g16-warranty-financial-witness.js';
import type {PoolClient} from 'pg';
import type {ShopActor} from '../auth.js';
import type {EmiTerms} from '../showroom-emi-repository.js';
import {cancelEmiPlan,createEmiPlan,invoiceEmiEvidence}
 from '../showroom-emi-repository.js';
import {lockG16WarrantyExchangeEvidenceTx,lockG16WarrantyProtectedSourcesTx}
 from './exchange-g16-warranty-preflight.js';
import {writeOriginalApprovedWarrantyNonstockTx}
 from './exchange-g16-warranty-original-return.js';
import {writeG16WarrantyReplacementDeliveredTx,
 recordG16WarrantyReplacementCollectionTx}
 from './exchange-g16-warranty-replacement-sale.js';
import {resolveG16WarrantyAfterOriginalMoneyTx}
 from './exchange-g16-warranty-resolution.js';
import {planG16FundedSettlement}
 from './exchange-g16-funded-downgrade-contract.js';
import {executeG16Original038CashSplitTx,type G16ActualCashDisbursement}
 from './exchange-g16-funded-cash-executor.js';
import {allocateG16FundedDowngradeOriginalPaymentsTx}
 from './exchange-g16-funded-downgrade-sources.js';

export class G16FundedWarrantyOriginalError extends Error{
 readonly statusCode=409;
 constructor(readonly code:string){super(code);}
}
const deny=(code:string):never=>{throw new G16FundedWarrantyOriginalError(code);};
const minor=(raw:string):bigint=>{
 if(!/^(0|[1-9][0-9]*)$/.test(raw)||
  BigInt(raw)>BigInt(Number.MAX_SAFE_INTEGER))
  deny('G16_FUNDED_WARRANTY_AMOUNT_UNSAFE');
 return BigInt(raw);
};
type ExternalCollection=Parameters<typeof recordG16WarrantyReplacementCollectionTx>[5];
export type G16FundedWarrantyNoCashInput=Readonly<{
  expectedFinancialPosition?:G16WarrantyFinancialWitness;
 claimId:string;
 replacementSerialNumber:string;
 sourceLocationId:string;
 customerAgreedSubstituteOrUpgrade?:true;
 expectedOriginalEmiRevision:number;
 originalEmiCancellationReason:string;
 replacementEmi?:{terms:EmiTerms;reason:string};
 actualExtraCollection?:ExternalCollection;
 cashPayout?:G16ActualCashDisbursement;
 originalReturnReason:string;
 resolutionNote:string;
 requestKey:string;
}>;
type OriginalG10Receipt={
 claimId:string;returnId:string;originalInvoiceId:string;
 replacementInvoiceId:string;originalRefundId:string;
 replacementPaymentId:string;originalInternalAllocationId:string;
 internalCreditMinor:number|string;
 postingAllowed:boolean;commitCertified:boolean;
};
type OriginalAttributedSource={
 claimId:string;originalReturnId:string;refundId:string;
 allocatedMinor:number|string;originalInvoiceId:string;
 sourcePayments:Array<{paymentId:string;amountMinor:number|string}>;
 cashPayoutRecordVerified:boolean;providerSettlementVerified:boolean;
};

/**
 * All original Finance and physical writes occur on THIS PoolClient only.
 * Caller uses existing transaction helper and checks COMMIT outcome; no
 * successful posting is claimed from an uncommitted SQL receipt.
 */
export async function composeG16FundedWarrantyNoCashTx(
 tx:PoolClient,actor:ShopActor,sessionHash:string|null,
 input:G16FundedWarrantyNoCashInput
){
 if(actor.role!=='OWNER'||!sessionHash||sessionHash.length<16||
   !input?.claimId||!input.replacementSerialNumber||!input.sourceLocationId||
   !Number.isSafeInteger(input.expectedOriginalEmiRevision)||
   input.expectedOriginalEmiRevision<1||
   !/^[A-Za-z0-9_-]{16,100}$/.test(input.requestKey)||
   input.originalEmiCancellationReason?.trim().length<12||
   input.originalEmiCancellationReason.length>300||
   input.originalReturnReason?.trim().length<12||
   input.originalReturnReason.length>300||
   input.resolutionNote?.trim().length<12||input.resolutionNote.length>300)
   deny('G16_FUNDED_WARRANTY_AUTHENTICATED_OWNER_INPUT_REQUIRED');
 const proof=await lockG16WarrantyExchangeEvidenceTx(tx,actor,sessionHash,{
   claimId:input.claimId,
   replacementSerialNumber:input.replacementSerialNumber,
   sourceLocationId:input.sourceLocationId,
   coveragePolicy:'NEW_SALE_TERMS',
   ...(input.customerAgreedSubstituteOrUpgrade===true?
      {customerAgreedSubstituteOrUpgrade:true as const}:{}),
   expectedOriginalEmiRevision:input.expectedOriginalEmiRevision
 });
 const position=proof.financialPosition;
 if(input.expectedFinancialPosition)
   assertG16WarrantyFinancialWitness(position,input.expectedFinancialPosition);
 const external=input.actualExtraCollection?
   minor(input.actualExtraCollection.amountMinor):0n;
 // One exact-money contract for equal, upgrade and cash downgrade.
 // Original 038 executes only after owner cash-shift confirmation, same PoolClient.
 const plan=planG16FundedSettlement(position,external.toString());
 const backing=minor(plan.originalPaidBackingMinor);
 const credit=minor(plan.internalCreditMinor);
 const cash=minor(plan.physicalCashRefundMinor);
 const oldDue=minor(position.originalRemainingDueAfterMinor);
 const newValue=minor(plan.replacementTotalMinor);
 if(oldDue!==0n||credit+cash!==backing||credit>newValue||
    (cash>0n&&(!input.cashPayout||input.cashPayout.ownerConfirmedPhysicallyDisbursed!==true))||
    (cash===0n&&input.cashPayout))
   deny('G16_FUNDED_WARRANTY_CASH_OR_ORIGINAL_FINANCE_EXECUTOR_REQUIRED');
 if(!proof.originalEmi.ownerReconciliationRequired||
   proof.originalEmi.activePlanId===null||
   proof.originalEmi.currentRevision!==input.expectedOriginalEmiRevision)
   deny('G16_FUNDED_WARRANTY_ORIGINAL_SIGNED_EMI_REQUIRED');
 const due=newValue-credit-external;
 if(input.actualExtraCollection&&(
   external<=0n||input.actualExtraCollection.ownerConfirmedActuallyReceived!==true))
   deny('G16_FUNDED_WARRANTY_EXTERNAL_COLLECTION_EVIDENCE_REQUIRED');
 if(due>0n&&!input.replacementEmi||
   due===0n&&input.replacementEmi)
   deny('G16_FUNDED_WARRANTY_REPLACEMENT_SIGNED_EMI_REQUIRED');
 const available=(await tx.query<{issuer:boolean;source:boolean;finalize:boolean}>(`
  SELECT to_regprocedure('public.g16_post_funded_claim_original_g10_pair(uuid,uuid,uuid,uuid,uuid,text,bigint)') IS NOT NULL AS issuer,
    to_regprocedure('public.g16_allocate_original_warranty_paid_source(uuid,uuid,uuid,uuid,uuid,text)') IS NOT NULL AS source,
    to_regprocedure('public.g16_finalize_funded_claim_original_invoice(uuid,uuid,uuid,uuid,text,bigint)') IS NOT NULL AS finalize`)).rows[0];
 if(!available||!available.issuer||!available.source||!available.finalize)
   deny('G16_FUNDED_WARRANTY_ORIGINAL_RESTRICTED_SQL_NOT_ADMITTED');
 const locked=await lockG16WarrantyProtectedSourcesTx(tx,actor,sessionHash,proof);
 const original=await writeOriginalApprovedWarrantyNonstockTx(
  tx,actor,sessionHash,locked,input.originalReturnReason);
 if(original.originalPaidBackingMinor!==backing.toString()||
   !original.originalRefundId)
   deny('G16_FUNDED_WARRANTY_ORIGINAL_G10_REFUND_NOT_POSTED');
 const replacement=await writeG16WarrantyReplacementDeliveredTx(
  tx,actor,sessionHash,locked,original);
 // This inserts only into ORIGINAL invoice_payments + G10 allocation using
 // a source-locked NOLOGIN original poster SECURITY DEFINER command.
 const pair=(await tx.query<{receipt:OriginalG10Receipt}>(`
  SELECT public.g16_post_funded_claim_original_g10_pair(
    $1,$2,$3,$4,$5,$6,$7::bigint) AS receipt`,[
   actor.shopId,proof.claimId,original.returnId,
   replacement.replacementInvoiceId,actor.id,sessionHash,
   locked.observedAuthorityEpoch])).rows[0]?.receipt;
 if(!pair||!pair.originalInternalAllocationId||
   pair.claimId!==proof.claimId||pair.returnId!==original.returnId||
   pair.originalInvoiceId!==original.originalInvoiceId||
   pair.replacementInvoiceId!==replacement.replacementInvoiceId||
   pair.originalRefundId!==original.originalRefundId||
   String(pair.internalCreditMinor)!==credit.toString()||
   pair.postingAllowed!==false||pair.commitCertified!==false)
   deny('G16_FUNDED_WARRANTY_G10_CANONICAL_PAIR_NOT_VERIFIED');
 const actualCash=cash>0n?await executeG16Original038CashSplitTx(
   tx,actor,sessionHash,plan,{
    claimId:proof.claimId,originalReturnId:original.returnId,
    originalRefundId:pair.originalRefundId,
    originalInternalAllocationId:pair.originalInternalAllocationId,
    observedAuthorityEpoch:locked.observedAuthorityEpoch!,
    cashRefundId:original.cashRefundId
   },input.cashPayout!):null;
 let externalReceipt:
    Awaited<ReturnType<typeof recordG16WarrantyReplacementCollectionTx>>|null=null;
 if(input.actualExtraCollection){
   externalReceipt=await recordG16WarrantyReplacementCollectionTx(tx,actor,
      sessionHash,locked,replacement,input.actualExtraCollection);
   if(minor(externalReceipt.amountMinor)!==external||
      externalReceipt.manualBankMobileProviderSettlementProven!==false)
      deny('G16_FUNDED_WARRANTY_ACTUAL_COLLECTION_RECEIPT_MISMATCH');
 }
 const final=(await tx.query<{invoice_id:string}>(`
   SELECT public.g16_finalize_funded_claim_original_invoice(
     $1,$2,$3,$4,$5,$6::bigint) AS invoice_id`,[
   actor.shopId,proof.claimId,original.returnId,
   actor.id,sessionHash,locked.observedAuthorityEpoch])).rows[0]?.invoice_id;
 if(final!==original.originalInvoiceId)
   deny('G16_FUNDED_WARRANTY_ORIGINAL_FULL_REFUND_MISSING');
 // Existing original Agent3 NOLOGIN source writer; immutable receipts from
 // genuine original customer CASH/MANUAL_BANK/MANUAL_MOBILE only.
 if(cash===0n){
   const funding=(await tx.query<{receipt:OriginalAttributedSource}>(`
    SELECT public.g16_allocate_original_warranty_paid_source(
      $1,$2,$3,$4,$5,$6) AS receipt`,[
    actor.shopId,proof.claimId,original.returnId,
    pair.originalRefundId,actor.id,sessionHash])).rows[0]?.receipt;
   if(!funding||funding.claimId!==proof.claimId||
      funding.originalReturnId!==original.returnId||
      funding.originalInvoiceId!==original.originalInvoiceId||
      funding.refundId!==pair.originalRefundId||
      String(funding.allocatedMinor)!==credit.toString()||
      !funding.sourcePayments?.length||
      funding.providerSettlementVerified!==false||
      funding.cashPayoutRecordVerified!==false)
      deny('G16_FUNDED_WARRANTY_ORIGINAL_PAID_PROVENANCE_UNSAFE');
 }else{
   const split=await allocateG16FundedDowngradeOriginalPaymentsTx(
    tx,actor,sessionHash,{
      claimId:proof.claimId,originalInvoiceId:original.originalInvoiceId,
      originalReturnId:original.returnId,
      originalInternalRefundId:pair.originalRefundId,
      cashRefundId:actualCash!.cashRefundId,
      originalInternalAllocationId:pair.originalInternalAllocationId,
      shiftId:actualCash!.shiftId
    },plan);
   if(split.actualCashRefundMinor!==cash.toString()||
      split.internalCreditMinor!==credit.toString()||
      split.payoutId!==actualCash!.payoutId)
      deny('G16_FUNDED_DOWNGRADE_BOTH_ORIGINAL_SOURCES_REQUIRED');
 }
 const oldPlan=await cancelEmiPlan(tx,actor.shopId,
   proof.originalEmi.activePlanId!,actor.id,
   input.originalEmiCancellationReason);
 if(oldPlan.planStatus!=='CANCELLED')
   deny('G16_FUNDED_WARRANTY_OLD_EMI_NOT_SIGNED_CLOSED');
 let replacementPlan:
   Awaited<ReturnType<typeof createEmiPlan>>|null=null;
 if(due>0n&&input.replacementEmi){
   replacementPlan=await createEmiPlan(tx,actor.shopId,
     replacement.replacementInvoiceId,actor.id,{
       ...input.replacementEmi.terms,reason:input.replacementEmi.reason});
   if(BigInt(replacementPlan.finances.remainingDueMinor)!==due||
      replacementPlan.revisionNo!==1)
      deny('G16_FUNDED_WARRANTY_REPLACEMENT_EMI_DRIFT');
 }
 const oldFinance=await invoiceEmiEvidence(
   tx,actor.shopId,original.originalInvoiceId);
 const newFinance=await invoiceEmiEvidence(
   tx,actor.shopId,replacement.replacementInvoiceId);
 if(oldFinance.remainingDueMinor!==0||
    BigInt(newFinance.remainingDueMinor)!==due||
    oldFinance.refundMinor!==Number(backing)||
    newFinance.invoicePaidMinor!==Number(credit+external))
   deny('G16_FUNDED_WARRANTY_ORIGINAL_MONEY_CONSERVATION_FAILED');
 const resolved=await resolveG16WarrantyAfterOriginalMoneyTx(tx,actor,
   sessionHash,locked,original,replacement,input.requestKey,input.resolutionNote);
 if(resolved.allocationId!==pair.originalInternalAllocationId||
   resolved.originalRemainingDueMinor!=='0'||
   resolved.replacementRemainingDueMinor!==due.toString()||
   resolved.commitCertified!==false)
   deny('G16_FUNDED_WARRANTY_ORIGINAL_CLAIM_CONSERVATION_FAILED');
 return Object.freeze({claimId:proof.claimId,
   originalInvoiceId:original.originalInvoiceId,
   originalReturnId:original.returnId,
   originalSerialUnitId:original.originalUnitId,
   originalRefundId:pair.originalRefundId,
   originalPaidBackedMinor:backing.toString(),
   internalCreditMinor:credit.toString(),
   g10AllocationId:pair.originalInternalAllocationId,
   replacementPaymentId:pair.replacementPaymentId,
   replacementInvoiceId:replacement.replacementInvoiceId,
   replacementSerialUnitId:replacement.replacementSerialUnitId,
   newWarrantyResolutionId:resolved.eventId,
   originalEmiPlanId:oldPlan.planId,
   replacementEmiPlanId:replacementPlan?.planId??null,
   collectionId:externalReceipt?.paymentId??null,
   originalRemainingDueMinor:'0' as const,
   replacementRemainingDueMinor:due.toString(),
   physicalRefundMinor:cash.toString(),
    cashRefundId:actualCash?.cashRefundId??null,
    physicalCashPayoutId:actualCash?.payoutId??null,
    cashDrawerEventId:actualCash?.drawerEventId??null,
   actualBankProviderSettlementVerified:false as const,
   ownerAndTenantAuthorizedInOpenTransaction:true as const,
   postingAllowed:false as const,commitCertified:false as const});
}
