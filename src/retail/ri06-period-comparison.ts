import type {PoolClient} from 'pg';
import type {verifiedGrossMargin} from './ri06-verified-gross-margin.js';
import {loadVerifiedMarginPage,type MarginScanCursor} from './ri06-verified-margin-service.js';
import {RI06_COMPARISON_SCAN_LIMIT,RI06_COMPARISON_PAGE_SIZE} from '../../shared/ri06-comparison-contract.js';

/** Exact 180-day, owner-only comparison, bounded for predictable DB cost. */
export const G14_MAX_180_DAY_INVOICES=RI06_COMPARISON_SCAN_LIMIT;
const PAGE_SIZE=RI06_COMPARISON_PAGE_SIZE;
type Margin=ReturnType<typeof verifiedGrossMargin>;
export type MarginCompareDays=30|60|90;
export type ValidatedRow=Pick<Margin,'invoiceId'|'issuedAt'|'coverage'|
  'netRevenueMinor'|'netPhysicalCogsMinor'|'grossMarginMinor'>;
const signed=/^(0|-[1-9]\d*|[1-9]\d*)$/;
const unsigned=/^(0|[1-9]\d*)$/;
const parseDate=(s:string):number=>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s))throw Error('RI06_INVALID_DHAKA_DATE');
  const [y,m,d]=s.split('-').map(Number);
  const n=Date.UTC(y,m-1,d);
  if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==s)
    throw Error('RI06_INVALID_DHAKA_DATE');
  return Math.floor(n/86_400_000);
};
const formatter=new Intl.DateTimeFormat('en-GB',{
  year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Dhaka'
});
const localDay=(iso:string):number=>{
  const date=new Date(iso);
  if(!Number.isFinite(date.getTime()))throw Error('RI06_INVALID_INVOICE_DATE');
  const parts=Object.fromEntries(formatter.formatToParts(date).map(p=>[p.type,p.value]));
  return parseDate(parts.year+'-'+parts.month+'-'+parts.day);
};
const money=(value:string|null):bigint=>{
  if(value===null||!unsigned.test(value))throw Error('RI06_UNKNOWN_AMOUNT_MISMATCH');
  return BigInt(value);
};
const gross=(value:string|null):bigint=>{
  if(value===null||!signed.test(value))throw Error('RI06_UNKNOWN_AMOUNT_MISMATCH');
  return BigInt(value);
};

type Period=Readonly<{
  period:'CURRENT'|'PREVIOUS';days:MarginCompareDays;
  invoices:number;verifiedInvoices:number;unknownInvoices:number;
  unknownReasons:Record<string,number>;
  verifiedOnlyRevenueMinor:string;verifiedOnlyCogsMinor:string;
  verifiedOnlyGrossMarginMinor:string;
  fullPeriodGrossMarginMinor:string|null;
  coverage:'COMPLETE'|'INCOMPLETE_UNKNOWN';
}>;
function period(rows:readonly ValidatedRow[],days:MarginCompareDays,
  p:'CURRENT'|'PREVIOUS'):Period{
  let verified=0,unknown=0,revenue=0n,cogs=0n,margin=0n;
  const reasons:Record<string,number>={};
  for(const row of rows){
    if(row.coverage!=='KNOWN'){
      if(row.netRevenueMinor!==null||row.netPhysicalCogsMinor!==null||
         row.grossMarginMinor!==null)throw Error('RI06_UNKNOWN_WITH_MONEY');
      unknown++;reasons[row.coverage]=(reasons[row.coverage]??0)+1;
      continue;
    }
    const r=money(row.netRevenueMinor),c=money(row.netPhysicalCogsMinor),
      m=gross(row.grossMarginMinor);
    if(r-c!==m)throw Error('RI06_PERIOD_MARGIN_DRIFT');
    verified++;revenue+=r;cogs+=c;margin+=m;
  }
  return {
    period:p,days,invoices:rows.length,verifiedInvoices:verified,
    unknownInvoices:unknown,unknownReasons:reasons,
    verifiedOnlyRevenueMinor:revenue.toString(),
    verifiedOnlyCogsMinor:cogs.toString(),
    verifiedOnlyGrossMarginMinor:margin.toString(),
    fullPeriodGrossMarginMinor:unknown===0?margin.toString():null,
    coverage:unknown===0?'COMPLETE':'INCOMPLETE_UNKNOWN'
  };
}
export function summarizeG14Compare180Days(
  rows:readonly ValidatedRow[],asOfDhakaDate:string,asOf:string){
  const asOfDay=parseDate(asOfDhakaDate);
  const asOfEpoch=new Date(asOf).getTime();
  if(!Number.isFinite(asOfEpoch))
    throw Error('RI06_INVALID_SNAPSHOT_TIME');
  if(rows.length>G14_MAX_180_DAY_INVOICES)
    throw Error('RI06_COMPARISON_SCAN_LIMIT');
  const unique=new Set<string>();
  const withAge=rows.map(row=>{
    if(!row.invoiceId||unique.has(row.invoiceId))
      throw Error('RI06_DUPLICATE_INVOICE_SCAN');
    unique.add(row.invoiceId);
    const issuedEpoch=new Date(row.issuedAt).getTime();
    if(!Number.isFinite(issuedEpoch)||issuedEpoch>asOfEpoch)
      throw Error('RI06_FUTURE_INVOICE_SNAPSHOT');
    const age=asOfDay-localDay(row.issuedAt);
    if(age<0||age>=180)throw Error('RI06_OUT_OF_180_DAY_WINDOW');
    return {row,age};
  });
  const comparisons=([30,60,90] as const).map(days=>{
    const current=period(withAge.filter(x=>x.age<days).map(x=>x.row),days,'CURRENT');
    const previous=period(withAge.filter(x=>x.age>=days&&x.age<2*days)
      .map(x=>x.row),days,'PREVIOUS');
    const both=current.fullPeriodGrossMarginMinor!==null&&
      previous.fullPeriodGrossMarginMinor!==null;
    const change=both?BigInt(current.fullPeriodGrossMarginMinor!)-
      BigInt(previous.fullPeriodGrossMarginMinor!):null;
    const previousGross=both?BigInt(previous.fullPeriodGrossMarginMinor!):null;
    const changeBps=change!==null&&previousGross!==null&&previousGross>0n
      ?(change*10000n/previousGross).toString():null;
    return {days,current,previous,
      verifiedGrossMarginChangeMinor:change?.toString()??null,
      grossMarginChangeBps:changeBps,
      comparisonAvailability:!both?'UNKNOWN_COVERAGE':
        previousGross!==null&&previousGross<=0n?'NONPOSITIVE_PRIOR_BASE':
          'VERIFIED_BOTH' as const
    };
  });
  return {
    reportState:'COMPLETE_SCAN' as const,
    asOf,asOfDhakaDate,shopScope:'CURRENT_AUTHORIZED_SHOP' as const,
    periodBasis:'INVOICE_ISSUED_AT_DHAKA_DAY' as const,
    returnBasis:'LIFETIME_RECORDED_AS_OF_SNAPSHOT' as const,
    historicalMonthEndSnapshot:false as const,
    collectionIncluded:false as const,
    auditedNetProfit:false as const,
    scannedInvoices:rows.length,scanLimit:G14_MAX_180_DAY_INVOICES,
    comparisons
  };
}

/** Shared bounded immutable source scan. Caller must enforce OWNER inside a
 * REPEATABLE READ READ ONLY tenant-scoped transaction. Never reuse its rows
 * across requests or report them as a historical month-end snapshot. */
export async function scanVerifiedMarginSourceRows(tx:PoolClient,shopId:string){
  const bound="((transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date" +
    " - 179)::timestamp AT TIME ZONE 'Asia/Dhaka'";
  const upper="(((transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date + 1)" +
    "::timestamp AT TIME ZONE 'Asia/Dhaka')";
  const metadata=await tx.query<{
    as_of:Date|string;as_of_dhaka_date:string;total:string
  }>(
    "SELECT transaction_timestamp() AS as_of,"+
    " (transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date::text AS as_of_dhaka_date,"+
    " (SELECT count(*)::text FROM invoices i WHERE i.shop_id=$1 AND i.created_at>="+bound+
    " AND i.created_at<"+upper+" AND i.created_at<=transaction_timestamp()) AS total",[shopId]);
  if(metadata.rows.length!==1)throw Error('RI06_COMPARISON_SNAPSHOT_MISSING');
  const meta=metadata.rows[0];
  if(!unsigned.test(meta.total))throw Error('RI06_COMPARISON_COUNT_INVALID');
  const total=BigInt(meta.total);
  const asOf=new Date(meta.as_of).toISOString();
  if(total>BigInt(G14_MAX_180_DAY_INVOICES)){
    return {
      reportState:'TOO_LARGE' as const,asOf,asOfDhakaDate:meta.as_of_dhaka_date,
      totalInvoices:meta.total,scanLimit:G14_MAX_180_DAY_INVOICES,
      rows:null as null
    };
  }
  const scanned:ValidatedRow[]=[];
  let cursor:MarginScanCursor|null=null;
  // Each page uses the same transaction-local source snapshot and the
  // descending (created_at,id) cursor. Neither COUNT nor OFFSET is repeated.
  for(let batchNo=1;batchNo<=Math.ceil(Number(total)/PAGE_SIZE);batchNo++){
    const batch=await loadVerifiedMarginPage(tx,shopId,180,1,PAGE_SIZE,{
      totalInvoices:meta.total,cursor
    });
    if(batch.totalInvoices!==meta.total||
       batch.invoices.length!==Math.min(PAGE_SIZE,Number(total)-scanned.length)||
       !('scanCursor' in batch)||!batch.scanCursor)
      throw Error('RI06_COMPARISON_PAGE_DRIFT');
    const next=batch.scanCursor;
    if(cursor){
      const t1=Date.parse(next.issuedAt),t0=Date.parse(cursor.issuedAt);
      if(!Number.isFinite(t1)||t1>t0||
        (t1===t0&&next.invoiceId>=cursor.invoiceId))
        throw Error('RI06_COMPARISON_CURSOR_ORDER');
    }
    scanned.push(...batch.invoices);
    const final=batch.invoices[batch.invoices.length-1];
    if(final.invoiceId!==next.invoiceId||final.issuedAt!==next.issuedAt)
      throw Error('RI06_COMPARISON_CURSOR_DRIFT');
    cursor=next;
  }
  if(scanned.length!==Number(total))throw Error('RI06_COMPARISON_INCOMPLETE_SCAN');
  return {
    reportState:'COMPLETE_SCAN' as const,asOf,asOfDhakaDate:meta.as_of_dhaka_date,
    totalInvoices:meta.total,scanLimit:G14_MAX_180_DAY_INVOICES,rows:scanned
  };
}

/** Existing public comparison contract stays exactly stable across the scan reuse. */
export async function loadVerifiedMarginComparisons(tx:PoolClient,shopId:string){
  const result=await scanVerifiedMarginSourceRows(tx,shopId);
  if(result.reportState==='TOO_LARGE'){
    return {reportState:'TOO_LARGE' as const,asOf:result.asOf,
      asOfDhakaDate:result.asOfDhakaDate,totalInvoices:result.totalInvoices,
      scanLimit:result.scanLimit,comparisons:null,
      monetaryTotalsAvailable:false as const,auditedNetProfit:false as const};
  }
  return {...summarizeG14Compare180Days(result.rows,result.asOfDhakaDate,result.asOf),
    totalInvoices:result.totalInvoices,monetaryTotalsAvailable:true as const};
}
