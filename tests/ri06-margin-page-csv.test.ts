import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifiedMarginPageCsv} from '../web/retail/ri06-margin-page-csv.js';

const page=()=>({
  shopId:'10000000-0000-4000-8000-000000000001',
  windowDays:30 as const,page:2,limit:20,totalInvoices:'10001',
  coverageBasis:'CURRENT_PAGE_ONLY' as const,
  unknownInvoicesOnPage:1,
  invoices:[
    {invoiceId:'id-1',invoiceNumber:'=1+1',issuedAt:'2026-11-17T05:00:00.000Z',
      status:'POSTED',coverage:'KNOWN',netRevenueMinor:'100',
      netPhysicalCogsMinor:'300',grossMarginMinor:'-200'},
    {invoiceId:'id-2',invoiceNumber:'+SUM(1)',issuedAt:'2026-11-17T05:00:00.000Z',
      status:'POSTED',coverage:'MISSING_SALE_COGS',
      netRevenueMinor:null,netPhysicalCogsMinor:null,grossMarginMinor:null}
  ]
});
test('CSV always marks current page only and preserves real negative gross margin',()=>{
  const csv=verifiedMarginPageCsv(page());
  assert.match(csv,/CURRENT_PAGE_ONLY/);
  assert.match(csv,/NOT_FULL_SHOP_OR_PERIOD/);
  assert.match(csv,/"'-200"/);
  assert.match(csv,/"UNKNOWN"/);
  assert.match(csv,/"'=1\+1"/);
  assert.match(csv,/"'\+SUM\(1\)"/);
  assert.equal(csv.startsWith('\uFEFF'),true);
});
test('CSV refuses forged known/unknown amounts and misleading complete-scope claims',()=>{
  const p=page();
  assert.throws(()=>verifiedMarginPageCsv({...p,coverageBasis:'FULL_SHOP' as any}),
    /RI06_CSV_PAGE_UNVERIFIED/);
  assert.throws(()=>verifiedMarginPageCsv({...p,unknownInvoicesOnPage:0}),
    /RI06_CSV_PAGE_UNVERIFIED/);
  assert.throws(()=>verifiedMarginPageCsv({...p,
    invoices:[{...p.invoices[0],grossMarginMinor:'0'}]}),
    /RI06_CSV_PAGE_UNVERIFIED|RI06_CSV_MONETARY_INTEGRITY/);
  assert.throws(()=>verifiedMarginPageCsv({...p,
    invoices:[p.invoices[0],{...p.invoices[1],grossMarginMinor:'0'}]}),
    /RI06_CSV_UNKNOWN_WITH_MONEY/);
});
