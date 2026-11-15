import type {PoolClient} from 'pg';
import {scanVerifiedMarginSourceRows,summarizeG14Compare180Days,type ValidatedRow} from './ri06-period-comparison.js';

export type MarginBucketWindow=30|60|90|180;
export type DailyMonthlyMarginRow=ValidatedRow;
export type MarginReportBucket=Readonly<{
  period:string;invoices:number;verifiedInvoices:number;unknownInvoices:number;
  unknownReasons:Record<string,number>;
  verifiedOnlyRevenueMinor:string;verifiedOnlyCogsMinor:string;
  verifiedOnlyGrossMarginMinor:string;
  fullPeriodNetRevenueMinor:string|null;fullPeriodNetPhysicalCogsMinor:string|null;
  fullPeriodGrossMarginMinor:string|null;
  coverage:'COMPLETE'|'INCOMPLETE_UNKNOWN';
}>;

const numberPattern=/^(0|[1-9][0-9]*)$/;
const signedPattern=/^(0|-[1-9][0-9]*|[1-9][0-9]*)$/;
const localFormatter=new Intl.DateTimeFormat('en-GB',{
  timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit'
});
const dateKey=(value:string):string=>{
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))throw Error('RI06_INVALID_INVOICE_DATE');
  const parts=Object.fromEntries(localFormatter.formatToParts(date).map(x=>[x.type,x.value]));
  return parts.year+'-'+parts.month+'-'+parts.day;
};
const calendarDate=(day:string):number=>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error('RI06_INVALID_DHAKA_DATE');
  const date=Date.parse(day+'T00:00:00.000Z');
  if(!Number.isFinite(date)||new Date(date).toISOString().slice(0,10)!==day)
    throw Error('RI06_INVALID_DHAKA_DATE');
  return date;
};
const toDay=(epoch:number):string=>new Date(epoch).toISOString().slice(0,10);
type WorkingBucket={invoices:number;verifiedInvoices:number;unknownInvoices:number;
 unknownReasons:Record<string,number>;revenue:bigint;cogs:bigint;margin:bigint};
const fresh=():WorkingBucket=>({
  invoices:0,verifiedInvoices:0,unknownInvoices:0,unknownReasons:{},
  revenue:0n,cogs:0n,margin:0n
});
const add=(bucket:WorkingBucket,row:DailyMonthlyMarginRow):void=>{
  bucket.invoices++;
  if(row.coverage!=='KNOWN'){
    if(row.netRevenueMinor!==null||row.netPhysicalCogsMinor!==null||
       row.grossMarginMinor!==null)throw Error('RI06_UNKNOWN_WITH_MONEY');
    bucket.unknownInvoices++;
    bucket.unknownReasons[row.coverage]=(bucket.unknownReasons[row.coverage]??0)+1;
    return;
  }
  const revenue=row.netRevenueMinor,cogs=row.netPhysicalCogsMinor,
    margin=row.grossMarginMinor;
  if(revenue===null||cogs===null||margin===null||
    !numberPattern.test(revenue)||!numberPattern.test(cogs)||
    !signedPattern.test(margin))throw Error('RI06_UNKNOWN_AMOUNT_MISMATCH');
  const r=BigInt(revenue),c=BigInt(cogs),m=BigInt(margin);
  if(r-c!==m)throw Error('RI06_PERIOD_MARGIN_DRIFT');
  bucket.verifiedInvoices++;
  bucket.revenue+=r;bucket.cogs+=c;bucket.margin+=m;
};
const finish=(period:string,v:WorkingBucket):MarginReportBucket=>{
  if(v.invoices!==v.verifiedInvoices+v.unknownInvoices)
    throw Error('RI06_BUCKET_COUNT_DRIFT');
  const complete=v.unknownInvoices===0;
  return {period,invoices:v.invoices,verifiedInvoices:v.verifiedInvoices,
    unknownInvoices:v.unknownInvoices,unknownReasons:v.unknownReasons,
    verifiedOnlyRevenueMinor:v.revenue.toString(),
    verifiedOnlyCogsMinor:v.cogs.toString(),
    verifiedOnlyGrossMarginMinor:v.margin.toString(),
    fullPeriodNetRevenueMinor:complete?v.revenue.toString():null,
    fullPeriodNetPhysicalCogsMinor:complete?v.cogs.toString():null,
    fullPeriodGrossMarginMinor:complete?v.margin.toString():null,
    coverage:complete?'COMPLETE':'INCOMPLETE_UNKNOWN'};
};

/** Group a SINGLE bounded, immutable, source-verified 180-day snapshot.
 * Incomplete invoice COGS can never be treated as zero at any hierarchy level.
 * Return adjustments use their lifetime recorded value as of the SAME query
 * snapshot; it is not a reconstructed past month-end accounting balance. */
export function summarizeVerifiedDailyMonthly(
  rows:readonly DailyMonthlyMarginRow[],asOfDhakaDate:string,asOf:string,
  windowDays:MarginBucketWindow){
  if(![30,60,90,180].includes(windowDays))
    throw Error('RI06_INVALID_WINDOW');
  // This source validator rejects duplicate identities, future rows,
  // out-of-180-day entries and forged monetary rows before grouping.
  summarizeG14Compare180Days(rows,asOfDhakaDate,asOf);
  const end=calendarDate(asOfDhakaDate);
  const begin=end-(windowDays-1)*86_400_000;
  const daily=new Map<string,WorkingBucket>();
  const monthly=new Map<string,WorkingBucket>();
  const total=fresh();
  for(const row of rows){
    const day=dateKey(row.issuedAt);
    if(calendarDate(day)<begin)continue;
    const month=day.slice(0,7);
    if(!daily.has(day))daily.set(day,fresh());
    if(!monthly.has(month))monthly.set(month,fresh());
    add(daily.get(day)!,row);add(monthly.get(month)!,row);add(total,row);
  }
  const dayRows=[...daily].sort(([a],[b])=>a.localeCompare(b))
    .map(([day,v])=>finish(day,v));
  const monthRows=[...monthly].sort(([a],[b])=>a.localeCompare(b))
    .map(([month,v])=>finish(month,v));
  const totals=finish(toDay(begin)+'..'+asOfDhakaDate,total);
  for(const group of [dayRows,monthRows]){
    const sum=group.reduce((acc,row)=>{
      acc.invoices+=row.invoices;acc.verifiedInvoices+=row.verifiedInvoices;
      acc.unknownInvoices+=row.unknownInvoices;
      acc.revenue+=BigInt(row.verifiedOnlyRevenueMinor);
      acc.cogs+=BigInt(row.verifiedOnlyCogsMinor);
      acc.margin+=BigInt(row.verifiedOnlyGrossMarginMinor);
      return acc;
    },fresh());
    if(sum.invoices!==total.invoices||sum.verifiedInvoices!==total.verifiedInvoices||
       sum.unknownInvoices!==total.unknownInvoices||sum.revenue!==total.revenue||
       sum.cogs!==total.cogs||sum.margin!==total.margin)
      throw Error('RI06_DAILY_MONTHLY_RECONCILIATION_FAILED');
  }
  return {
    reportState:'COMPLETE_SCAN' as const,asOf,asOfDhakaDate,
    from:toDay(begin),to:asOfDhakaDate,windowDays,
    scannedSourceBasis:'LATEST_180_DAYS' as const,
    groupBasis:'INVOICE_ISSUED_AT_DHAKA_DAY' as const,
    returnBasis:'LIFETIME_RECORDED_AS_OF_SNAPSHOT' as const,
    historicalMonthEndSnapshot:false as const,
    collectionIncluded:false as const,auditedNetProfit:false as const,
    netProfitMinor:null as null,
    periodTotals:totals,daily:dayRows,monthly:monthRows,
    exportBasis:'VERIFIED_ONLY_WITH_UNKNOWN_COVERAGE' as const
  };
}

/** Must run inside a SHOP scoped, OWNER-checked, read-only REPEATABLE READ Tx. */
export async function loadVerifiedDailyMonthlyMargins(
  tx:PoolClient,shopId:string,windowDays:MarginBucketWindow){
  const scan=await scanVerifiedMarginSourceRows(tx,shopId);
  if(scan.reportState==='TOO_LARGE')
    return {
      reportState:'TOO_LARGE' as const,asOf:scan.asOf,
      asOfDhakaDate:scan.asOfDhakaDate,windowDays,
      totalInvoices:scan.totalInvoices,scanLimit:scan.scanLimit,
      periodTotals:null,daily:null,monthly:null,
      monetaryTotalsAvailable:false as const,collectionIncluded:false as const,
      auditedNetProfit:false as const,netProfitMinor:null as null
    };
  return {
    ...summarizeVerifiedDailyMonthly(scan.rows,scan.asOfDhakaDate,scan.asOf,windowDays),
    totalInvoices:scan.totalInvoices,scanLimit:scan.scanLimit,
    scannedInvoices:scan.rows.length,monetaryTotalsAvailable:true as const
  };
}

/** Safe CSV for the grouped report: no user fields, untrusted formulas or
 * implied complete-period money when even one invoice has UNKNOWN cost.
 * This is a pure serialization adapter; A00 owns enabling external export. */
export function serializeVerifiedMarginsCsv(
  report:ReturnType<typeof summarizeVerifiedDailyMonthly>,
  granularity:'DAILY'|'MONTHLY'):string{
  const rows=granularity==='DAILY'?report.daily:report.monthly;
  const header=['period','invoice_count','verified_count','unknown_count',
    'coverage','verified_only_revenue_minor','verified_only_cogs_minor',
    'verified_only_gross_margin_minor','complete_gross_margin_minor'];
  return [header.join(','),...rows.map(row=>[
    row.period,row.invoices,row.verifiedInvoices,row.unknownInvoices,row.coverage,
    row.verifiedOnlyRevenueMinor,row.verifiedOnlyCogsMinor,
    row.verifiedOnlyGrossMarginMinor,row.fullPeriodGrossMarginMinor??'UNKNOWN'
  ].join(','))].join('\r\n')+'\r\n';
}
