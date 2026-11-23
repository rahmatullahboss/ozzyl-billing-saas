/**
 * G10 owner/cashier Web + Capacitor exchange adapter.
 * Server-side identity/quote/posting is always authoritative. No offline
 * queue, synthetic PSP confirmation, automatic mutation retry or new ledger.
 * A00 owns route registration and authenticated quote provisioning.
 */
export type G10ExchangeRole='OWNER'|'CASHIER';
export type G10EmiSignedTerms={frequency:'WEEKLY'|'MONTHLY';firstDueOn:string;installmentCount:number;reason:string};
export type G10ExchangeDraft={
  originalInvoiceId:string;
  originalInvoiceLineId:string;
  returnedQuantity:string;
  replacementProductId:string;
  /** A00 MUS profile identity; selected unit price is NEVER client-authoritative. */
  replacementSellingUnitId?:string;
  originalPhysicalPackIds?:string[];
  replacementPhysicalPackIds?:string[];
  replacementQuantity:string;
  warrantyReplacement?:{claimId:string;coveragePolicy:'NEW_SALE_TERMS'|'REMAINING_ORIGINAL_TERMS';customerAgreedSubstituteOrUpgrade?:true};
  originalSerialNumbers?:string[];
  replacementSerialNumbers?:string[];
  reason:string;
  returnRestockable:boolean;
  originalReturnInspected:boolean;
  collectedNowMinor:string;
  collectionMethod?:'CASH'|'MANUAL_MOBILE'|'MANUAL_BANK';
  /** Owner-only physical drawer handover, never bank/provider reimbursement. */
  physicalCashShiftId?:string;
  ownerConfirmedPhysicalCashHandover?:boolean;
  physicalCashRefundReference?:string;
  emi?:{originalReschedule?:G10EmiSignedTerms;replacementAgreement?:G10EmiSignedTerms};
};
export type G10PackOption={physicalId:string;factor:number;kind:'BOX'|'CARTON'};
export type G10PackPageCursor={originalPackAfterId?:string;replacementPackAfterId?:string};
export type G10PackSelection={required:boolean;eligibleCount:number;requestedCount:number;selectionVerified:boolean;selected:G10PackOption[];page?:{options:G10PackOption[];nextAfterId:string|null}};
export type G10ServerQuote={
  verified:true;
  originalInvoiceId:string;
  originalInvoiceLineId:string;
  replacementProductId:string;
  replacementSellingUnitId?:string|null;
  replacementUnitVersion?:number|null;
  replacementSellingUnitCode?:string;
  originalCOGSMinor?:string|null;
  reason?:string;
  advisoryOnly?:true;
  packQuote?:{original:G10PackSelection;replacement:G10PackSelection;selectionVerified:boolean;advisoryOnly:true};
  stockScope?:'ORIGINAL_SALEABLE_LOCATION';
  locationStock?:{locationId:string;branchId:string;locationName:string;availableBase:string};
  returnedQuantity:string;
  replacementQuantity:string;
  expectedReturnCreditBeforeMinor:string;
  expectedReplacementUnitPriceMinor:number;
  returnedCreditMinor:string;
  replacementTotalMinor:string;
  additionalCollectionMinor:string;
  manualRefundDueMinor:string;
  postingAllowed:boolean;
  downgradeRefundWriterCertified:boolean;
  serialRequirements?:{original:boolean;replacement:boolean};
  warrantyCarryoverReady?:boolean;
  serialSelectionVerified?:boolean;
};
export type G10CommitReceipt={
  originalInvoiceId:string;
  originalReturnEventId:string;
  replacementInvoiceId:string;
  internalCreditAppliedMinor:string;
  /** Optional on older immutable receipts; new receipts include canonical event IDs. */
  collectionEventIds?:string[];
  refundEventIds?:string[];
  serialEvidence?:{warrantyReplacement?:{claimId:string;resolutionEventId:string;originalWarrantyId:string;replacementWarrantyId:string;coveragePolicy:'NEW_SALE_TERMS'|'REMAINING_ORIGINAL_TERMS';customerAgreedSubstituteOrUpgrade?:true};returned:{unitId:string;receiptLineId:string;invoiceLineId:string;returnEventId:string;restockEventId?:string}[];replacement:{unitId:string;receiptLineId:string;invoiceLineId:string;deliveryEventId:string;warrantyId:string}[]};
  remainingCollectionMinor:string;
  remainingRefundDueMinor:string;
  recordedOnly:boolean;
  externalReversalExecuted:false;
  physicalCashPayoutId?:string|null;
  physicallyDisbursedCashMinor?:string;
  emi?:{originalInvoiceId:string;replacementInvoiceId:string;originalEmiPlanId:string|null;originalAgreementAction:'NONE'|'RESCHEDULED'|'CANCELLED';replacementEmiPlanId:string|null;originalRemainingDueMinor:string;replacementRemainingDueMinor:string;internalCreditMinor:string;externalPaymentTransferExecuted:false};
  replayed:boolean;
};
export type G10ReceiptLookup={committed:false}|{committed:true;receipt:G10CommitReceipt;allocationId:string};
const money=/^(?:0|[1-9][0-9]{0,15})$/;
const quantity=/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const validMinor=(v:string)=>money.test(v)&&BigInt(v)<=BigInt(Number.MAX_SAFE_INTEGER);
const positiveQuantity=(v:string)=>quantity.test(v)&&Number(v)>0;
const requestPath=(shopId:string)=>'/api/shops/'+encodeURIComponent(shopId)+'/exchanges';
export class G10ClientError extends Error{
  constructor(readonly code:string,readonly status=0){
    super(code);this.name='G10ClientError';
  }
}
const packIds=(values?:string[])=> (values??[]).map(s=>s.trim().toLowerCase()).filter(Boolean);
const validPackIds=(values?:string[])=>{const ids=packIds(values);return ids.length<=500&&ids.every(id=>uuid.test(id))&&new Set(ids).size===ids.length;};
const serialKeys=(values?:string[])=> (values??[]).map(s=>s.trim().toUpperCase()).filter(Boolean);
export function g10DraftFingerprint(draft:G10ExchangeDraft):string{
  // A changed form invalidates the server quote, even after switching shops.
  return JSON.stringify([
    draft.originalInvoiceId,draft.originalInvoiceLineId,
    draft.returnedQuantity,draft.replacementProductId,
    draft.replacementSellingUnitId??null,
    packIds(draft.originalPhysicalPackIds),packIds(draft.replacementPhysicalPackIds),
    draft.replacementQuantity,draft.reason,
    draft.returnRestockable,draft.originalReturnInspected,
    serialKeys(draft.originalSerialNumbers),serialKeys(draft.replacementSerialNumbers),draft.warrantyReplacement??null,
    draft.emi??null
  ]);
}
export function g10PostingBlocker(input:{
  role:G10ExchangeRole;
  enabled:boolean;
  shopId:string;
  draft:G10ExchangeDraft;
  quote:G10ServerQuote|null;
  quotedDraftFingerprint:string|null;
}):string|null{
  const {draft,quote}=input;
  if(input.role!=='OWNER')return 'G10_OWNER_APPROVAL_REQUIRED';
  if(!input.enabled)return 'G10_NOT_ACTIVE';
  if(!uuid.test(input.shopId)||!uuid.test(draft.originalInvoiceId)||
      !uuid.test(draft.originalInvoiceLineId)||!uuid.test(draft.replacementProductId))
    return 'G10_INVALID_IDENTITY';
  if(!positiveQuantity(draft.returnedQuantity)||
     !positiveQuantity(draft.replacementQuantity)||
     draft.reason.trim().length<8||draft.reason.trim().length>300||
     draft.originalReturnInspected!==true)
    return 'G10_RETURN_INSPECTION_REQUIRED';
  if(!quote||quote.verified!==true||quote.postingAllowed!==true||
     input.quotedDraftFingerprint!==g10DraftFingerprint(draft)||
     quote.originalInvoiceId!==draft.originalInvoiceId||
     quote.originalInvoiceLineId!==draft.originalInvoiceLineId||
     quote.replacementProductId!==draft.replacementProductId||
     (quote.replacementSellingUnitId??null)!==(draft.replacementSellingUnitId??null)||
     quote.returnedQuantity!==draft.returnedQuantity||
     quote.replacementQuantity!==draft.replacementQuantity)
    return 'G10_REQUOTE_REQUIRED';
  const originalSerials=serialKeys(draft.originalSerialNumbers),replacementSerials=serialKeys(draft.replacementSerialNumbers);
  const validSet=(keys:string[],required:boolean,quantity:string)=>keys.length===(required?Number(quantity):0)&&keys.length<=50&&keys.every(s=>s.length>=4&&s.length<=120&&[...s].every(c=>c.charCodeAt(0)>=32&&c.charCodeAt(0)!==127))&&new Set(keys).size===keys.length;
  if(!validSet(originalSerials,quote.serialRequirements?.original===true,draft.returnedQuantity)||!validSet(replacementSerials,quote.serialRequirements?.replacement===true,draft.replacementQuantity))return 'G10_SERIAL_EXACT_QUANTITY_REQUIRED';
  for(const signed of [draft.emi?.originalReschedule,draft.emi?.replacementAgreement]){
    if(!signed)continue;
    if(!['WEEKLY','MONTHLY'].includes(signed.frequency)||
       !/^\d{4}-\d{2}-\d{2}$/.test(signed.firstDueOn)||
       !Number.isSafeInteger(signed.installmentCount)||signed.installmentCount<1||
       signed.installmentCount>60||signed.reason.trim().length<8||signed.reason.trim().length>300)
      return 'G10_EMI_SIGNED_TERMS_REQUIRED';
  }
  if(originalSerials.some(s=>replacementSerials.includes(s)))return 'G10_SERIAL_REPLACEMENT_REQUIRES_DIFFERENT_UNIT';
  if(quote.serialSelectionVerified===false&&(originalSerials.length||replacementSerials.length))return 'G10_SERIAL_REQUOTE_REQUIRED';
  if(draft.warrantyReplacement?.coveragePolicy==='REMAINING_ORIGINAL_TERMS'&&quote.warrantyCarryoverReady!==true)return 'G10_WARRANTY_CARRYOVER_SCHEMA_PENDING';
  if(draft.warrantyReplacement){
    const w=draft.warrantyReplacement;
    if(!uuid.test(w.claimId)||!['NEW_SALE_TERMS','REMAINING_ORIGINAL_TERMS'].includes(w.coveragePolicy)||originalSerials.length!==1||replacementSerials.length!==1||draft.returnRestockable)return 'G10_WARRANTY_EQUAL_VALUE_NO_CASH_NONSTOCK_REQUIRED';
    if(w.customerAgreedSubstituteOrUpgrade){
      if(w.coveragePolicy!=='NEW_SALE_TERMS')return 'G10_WARRANTY_SUBSTITUTION_NEW_TERMS_REQUIRED';
      if(draft.collectedNowMinor!==quote.additionalCollectionMinor)return 'G10_WARRANTY_SUBSTITUTION_FULL_DIFFERENCE_REQUIRED';
    }else if(draft.collectedNowMinor!=='0'||draft.collectionMethod||quote.returnedCreditMinor!==quote.replacementTotalMinor||quote.additionalCollectionMinor!=='0'||quote.manualRefundDueMinor!=='0')return 'G10_WARRANTY_EQUAL_VALUE_NO_CASH_NONSTOCK_REQUIRED';
  }
  if(!validMinor(draft.collectedNowMinor)||!validMinor(quote.returnedCreditMinor)||
     !validMinor(quote.replacementTotalMinor)||!validMinor(quote.additionalCollectionMinor)||
     !validMinor(quote.manualRefundDueMinor)||!validMinor(quote.expectedReturnCreditBeforeMinor)||
     !Number.isSafeInteger(quote.expectedReplacementUnitPriceMinor)||
     quote.expectedReplacementUnitPriceMinor<0)
    return 'G10_AMOUNT_INVALID';
  if(BigInt(draft.collectedNowMinor)>BigInt(quote.additionalCollectionMinor))
    return 'G10_OVER_COLLECTION';
  if((BigInt(draft.collectedNowMinor)>0n)!==Boolean(draft.collectionMethod))
    return 'G10_COLLECTION_METHOD_REQUIRED';
  // The present canonical POST writer cannot encode a selected MUS profile.
  if(quote.packQuote||packIds(draft.originalPhysicalPackIds).length||packIds(draft.replacementPhysicalPackIds).length)
    return 'G10_PACK_POST_WRITER_NOT_CERTIFIED';
  if(draft.replacementSellingUnitId)
    return 'G10_MUS_POST_WRITER_NOT_CERTIFIED';
  // The A00 quote flag is a UI prerequisite only. Real Owner authority,
  // drawer balance, actual payout and locked stock are rechecked on the server.
  const cashDue=BigInt(quote.manualRefundDueMinor);
  if(cashDue>0n){
    if(quote.downgradeRefundWriterCertified!==true)
      return 'G10_SPLIT_REFUND_WRITER_NOT_CERTIFIED';
    if(!uuid.test(draft.physicalCashShiftId??'')||
       draft.ownerConfirmedPhysicalCashHandover!==true||
       typeof draft.physicalCashRefundReference!=='string'||
       draft.physicalCashRefundReference.trim().length<1||
       draft.physicalCashRefundReference.trim().length>120)
      return 'G10_OWNER_PHYSICAL_CASH_HANDOVER_REQUIRED';
    if(BigInt(draft.collectedNowMinor)>0n||draft.collectionMethod)
      return 'G10_DOWNGRADE_CANNOT_COLLECT';
  }else if(draft.physicalCashShiftId||draft.ownerConfirmedPhysicalCashHandover||
      draft.physicalCashRefundReference){
    return 'G10_UNEXPECTED_PHYSICAL_CASH_REFUND';
  }
  if(BigInt(quote.returnedCreditMinor)+BigInt(quote.additionalCollectionMinor)-
     BigInt(quote.manualRefundDueMinor)!==BigInt(quote.replacementTotalMinor))
    return 'G10_QUOTE_MISMATCH';
  return null;
}
export function g10AtomicBody(draft:G10ExchangeDraft,quote:G10ServerQuote){
  if(quote.packQuote||packIds(draft.originalPhysicalPackIds).length||packIds(draft.replacementPhysicalPackIds).length)
    throw new G10ClientError('G10_PACK_POST_WRITER_NOT_CERTIFIED',409);
  return {
    intent:{
      originalInvoiceId:draft.originalInvoiceId,
      originalInvoiceLineId:draft.originalInvoiceLineId,
      expectedReturnCreditBeforeMinor:quote.expectedReturnCreditBeforeMinor,
      returnedQuantity:draft.returnedQuantity,
      replacementProductId:draft.replacementProductId,
      replacementQuantity:draft.replacementQuantity,
      expectedReplacementUnitPriceMinor:quote.expectedReplacementUnitPriceMinor,
      confirmed:true as const,reason:draft.reason.trim(),
      ...(draft.warrantyReplacement?{warrantyReplacement:draft.warrantyReplacement}:{}),
      ...(serialKeys(draft.originalSerialNumbers).length?{originalSerialNumbers:serialKeys(draft.originalSerialNumbers)}:{}),
      ...(serialKeys(draft.replacementSerialNumbers).length?{replacementSerialNumbers:serialKeys(draft.replacementSerialNumbers)}:{})
    },
    collectedNowMinor:draft.collectedNowMinor,
    ...(draft.collectionMethod?{collectionMethod:draft.collectionMethod}:{}),
    recordedManualRefundNowMinor:quote.manualRefundDueMinor,
    ...(BigInt(quote.manualRefundDueMinor)>0n?{
      physicalCashShiftId:draft.physicalCashShiftId!,
      ownerConfirmedPhysicalCashHandover:true as const,
      physicalCashRefundReference:draft.physicalCashRefundReference!.trim()
    }:{}),
    returnRestockable:draft.returnRestockable,
    originalReturnInspected:true as const,
    ...(draft.emi?{emi:draft.emi}:{})
  };
}
async function parseResponse(r:Response){
  const body:unknown=await r.json().catch(()=>null);
  if(!r.ok){
    const code=body&&typeof body==='object'&&'code'in body&&
      typeof body.code==='string'?body.code:'G10_SERVER_REJECTED';
    throw new G10ClientError(code,r.status);
  }
  return body;
}
export async function readG10CommittedReceipt(shopId:string,originalInvoiceId:string,key:string){
  if(!uuid.test(shopId)||!uuid.test(originalInvoiceId)||
     !/^[A-Za-z0-9_-]{16,100}$/.test(key))
    throw new G10ClientError('G10_RECEIPT_REQUEST_INVALID');
  const path=requestPath(shopId)+'/'+encodeURIComponent(originalInvoiceId)+
    '/receipts/'+encodeURIComponent(key);
  const r=await fetch(path,{method:'GET',credentials:'same-origin',cache:'no-store'});
  if(r.status===404)return {committed:false} as const;
  return await parseResponse(r) as G10ReceiptLookup;
}
/**
 * A mutation is issued ONCE. On transport/unknown-commit failure, caller
 * must invoke readG10CommittedReceipt; NEVER retry the POST automatically.
 */
export async function postG10AtomicExchange(
  shopId:string,key:string,draft:G10ExchangeDraft,quote:G10ServerQuote
):Promise<G10CommitReceipt>{
  if(!/^[A-Za-z0-9_-]{16,100}$/.test(key))
    throw new G10ClientError('G10_IDEMPOTENCY_KEY_INVALID');
  const r=await fetch(requestPath(shopId),{
    method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'content-type':'application/json','idempotency-key':key,
      'x-ozzyl-client':'1'},
    body:JSON.stringify(g10AtomicBody(draft,quote))
  });
  return await parseResponse(r) as G10CommitReceipt;
}

/** Authenticated read-only quote routed through the existing Fastify session.
 * The server owns price, tax, discount, COGS, unit factor and stock authority.
 */
export function g10QuoteRequestBody(draft:G10ExchangeDraft){
  return {
    originalInvoiceId:draft.originalInvoiceId,
    originalInvoiceLineId:draft.originalInvoiceLineId,
    returnedQuantity:draft.returnedQuantity,
    replacementProductId:draft.replacementProductId,
    ...(draft.replacementSellingUnitId?
      {replacementSellingUnitId:draft.replacementSellingUnitId}:{}),
    ...(serialKeys(draft.originalSerialNumbers).length?{originalSerialNumbers:serialKeys(draft.originalSerialNumbers)}:{}),
    ...(serialKeys(draft.replacementSerialNumbers).length?{replacementSerialNumbers:serialKeys(draft.replacementSerialNumbers)}:{}),
    ...(draft.warrantyReplacement?{warrantyReplacement:draft.warrantyReplacement}:{}),
    ...(packIds(draft.originalPhysicalPackIds).length?{originalPhysicalPackIds:packIds(draft.originalPhysicalPackIds)}:{}),
    ...(packIds(draft.replacementPhysicalPackIds).length?{replacementPhysicalPackIds:packIds(draft.replacementPhysicalPackIds)}:{}),
    replacementQuantity:draft.replacementQuantity,
    reason:draft.reason.trim(),
    originalReturnInspected:true as const,
    returnRestockable:draft.returnRestockable
  };
}

export async function requestG10Quote(
  shopId:string,draft:G10ExchangeDraft,page:G10PackPageCursor={}
):Promise<G10ServerQuote>{
  if(!uuid.test(shopId)||!uuid.test(draft.originalInvoiceId)||
     !uuid.test(draft.originalInvoiceLineId)||
     !uuid.test(draft.replacementProductId)||
     (draft.replacementSellingUnitId!==undefined&&!uuid.test(draft.replacementSellingUnitId))||
     !validPackIds(draft.originalPhysicalPackIds)||!validPackIds(draft.replacementPhysicalPackIds)||
     !positiveQuantity(draft.returnedQuantity)||
     !positiveQuantity(draft.replacementQuantity)||
     draft.reason.trim().length<8||draft.reason.trim().length>300||
     draft.originalReturnInspected!==true)
    throw new G10ClientError('G10_QUOTE_INPUT_INVALID',422);
  if((page.originalPackAfterId!==undefined&&!uuid.test(page.originalPackAfterId))||(page.replacementPackAfterId!==undefined&&!uuid.test(page.replacementPackAfterId)))throw new G10ClientError('G10_QUOTE_INPUT_INVALID',422);
  const r=await fetch(requestPath(shopId)+'/quote',{
    method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'content-type':'application/json','x-ozzyl-client':'1'},
    body:JSON.stringify({...g10QuoteRequestBody(draft),...(page.originalPackAfterId?{originalPackAfterId:page.originalPackAfterId}:{}),...(page.replacementPackAfterId?{replacementPackAfterId:page.replacementPackAfterId}:{})})
  });
  const value=await parseResponse(r);
  if(!value||typeof value!=='object'||(value as G10ServerQuote).verified!==true)
    throw new G10ClientError('G10_UNVERIFIED_SERVER_QUOTE',502);
  return value as G10ServerQuote;
}

export type G10HandoffReceipt={
  requestId:string;
  originalInvoiceId:string;
  reviewState:'AWAITING_OWNER_REQUOTE';
  approvalGranted:false;
  exchangePosted:false;
  replayed:boolean;
};
/** Cashier request only; original owner session must independently re-quote.
 * This call NEVER triggers an exchange, refund or permission escalation.
 */
export async function requestG10CashierHandoff(
  shopId:string,key:string,draft:G10ExchangeDraft
):Promise<G10HandoffReceipt>{
  if(!uuid.test(shopId)||!/^[A-Za-z0-9_-]{16,100}$/.test(key)||
     !uuid.test(draft.originalInvoiceId)||
     !uuid.test(draft.originalInvoiceLineId)||
     !uuid.test(draft.replacementProductId)||
     (draft.replacementSellingUnitId!==undefined&&!uuid.test(draft.replacementSellingUnitId))||
     !positiveQuantity(draft.returnedQuantity)||!positiveQuantity(draft.replacementQuantity)||
     draft.reason.trim().length<8||draft.reason.trim().length>300||
     draft.originalReturnInspected!==true)
    throw new G10ClientError('G10_HANDOFF_INVALID',422);
  const response=await fetch(requestPath(shopId)+'/handoffs',{
    method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'content-type':'application/json','idempotency-key':key,
      'x-ozzyl-client':'1'},
    body:JSON.stringify(g10QuoteRequestBody(draft))
  });
  const result=await parseResponse(response) as G10HandoffReceipt;
  if(!result||!uuid.test(result.requestId)||
     result.approvalGranted!==false||result.exchangePosted!==false||
     result.reviewState!=='AWAITING_OWNER_REQUOTE')
    throw new G10ClientError('G10_HANDOFF_RECEIPT_INVALID',502);
  return result;
}

export type G10OwnerHandoff={
  requestId:string;
  cashierUserId:string;
  originalInvoiceId:string;
  submittedAt:string;
  payload:unknown;
  approvalGranted:false;
  requiresFreshOwnerQuote:true;
};
export async function readG10OwnerHandoffs(shopId:string):Promise<G10OwnerHandoff[]>{
  if(!uuid.test(shopId))throw new G10ClientError('G10_INVALID_IDENTITY',422);
  const response=await fetch(requestPath(shopId)+'/handoffs',{
    method:'GET',credentials:'same-origin',cache:'no-store'
  });
  const body=await parseResponse(response) as {requests?:unknown};
  if(!body||!Array.isArray(body.requests)||body.requests.length>50)
    throw new G10ClientError('G10_OWNER_INBOX_INVALID',502);
  return body.requests.map((entry:unknown)=>{
    if(!entry||typeof entry!=='object')
      throw new G10ClientError('G10_OWNER_INBOX_INVALID',502);
    const item=entry as G10OwnerHandoff;
    if(!uuid.test(item.requestId)||!uuid.test(item.cashierUserId)||
       !uuid.test(item.originalInvoiceId)||item.approvalGranted!==false||
       item.requiresFreshOwnerQuote!==true)
      throw new G10ClientError('G10_OWNER_INBOX_INVALID',502);
    return item;
  });
}
/** Audit detail is not an approval. Only prefill fields and force a fresh
 * server-side quote and physical Owner inspection before any posting.
 */
export function g10DraftFromHandoff(handoff:G10OwnerHandoff):G10ExchangeDraft{
  const p=handoff.payload as Record<string,unknown>|null;
  if(!p||typeof p!=='object'||p.originalInvoiceId!==handoff.originalInvoiceId||
     typeof p.originalInvoiceLineId!=='string'||!uuid.test(p.originalInvoiceLineId)||
     typeof p.replacementProductId!=='string'||!uuid.test(p.replacementProductId)||
     (p.replacementSellingUnitId!==undefined&&p.replacementSellingUnitId!==null&&
       (typeof p.replacementSellingUnitId!=='string'||!uuid.test(p.replacementSellingUnitId)))||
     typeof p.returnedQuantity!=='string'||!positiveQuantity(p.returnedQuantity)||
     typeof p.replacementQuantity!=='string'||!positiveQuantity(p.replacementQuantity)||
     typeof p.reason!=='string'||p.reason.trim().length<8||p.reason.trim().length>300||
     p.originalReturnInspected!==true||typeof p.returnRestockable!=='boolean')
    throw new G10ClientError('G10_UNTRUSTED_HANDOFF',422);
  return {
    originalInvoiceId:handoff.originalInvoiceId,
    originalInvoiceLineId:p.originalInvoiceLineId,
    returnedQuantity:p.returnedQuantity,
    replacementProductId:p.replacementProductId,
    ...(typeof p.replacementSellingUnitId==='string'?
      {replacementSellingUnitId:p.replacementSellingUnitId}:{}),
    replacementQuantity:p.replacementQuantity,
    reason:p.reason.trim(),
    originalReturnInspected:true,
    returnRestockable:p.returnRestockable,
    collectedNowMinor:'0'
  };
}
