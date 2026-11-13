/**
 * Client-side boundary check for G14's read-only finance comparison response.
 *
 * The authoritative profit calculation stays on the Fastify server. This
 * contract is a second fail-closed defence against stale, partial, malformed
 * or internally contradictory financial JSON before rendering React money.
 * It NEVER creates a margin, changes SQL, or guesses an UNKNOWN cost.
 */
import {RI06_COMPARISON_SCAN_LIMIT} from '../../shared/ri06-comparison-contract.js';

export type ComparisonPeriod=Readonly<{
  period:'CURRENT'|'PREVIOUS';days:30|60|90;
  invoices:number;verifiedInvoices:number;unknownInvoices:number;
  unknownReasons:Record<string,number>;
  coverage:'COMPLETE'|'INCOMPLETE_UNKNOWN';
  verifiedOnlyRevenueMinor:string;verifiedOnlyCogsMinor:string;
  verifiedOnlyGrossMarginMinor:string;
  fullPeriodGrossMarginMinor:string|null;
}>;
export type ComparisonEntry=Readonly<{
  days:30|60|90;current:ComparisonPeriod;previous:ComparisonPeriod;
  verifiedGrossMarginChangeMinor:string|null;
  grossMarginChangeBps:string|null;
  comparisonAvailability:'VERIFIED_BOTH'|'UNKNOWN_COVERAGE'|'NONPOSITIVE_PRIOR_BASE';
}>;
type Common=Readonly<{
  asOf:string;asOfDhakaDate:string;totalInvoices:string;scanLimit:typeof RI06_COMPARISON_SCAN_LIMIT;
  auditedNetProfit:false;
}>;
export type ComparisonSnapshot=
  | (Common&Readonly<{reportState:'TOO_LARGE';comparisons:null;
      monetaryTotalsAvailable:false;scannedInvoices?:never}>)
  | (Common&Readonly<{reportState:'COMPLETE_SCAN';comparisons:ComparisonEntry[];
      monetaryTotalsAvailable:true;scannedInvoices:number;
      shopScope:'CURRENT_AUTHORIZED_SHOP';periodBasis:'INVOICE_ISSUED_AT_DHAKA_DAY';
      returnBasis:'LIFETIME_RECORDED_AS_OF_SNAPSHOT';
      historicalMonthEndSnapshot:false;collectionIncluded:false}>);

const MAX_SCAN=BigInt(RI06_COMPARISON_SCAN_LIMIT);
const unsigned=/^(0|[1-9]\d*)$/;
const signed=/^(0|[1-9]\d*|-[1-9]\d*)$/;
const missingReasons=new Set([
  'VOID_OR_REFUNDED','NO_LINES','UNTRACKED_ITEM','PENDING_DELIVERY',
  'MISSING_SALE_COGS','MISSING_RETURN_COGS',
  'TAX_RETURN_ALLOCATION_UNVERIFIED','INVALID_FINANCIAL_EVIDENCE'
]);
const object=(v:unknown):v is Record<string,unknown> =>
  v!==null&&typeof v==='object'&&!Array.isArray(v);
const integer=(v:unknown):v is number=>typeof v==='number'&&
  Number.isSafeInteger(v)&&v>=0;
const amount=(v:unknown,negative=false):v is string=>
  typeof v==='string'&&(negative?signed:unsigned).test(v);
const dhakaDay=(v:string)=>{
  const d=new Date(v);
  if(!Number.isFinite(d.getTime()))return null;
  const pieces=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{
    timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit'
  }).formatToParts(d).map(p=>[p.type,p.value]));
  return pieces.year+'-'+pieces.month+'-'+pieces.day;
};
function validatedPeriod(v:unknown,kind:'CURRENT'|'PREVIOUS',days:30|60|90,
  upper:number):v is ComparisonPeriod{
  if(!object(v)||v.period!==kind||v.days!==days||
      !integer(v.invoices)||!integer(v.verifiedInvoices)||
      !integer(v.unknownInvoices)||v.invoices>upper||
      v.verifiedInvoices+v.unknownInvoices!==v.invoices||
      !object(v.unknownReasons))return false;
  let unknown=0;
  for(const [reason,count] of Object.entries(v.unknownReasons)){
    if(!missingReasons.has(reason)||!integer(count)||count<1)return false;
    unknown+=count;
  }
  if(unknown!==v.unknownInvoices)return false;
  if(!amount(v.verifiedOnlyRevenueMinor)||
      !amount(v.verifiedOnlyCogsMinor)||
      !amount(v.verifiedOnlyGrossMarginMinor,true))return false;
  const revenue=BigInt(v.verifiedOnlyRevenueMinor);
  const cogs=BigInt(v.verifiedOnlyCogsMinor);
  const margin=BigInt(v.verifiedOnlyGrossMarginMinor);
  if(revenue-cogs!==margin)return false;
  if(unknown>0)return v.coverage==='INCOMPLETE_UNKNOWN'&&
    v.fullPeriodGrossMarginMinor===null;
  return v.coverage==='COMPLETE'&&
    amount(v.fullPeriodGrossMarginMinor,true)&&
    BigInt(v.fullPeriodGrossMarginMinor)===margin;
}
function validatedEntry(v:unknown,days:30|60|90,upper:number):v is ComparisonEntry{
  if(!object(v)||v.days!==days||
    !validatedPeriod(v.current,'CURRENT',days,upper)||
    !validatedPeriod(v.previous,'PREVIOUS',days,upper)||
    v.current.invoices+v.previous.invoices>upper)return false;
  const current=v.current.fullPeriodGrossMarginMinor;
  const previous=v.previous.fullPeriodGrossMarginMinor;
  if(current===null||previous===null)
    return v.comparisonAvailability==='UNKNOWN_COVERAGE'&&
      v.verifiedGrossMarginChangeMinor===null&&v.grossMarginChangeBps===null;
  if(!amount(v.verifiedGrossMarginChangeMinor,true))return false;
  const delta=BigInt(current)-BigInt(previous),prev=BigInt(previous);
  if(BigInt(v.verifiedGrossMarginChangeMinor)!==delta)return false;
  if(prev<=0n)
    return v.comparisonAvailability==='NONPOSITIVE_PRIOR_BASE'&&
      v.grossMarginChangeBps===null;
  return v.comparisonAvailability==='VERIFIED_BOTH'&&
    amount(v.grossMarginChangeBps,true)&&
    BigInt(v.grossMarginChangeBps)===delta*10000n/prev;
}
export function isVerifiedMarginComparisonSnapshot(
  value:unknown):value is ComparisonSnapshot{
  if(!object(value)||value.auditedNetProfit!==false||
    value.auditNetProfit===true||
    (value.netProfitMinor!==undefined&&value.netProfitMinor!==null)||
    value.scanLimit!==RI06_COMPARISON_SCAN_LIMIT||!amount(value.totalInvoices)||
    typeof value.asOf!=='string'||typeof value.asOfDhakaDate!=='string'||
    dhakaDay(value.asOf)!==value.asOfDhakaDate)return false;
  const total=BigInt(value.totalInvoices);
  if(value.reportState==='TOO_LARGE')
    return total>MAX_SCAN&&value.comparisons===null&&
      value.monetaryTotalsAvailable===false&&value.scannedInvoices===undefined;
  if(value.reportState!=='COMPLETE_SCAN'||total>MAX_SCAN||
    !integer(value.scannedInvoices)||BigInt(value.scannedInvoices)!==total||
    value.monetaryTotalsAvailable!==true||
    value.shopScope!=='CURRENT_AUTHORIZED_SHOP'||
    value.periodBasis!=='INVOICE_ISSUED_AT_DHAKA_DAY'||
    value.returnBasis!=='LIFETIME_RECORDED_AS_OF_SNAPSHOT'||
    value.historicalMonthEndSnapshot!==false||
    value.collectionIncluded!==false||
    !Array.isArray(value.comparisons)||value.comparisons.length!==3)
    return false;
  const n=Number(total);
  const days=[30,60,90] as const;
  if(!value.comparisons.every((entry,i)=>validatedEntry(entry,days[i],n)))
    return false;
  // At 90 days the two disjoint periods cover the WHOLE 180-day scan.
  const [c30,c60,c90]=value.comparisons as ComparisonEntry[];
  if(c90.current.invoices+c90.previous.invoices!==n)return false;
  // 30 current and immediately preceding 30 exactly partition current 60.
  if(c30.current.invoices+c30.previous.invoices!==c60.current.invoices||
     c30.current.verifiedInvoices+c30.previous.verifiedInvoices!==
       c60.current.verifiedInvoices||
     c30.current.unknownInvoices+c30.previous.unknownInvoices!==
       c60.current.unknownInvoices)return false;
  for(const key of ['verifiedOnlyRevenueMinor','verifiedOnlyCogsMinor',
    'verifiedOnlyGrossMarginMinor'] as const){
    if(BigInt(c30.current[key])+BigInt(c30.previous[key])!==
       BigInt(c60.current[key]))return false;
  }
  return true;
}
