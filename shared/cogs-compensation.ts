import {planSupplierReturnCredit} from './supplier-return-credit.js';
import {planSupplierPaidReturnAllocation,type SupplierPaidReturnAllocationInput} from './supplier-paid-return-allocation.js';
import {COGS_MAX_BASE_UNITS,cogsUnsigned,cogsPositive,cogsSafeMoney,cogsHalfUp} from './cogs-exact.js';
import {assertCogsVersion,cogsValidateState,cogsNextVersion,cogsWacRatio,cogsCoverageReason} from './cogs-wac.js';
import type {CogsValuation,CogsCostSnapshot,CogsCompensation,CogsDisposition,CogsReplay} from './cogs-contract.js';

function nonblank(x:string,name:string){if(typeof x!=='string'||!x.trim())throw new RangeError(name+' required');}
/** Caller must lock and authenticate idempotency record. A match returns saved plan, NOT a second mutation. */
export function cogsReplayDecision<T>(attempt:CogsReplay):{status:'NEW'}|{status:'REPLAY';savedPlan:T}{
  nonblank(attempt.eventKey,'eventKey');nonblank(attempt.canonicalHash,'canonicalHash');
  if(!attempt.prior)return {status:'NEW'};
  if(attempt.prior.eventKey!==attempt.eventKey||attempt.prior.canonicalHash!==attempt.canonicalHash)
    throw new RangeError('COGS_IDEMPOTENCY_CONFLICT');
  return {status:'REPLAY',savedPlan:attempt.prior.plan as T};
}
export type CogsCompensationInput={
  kind:'VOID'|'CUSTOMER_RETURN';shopId:string;invoiceId:string;invoiceLineId:string;
  compensationEventId:string;original:CogsCostSnapshot|null;
  /** Cumulative reversal evidence for THIS immutable stock exit, not all invoice lines combined. */
  reversedBeforeBaseUnits:string;reversedBeforeCostMinor:string;
  disposition:CogsDisposition;physicallyReceivedAndInspected:boolean;
  /** Present only when restock is needed; same locked product asset state used for this event. */
  valuation?:CogsValuation;expectedVersion?:string;
  refundMode:'NONE'|'RECORDED_ONLY'|'PAYOUT_CONFIRMED_EXTERNALLY';refundEvidenceId?:string;
};
export function planCogsCompensation(input:CogsCompensationInput){
  const d=input.disposition;
  nonblank(input.shopId,'shop');nonblank(input.invoiceId,'invoice');
  nonblank(input.invoiceLineId,'invoiceLine');nonblank(input.compensationEventId,'compensationEvent');
  const reserved=cogsUnsigned(d.releasedReservedBaseUnits,'releasedReserved',COGS_MAX_BASE_UNITS);
  const received=cogsUnsigned(d.physicallyReturnedBaseUnits,'physicallyReturned',COGS_MAX_BASE_UNITS);
  const restock=cogsUnsigned(d.restockedBaseUnits,'restocked',COGS_MAX_BASE_UNITS);
  const damage=cogsUnsigned(d.damagedBaseUnits,'damaged',COGS_MAX_BASE_UNITS);
  if(restock+damage!==received||((received>0n)&&!input.physicallyReceivedAndInspected))
    throw new RangeError('PHYSICAL_RECEIPT_DISPOSITION_REQUIRED');
  if(input.kind!=='VOID'&&input.kind!=='CUSTOMER_RETURN')throw new RangeError('INVALID_COMPENSATION');
  if(input.refundMode!=='NONE'&&!input.refundEvidenceId)
    throw new RangeError('REFUND_EVIDENCE_REQUIRED');
  // Reserved but never handed-over goods have no SALE/COGS movement.
  const source=input.original;
  const prior=cogsUnsigned(input.reversedBeforeBaseUnits,'reversedBefore',COGS_MAX_BASE_UNITS);
  const prevCost=cogsUnsigned(input.reversedBeforeCostMinor,'reversedBeforeCost');
  let qty=0n,total=0n,cost:bigint|null=0n;
  if(!source){
    if(received!==0n||prior!==0n||prevCost!==0n||reserved===0n)
      throw new RangeError('SOURCE_SALE_SNAPSHOT_REQUIRED');
    if(input.valuation)throw new RangeError('UNHANDED_RESERVATION_HAS_NO_ASSET_ENTRY');
  }else{
    if(source.shopId!==input.shopId||source.invoiceId!==input.invoiceId||
      source.invoiceLineId!==input.invoiceLineId||source.immutable!==true)
      throw new RangeError('FOREIGN_OR_MUTABLE_SOURCE_SNAPSHOT');
    if(source.unknownCostReason!==null&&source.costMinor!==null)
      throw new RangeError('INCONSISTENT_UNKNOWN_SNAPSHOT');
    if(source.unknownCostReason===null&&source.costMinor===null)
      throw new RangeError('SOURCE_COST_MISSING');
    if(source.costMinor!==null&&(source.sourceEvidence.length===0||source.costMethod!=='MOVING_WAC_V1'))
      throw new RangeError('UNVERIFIED_ORIGINAL_COST_PROVENANCE');
    qty=cogsPositive(source.recognizedBaseUnits,'source recognized');
    if(prior>qty||received>qty-prior)throw new RangeError('COGS_DOUBLE_REVERSAL_OR_OVERRETURN');
    if(input.kind==='VOID'&&prior+received!==qty)
      throw new RangeError('VOID_MUST_REVERSE_ALL_REMAINING_PHYSICAL_SALE');
    if(source.costMinor===null){
      if(prevCost!==0n)throw new RangeError('UNKNOWN_COST_REVERSAL_UNSUPPORTED');
      cost=received>0n?null:0n;
    }else{
      total=cogsUnsigned(source.costMinor,'source cost');
      if(prevCost!==cogsHalfUp(total*prior,qty))
        throw new RangeError('PRIOR_REVERSAL_COST_MISMATCH');
      cost=cogsHalfUp(total*(prior+received),qty)-prevCost;
    }
  }
  if(received===0n&&reserved===0n)throw new RangeError('EMPTY_COMPENSATION');
  const restockCost=cost===null?null:received===0n?0n:cogsHalfUp(cost*restock,received);
  const damagedCost=cost===null?null:cost-restockCost!;
  let nextValuation:CogsValuation|null=null;
  if(restock>0n){
    if(!source||!input.valuation||input.expectedVersion===undefined)
      throw new RangeError('COST_RESTOCK_STATE_REQUIRED');
    if(input.valuation.shopId!==input.shopId||input.valuation.productId!==source.productId||
      input.valuation.unitCode!==source.unitCode)
      throw new RangeError('COST_RESTOCK_PRODUCT_MISMATCH');
    assertCogsVersion(input.valuation,input.expectedVersion);
    const v=cogsValidateState(input.valuation);
    if(cogsCoverageReason(v.on,v.unknown)||restockCost===null)
      throw new RangeError('UNKNOWN_RESTOCK_COST_BLOCKED');
    if(v.on+restock>COGS_MAX_BASE_UNITS)throw new RangeError('STOCK_OVERFLOW');
    nextValuation={...input.valuation,version:cogsNextVersion(input.valuation),
      onHandBaseUnits:(v.on+restock).toString(),
      knownAssetMinor:cogsSafeMoney(v.asset+restockCost,'restocked asset')};
  }
  const plan:CogsCompensation={
    kind:input.kind,shopId:input.shopId,invoiceId:input.invoiceId,invoiceLineId:input.invoiceLineId,
    compensationEventId:input.compensationEventId,
    originalStockExitEventId:source?.stockExitEventId??'NONE_UNHANDED',
    reversedBaseUnits:received.toString(),reversedCostMinor:cost?.toString()??null,
    restockCostMinor:restockCost?.toString()??null,damageLossMinor:damagedCost?.toString()??null,
    releasedReservedBaseUnits:reserved.toString(),inventoryAssetDeltaMinor:restockCost?.toString()??null,
    refundMode:input.refundMode,financialPosting:null,immutable:true
  };
  return {plan,nextValuation,recognition:'ORIGINAL_SALE_SNAPSHOT_ONLY' as const,
    stockDeltaBaseUnits:restock.toString(),neverPostedCashOrExpense:true as const};
}
export type CogsSupplierReturnInput={
  shopId:string;productId:string;valuation:CogsValuation;expectedVersion:string;
  receiptLineId:string;receiptSourceVersion:string;acceptedReceiptEvidence:boolean;
  receivedBaseUnits:string;receivedCostMinor:string;returnedBeforeBaseUnits:string;
  returnBaseUnits:string;reservedBaseUnits:string;
  /** Optional downstream existing payable allocator; not a bank/expense posting. */
  paidReturn?:SupplierPaidReturnAllocationInput;
};
export function planCogsSupplierReturn(input:CogsSupplierReturnInput){
  nonblank(input.receiptLineId,'receiptLineId');nonblank(input.receiptSourceVersion,'receiptSourceVersion');
  if(!input.acceptedReceiptEvidence)throw new RangeError('UNVERIFIED_SUPPLIER_RECEIPT');
  if(input.shopId!==input.valuation.shopId||input.productId!==input.valuation.productId)
    throw new RangeError('TENANT_PRODUCT_MISMATCH');
  assertCogsVersion(input.valuation,input.expectedVersion);
  const state=cogsValidateState(input.valuation);
  const n=cogsPositive(input.returnBaseUnits,'returnBaseUnits');
  const reserved=cogsUnsigned(input.reservedBaseUnits,'reservedBaseUnits',COGS_MAX_BASE_UNITS);
  if(reserved>state.on||n>state.on-reserved)
    throw new RangeError('SUPPLIER_RETURN_RESERVED_OR_MISSING_STOCK');
  const credit=planSupplierReturnCredit({
    receivedBaseUnits:input.receivedBaseUnits,receivedCostMinor:input.receivedCostMinor,
    returnedBeforeBaseUnits:input.returnedBeforeBaseUnits,returnBaseUnits:input.returnBaseUnits
  });
  const hasProvenance=input.valuation.verifiedSources.some(s=>
    s.kind==='VERIFIED_RECEIPT'&&s.referenceId===input.receiptLineId&&
    s.sourceVersion===input.receiptSourceVersion);
  if(!hasProvenance)throw new RangeError('SUPPLIER_RETURN_PROVENANCE_NOT_VERIFIED');
  if(input.paidReturn){
    const p=input.paidReturn.returnLine;
    if(p.receivedBaseUnits!==input.receivedBaseUnits||p.receivedCostMinor!==input.receivedCostMinor||
      p.returnedBeforeBaseUnits!==input.returnedBeforeBaseUnits||p.returnBaseUnits!==input.returnBaseUnits)
      throw new RangeError('PAID_RETURN_SOURCE_MISMATCH');
  }
  const unknown=cogsCoverageReason(state.on,state.unknown);
  const assetExit=unknown?null:cogsHalfUp(state.asset*n,state.on);
  const nextValuation:CogsValuation|null=assetExit===null?null:{...input.valuation,
    version:cogsNextVersion(input.valuation),
    onHandBaseUnits:(state.on-n).toString(),
    knownAssetMinor:cogsSafeMoney(state.asset-assetExit,'supplier return remaining asset')};
  return {kind:'SUPPLIER_RETURN' as const,shopId:input.shopId,productId:input.productId,
    receiptLineId:input.receiptLineId,returnBaseUnits:n.toString(),
    supplierCreditMinor:credit.creditMinor,inventoryAssetExitMinor:assetExit?.toString()??null,
    costCoverage:unknown?'UNKNOWN' as const:'KNOWN' as const,unknownCostReason:unknown,
    payableAllocationPreview:input.paidReturn?planSupplierPaidReturnAllocation(input.paidReturn):null,
    wacBefore:unknown?null:cogsWacRatio(state.asset,state.on),
    wacAfter:unknown?null:cogsWacRatio(state.asset-assetExit!,state.on-n),
    nextValuation,financialPosting:null as null,immutable:true as const,
    /** Supplier AP credit is NOT equivalent to historical inventory value, cash or expense. */
    accountingVarianceNotPosted:true as const};
}
