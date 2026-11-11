import {isUnitCode,type UnitCode} from './quantity-units.js';
import {COGS_MAX_BASE_UNITS,cogsUnsigned,cogsPositive,cogsSafeMoney,cogsHalfUp,
  cogsVerifiedLineBase,cogsQuantityBase,cogsDistributeMinor} from './cogs-exact.js';
import type {CogsValuation,CogsSource,CogsRatio,CogsOriginalLine,CogsCostSnapshot,
  CogsUnknownReason} from './cogs-contract.js';

/** Deterministic plans only; nothing in this module writes SQL or money postings. */
function ident(value:string,name:string){
  if(typeof value!=='string'||!value.trim()||value.length>256)throw new RangeError(name+' missing');
}
function version(value:string){return cogsUnsigned(value,'version',COGS_MAX_BASE_UNITS*1000n);}
export function assertCogsVersion(state:CogsValuation,expectedVersion:string){
  if(version(state.version)!==version(expectedVersion))throw new RangeError('STALE_COST_VERSION');
}
export function cogsNextVersion(state:CogsValuation){return (version(state.version)+1n).toString();}
export function cogsValidateState(state:CogsValuation){
  ident(state.shopId,'shopId');ident(state.productId,'productId');
  if(!isUnitCode(state.unitCode))throw new RangeError('invalid valuation unit');
  version(state.version);
  const on=cogsUnsigned(state.onHandBaseUnits,'onHandBaseUnits',COGS_MAX_BASE_UNITS);
  const unknown=cogsUnsigned(state.unknownBaseUnits,'unknownBaseUnits',COGS_MAX_BASE_UNITS);
  const asset=cogsUnsigned(state.knownAssetMinor,'knownAssetMinor');
  if(unknown>on||(on===0n&&asset!==0n)||(on===unknown&&asset!==0n))
    throw new RangeError('INVALID_COST_COVERAGE');
  const seen=new Set<string>();
  for(const s of state.verifiedSources){
    if(s.kind!=='VERIFIED_RECEIPT'&&s.kind!=='APPROVED_OPENING')throw new RangeError('unverified provenance');
    ident(s.referenceId,'sourceId');ident(s.sourceVersion,'sourceVersion');
    const id=s.kind+':'+s.referenceId;
    if(seen.has(id))throw new RangeError('DUPLICATE_PROVENANCE');
    seen.add(id);
  }
  if(on>unknown&&state.verifiedSources.length===0)throw new RangeError('MISSING_RECEIPT_PROVENANCE');
  return {on,unknown,asset};
}
export function cogsWacRatio(asset:bigint,base:bigint):CogsRatio{
  return base===0n?null:{numeratorMinor:asset.toString(),denominatorBaseUnits:base.toString()};
}
export function cogsCoverageReason(on:bigint,unknown:bigint):CogsUnknownReason|null{
  return unknown===0n?null:unknown===on?'UNVERIFIED_OPENING':'MIXED_UNKNOWN_STOCK';
}
export function cogsLegacyUnknownState(shopId:string,productId:string,unitCode:UnitCode,
  onHandBaseUnits:string,versionValue='0'):CogsValuation{
  ident(shopId,'shop');ident(productId,'product');
  if(!isUnitCode(unitCode))throw new RangeError('unit code');
  cogsUnsigned(onHandBaseUnits,'onHandBaseUnits',COGS_MAX_BASE_UNITS);
  version(versionValue);
  return {shopId,productId,unitCode,version:versionValue,onHandBaseUnits,knownAssetMinor:'0',
    unknownBaseUnits:onHandBaseUnits,verifiedSources:[]};
}
export type CogsVerifiedEvidence={
  shopId:string;productId:string;unitCode:UnitCode;source:CogsSource;
  /** Evidence verified by future locked repository lookup, not by client. */
  verification:'ACCEPTED_GOODS_RECEIPT'|'OWNER_APPROVED_OPENING';
  baseUnits:string;costMinor:string;
};
/** An accepted goods receipt increases physical stock. Opening approval values EXISTING stock only. */
export function planCogsEvidence(state:CogsValuation,expectedVersion:string,evidence:CogsVerifiedEvidence){
  assertCogsVersion(state,expectedVersion);
  const {on,unknown,asset}=cogsValidateState(state);
  if(evidence.shopId!==state.shopId||evidence.productId!==state.productId||evidence.unitCode!==state.unitCode)
    throw new RangeError('TENANT_PRODUCT_UNIT_MISMATCH');
  const qty=cogsPositive(evidence.baseUnits,'baseUnits');
  const cost=cogsUnsigned(evidence.costMinor,'costMinor');
  ident(evidence.source.referenceId,'evidence reference');
  ident(evidence.source.sourceVersion,'evidence sourceVersion');
  if(state.verifiedSources.some(s=>s.kind===evidence.source.kind&&s.referenceId===evidence.source.referenceId))
    throw new RangeError('DUPLICATE_COST_EVIDENCE');
  let nextOn:bigint,nextUnknown:bigint,nextAsset:bigint,stockDelta:bigint;
  if(evidence.source.kind==='VERIFIED_RECEIPT'&&evidence.verification==='ACCEPTED_GOODS_RECEIPT'){
    nextOn=on+qty;nextUnknown=unknown;nextAsset=asset+cost;stockDelta=qty;
    if(nextOn>COGS_MAX_BASE_UNITS)throw new RangeError('STOCK_QUANTITY_LIMIT');
  }else if(evidence.source.kind==='APPROVED_OPENING'&&evidence.verification==='OWNER_APPROVED_OPENING'){
    if(on===0n||unknown!==on||asset!==0n||qty!==on||state.verifiedSources.length!==0)
      throw new RangeError('OPENING_APPROVAL_MUST_COVER_UNVALUED_EXISTING_STOCK');
    nextOn=on;nextUnknown=0n;nextAsset=cost;stockDelta=0n;
  }else throw new RangeError('UNVERIFIED_COST_EVIDENCE');
  const next:CogsValuation={...state,version:cogsNextVersion(state),
    onHandBaseUnits:nextOn.toString(),unknownBaseUnits:nextUnknown.toString(),
    knownAssetMinor:cogsSafeMoney(nextAsset,'inventory asset'),
    verifiedSources:[...state.verifiedSources,{...evidence.source}]};
  return {kind:evidence.source.kind,source:{...evidence.source},
    physicalStockDeltaBaseUnits:stockDelta.toString(),
    inventoryAssetDeltaMinor:cost.toString(),
    wacBefore:cogsCoverageReason(on,unknown)?null:cogsWacRatio(asset,on),
    wacAfter:cogsCoverageReason(nextOn,nextUnknown)?null:cogsWacRatio(nextAsset,nextOn),
    coverage:cogsCoverageReason(nextOn,nextUnknown)?'UNKNOWN' as const:'KNOWN' as const,
    next,financialPosting:null as null,immutable:true as const};
}
export type CogsSaleLine=CogsOriginalLine&{stockExitEventId:string};
export type CogsSalePlanInput={shopId:string;invoiceId:string;recognition:'IMMEDIATE_SALE'|'PHYSICAL_HANDOVER';
  expectedVersion:string;valuation:CogsValuation;lines:readonly CogsSaleLine[]};
/** Reservation is deliberately absent: COGS is recognized on physical stock exit. */
export function planCogsPhysicalSale(input:CogsSalePlanInput){
  const {valuation,shopId,invoiceId,lines}=input;
  ident(invoiceId,'invoiceId');ident(shopId,'shopId');
  if(shopId!==valuation.shopId)throw new RangeError('TENANT_MISMATCH');
  if(input.recognition!=='IMMEDIATE_SALE'&&input.recognition!=='PHYSICAL_HANDOVER')
    throw new RangeError('INVALID_RECOGNITION');
  assertCogsVersion(valuation,input.expectedVersion);
  const {on,unknown,asset}=cogsValidateState(valuation);
  if(lines.length===0||lines.length>200)throw new RangeError('INVALID_COST_LINE_COUNT');
  const ordered=[...lines].sort((a,b)=>a.invoiceLineId.localeCompare(b.invoiceLineId));
  const ids=new Set<string>(),stockIds=new Set<string>();
  let total=0n;
  for(const line of ordered){
    ident(line.invoiceLineId,'invoiceLineId');ident(line.stockExitEventId,'stockExitEventId');
    if(ids.has(line.invoiceLineId)||stockIds.has(line.stockExitEventId))
      throw new RangeError('DUPLICATE_STOCK_EXIT');
    ids.add(line.invoiceLineId);stockIds.add(line.stockExitEventId);
    if(line.productId!==valuation.productId||line.productUnitCode!==valuation.unitCode)
      throw new RangeError('PRODUCT_UNIT_MISMATCH');
    const original=cogsQuantityBase(line.originalQuantity,line.originalUnitCode);
    cogsVerifiedLineBase(line.originalQuantity,line.originalUnitCode,line.productUnitCode,original.toString());
    const recognized=cogsPositive(line.recognizedBaseUnits,'recognizedBaseUnits');
    if(recognized>original)throw new RangeError('STOCK_EXIT_OVER_ORIGINAL');
    total+=recognized;
  }
  if(total>on||total>COGS_MAX_BASE_UNITS)throw new RangeError('INSUFFICIENT_PHYSICAL_STOCK');
  const reason=cogsCoverageReason(on,unknown);
  // Any unknown unit makes a product-wide WAC unverifiable; do NOT consume the known asset arbitrarily.
  const cost=reason?null:cogsHalfUp(asset*total,on);
  const parts=cost===null?null:cogsDistributeMinor(cost.toString(),ordered.map(l=>l.recognizedBaseUnits));
  const afterOn=on-total,afterAsset=cost===null?null:asset-cost;
  const beforeRatio=reason?null:cogsWacRatio(asset,on);
  const afterRatio=reason||afterAsset===null?null:cogsWacRatio(afterAsset,afterOn);
  const snapshots:CogsCostSnapshot[]=ordered.map((line,i)=>({
    shopId,invoiceId,invoiceLineId:line.invoiceLineId,productId:line.productId,
    recognition:input.recognition,stockExitEventId:line.stockExitEventId,
    recognizedBaseUnits:line.recognizedBaseUnits,unitCode:valuation.unitCode,
    costMethod:'MOVING_WAC_V1',costMinor:parts?.[i]??null,
    unknownCostReason:reason,sourceValuationVersion:valuation.version,
    sourceEvidence:valuation.verifiedSources.map(s=>({...s})),
    wacBefore:beforeRatio,wacAfter:afterRatio,immutable:true
  }));
  const next:CogsValuation|null=cost===null?null:{...valuation,version:cogsNextVersion(valuation),
    onHandBaseUnits:afterOn.toString(),knownAssetMinor:cogsSafeMoney(afterAsset!,'remaining asset')};
  return {coverage:reason?'UNKNOWN' as const:'KNOWN' as const,reason,
    totalCostMinor:cost?.toString()??null,recognizedBaseUnits:total.toString(),
    snapshots,nextValuation:next,financialPosting:null as null};
}
/** Discount affects billed revenue, never the acquisition cost or sale-time WAC. Tax is excluded. */
export function planCogsDiscountedRevenue(lines:readonly {invoiceLineId:string;grossMinor:string}[],
  discountMinor:string){
  if(!lines.length)throw new RangeError('empty invoice');
  const sorted=[...lines].sort((a,b)=>a.invoiceLineId.localeCompare(b.invoiceLineId));
  const ids=new Set<string>();
  const gross=sorted.map(l=>{
    ident(l.invoiceLineId,'lineId');
    if(ids.has(l.invoiceLineId))throw new RangeError('duplicate invoice line');
    ids.add(l.invoiceLineId);
    return cogsUnsigned(l.grossMinor,'grossMinor');
  });
  const sum=gross.reduce((a,b)=>a+b,0n);
  cogsSafeMoney(sum,'invoice gross');
  const discount=cogsUnsigned(discountMinor,'discountMinor');
  if(discount>sum)throw new RangeError('DISCOUNT_EXCEEDS_GROSS');
  let cumulative=0n,allocated=0n;
  return sorted.map((line,i)=>{
    cumulative+=gross[i];
    const now=sum===0n?0n:cogsHalfUp(discount*cumulative,sum);
    const share=now-allocated;allocated=now;
    return {invoiceLineId:line.invoiceLineId,grossMinor:gross[i].toString(),
      discountMinor:share.toString(),netRevenueExcludingTaxMinor:(gross[i]-share).toString()};
  });
}
