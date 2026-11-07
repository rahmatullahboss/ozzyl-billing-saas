import {test} from 'node:test';
import assert from 'node:assert/strict';
import {customerInvoiceFinancialView} from '../src/customer-financial-view.js';

test('A06 customer financial projection: ordinary full refund does not become a due',()=>{
  assert.deepEqual(customerInvoiceFinancialView({
    status:'REFUNDED',totalMinor:'10000',paidMinor:'10000',creditMinor:'0',refundMinor:'10000'
  }),{creditAdjustedMinor:0,refundedMinor:10000,adjustedTotalMinor:10000,netReceivedMinor:0,dueMinor:0});
});
test('A06 customer projection: full tracked return with credit AND refund is zero due, never double subtraction',()=>{
  assert.deepEqual(customerInvoiceFinancialView({
    status:'REFUNDED',totalMinor:'2000000000000',paidMinor:'2000000000000',
    creditMinor:'2000000000000',refundMinor:'2000000000000'
  }),{creditAdjustedMinor:2000000000000,refundedMinor:2000000000000,
    adjustedTotalMinor:0,netReceivedMinor:0,dueMinor:0});
});
test('A06 projected future partial credit and paid refund: noncash adjustment reduces collectible total',()=>{
  assert.deepEqual(customerInvoiceFinancialView({
    status:'POSTED',totalMinor:'10000',paidMinor:'3000',creditMinor:'4000',refundMinor:'1000'
  }),{creditAdjustedMinor:4000,refundedMinor:1000,adjustedTotalMinor:6000,
    netReceivedMinor:2000,dueMinor:4000});
});
test('A06 rejects negative due, excess credit/refund and unsafe JS precision',()=>{
  for(const input of [
    {status:'POSTED',totalMinor:'10000',paidMinor:'9000',creditMinor:'4000',refundMinor:'0'},
    {status:'POSTED',totalMinor:'10000',paidMinor:'3000',creditMinor:'10001',refundMinor:'0'},
    {status:'POSTED',totalMinor:'10000',paidMinor:'3000',creditMinor:'0',refundMinor:'3001'},
    {status:'POSTED',totalMinor:'9007199254740992',paidMinor:'0',creditMinor:'0',refundMinor:'0'}
  ])assert.throws(()=>customerInvoiceFinancialView(input),/CUSTOMER_STATEMENT_INTEGRITY|REPORT_AMOUNT_OVERFLOW/);
});
