import {test} from 'node:test';
import assert from 'node:assert/strict';
import {summarizeG14Compare180Days} from '../src/retail/ri06-period-comparison.js';
import {isVerifiedMarginComparisonSnapshot} from '../web/retail/ri06-comparison-integrity.js';

const asOf='2026-11-11T12:00:00.000Z',dhaka='2026-11-11';
const invoice=(age:number,id:string,margin:string)=>({
  invoiceId:id,issuedAt:new Date(Date.UTC(2026,10,11-age,6)).toISOString(),
  coverage:'KNOWN' as const,netRevenueMinor:margin,netPhysicalCogsMinor:'0',
  grossMarginMinor:margin
});
const unknown=(age:number,id:string)=>({
  invoiceId:id,issuedAt:new Date(Date.UTC(2026,10,11-age,6)).toISOString(),
  coverage:'MISSING_SALE_COGS' as const,netRevenueMinor:null,
  netPhysicalCogsMinor:null,grossMarginMinor:null
});
function valid(){
  const report=summarizeG14Compare180Days([
    invoice(0,'a','200'),invoice(30,'b','100'),
    invoice(60,'c','400'),invoice(90,'d','250'),
    invoice(120,'e','500'),invoice(179,'f','100')
  ],dhaka,asOf);
  return {...report,totalInvoices:'6',monetaryTotalsAvailable:true};
}
const mutate=(fn:(v:any)=>void)=>{
  const v=structuredClone(valid());
  fn(v);
  assert.equal(isVerifiedMarginComparisonSnapshot(v),false);
};
test('G14 exact server-produced comparison is accepted by defensive UI contract',()=>{
  assert.equal(isVerifiedMarginComparisonSnapshot(valid()),true);
});
test('G14 safe large numeric poisha strings do not rely on JS Number',()=>{
  const huge='9007199254740990';
  const report=summarizeG14Compare180Days([
    invoice(0,'a',huge),invoice(1,'b',huge),invoice(30,'c',huge)
  ],dhaka,asOf);
  assert.equal(isVerifiedMarginComparisonSnapshot({
    ...report,totalInvoices:'3',monetaryTotalsAvailable:true
  }),true);
});
test('G14 actual UNKNOWN makes affected full period unavailable but retains known-only sums',()=>{
  const report=summarizeG14Compare180Days([
    invoice(0,'a','300'),unknown(30,'b'),invoice(60,'c','80')
  ],dhaka,asOf);
  assert.equal(isVerifiedMarginComparisonSnapshot({
    ...report,totalInvoices:'3',monetaryTotalsAvailable:true
  }),true);
});
test('G14 rejects forged current profit, percentage, delta and reason coverage',()=>{
  mutate(v=>v.comparisons[0].current.verifiedOnlyGrossMarginMinor='201');
  mutate(v=>v.comparisons[0].current.fullPeriodGrossMarginMinor='201');
  mutate(v=>v.comparisons[0].grossMarginChangeBps='12345');
  mutate(v=>v.comparisons[0].verifiedGrossMarginChangeMinor='0');
  mutate(v=>v.comparisons[0].current.unknownReasons.MISSING_SALE_COGS=1);
  mutate(v=>v.comparisons[0].current.coverage='INCOMPLETE_UNKNOWN');
});
test('G14 rejects cross-window counts and unverified partial-window totals',()=>{
  mutate(v=>v.comparisons[0].current.invoices=3);
  mutate(v=>v.comparisons[2].previous.invoices=2);
  mutate(v=>v.comparisons[1].current.verifiedOnlyRevenueMinor='400');
  mutate(v=>v.comparisons[0].previous.period='CURRENT');
  mutate(v=>v.comparisons[0].previous.days=60);
  mutate(v=>v.comparisons[0].days=90);
  mutate(v=>v.scannedInvoices=5);
});
test('G14 refuses contradictory status/metadata and malformed money before UI BigInt',()=>{
  mutate(v=>v.auditNetProfit=true);
  mutate(v=>v.auditedNetProfit=true);
  mutate(v=>v.asOfDhakaDate='2026-11-10');
  mutate(v=>v.collectionIncluded=true);
  mutate(v=>v.historicalMonthEndSnapshot=true);
  mutate(v=>v.shopScope='ANY_SHOP');
  mutate(v=>v.comparisons[0].current.fullPeriodGrossMarginMinor='5.5');
  mutate(v=>v.comparisons[0].current.verifiedOnlyCogsMinor=-1);
  mutate(v=>v.comparisons[0].grossMarginChangeBps='NaN');
  mutate(v=>v.comparisons[0].current.invoices=1.5);
});
test('G14 limit overflow is accepted ONLY without financial comparison payload',()=>{
  const tooBig={
    reportState:'TOO_LARGE',asOf,asOfDhakaDate:dhaka,totalInvoices:'1001',
    scanLimit:1000,comparisons:null,monetaryTotalsAvailable:false,
    auditedNetProfit:false
  };
  assert.equal(isVerifiedMarginComparisonSnapshot(tooBig),true);
  assert.equal(isVerifiedMarginComparisonSnapshot({...tooBig,totalInvoices:'1000'}),false);
  assert.equal(isVerifiedMarginComparisonSnapshot({...tooBig,comparisons:[]}),false);
  assert.equal(isVerifiedMarginComparisonSnapshot({...tooBig,scannedInvoices:1000}),false);
  assert.equal(isVerifiedMarginComparisonSnapshot({...tooBig,monetaryTotalsAvailable:true}),false);
});
test('G14 malformed root objects are never interpreted as verified totals',()=>{
  for(const v of [null,false,{},[],{reportState:'COMPLETE_SCAN'},
    {...valid(),comparisons:null},{...valid(),totalInvoices:'0006'}]){
    assert.equal(isVerifiedMarginComparisonSnapshot(v),false);
  }
});
