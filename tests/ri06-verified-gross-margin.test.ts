import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifiedGrossMargin,summarizeVerifiedMarginPage,type MarginInvoiceEvidence} from '../src/retail/ri06-verified-gross-margin.js';
const baseline:MarginInvoiceEvidence={
  invoiceId:'invoice-1',invoiceNumber:'100001',issuedAt:'2026-11-11T01:00:00.000Z',
  status:'POSTED',originalBilledMinor:'10000',taxMinor:'0',
  taxSnapshotTotalMinor:null,creditMinor:'1000',refundedMinor:'0',
  lineCount:2,untrackedLineCount:0,pendingDeliveryLineCount:0,
  soldLineCount:2,saleEventCount:2,saleCostEventCount:2,
  verifiedSaleCostEventCount:2,saleCostMinor:'5000',
  returnEventCount:1,returnCostEventCount:1,
  verifiedReturnCostEventCount:1,returnCostMinor:'500',overReturnedLineCount:0,
  overRecoveredLineCount:0
};
test('RI06 exact money: discounted invoice with partial physical cost recovery',()=>{
 const r=verifiedGrossMargin(baseline);
 assert.equal(r.coverage,'KNOWN');
 assert.equal(r.netRevenueMinor,'9000');
 assert.equal(r.originalPhysicalCogsMinor,'5000');
 assert.equal(r.netPhysicalCogsMinor,'4500');
 assert.equal(r.grossMarginMinor,'4500');
 assert.equal(r.grossMarginRateBps,'5000');
 assert.equal(r.netProfitMinor,null);
 assert.equal(r.auditedNetProfit,false);
});
test('RI06 negative gross margin is a valid source-backed LOSS, not clipped',()=>{
 const r=verifiedGrossMargin({...baseline,originalBilledMinor:'1000',creditMinor:'0',
   saleCostMinor:'5000',returnCostMinor:'0'});
 assert.equal(r.grossMarginMinor,'-4000');
 assert.equal(r.grossMarginRateBps,'-40000');
});
test('RI06 tax exclusive sale subtracts immutable tax snapshot',()=>{
 const r=verifiedGrossMargin({...baseline,originalBilledMinor:'10700',
   taxMinor:'700',taxSnapshotTotalMinor:'10700',creditMinor:'0'});
 assert.equal(r.netRevenueMinor,'10000');
 assert.equal(r.grossMarginMinor,'5500');
});
test('RI06 excludes tax-plus-credit without verified tax credit allocation',()=>{
 const r=verifiedGrossMargin({...baseline,originalBilledMinor:'10700',
   taxMinor:'700',taxSnapshotTotalMinor:'10700'});
 assert.equal(r.coverage,'TAX_RETURN_ALLOCATION_UNVERIFIED');
 assert.equal(r.grossMarginMinor,null);
});
test('RI06 missing COGS, untracked/service, partial handover stay UNKNOWN',()=>{
 for(const [change,reason] of [
   [{verifiedSaleCostEventCount:1},'MISSING_SALE_COGS'],
   [{soldLineCount:1},'MISSING_SALE_COGS'],
   [{saleCostEventCount:1},'MISSING_SALE_COGS'],
   [{pendingDeliveryLineCount:1},'PENDING_DELIVERY'],
   [{untrackedLineCount:1},'UNTRACKED_ITEM'],
   [{returnCostEventCount:0},'MISSING_RETURN_COGS'],
   [{verifiedReturnCostEventCount:0},'MISSING_RETURN_COGS'],
   [{lineCount:0},'NO_LINES']
 ] as const){
  const r=verifiedGrossMargin({...baseline,...change});
  assert.equal(r.coverage,reason);
  assert.equal(r.grossMarginMinor,null);
 }
});
test('RI06 REFUNDED/VOIDED cannot show net profit or gross margin',()=>{
 for(const status of ['VOIDED','REFUNDED']){
  const r=verifiedGrossMargin({...baseline,status});
  assert.equal(r.coverage,'VOID_OR_REFUNDED');
  assert.equal(r.grossMarginMinor,null);
 }
});
test('RI06 certified full immediate return includes unrecovered COGS, not double refund expense',()=>{
 const e={...baseline,status:'REFUNDED',verifiedFullImmediateRefund:true,creditMinor:'10000',refundedMinor:'10000'};
 const full=verifiedGrossMargin({...e,returnCostMinor:'5000'});
 assert.equal(full.coverage,'KNOWN');assert.equal(full.netRevenueMinor,'0');assert.equal(full.grossMarginMinor,'0');
 const mixed=verifiedGrossMargin({...e,returnCostMinor:'3000'});
 assert.equal(mixed.coverage,'KNOWN');assert.equal(mixed.netPhysicalCogsMinor,'2000');assert.equal(mixed.grossMarginMinor,'-2000');
 assert.equal(verifiedGrossMargin({...e,verifiedFullImmediateRefund:false}).grossMarginMinor,null);
 assert.equal(verifiedGrossMargin({...e,creditMinor:'9999',refundedMinor:'9999'}).grossMarginMinor,null);
 assert.equal(verifiedGrossMargin({...e,taxMinor:'100'}).grossMarginMinor,null);
});
test('RI06 corrupt credits, tax, gross snapshot and impossible cost recovery fail closed',()=>{
 for(const input of [
  {creditMinor:'10001'},
  {taxMinor:'10001'},
  {taxSnapshotTotalMinor:'10001'},
  {returnCostMinor:'5001'},
  {refundedMinor:'1001'}
 ])assert.equal(verifiedGrossMargin({...baseline,...input}).coverage,'INVALID_FINANCIAL_EVIDENCE');
});
test('RI06 safe integer boundaries, no Number conversion',()=>{
 const large=verifiedGrossMargin({...baseline,originalBilledMinor:'9007199254740991',
   creditMinor:'0',saleCostMinor:'1',returnCostMinor:'0'});
 assert.equal(large.grossMarginMinor,'9007199254740990');
 assert.throws(()=>verifiedGrossMargin({...baseline,creditMinor:'-1'}),/RI06_UNSAFE_MINOR/);
 assert.throws(()=>verifiedGrossMargin({...baseline,originalBilledMinor:'9007199254740992'}),/RI06_MINOR_OVERFLOW/);
 assert.throws(()=>verifiedGrossMargin({...baseline,saleEventCount:0.5}),/RI06_INVALID_COVERAGE_COUNT/);
});
test('RI06 rejects tax plus credited returns greater than original invoice billed amount',()=>{
  const r=verifiedGrossMargin({...baseline,originalBilledMinor:'1000',
    taxMinor:'900',taxSnapshotTotalMinor:'1000',creditMinor:'200',
    refundedMinor:'0'});
  assert.equal(r.coverage,'INVALID_FINANCIAL_EVIDENCE');
  assert.equal(r.netRevenueMinor,null);
  assert.equal(r.grossMarginMinor,null);
});
test('RI06 over-returned physical quantity fails closed even with cost events',()=>{
  const r=verifiedGrossMargin({...baseline,overReturnedLineCount:1});
  assert.equal(r.coverage,'INVALID_FINANCIAL_EVIDENCE');
  assert.equal(r.grossMarginMinor,null);
  assert.equal(r.netProfitMinor,null);
});
test('RI06 cross-line over-recovery fails closed even when invoice totals appear valid',()=>{
  const r=verifiedGrossMargin({...baseline,overRecoveredLineCount:1});
  assert.equal(r.coverage,'INVALID_FINANCIAL_EVIDENCE');
  assert.equal(r.netRevenueMinor,null);
  assert.equal(r.grossMarginMinor,null);
  assert.throws(()=>verifiedGrossMargin({...baseline,overRecoveredLineCount:-1}),
    /RI06_INVALID_COVERAGE_COUNT/);
});
test('RI06 zero revenue produces no misleading percentage',()=>{
 const r=verifiedGrossMargin({...baseline,originalBilledMinor:'0',creditMinor:'0',
   saleCostMinor:'1',returnCostMinor:'0'});
 assert.equal(r.coverage,'KNOWN');
 assert.equal(r.grossMarginMinor,'-1');
 assert.equal(r.grossMarginRateBps,null);
});

test('RI06 page reconciliation: exact BigInt totals beyond JS safe sum',()=>{
  const e={...baseline,originalBilledMinor:'9007199254740990',creditMinor:'0',
    saleCostMinor:'1',returnCostMinor:'0'};
  const a=verifiedGrossMargin({...e,invoiceId:'large-a'});
  const b=verifiedGrossMargin({...e,invoiceId:'large-b'});
  const summary=summarizeVerifiedMarginPage([a,b]);
  assert.equal(summary.verifiedInvoicesOnPage,2);
  assert.equal(summary.unknownInvoicesOnPage,0);
  assert.equal(summary.verifiedOnlyTotalsOnPage.netRevenueMinor,'18014398509481980');
  assert.equal(summary.verifiedOnlyTotalsOnPage.netPhysicalCogsMinor,'2');
  assert.equal(summary.verifiedOnlyTotalsOnPage.grossMarginMinor,'18014398509481978');
  assert.equal(summary.fullPageGrossMarginMinor,'18014398509481978');
  assert.equal(summary.auditedNetProfit,false);
});
test('RI06 page unknown: known-only subtotal is not full page/period profit',()=>{
  const known=verifiedGrossMargin(baseline);
  const missing=verifiedGrossMargin({...baseline,invoiceId:'legacy',
    verifiedSaleCostEventCount:1});
  const summary=summarizeVerifiedMarginPage([known,missing]);
  assert.equal(summary.verifiedInvoicesOnPage,1);
  assert.equal(summary.unknownInvoicesOnPage,1);
  assert.equal(summary.unknownReasonsOnPage.MISSING_SALE_COGS,1);
  assert.equal(summary.verifiedOnlyTotalsOnPage.grossMarginMinor,'4500');
  assert.equal(summary.fullPageGrossMarginMinor,null);
  assert.equal(summary.coverageBasis,'CURRENT_PAGE_ONLY');
});
test('RI06 page reconciliation rejects mutated/ambiguous totals',()=>{
  const known=verifiedGrossMargin(baseline);
  const unknown=verifiedGrossMargin({...baseline,soldLineCount:0});
  assert.throws(()=>summarizeVerifiedMarginPage([{
    ...known,grossMarginMinor:'4501'
  }]),/RI06_MARGIN_SUM_MISMATCH/);
  assert.throws(()=>summarizeVerifiedMarginPage([{
    ...unknown,netRevenueMinor:'0'
  }]),/RI06_UNKNOWN_WITH_MONETARY_TOTAL/);
  assert.throws(()=>summarizeVerifiedMarginPage(Array(26).fill(known)),
    /RI06_PAGE_TOO_LARGE/);
});
