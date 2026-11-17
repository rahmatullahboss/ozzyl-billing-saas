import {makeCsv} from '../../src/csv.js';

type CsvInvoice=Readonly<{
  invoiceId:string;invoiceNumber:string;issuedAt:string;status:string;
  coverage:string;netRevenueMinor:string|null;
  netPhysicalCogsMinor:string|null;grossMarginMinor:string|null;
}>;
type CsvPage=Readonly<{
  shopId:string;windowDays:30|60|90;page:number;limit:number;
  totalInvoices:string;coverageBasis:'CURRENT_PAGE_ONLY';
  unknownInvoicesOnPage:number;invoices:readonly CsvInvoice[];
}>;

/** Only the current authorized and already verified UI page.
 * Never call a page CSV a complete shop/month/period financial export. */
export function verifiedMarginPageCsv(page:CsvPage):string{
  if(page.coverageBasis!=='CURRENT_PAGE_ONLY'||
    !Number.isSafeInteger(page.page)||page.page<1||
    !Number.isSafeInteger(page.limit)||page.limit<1||page.limit>25||
    !/^(0|[1-9]\d*)$/.test(page.totalInvoices)||
    page.invoices.length>page.limit||
    page.unknownInvoicesOnPage!==page.invoices.filter(i=>i.coverage!=='KNOWN').length)
    throw Error('RI06_CSV_PAGE_UNVERIFIED');
  const money=(value:string|null)=>value===null?'UNKNOWN':value;
  for(const row of page.invoices){
    if(row.coverage==='KNOWN'&&
      (row.netRevenueMinor===null||row.netPhysicalCogsMinor===null||
       row.grossMarginMinor===null||
       BigInt(row.netRevenueMinor)-BigInt(row.netPhysicalCogsMinor)!==
          BigInt(row.grossMarginMinor)))
      throw Error('RI06_CSV_MONETARY_INTEGRITY');
    if(row.coverage!=='KNOWN'&&
       (row.netRevenueMinor!==null||row.netPhysicalCogsMinor!==null||
        row.grossMarginMinor!==null))
      throw Error('RI06_CSV_UNKNOWN_WITH_MONEY');
  }
  return makeCsv([
    ['Report','SOURCE_VERIFIED_GROSS_MARGIN_CURRENT_PAGE_ONLY'],
    ['Shop',page.shopId],
    ['Window days',String(page.windowDays)],
    ['Page',String(page.page)],
    ['Invoices in window',page.totalInvoices],
    ['Completeness','NOT_FULL_SHOP_OR_PERIOD'],
    ['Invoice ID','Invoice','Issued at','Status','Cost coverage',
      'Net revenue (poisha)','Net physical COGS (poisha)','Gross margin (poisha)'],
    ...page.invoices.map(row=>[row.invoiceId,row.invoiceNumber,row.issuedAt,row.status,
      row.coverage,money(row.netRevenueMinor),money(row.netPhysicalCogsMinor),
      money(row.grossMarginMinor)])
  ]);
}
