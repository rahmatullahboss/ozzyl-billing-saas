import {COGS_MAX_BASE_UNITS,cogsUnsigned,cogsSafeMoney} from '../../shared/cogs-exact.js';
import type {CogsCostSnapshot,CogsUnknownReason} from '../../shared/cogs-contract.js';

/**
 * Query-agnostic READ-ONLY preview. Not an HTTP route and not registered in app.ts.
 * A00 must use OWNER authorization + read-only REPEATABLE READ + shop-scoped RLS.
 * "cost" below means original stock-exit cost ONLY, never profit or net COGS.
 */
export type CogsPreviewLineRecord={
  shopId:string;invoiceId:string;invoiceLineId:string;productId:string|null;
  trackedStock:boolean;physicalExitedBaseUnits:string;
  immutableSnapshots:readonly CogsCostSnapshot[];
};
export type CogsPreviewRequest={shopId:string;invoiceId:string;
  actor:{shopId:string;role:'OWNER'|'CASHIER'}};
export interface CogsPreviewReadPort {
  /** Repository must return ALL original lines, not only rows having snapshots. */
  readOriginalInvoiceLines(shopId:string,invoiceId:string):Promise<readonly CogsPreviewLineRecord[]>;
}
export function buildCogsCostPreview(request:CogsPreviewRequest,lines:readonly CogsPreviewLineRecord[]){
  if(!request.shopId||!request.invoiceId||request.actor.shopId!==request.shopId)
    throw new RangeError('COGS_TENANT_DENIED');
  if(request.actor.role!=='OWNER')throw new RangeError('COGS_OWNER_ONLY');
  if(lines.length===0)return {shopId:request.shopId,invoiceId:request.invoiceId,
    coverage:'UNKNOWN' as const,unknownCostReason:'LEGACY_NO_IMMUTABLE_SNAPSHOT' as CogsUnknownReason,
    originalPhysicalExitCostMinor:null,lines:[],verifiedProfit:false as const};
  const seen=new Set<string>();
  let sum=0n,allKnown=true;
  const mapped=lines.map(row=>{
    if(row.shopId!==request.shopId||row.invoiceId!==request.invoiceId)
      throw new RangeError('COGS_FOREIGN_LINE');
    if(seen.has(row.invoiceLineId))throw new RangeError('COGS_DUPLICATE_ORIGINAL_LINE');
    seen.add(row.invoiceLineId);
    const expected=cogsUnsigned(row.physicalExitedBaseUnits,'physicalExitedBaseUnits',COGS_MAX_BASE_UNITS);
    let recognized=0n,cost=0n;
    const events=new Set<string>();
    let reason:CogsUnknownReason|null=null;
    if(!row.productId||!row.trackedStock)reason='NONTRACKED_OR_SERVICE';
    for(const snap of row.immutableSnapshots){
      if(snap.shopId!==request.shopId||snap.invoiceId!==request.invoiceId||
        snap.invoiceLineId!==row.invoiceLineId||snap.productId!==row.productId||
        snap.immutable!==true)throw new RangeError('COGS_FOREIGN_SNAPSHOT');
      if(events.has(snap.stockExitEventId))throw new RangeError('COGS_DUPLICATE_SNAPSHOT');
      events.add(snap.stockExitEventId);
      recognized+=cogsUnsigned(snap.recognizedBaseUnits,'recognizedBaseUnits',COGS_MAX_BASE_UNITS);
      if(snap.costMinor===null)reason=snap.unknownCostReason??'MISSING_COST_EVIDENCE';
      else{
        if(snap.unknownCostReason!==null||snap.sourceEvidence.length===0)
          throw new RangeError('COGS_UNPROVEN_COST');
        cost+=cogsUnsigned(snap.costMinor,'costMinor');
      }
    }
    if(recognized>expected)throw new RangeError('COGS_EXIT_QUANTITY_EXCEEDED');
    if(row.immutableSnapshots.length===0)reason=reason??'LEGACY_NO_IMMUTABLE_SNAPSHOT';
    if(expected!==recognized)reason=reason??'INCOMPLETE_LINE_COVERAGE';
    if(reason)allKnown=false;
    else sum+=cost;
    return {invoiceLineId:row.invoiceLineId,productId:row.productId,
      coverage:reason?'UNKNOWN' as const:'KNOWN' as const,unknownCostReason:reason,
      originalPhysicalExitCostMinor:reason?null:cogsSafeMoney(cost,'line cost'),
      recognizedBaseUnits:recognized.toString(),expectedPhysicalExitBaseUnits:expected.toString()};
  });
  return {shopId:request.shopId,invoiceId:request.invoiceId,
    coverage:allKnown?'KNOWN' as const:'UNKNOWN' as const,
    unknownCostReason:allKnown?null:'INCOMPLETE_LINE_COVERAGE' as CogsUnknownReason,
    originalPhysicalExitCostMinor:allKnown?cogsSafeMoney(sum,'aggregate cost'):null,
    lines:mapped,verifiedProfit:false as const};
}
export function createCogsPreviewAdapter(port:CogsPreviewReadPort){
  return async(request:CogsPreviewRequest)=>{
    if(!request.shopId||!request.invoiceId||request.actor.shopId!==request.shopId)
      throw new RangeError('COGS_TENANT_DENIED');
    if(request.actor.role!=='OWNER')throw new RangeError('COGS_OWNER_ONLY');
    const rows=await port.readOriginalInvoiceLines(request.shopId,request.invoiceId);
    return buildCogsCostPreview(request,rows);
  };
}
