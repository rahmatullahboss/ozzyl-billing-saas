import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {PoolClient} from 'pg';
import {g16CheckFinanceTotals,g16FinanceSummaryTx} from '../src/branch/g16-finance-report.js';
import type {G16Principal} from '../src/branch/g16-common.js';

const BASE={
  issuedMinor:'13000',grossBeforeDiscountMinor:'15000',discountMinor:'2000',
  dueMinor:'1000',netSalesMinor:'9000',collectedMinor:'7500',
  refundedMinor:'1200',internalCreditAppliedMinor:'500',
  cashCollectionRecordedMinor:'6000',manualNoncashCollectionRecordedMinor:'1500',
  manualNoncashRefundRecordedMinor:'400',
  internalCreditReleasedMinor:'500',originalSaleRefundsMinor:'2000',
  originalSaleReturnCreditsMinor:'4000',cashDrawerCollectedMinor:'6000',
  cashRefundRecordedMinor:'800',cashRefundPayableMinor:'300',cashRefundDisbursedMinor:'500',
  shiftCount:'2',issuedCount:'3',voidedCount:'1',voidsProcessedCount:'0',invalidInvoiceCount:'0'
};
test('revenue is net of return credit, NOT cash collection or repeated refund deduction',()=>{
  const t=g16CheckFinanceTotals(BASE);
  assert.equal(t.verifiedRevenueMinor,'9000');
  assert.equal(t.financeVerification,'SOURCE_EVENT_PARITY');
  assert.equal(t.grossBeforeDiscountMinor,'15000');
  assert.equal(t.netSalesMinor,'9000');
  assert.equal(t.collectedMinor,'7500');
  assert.equal(t.refundedMinor,'1200');
  assert.equal(t.cashCollectionRecordedMinor,'6000');
  assert.equal(t.manualNoncashCollectionRecordedMinor,'1500');
  assert.equal(t.manualNoncashRefundRecordedMinor,'400');
  assert.equal(t.bankSettlementVerified,false);
  assert.equal(t.cashDrawerCollectedMinor,'6000');
  assert.equal(t.cashRefundRecordedMinor,'800');
  assert.equal(t.cashRefundPayableMinor,'300');
  assert.equal(t.cashRefundDisbursedMinor,'500');
  assert.equal(t.dueMinor,'1000');
});
test('unknown or drifted evidence prevents verified revenue, never guesses',()=>{
  const drift=g16CheckFinanceTotals({...BASE,invalidInvoiceCount:'1'});
  assert.equal(drift.financeVerification,'INCOMPLETE');
  assert.equal(drift.verifiedRevenueMinor,null);
  assert.throws(()=>g16CheckFinanceTotals({...BASE,originalSaleReturnCreditsMinor:'3999'}),
    /G16_FIN_REPORT_RECONCILIATION_FAILED/);
  assert.throws(()=>g16CheckFinanceTotals({...BASE,discountMinor:'2001'}),
    /G16_FIN_REPORT_RECONCILIATION_FAILED/);
  assert.throws(()=>g16CheckFinanceTotals({...BASE,manualNoncashCollectionRecordedMinor:'1501'}),
    /G16_FIN_REPORT_RECONCILIATION_FAILED/);
  assert.throws(()=>g16CheckFinanceTotals({...BASE,manualNoncashRefundRecordedMinor:'401'}),
    /G16_FIN_REPORT_RECONCILIATION_FAILED/);
  assert.throws(()=>g16CheckFinanceTotals({...BASE,cashRefundPayableMinor:'801'}),
    /G16_FIN_REPORT_RECONCILIATION_FAILED/);
  assert.throws(()=>g16CheckFinanceTotals({...BASE,dueMinor:'-1'}),
    /G16_FIN_NEGATIVE_OR_NONINTEGER_TOTAL/);
  assert.throws(()=>g16CheckFinanceTotals({...BASE,issuedMinor:'13000.05'}),
    /G16_FIN_NEGATIVE_OR_NONINTEGER_TOTAL/);
});
test('cashier blocked before any finance SQL executes',async()=>{
  let executed=false;
  const tx={query:async()=>{executed=true;return {rows:[]}}} as unknown as PoolClient;
  const cashier={actor:{shopId:'11111111-1111-4111-8111-111111111111',role:'CASHIER'},sessionHash:'valid'} as G16Principal;
  await assert.rejects(()=>g16FinanceSummaryTx(tx,cashier,
    '22222222-2222-4222-8222-222222222222'),/G16_FIN_OWNER_ONLY/);
  assert.equal(executed,false);
});
