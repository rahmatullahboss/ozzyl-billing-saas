import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {PoolClient} from 'pg';
import {
  loadVerifiedDailyMonthlyMargins,serializeVerifiedMarginsCsv,
  summarizeVerifiedDailyMonthly,type DailyMonthlyMarginRow
} from '../src/retail/ri06-daily-monthly-service.js';

const asOf='2026-11-15T13:00:00.000Z';
const local='2026-11-15';
function known(invoiceId:string,issuedAt:string,revenue:string,cogs:string):DailyMonthlyMarginRow{
  return {invoiceId,issuedAt,coverage:'KNOWN',
    netRevenueMinor:revenue,netPhysicalCogsMinor:cogs,
    grossMarginMinor:(BigInt(revenue)-BigInt(cogs)).toString()};
}
function unknown(invoiceId:string,issuedAt:string):DailyMonthlyMarginRow{
  return {invoiceId,issuedAt,coverage:'MISSING_SALE_COGS',
    netRevenueMinor:null,netPhysicalCogsMinor:null,grossMarginMinor:null};
}

test('RI06 daily/monthly: Dhaka midnight and month boundary, partial-return historical revenue basis',()=>{
  const report=summarizeVerifiedDailyMonthly([
    known('day15-a','2026-11-14T18:00:00.000Z','100','40'),
    known('day15-b','2026-11-15T10:00:00.000Z','500','100'),
    known('day14','2026-11-14T17:59:59.000Z','70','200'),
    known('oct31','2026-10-31T17:59:59.000Z','400','200'),
    unknown('nov01-missing','2026-10-31T18:00:00.000Z')
  ],local,asOf,30);
  assert.equal(report.reportState,'COMPLETE_SCAN');
  assert.deepEqual(report.daily.map(x=>x.period),
    ['2026-10-31','2026-11-01','2026-11-14','2026-11-15']);
  assert.deepEqual(report.monthly.map(x=>x.period),['2026-10','2026-11']);
  const nov15=report.daily.at(-1)!;
  assert.deepEqual([nov15.invoices,nov15.verifiedInvoices,nov15.fullPeriodGrossMarginMinor],
    [2,2,'460']);
  const nov14=report.daily[2];
  assert.equal(nov14.fullPeriodGrossMarginMinor,'-130','negative margin must never be clipped');
  const oct=report.monthly[0];
  assert.equal(oct.fullPeriodGrossMarginMinor,'200');
  const nov=report.monthly[1];
  assert.equal(nov.unknownInvoices,1);
  assert.equal(nov.verifiedOnlyGrossMarginMinor,'330');
  assert.equal(nov.fullPeriodGrossMarginMinor,null);
  assert.equal(nov.fullPeriodNetRevenueMinor,null);
  assert.equal(report.periodTotals.verifiedOnlyRevenueMinor,'1070');
  assert.equal(report.periodTotals.verifiedOnlyCogsMinor,'540');
  assert.equal(report.periodTotals.verifiedOnlyGrossMarginMinor,'530');
  assert.equal(report.periodTotals.fullPeriodGrossMarginMinor,null);
  assert.equal(report.returnBasis,'LIFETIME_RECORDED_AS_OF_SNAPSHOT');
  assert.equal(report.collectionIncluded,false);
  assert.equal(report.netProfitMinor,null);
  assert.equal(report.historicalMonthEndSnapshot,false);
  const csv=serializeVerifiedMarginsCsv(report,'MONTHLY');
  assert.ok(csv.startsWith('period,invoice_count,verified_count'));
  assert.match(csv,/2026-11,4,3,1,INCOMPLETE_UNKNOWN,670,340,330,UNKNOWN/);
  assert.doesNotMatch(csv,/=HYPERLINK|=cmd|BEGIN:VCARD/);
});
test('RI06 cross-window selection uses 180-day source validation and strictly recent invoices',()=>{
  const older=known('older','2026-09-14T00:00:00.000Z','900','300');
  const newest=known('recent','2026-11-15T08:00:00.000Z','300','100');
  const r30=summarizeVerifiedDailyMonthly([older,newest],local,asOf,30);
  const r90=summarizeVerifiedDailyMonthly([older,newest],local,asOf,90);
  assert.equal(r30.periodTotals.invoices,1);
  assert.equal(r30.periodTotals.fullPeriodGrossMarginMinor,'200');
  assert.equal(r90.periodTotals.invoices,2);
  assert.equal(r90.periodTotals.fullPeriodGrossMarginMinor,'800');
  assert.equal(r90.monthly.length,2);
});
test('RI06 no invoices are complete zero, but unknown cost is not zero',()=>{
  const empty=summarizeVerifiedDailyMonthly([],local,asOf,180);
  assert.equal(empty.periodTotals.fullPeriodGrossMarginMinor,'0');
  assert.deepEqual(empty.daily,[]);
  assert.deepEqual(empty.monthly,[]);
  const missing=summarizeVerifiedDailyMonthly([
    unknown('legacy','2026-11-14T18:00:00.000Z')
  ],local,asOf,30);
  assert.equal(missing.periodTotals.verifiedOnlyGrossMarginMinor,'0');
  assert.equal(missing.periodTotals.fullPeriodGrossMarginMinor,null);
  assert.equal(missing.monthly[0].fullPeriodGrossMarginMinor,null);
});
test('RI06 exact poisha remains BigInt across monthly and daily aggregation',()=>{
  const max='9007199254740990';
  const r=summarizeVerifiedDailyMonthly([
    known('large-a','2026-11-14T18:00:00.000Z',max,'0'),
    known('large-b','2026-11-15T00:00:00.000Z',max,'0')
  ],local,asOf,180);
  assert.equal(r.monthly[0].fullPeriodGrossMarginMinor,'18014398509481980');
  assert.equal(r.periodTotals.fullPeriodGrossMarginMinor,'18014398509481980');
  assert.match(serializeVerifiedMarginsCsv(r,'DAILY'),/18014398509481980/);
});
test('RI06 refuses duplicate/future/invalid cost and corrupt windows before CSV',()=>{
  const row=known('a','2026-11-15T08:00:00.000Z','100','30');
  assert.throws(()=>summarizeVerifiedDailyMonthly([row,row],local,asOf,30),
    /RI06_DUPLICATE_INVOICE_SCAN/);
  assert.throws(()=>summarizeVerifiedDailyMonthly([{...row,issuedAt:'2026-11-16T08:00:00Z'}],
    local,asOf,30),/RI06_FUTURE_INVOICE_SNAPSHOT/);
  assert.throws(()=>summarizeVerifiedDailyMonthly([{...row,grossMarginMinor:'999'}],
    local,asOf,30),/RI06_PERIOD_MARGIN_DRIFT/);
  assert.throws(()=>summarizeVerifiedDailyMonthly([{...unknown('x',row.issuedAt),
    netPhysicalCogsMinor:'0'}],local,asOf,30),/RI06_UNKNOWN_WITH_MONEY/);
  assert.throws(()=>summarizeVerifiedDailyMonthly([row],local,asOf,14 as 30),
    /RI06_INVALID_WINDOW/);
});
test('RI06 1001 invoices: bounded read model refuses historical figures before loading details',async()=>{
  let calls=0;
  const tx={query:async(sql:string,params:unknown[])=>{
    calls++;
    assert.equal(calls,1);
    assert.equal(params[0],'shop-a');
    assert.match(sql,/count\(\*\)::text FROM invoices/);
    return {rows:[{as_of:asOf,as_of_dhaka_date:local,total:'1001'}],rowCount:1};
  }} as unknown as PoolClient;
  const report=await loadVerifiedDailyMonthlyMargins(tx,'shop-a',90);
  assert.equal(calls,1);
  assert.equal(report.reportState,'TOO_LARGE');
  assert.equal(report.monetaryTotalsAvailable,false);
  assert.equal(report.periodTotals,null);
  assert.equal(report.daily,null);
  assert.equal(report.monthly,null);
  assert.equal(report.netProfitMinor,null);
});
