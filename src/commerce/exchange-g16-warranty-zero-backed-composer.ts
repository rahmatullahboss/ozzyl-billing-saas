/**
 * ACTIVE G16 WARRANTY: original, tenant-bound, ONE-TRANSACTION zero-refund
 * composer. This is an internal operation, NOT a route/release enablement.
 *
 * Caller MUST use the original `ozzyl_app` authenticated shop-scoped
 * PoolClient inside the existing db transaction helper. This function does
 * NOT start or commit a transaction and NEVER reports a certified COMMIT.
 *
 * Customer money must not be fabricated: positive refundable backing / G10
 * credit / physical refund is HARD REJECTED before any original writes.
 * The distinct restricted G10 issuer belongs to Agent 3/A00, and MUST be
 * integrated only after actual same-transaction positive funded evidence.
 */
import {assertG16WarrantyFinancialWitness,type G16WarrantyFinancialWitness}
 from './exchange-g16-warranty-financial-witness.js';
import type {PoolClient} from 'pg';
import type {ShopActor} from '../auth.js';
import type {EmiTerms} from '../showroom-emi-repository.js';
import {createEmiPlan,rescheduleEmiPlan,cancelEmiPlan,invoiceEmiEvidence}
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

export class G16ZeroBackedWarrantyExchangeError extends Error {
  readonly statusCode=409;
  constructor(readonly code:string){super(code);}
}
const reject=(code:string):never=>{throw new G16ZeroBackedWarrantyExchangeError(code);};

type ActualCollection=Parameters<typeof recordG16WarrantyReplacementCollectionTx>[5];
export type G16ZeroBackedExchangeInput=Readonly<{
  expectedFinancialPosition?:G16WarrantyFinancialWitness;
  claimId:string;
  replacementSerialNumber:string;
  sourceLocationId:string;
  customerAgreedSubstituteOrUpgrade?:true;
  expectedOriginalEmiRevision:number|null;
  /** Required only if the ORIGINAL invoice has a signed, active EMI plan. */
  originalEmi:
    |{action:'RESCHEDULE';planId:string;terms:EmiTerms;reason:string}
    |{action:'CANCEL';planId:string;reason:string}
    |{action:'NONE'};
  /** Required when the replacement invoice will have a real due balance. */
  replacementEmi?:{terms:EmiTerms;reason:string};
  /** Original canonical collection, not internal exchange credit or a PSP payout. */
  actualNewCollection?:ActualCollection;
  originalReturnReason:string;
  resolutionNote:string;
  requestKey:string;
}>;
const safeMoney=(amount:string):bigint=>{
  if(!/^(0|[1-9][0-9]*)$/.test(amount)||
     BigInt(amount)>BigInt(Number.MAX_SAFE_INTEGER))
    reject('G16_WARRANTY_ZERO_BACKED_INVALID_AMOUNT');
  return BigInt(amount);
};

/**
 * Reuse only real existing owner writers. Shop/role/source/epoch/EMI version
 * locks must come from the same PostgreSQL connection. The SQL forward
 * candidate independently rechecks everything at deferred COMMIT.
 */
export async function composeG16ZeroBackedWarrantyExchangeTx(
  tx:PoolClient,actor:ShopActor,sessionHash:string|null,
  request:G16ZeroBackedExchangeInput
){
  if(actor.role!=='OWNER'||!sessionHash||sessionHash.length<16||
    !request||!request.claimId||!request.replacementSerialNumber||
    !request.sourceLocationId||!request.originalEmi||
    !['RESCHEDULE','CANCEL','NONE'].includes(request.originalEmi.action)||
    !/^[A-Za-z0-9_-]{16,100}$/.test(request.requestKey)||
    request.originalReturnReason?.trim().length<12||
    request.originalReturnReason.length>300||
    request.resolutionNote?.trim().length<12||
    request.resolutionNote.length>300||
    request.expectedOriginalEmiRevision!==null&&
      (!Number.isSafeInteger(request.expectedOriginalEmiRevision)||
       request.expectedOriginalEmiRevision<1))
    reject('G16_WARRANTY_ZERO_BACKED_ORIGINAL_REQUEST_REQUIRED');
  // No public read-only route or parallel authenticated connection can
  // upgrade this evidence to posting. Original G16 validates real login.
  const evidence=await lockG16WarrantyExchangeEvidenceTx(tx,actor,sessionHash,{
    claimId:request.claimId,
    replacementSerialNumber:request.replacementSerialNumber,
    sourceLocationId:request.sourceLocationId,
    coveragePolicy:'NEW_SALE_TERMS',
    ...(request.customerAgreedSubstituteOrUpgrade===true?
      {customerAgreedSubstituteOrUpgrade:true as const}:{}),
    expectedOriginalEmiRevision:request.expectedOriginalEmiRevision
  });
  const financing=evidence.financialPosition;
  if(request.expectedFinancialPosition)
    assertG16WarrantyFinancialWitness(financing,request.expectedFinancialPosition);
  const refundable=safeMoney(financing.refundablePaidBackingMinor);
  const internal=safeMoney(financing.internalCreditPossibleMinor);
  const refund=safeMoney(financing.physicalRefundPossibleMinor);
  if(refundable!==0n||internal!==0n||refund!==0n)
    reject('G16_WARRANTY_FUNDED_ORIGINAL_MONEY_EXECUTOR_REQUIRED');
  const oldDue=safeMoney(financing.originalRemainingDueAfterMinor);
  const quotedPrice=safeMoney(financing.replacementTotalMinor);
  if(quotedPrice<=0n)
    reject('G16_WARRANTY_ZERO_BACKED_REPLACEMENT_PRICE_UNSAFE');
  const oldPlan=evidence.originalEmi;
  if(oldPlan.ownerReconciliationRequired){
    if(!oldPlan.activePlanId||oldPlan.currentRevision===null||
      request.expectedOriginalEmiRevision!==oldPlan.currentRevision||
      request.originalEmi.action!==(oldDue>0n?'RESCHEDULE':'CANCEL')||
      request.originalEmi.planId!==oldPlan.activePlanId)
      reject('G16_WARRANTY_ZERO_BACKED_ORIGINAL_SIGNED_EMI_REQUIRED');
  }else if(request.originalEmi.action!=='NONE'||
           request.expectedOriginalEmiRevision!==null){
    reject('G16_WARRANTY_ZERO_BACKED_UNEXPECTED_ORIGINAL_EMI');
  }
  const additional=request.actualNewCollection?
    safeMoney(request.actualNewCollection.amountMinor):0n;
  if(request.actualNewCollection&&additional===0n||
     additional>quotedPrice||
     additional===quotedPrice&&request.replacementEmi||
     additional<quotedPrice&&!request.replacementEmi)
    reject('G16_WARRANTY_ZERO_BACKED_REPLACEMENT_EMI_TERMS_REQUIRED');
  if(additional>0n&&(!request.actualNewCollection||
     request.actualNewCollection.ownerConfirmedActuallyReceived!==true))
    reject('G16_WARRANTY_ZERO_BACKED_REAL_COLLECTION_EVIDENCE_REQUIRED');
  // Original protected authority BEFORE any original stock, money, EMI or
  // warranty changes; this keeps our read phase and writer under one epoch.
  const protectedSource=await lockG16WarrantyProtectedSourcesTx(
    tx,actor,sessionHash,evidence);
  const original=await writeOriginalApprovedWarrantyNonstockTx(
    tx,actor,sessionHash,protectedSource,request.originalReturnReason);
  const replacement=await writeG16WarrantyReplacementDeliveredTx(
    tx,actor,sessionHash,protectedSource,original);
  let collectionReceipt:
    Awaited<ReturnType<typeof recordG16WarrantyReplacementCollectionTx>>|null=null;
  if(request.actualNewCollection){
    collectionReceipt=await recordG16WarrantyReplacementCollectionTx(
      tx,actor,sessionHash,protectedSource,replacement,
      request.actualNewCollection);
    if(safeMoney(collectionReceipt.amountMinor)!==additional)
      reject('G16_WARRANTY_ZERO_BACKED_CANONICAL_COLLECTION_MISMATCH');
  }
  const oldBalance=await invoiceEmiEvidence(
    tx,actor.shopId,protectedSource.originalInvoiceId);
  const newBalance=await invoiceEmiEvidence(
    tx,actor.shopId,replacement.replacementInvoiceId);
  if(BigInt(oldBalance.remainingDueMinor)!==oldDue||
     BigInt(newBalance.remainingDueMinor)!==quotedPrice-additional)
    reject('G16_WARRANTY_ZERO_BACKED_ORIGINAL_BALANCE_MISMATCH');
  let originalAgreement:
    Awaited<ReturnType<typeof rescheduleEmiPlan>>|null=null;
  if(request.originalEmi.action==='RESCHEDULE'){
    originalAgreement=await rescheduleEmiPlan(tx,actor.shopId,
      request.originalEmi.planId,actor.id,{
        ...request.originalEmi.terms,reason:request.originalEmi.reason});
    if(originalAgreement.finances.remainingDueMinor!==oldBalance.remainingDueMinor||
       originalAgreement.revisionNo!==oldPlan.currentRevision!+1)
      reject('G16_WARRANTY_ZERO_BACKED_ORIGINAL_EMI_VERSION_MISMATCH');
  }else if(request.originalEmi.action==='CANCEL'){
    originalAgreement=await cancelEmiPlan(tx,actor.shopId,
      request.originalEmi.planId,actor.id,request.originalEmi.reason);
    if(originalAgreement.planStatus!=='CANCELLED')
      reject('G16_WARRANTY_ZERO_BACKED_ORIGINAL_EMI_NOT_CANCELLED');
  }
  let replacementAgreement:
    Awaited<ReturnType<typeof createEmiPlan>>|null=null;
  if(request.replacementEmi){
    replacementAgreement=await createEmiPlan(tx,actor.shopId,
      replacement.replacementInvoiceId,actor.id,{
        ...request.replacementEmi.terms,reason:request.replacementEmi.reason});
    if(replacementAgreement.finances.remainingDueMinor!==
       newBalance.remainingDueMinor||replacementAgreement.revisionNo!==1)
      reject('G16_WARRANTY_ZERO_BACKED_NEW_EMI_SOURCE_MISMATCH');
  }
  const resolved=await resolveG16WarrantyAfterOriginalMoneyTx(
    tx,actor,sessionHash,protectedSource,original,replacement,
    request.requestKey,request.resolutionNote);
  if(resolved.allocationId!==null||
     BigInt(resolved.originalRemainingDueMinor)!==oldDue||
     BigInt(resolved.replacementRemainingDueMinor)!==quotedPrice-additional||
     resolved.commitCertified!==false)
    reject('G16_WARRANTY_ZERO_BACKED_RESOLUTION_SOURCE_MISMATCH');
  return Object.freeze({claimId:resolved.claimId,
    originalReturnId:original.returnId,
    originalInvoiceId:protectedSource.originalInvoiceId,
    oldSerialUnitId:protectedSource.originalSerialUnitId,
    replacementInvoiceId:replacement.replacementInvoiceId,
    replacementSerialUnitId:replacement.replacementSerialUnitId,
    replacementInvoiceLineId:replacement.replacementInvoiceLineId,
    originalEmiPlanId:originalAgreement?.planId??null,
    originalEmiRevision:originalAgreement?.revisionNo??null,
    replacementEmiPlanId:replacementAgreement?.planId??null,
    replacementEmiRevision:replacementAgreement?.revisionNo??null,
    recordedCollectionId:collectionReceipt?.paymentId??null,
    originalRemainingDueMinor:resolved.originalRemainingDueMinor,
    replacementRemainingDueMinor:resolved.replacementRemainingDueMinor,
    warrantyResolutionEventId:resolved.eventId,
    internalMoneyCreditMinor:'0' as const,physicalRefundMinor:'0' as const,
    deliveryExecutedInOpenTransaction:true as const,
    postingAllowed:false as const,commitCertified:false as const});
}
