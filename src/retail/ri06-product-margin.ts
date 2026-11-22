import type {verifiedGrossMargin} from './ri06-verified-gross-margin.js';

/**
 * G14 invoice-line-to-product revenue/cost allocation for read-only reporting.
 * It reuses the existing tracked-order discount rule: proportional integer
 * division by original gross, with the ordered final line taking the remainder.
 * It NEVER creates evidence: the caller must first obtain an invoice-level
 * KNOWN result from source-verified RI-06.
 */
export type VerifiedInvoiceMargin=ReturnType<typeof verifiedGrossMargin>;
export type ProductMarginLineSource=Readonly<{
  invoiceLineId:string;
  lineNo:number;
  productId:string|null;
  description:string;
  originalLineGrossMinor:string;
  partialReturnCreditMinor:string;
  verifiedSaleCogsMinor:string;
  verifiedRecoveredCogsMinor:string;
}>;
export type ProductMarginInvoiceSource=Readonly<{
  invoiceTotalMinor:string;
  invoiceDiscountMinor:string;
  invoiceTaxMinor:string;
  invoiceReturnCreditMinor:string;
  invoiceMargin:VerifiedInvoiceMargin;
  verifiedFullImmediateRefund?:boolean;
  lines:readonly ProductMarginLineSource[];
}>;
export type AllocatedProductMargin=Readonly<{
  productId:string;
  historicalLineDescription:string;
  lineCount:number;
  netRevenueMinor:string;
  netPhysicalCogsMinor:string;
  grossMarginMinor:string;
}>;
export type ProductMarginResult=
  | {coverage:'KNOWN';products:AllocatedProductMargin[];lineCount:number}
  | {coverage:'UNKNOWN';reason:string;products:[];lineCount:number};

const MAX=9007199254740991n;
const minor=(value:string):bigint=>{
  if(!/^(0|[1-9]\d*)$/.test(value))throw Error('INVALID_MINOR');
  const v=BigInt(value);
  if(v>MAX)throw Error('MINOR_OVERFLOW');
  return v;
};
const unverified=(reason:string,lineCount:number):ProductMarginResult=>
  ({coverage:'UNKNOWN',reason,products:[],lineCount});

/**
 * All-or-nothing at original invoice granularity. A missing cost, unmatched
 * per-line credit, mutable/disputed line or impossible product split must never
 * become a known product margin or a synthetic zero-cost sale.
 */
export function allocateVerifiedProductMargin(
  source:ProductMarginInvoiceSource):ProductMarginResult{
  const {invoiceMargin:invoice,lines}=source;
  if(invoice.coverage!=='KNOWN')
    return unverified(invoice.coverage,lines.length);
  if(!lines.length||lines.length>5000)
    return unverified('INVALID_LINE_SCOPE',lines.length);
  try{
    const total=minor(source.invoiceTotalMinor);
    const discount=minor(source.invoiceDiscountMinor);
    const tax=minor(source.invoiceTaxMinor);
    const credited=minor(source.invoiceReturnCreditMinor);
    if(tax>0n&&credited>0n)
      return unverified('TAX_RETURN_ALLOCATION_UNVERIFIED',lines.length);
    if(total<tax||total<credited||tax+credited>total)
      return unverified('INVALID_INVOICE_TOTAL',lines.length);

    const sorted=[...lines].sort((a,b)=>a.lineNo-b.lineNo||
      (a.invoiceLineId<b.invoiceLineId?-1:a.invoiceLineId>b.invoiceLineId?1:0));
    const unique=new Set<string>();
    let gross=0n,sold=0n,recovered=0n,priorCredit=0n;
    const amounts=sorted.map(line=>{
      if(!line.productId||!line.productId.trim()||!line.invoiceLineId||
        unique.has(line.invoiceLineId)||!Number.isSafeInteger(line.lineNo)||
        line.lineNo<0||typeof line.description!=='string')
        throw Error('INVALID_LINE_IDENTITY');
      unique.add(line.invoiceLineId);
      const original=minor(line.originalLineGrossMinor);
      const credit=minor(line.partialReturnCreditMinor);
      const sale=minor(line.verifiedSaleCogsMinor);
      const returned=minor(line.verifiedRecoveredCogsMinor);
      if(returned>sale)throw Error('LINE_COST_OVER_RECOVERY');
      gross+=original;sold+=sale;recovered+=returned;priorCredit+=credit;
      return {line,original,credit,sale,returned};
    });
    if(gross===0n||discount>gross||gross-discount+tax!==total)
      throw Error('GROSS_DISCOUNT_TAX_MISMATCH');
    const fullRefund=source.verifiedFullImmediateRefund===true&&invoice.status==='REFUNDED'&&tax===0n&&credited===total&&priorCredit===0n;
    if(!fullRefund&&priorCredit!==credited)
      throw Error('LINE_CREDIT_MISMATCH');
    const subtotal=gross-discount;
    const netRevenue=subtotal-credited;
    const physicalCogs=sold-recovered;
    if(invoice.netRevenueMinor===null||invoice.netPhysicalCogsMinor===null||
       invoice.grossMarginMinor===null||minor(invoice.netRevenueMinor)!==netRevenue||
       minor(invoice.netPhysicalCogsMinor)!==physicalCogs||
       BigInt(invoice.grossMarginMinor)!==netRevenue-physicalCogs)
      throw Error('INVOICE_TOTAL_MISMATCH');

    let allocated=0n,returnTotal=0n;
    const products=new Map<string,{
      productId:string;historicalLineDescription:string;lineCount:number;
      revenue:bigint;cogs:bigint
    }>();
    amounts.forEach(({line,original,credit,sale,returned},index)=>{
      const lineNet=index===amounts.length-1
        ?subtotal-allocated:original*subtotal/gross;
      allocated+=lineNet;
      if(lineNet>original)throw Error('LINE_DISCOUNT_OVER_ALLOCATION');
      const exactCredit=fullRefund?lineNet:credit;
      if(exactCredit>lineNet)throw Error('LINE_CREDIT_EXCEEDS_DISCOUNTED_SHARE');
      returnTotal+=exactCredit;
      const p=products.get(line.productId!)??{
        productId:line.productId!,historicalLineDescription:line.description,
        lineCount:0,revenue:0n,cogs:0n
      };
      p.lineCount++;
      p.revenue+=lineNet-exactCredit;
      p.cogs+=sale-returned;
      products.set(line.productId!,p);
    });
    if(allocated!==subtotal||returnTotal!==credited)
      throw Error('ALLOCATION_REMAINDER_MISMATCH');
    let checkRevenue=0n,checkCogs=0n;
    const output=[...products.values()].map(p=>{
      checkRevenue+=p.revenue;checkCogs+=p.cogs;
      return {
        productId:p.productId,historicalLineDescription:p.historicalLineDescription,
        lineCount:p.lineCount,netRevenueMinor:p.revenue.toString(),
        netPhysicalCogsMinor:p.cogs.toString(),
        grossMarginMinor:(p.revenue-p.cogs).toString()
      };
    });
    if(checkRevenue!==netRevenue||checkCogs!==physicalCogs)
      throw Error('PRODUCT_SUM_MISMATCH');
    return {coverage:'KNOWN',products:output,lineCount:lines.length};
  }catch(error){
    return unverified(error instanceof Error?error.message:'INVALID_FINANCIAL_EVIDENCE',
      lines.length);
  }
}

/**
 * Exact product drilldown for VERIFIED invoices on this one bounded page.
 * It is intentionally neither an all-pages total nor a 30/60/90 comparison.
 * Omitted unknown invoices cannot turn into zero-COGS product sales.
 */
export function summarizeVerifiedProductsOnPage(
  groups:readonly (readonly AllocatedProductMargin[])[],
  expected:{netRevenueMinor:string;netPhysicalCogsMinor:string;grossMarginMinor:string}){
  if(groups.length>25)throw Error('RI06_PRODUCT_PAGE_TOO_LARGE');
  const totals=new Map<string,{productId:string;historicalLineDescription:string;
    lineCount:number;revenue:bigint;cogs:bigint}>();
  let sumRevenue=0n,sumCogs=0n;
  for(const group of groups){
    for(const p of group){
      if(!p.productId||!Number.isSafeInteger(p.lineCount)||p.lineCount<1)
        throw Error('RI06_INVALID_PRODUCT_ENTRY');
      const revenue=minor(p.netRevenueMinor);
      const cogs=minor(p.netPhysicalCogsMinor);
      if(BigInt(p.grossMarginMinor)!==revenue-cogs)
        throw Error('RI06_PRODUCT_MARGIN_MISMATCH');
      sumRevenue+=revenue;sumCogs+=cogs;
      const old=totals.get(p.productId)??{
        productId:p.productId,historicalLineDescription:p.historicalLineDescription,
        lineCount:0,revenue:0n,cogs:0n};
      old.lineCount+=p.lineCount;old.revenue+=revenue;old.cogs+=cogs;
      totals.set(p.productId,old);
    }
  }
  if(sumRevenue!==BigInt(expected.netRevenueMinor)||
     sumCogs!==BigInt(expected.netPhysicalCogsMinor)||
     sumRevenue-sumCogs!==BigInt(expected.grossMarginMinor))
    throw Error('RI06_PRODUCT_PAGE_RECONCILIATION_MISMATCH');
  const all=[...totals.values()].sort((a,b)=>
    a.revenue>b.revenue?-1:a.revenue<b.revenue?1:
      a.productId<b.productId?-1:a.productId>b.productId?1:0);
  return {
    productCountOnPage:all.length,
    productPreviewTruncated:all.length>50,
    productMarginsOnPage:all.slice(0,50).map(p=>({
      productId:p.productId,historicalLineDescription:p.historicalLineDescription,
      lineCount:p.lineCount,netRevenueMinor:p.revenue.toString(),
      netPhysicalCogsMinor:p.cogs.toString(),
      grossMarginMinor:(p.revenue-p.cogs).toString()
    })),
    productCoverageBasis:'VERIFIED_INVOICES_CURRENT_PAGE_ONLY' as const
  };
}
