/**
 * RI-06: bounded, source-backed INVOICE gross-margin preview.
 * This is not taxable net profit, financial posting, or a COGS backfill.
 * All money stays in signed decimal-poisha strings; never Number/float.
 */
export type MarginInvoiceEvidence=Readonly<{
  invoiceId:string;invoiceNumber:string;issuedAt:string;
  status:string;originalBilledMinor:string;taxMinor:string;
  verifiedFullImmediateRefund?:boolean;
  taxSnapshotTotalMinor:string|null;creditMinor:string;refundedMinor:string;
  lineCount:number;untrackedLineCount:number;pendingDeliveryLineCount:number;
  soldLineCount:number;saleEventCount:number;saleCostEventCount:number;
  verifiedSaleCostEventCount:number;saleCostMinor:string;
  returnEventCount:number;returnCostEventCount:number;
  verifiedReturnCostEventCount:number;returnCostMinor:string;
  overReturnedLineCount:number;overRecoveredLineCount:number;
}>;
export type GrossMarginCoverage=
  'KNOWN'|'VOID_OR_REFUNDED'|'NO_LINES'|'UNTRACKED_ITEM'|
  'PENDING_DELIVERY'|'MISSING_SALE_COGS'|'MISSING_RETURN_COGS'|
  'TAX_RETURN_ALLOCATION_UNVERIFIED'|'INVALID_FINANCIAL_EVIDENCE';
const money=(text:string):bigint=>{
  if(!/^(0|[1-9]\d*)$/.test(text))throw Error('RI06_UNSAFE_MINOR');
  const n=BigInt(text);
  if(n>9007199254740991n)throw Error('RI06_MINOR_OVERFLOW');
  return n;
};
const counts=(n:number)=>Number.isSafeInteger(n)&&n>=0;
export function verifiedGrossMargin(e:MarginInvoiceEvidence){
  const revenue=money(e.originalBilledMinor),tax=money(e.taxMinor),
    credit=money(e.creditMinor),refunded=money(e.refundedMinor),sale=money(e.saleCostMinor),
    recovered=money(e.returnCostMinor);
  if(![e.lineCount,e.untrackedLineCount,e.pendingDeliveryLineCount,e.soldLineCount,
    e.saleEventCount,e.saleCostEventCount,e.verifiedSaleCostEventCount,
    e.returnEventCount,e.returnCostEventCount,e.verifiedReturnCostEventCount,
    e.overReturnedLineCount,e.overRecoveredLineCount].every(counts))
    throw Error('RI06_INVALID_COVERAGE_COUNT');
  const badTax=e.taxSnapshotTotalMinor!==null&&
    money(e.taxSnapshotTotalMinor)!==revenue;
  let coverage:GrossMarginCoverage='KNOWN';
  if(badTax||tax>revenue||credit>revenue||tax+credit>revenue||
      refunded>credit||recovered>sale||
      e.overReturnedLineCount>0||e.overRecoveredLineCount>0)
    coverage='INVALID_FINANCIAL_EVIDENCE';
  else if(e.status!=='POSTED'&&!(e.status==='REFUNDED'&&e.verifiedFullImmediateRefund===true&&
      revenue>0n&&tax===0n&&credit===revenue&&refunded===revenue))coverage='VOID_OR_REFUNDED';
  else if(e.lineCount===0)coverage='NO_LINES';
  else if(e.untrackedLineCount>0)coverage='UNTRACKED_ITEM';
  else if(e.pendingDeliveryLineCount>0)coverage='PENDING_DELIVERY';
  else if(e.soldLineCount!==e.lineCount||
    e.saleEventCount!==e.saleCostEventCount||
    e.saleEventCount!==e.verifiedSaleCostEventCount||
    e.saleEventCount===0)coverage='MISSING_SALE_COGS';
  else if(e.returnEventCount!==e.returnCostEventCount||
    e.returnEventCount!==e.verifiedReturnCostEventCount)
    coverage='MISSING_RETURN_COGS';
  else if(tax>0n&&credit>0n)coverage='TAX_RETURN_ALLOCATION_UNVERIFIED';
  const eligible=coverage==='KNOWN';
  const netRevenue=eligible?revenue-tax-credit:null;
  const netPhysicalCost=eligible?sale-recovered:null;
  const gross=eligible&&netRevenue!==null&&netPhysicalCost!==null
    ?netRevenue-netPhysicalCost:null;
  const rateBps=gross!==null&&netRevenue!==null&&netRevenue>0n
    ?(gross*10000n/netRevenue).toString():null;
  return {
    invoiceId:e.invoiceId,invoiceNumber:e.invoiceNumber,issuedAt:e.issuedAt,
    status:e.status,coverage,
    netRevenueMinor:netRevenue?.toString()??null,
    originalPhysicalCogsMinor:eligible?sale.toString():null,
    recoveredPhysicalCogsMinor:eligible?recovered.toString():null,
    netPhysicalCogsMinor:netPhysicalCost?.toString()??null,
    grossMarginMinor:gross?.toString()??null,
    grossMarginRateBps:rateBps,
    netProfitMinor:null as null,
    basis:'INVOICE_REVENUE_NET_CREDIT_AND_TAX_VS_PHYSICAL_COGS_ONLY' as const,
    auditedNetProfit:false as const
  };
}

/**
 * Reconciles only the current bounded invoice page. Known-only subtotal is
 * never a claim of complete period profit; an unknown row makes the full-page
 * figure UNKNOWN rather than silently treating missing COGS as zero.
 */
export function summarizeVerifiedMarginPage(
  rows:readonly ReturnType<typeof verifiedGrossMargin>[]){
  if(rows.length>25)throw Error('RI06_PAGE_TOO_LARGE');
  let known=0,netRevenue=0n,netPhysicalCogs=0n,grossMargin=0n;
  const unknownReasons:Partial<Record<GrossMarginCoverage,number>>={};
  for(const row of rows){
    if(row.coverage!=='KNOWN'){
      if(row.grossMarginMinor!==null||row.netRevenueMinor!==null||
          row.netPhysicalCogsMinor!==null)
        throw Error('RI06_UNKNOWN_WITH_MONETARY_TOTAL');
      unknownReasons[row.coverage]=(unknownReasons[row.coverage]??0)+1;
      continue;
    }
    if(row.netRevenueMinor===null||row.netPhysicalCogsMinor===null||
        row.grossMarginMinor===null)
      throw Error('RI06_KNOWN_MISSING_TOTAL');
    const revenue=money(row.netRevenueMinor);
    const cost=money(row.netPhysicalCogsMinor);
    if(!/^(0|-[1-9]\d*|[1-9]\d*)$/.test(row.grossMarginMinor))
      throw Error('RI06_INVALID_SIGNED_MARGIN');
    const margin=BigInt(row.grossMarginMinor);
    if(revenue-cost!==margin)throw Error('RI06_MARGIN_SUM_MISMATCH');
    known++;
    netRevenue+=revenue;netPhysicalCogs+=cost;grossMargin+=margin;
  }
  const unknown=rows.length-known;
  return {
    verifiedInvoicesOnPage:known,
    unknownInvoicesOnPage:unknown,
    unknownReasonsOnPage:unknownReasons,
    verifiedOnlyTotalsOnPage:{
      netRevenueMinor:netRevenue.toString(),
      netPhysicalCogsMinor:netPhysicalCogs.toString(),
      grossMarginMinor:grossMargin.toString()
    },
    fullPageGrossMarginMinor:unknown===0?grossMargin.toString():null,
    coverageBasis:'CURRENT_PAGE_ONLY' as const,
    auditedNetProfit:false as const
  };
}

/** A derived line/allocation mismatch invalidates the whole invoice preview. */
export function invalidateVerifiedMargin(
  row:ReturnType<typeof verifiedGrossMargin>):ReturnType<typeof verifiedGrossMargin>{
  return {...row,coverage:'INVALID_FINANCIAL_EVIDENCE',
    netRevenueMinor:null,originalPhysicalCogsMinor:null,
    recoveredPhysicalCogsMinor:null,netPhysicalCogsMinor:null,
    grossMarginMinor:null,grossMarginRateBps:null,netProfitMinor:null};
}
