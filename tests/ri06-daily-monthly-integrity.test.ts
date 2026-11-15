import {test} from 'node:test';
import assert from 'node:assert/strict';
import {summarizeVerifiedDailyMonthly} from '../src/retail/ri06-daily-monthly-service.js';
import {isVerifiedDailyMonthlyReport} from '../web/retail/ri06-daily-monthly-integrity.js';

const asOf='2026-11-15T13:00:00.000Z',dhaka='2026-11-15';
const known=(id:string,issuedAt:string,revenue:string,cogs:string)=>({
  invoiceId:id,issuedAt,coverage:'KNOWN' as const,
  netRevenueMinor:revenue,netPhysicalCogsMinor:cogs,
  grossMarginMinor:(BigInt(revenue)-BigInt(cogs)).toString()
});
const missing=(id:string,issuedAt:string)=>({
  invoiceId:id,issuedAt,coverage:'MISSING_SALE_COGS' as const,
  netRevenueMinor:null,netPhysicalCogsMinor:null,grossMarginMinor:null
});
const rows=[
  known('one','2026-11-15T06:00:00.000Z','1200','500'),
  known('two','2026-10-31T17:59:59.000Z','100','200'),
  missing('three','2026-10-31T18:00:00.000Z')
];
const valid=()=>({
  ...summarizeVerifiedDailyMonthly(rows,dhaka,asOf,90),
  scannedInvoices:3,totalInvoices:'3',scanLimit:1000,monetaryTotalsAvailable:true
});
const mutate=(cb:(x:any)=>void)=>{
  const r=structuredClone(valid());cb(r);
  assert.equal(isVerifiedDailyMonthlyReport(r),false);
};

test('verified daily/monthly report passes defensive web contract',()=>{
  assert.equal(isVerifiedDailyMonthlyReport(valid()),true);
  assert.equal(isVerifiedDailyMonthlyReport({
    ...summarizeVerifiedDailyMonthly([],dhaka,asOf,180),
    totalInvoices:'0',scanLimit:1000,scannedInvoices:0,monetaryTotalsAvailable:true
  }),true);
});
test('client refuses UNKNOWN represented as monetary zero, forged coverage or period totals',()=>{
  mutate(r=>r.periodTotals.fullPeriodGrossMarginMinor='0');
  mutate(r=>r.periodTotals.fullPeriodNetRevenueMinor='0');
  mutate(r=>r.monthly[1].fullPeriodGrossMarginMinor='100');
  mutate(r=>r.periodTotals.verifiedOnlyGrossMarginMinor='999');
  mutate(r=>r.periodTotals.invoices=2);
  mutate(r=>r.monthly[0].invoices=10);
  mutate(r=>r.daily[0].unknownReasons.UNKNOWN=1);
  mutate(r=>r.daily[1].unknownInvoices=0);
});
test('client rejects inconsistent months/days, swapped order and invalid Dhaka windows',()=>{
  mutate(r=>r.daily.reverse());
  mutate(r=>r.monthly.reverse());
  mutate(r=>r.daily[0].period='2026-09-01');
  mutate(r=>r.monthly[0].period='=1+1');
  mutate(r=>r.from='2026-11-01');
  mutate(r=>r.asOfDhakaDate='2026-11-14');
  mutate(r=>r.windowDays=14);
  mutate(r=>r.scannedInvoices=2);
  mutate(r=>r.totalInvoices='4');
});
test('client cannot present nonfinancial partial or overflow as verified',()=>{
  mutate(r=>r.collectionIncluded=true);
  mutate(r=>r.auditedNetProfit=true);
  mutate(r=>r.netProfitMinor='100');
  mutate(r=>r.historicalMonthEndSnapshot=true);
  mutate(r=>r.exportBasis='ALL_LOTS_CERTIFIED');
  mutate(r=>r.monetaryTotalsAvailable=false);
  mutate(r=>r.scanLimit=1500);
  const tooBig={reportState:'TOO_LARGE',asOf,asOfDhakaDate:dhaka,
    windowDays:90,totalInvoices:'1001',scanLimit:1000,
    periodTotals:null,daily:null,monthly:null,
    monetaryTotalsAvailable:false,auditedNetProfit:false,collectionIncluded:false,
    netProfitMinor:null};
  assert.equal(isVerifiedDailyMonthlyReport(tooBig),true);
  assert.equal(isVerifiedDailyMonthlyReport({...tooBig,periodTotals:{}}),false);
  assert.equal(isVerifiedDailyMonthlyReport({...tooBig,totalInvoices:'1000'}),false);
});
