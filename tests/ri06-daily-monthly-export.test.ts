import {test} from 'node:test';
import assert from 'node:assert/strict';
import {summarizeVerifiedDailyMonthly,serializeVerifiedMarginsCsv}
  from '../src/retail/ri06-daily-monthly-service.js';
import {assertVerifiedMarginCsv,verifiedMarginCsvFilename}
  from '../web/retail/ri06-daily-monthly-export.js';

const asOf='2026-11-15T13:00:00.000Z';
const example=()=>serializeVerifiedMarginsCsv(summarizeVerifiedDailyMonthly([
  {invoiceId:'a',issuedAt:'2026-11-15T08:00:00.000Z',coverage:'KNOWN',
    netRevenueMinor:'1200',netPhysicalCogsMinor:'700',grossMarginMinor:'500'},
  {invoiceId:'b',issuedAt:'2026-11-15T07:00:00.000Z',coverage:'MISSING_SALE_COGS',
    netRevenueMinor:null,netPhysicalCogsMinor:null,grossMarginMinor:null}
],'2026-11-15',asOf,30),'DAILY');

test('RI06 CSV export: original server output is allowed without financial backfill',()=>{
  const csv=example();
  assert.doesNotThrow(()=>assertVerifiedMarginCsv(csv));
  assert.match(csv,/2026-11-15,2,1,1,INCOMPLETE_UNKNOWN,1200,700,500,UNKNOWN/);
  assert.equal(verifiedMarginCsvFilename('monthly','2026-11-15'),
    'ozzyl-verified-gross-margin-monthly-2026-11-15.csv');
});
test('RI06 CSV export: reject forged numeric totals and unknown-as-zero',()=>{
  assert.throws(()=>assertVerifiedMarginCsv(
    example().replace('1200,700,500,UNKNOWN','1200,700,501,UNKNOWN')),
    /RI06_CSV_RECONCILIATION_FAILED/);
  assert.throws(()=>assertVerifiedMarginCsv(
    example().replace('500,UNKNOWN','500,0')),
    /RI06_UNKNOWN_CSV_COVERAGE_MISMATCH/);
  assert.throws(()=>assertVerifiedMarginCsv(
    example().replace('2,1,1,','1,1,1,')),
    /RI06_CSV_RECONCILIATION_FAILED/);
});
test('RI06 CSV export: reject untrusted formulas, malformed header and unsafe filenames',()=>{
  assert.throws(()=>assertVerifiedMarginCsv(
    example().replace('2026-11-15,','=HYPERLINK("x"),')),
    /RI06_INVALID_CSV_EXPORT/);
  assert.throws(()=>assertVerifiedMarginCsv(
    example().replace('period,invoice_count','date,invoice_count')),
    /RI06_INVALID_CSV_EXPORT/);
  assert.throws(()=>assertVerifiedMarginCsv(''),/RI06_INVALID_CSV_EXPORT/);
  assert.throws(()=>verifiedMarginCsvFilename('monthly','2026-02-30'),
    /RI06_INVALID_CSV_EXPORT_NAME/);
  assert.throws(()=>verifiedMarginCsvFilename('daily','../../private'),
    /RI06_INVALID_CSV_EXPORT_NAME/);
});
