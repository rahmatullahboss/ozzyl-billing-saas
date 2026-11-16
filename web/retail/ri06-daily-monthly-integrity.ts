/** Defensive browser boundary for immutable RI06 daily/monthly source-backed
 * gross margin snapshots. Any contradictory money/count/date fails closed.
 * This never computes or posts financial source evidence. */
import {RI06_COMPARISON_SCAN_LIMIT} from '../../shared/ri06-comparison-contract.js';

export type MarginBucket=Readonly<{
  period:string;invoices:number;verifiedInvoices:number;unknownInvoices:number;
  unknownReasons:Record<string,number>;coverage:'COMPLETE'|'INCOMPLETE_UNKNOWN';
  verifiedOnlyRevenueMinor:string;verifiedOnlyCogsMinor:string;
  verifiedOnlyGrossMarginMinor:string;
  fullPeriodNetRevenueMinor:string|null;
  fullPeriodNetPhysicalCogsMinor:string|null;
  fullPeriodGrossMarginMinor:string|null;
}>;
type Common=Readonly<{
  reportState:'COMPLETE_SCAN'|'TOO_LARGE';asOf:string;asOfDhakaDate:string;
  totalInvoices:string;scanLimit:typeof RI06_COMPARISON_SCAN_LIMIT;
  windowDays:30|60|90|180;collectionIncluded:false;auditedNetProfit:false;
  netProfitMinor:null;monetaryTotalsAvailable:boolean
}>;
export type DailyMonthlySnapshot=
  | Common&Readonly<{reportState:'TOO_LARGE';monetaryTotalsAvailable:false;
      periodTotals:null;daily:null;monthly:null}>
  | Common&Readonly<{reportState:'COMPLETE_SCAN';monetaryTotalsAvailable:true;
      scannedInvoices:number;from:string;to:string;
      scannedSourceBasis:'LATEST_180_DAYS';groupBasis:'INVOICE_ISSUED_AT_DHAKA_DAY';
      returnBasis:'LIFETIME_RECORDED_AS_OF_SNAPSHOT';
      historicalMonthEndSnapshot:false;
      exportBasis:'VERIFIED_ONLY_WITH_UNKNOWN_COVERAGE';
      periodTotals:MarginBucket;daily:MarginBucket[];monthly:MarginBucket[]}>;

const unsigned=/^(0|[1-9]\d*)$/;
const signed=/^(0|[1-9]\d*|-[1-9]\d*)$/;
const reasons=new Set([
  'VOID_OR_REFUNDED','NO_LINES','UNTRACKED_ITEM','PENDING_DELIVERY',
  'MISSING_SALE_COGS','MISSING_RETURN_COGS',
  'TAX_RETURN_ALLOCATION_UNVERIFIED','INVALID_FINANCIAL_EVIDENCE'
]);
const object=(x:unknown):x is Record<string,unknown> =>
  x!==null&&typeof x==='object'&&!Array.isArray(x);
const integer=(n:unknown):n is number=>typeof n==='number'&&
  Number.isSafeInteger(n)&&n>=0;
const money=(s:unknown,allowNegative=false):s is string=>
  typeof s==='string'&&(allowNegative?signed:unsigned).test(s);
const localDay=(value:string):string|null=>{
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))return null;
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{
    year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Dhaka'
  }).formatToParts(date).map(p=>[p.type,p.value]));
  return parts.year+'-'+parts.month+'-'+parts.day;
};
const epoch=(value:string):number|null=>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
  const n=Date.parse(value+'T00:00:00.000Z');
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===value?n:null;
};
function validBucket(value:unknown,upper:number):value is MarginBucket{
  if(!object(value)||typeof value.period!=='string'||
    !integer(value.invoices)||!integer(value.verifiedInvoices)||
    !integer(value.unknownInvoices)||value.invoices>upper||
    value.invoices!==value.verifiedInvoices+value.unknownInvoices||
    !object(value.unknownReasons)||
    !money(value.verifiedOnlyRevenueMinor)||
    !money(value.verifiedOnlyCogsMinor)||
    !money(value.verifiedOnlyGrossMarginMinor,true))return false;
  let reasonsTotal=0;
  for(const [reason,n] of Object.entries(value.unknownReasons)){
    if(!reasons.has(reason)||!integer(n)||n===0)return false;
    reasonsTotal+=n;
  }
  if(reasonsTotal!==value.unknownInvoices)return false;
  const revenue=BigInt(value.verifiedOnlyRevenueMinor),
    cogs=BigInt(value.verifiedOnlyCogsMinor),
    gross=BigInt(value.verifiedOnlyGrossMarginMinor);
  if(revenue-cogs!==gross)return false;
  if(value.unknownInvoices>0)
    return value.coverage==='INCOMPLETE_UNKNOWN'&&
      value.fullPeriodNetRevenueMinor===null&&
      value.fullPeriodNetPhysicalCogsMinor===null&&
      value.fullPeriodGrossMarginMinor===null;
  return value.coverage==='COMPLETE'&&
    money(value.fullPeriodNetRevenueMinor)&&
    money(value.fullPeriodNetPhysicalCogsMinor)&&
    money(value.fullPeriodGrossMarginMinor,true)&&
    BigInt(value.fullPeriodNetRevenueMinor)===revenue&&
    BigInt(value.fullPeriodNetPhysicalCogsMinor)===cogs&&
    BigInt(value.fullPeriodGrossMarginMinor)===gross;
}
export function isVerifiedDailyMonthlyReport(v:unknown):v is DailyMonthlySnapshot{
  if(!object(v)||v.auditedNetProfit!==false||v.netProfitMinor!==null||
    v.collectionIncluded!==false||v.scanLimit!==RI06_COMPARISON_SCAN_LIMIT||
    !money(v.totalInvoices)||typeof v.asOf!=='string'||
    typeof v.asOfDhakaDate!=='string'||localDay(v.asOf)!==v.asOfDhakaDate||
    ![30,60,90,180].includes(v.windowDays as number))return false;
  const sourceCount=BigInt(v.totalInvoices);
  if(v.reportState==='TOO_LARGE')
    return sourceCount>BigInt(RI06_COMPARISON_SCAN_LIMIT)&&
      v.monetaryTotalsAvailable===false&&v.periodTotals===null&&
      v.daily===null&&v.monthly===null;
  if(v.reportState!=='COMPLETE_SCAN'||v.monetaryTotalsAvailable!==true||
    sourceCount>BigInt(RI06_COMPARISON_SCAN_LIMIT)||
    !integer(v.scannedInvoices)||BigInt(v.scannedInvoices)!==sourceCount||
    typeof v.from!=='string'||v.to!==v.asOfDhakaDate||
    v.scannedSourceBasis!=='LATEST_180_DAYS'||
    v.groupBasis!=='INVOICE_ISSUED_AT_DHAKA_DAY'||
    v.returnBasis!=='LIFETIME_RECORDED_AS_OF_SNAPSHOT'||
    v.historicalMonthEndSnapshot!==false||
    v.exportBasis!=='VERIFIED_ONLY_WITH_UNKNOWN_COVERAGE'||
    !Array.isArray(v.daily)||!Array.isArray(v.monthly)||
    v.daily.length>180||v.monthly.length>7||
    !validBucket(v.periodTotals,v.scannedInvoices))return false;
  const end=epoch(v.asOfDhakaDate),start=epoch(v.from);
  if(end===null||start===null||end-start!==(Number(v.windowDays)-1)*86400000||
    v.periodTotals.period!==v.from+'..'+v.to)return false;
  for(const [rows,kind] of [[v.daily,'DAILY'],[v.monthly,'MONTHLY']] as const){
    const seen=new Set<string>();
    let prev='',invoiceTotal=0,verifiedTotal=0,unknownTotal=0,
      sumRevenue=0n,sumCogs=0n,sumMargin=0n;
    const unknownReasons:Record<string,number>={};
    for(const row of rows){
      if(!validBucket(row,v.scannedInvoices)||row.period<=prev||
         seen.has(row.period))return false;
      prev=row.period;seen.add(row.period);
      if(kind==='DAILY'){
        const day=epoch(row.period);
        if(day===null||day<start||day>end)return false;
      }else{
        if(!/^\d{4}-\d{2}$/.test(row.period))return false;
        const monthStart=epoch(row.period+'-01');
        if(monthStart===null||monthStart>end||
           // The selected window may begin mid-month.
           monthStart+31*86_400_000<=start)return false;
      }
      invoiceTotal+=row.invoices;verifiedTotal+=row.verifiedInvoices;
      unknownTotal+=row.unknownInvoices;
      sumRevenue+=BigInt(row.verifiedOnlyRevenueMinor);
      sumCogs+=BigInt(row.verifiedOnlyCogsMinor);
      sumMargin+=BigInt(row.verifiedOnlyGrossMarginMinor);
      for(const [reason,n] of Object.entries(row.unknownReasons))
        unknownReasons[reason]=(unknownReasons[reason]??0)+n;
    }
    const t=v.periodTotals;
    if(invoiceTotal!==t.invoices||verifiedTotal!==t.verifiedInvoices||
       unknownTotal!==t.unknownInvoices||
       sumRevenue!==BigInt(t.verifiedOnlyRevenueMinor)||
       sumCogs!==BigInt(t.verifiedOnlyCogsMinor)||
       sumMargin!==BigInt(t.verifiedOnlyGrossMarginMinor)||
       Object.keys(unknownReasons).length!==Object.keys(t.unknownReasons).length||
       Object.entries(t.unknownReasons).some(([reason,n])=>unknownReasons[reason]!==n))
      return false;
  }
  // Cross-granularity parity: a misplaced/forged daily calendar key cannot
  // keep the global totals intact while drifting into another month.
  const byMonth=new Map<string,{
    invoices:number;verifiedInvoices:number;unknownInvoices:number;
    revenue:bigint;cogs:bigint;margin:bigint;reasons:Record<string,number>
  }>();
  for(const day of v.daily){
    if(!validBucket(day,v.scannedInvoices))return false;
    const key=day.period.slice(0,7);
    const bucket=byMonth.get(key)??{
      invoices:0,verifiedInvoices:0,unknownInvoices:0,
      revenue:0n,cogs:0n,margin:0n,reasons:{}
    };
    bucket.invoices+=day.invoices;
    bucket.verifiedInvoices+=day.verifiedInvoices;
    bucket.unknownInvoices+=day.unknownInvoices;
    bucket.revenue+=BigInt(day.verifiedOnlyRevenueMinor);
    bucket.cogs+=BigInt(day.verifiedOnlyCogsMinor);
    bucket.margin+=BigInt(day.verifiedOnlyGrossMarginMinor);
    for(const [reason,n] of Object.entries(day.unknownReasons))
      bucket.reasons[reason]=(bucket.reasons[reason]??0)+n;
    byMonth.set(key,bucket);
  }
  if(byMonth.size!==v.monthly.length)return false;
  for(const month of v.monthly){
    if(!validBucket(month,v.scannedInvoices))return false;
    const exact=byMonth.get(month.period);
    if(!exact||exact.invoices!==month.invoices||
      exact.verifiedInvoices!==month.verifiedInvoices||
      exact.unknownInvoices!==month.unknownInvoices||
      exact.revenue!==BigInt(month.verifiedOnlyRevenueMinor)||
      exact.cogs!==BigInt(month.verifiedOnlyCogsMinor)||
      exact.margin!==BigInt(month.verifiedOnlyGrossMarginMinor)||
      Object.keys(exact.reasons).length!==Object.keys(month.unknownReasons).length||
      Object.entries(month.unknownReasons).some(([reason,n])=>exact.reasons[reason]!==n))
      return false;
  }
  return true;
}
