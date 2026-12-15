import assert from 'node:assert/strict';
import {test} from 'node:test';
import {assessRestaurantRefundSource,type RestaurantRefundSourceRow} from '../src/restaurant-refund-readiness.js';

const valid=():RestaurantRefundSourceRow=>({
 invoice:{ticket_id:'ticket-1',invoice_id:'invoice-1',invoice_status:'POSTED',
  ticket_status:'BILLED',total_minor:'6000',paid_minor:'6000',tracked_order:false},
 money:{payment_minor:'6000',payment_count:'1',corrected_payment_count:'0',
  unverified_payment_origin_count:'0',
  refund_minor:'0',refund_count:'0',return_count:'0',partial_return_count:'0'},
 prepared:{batch_count:'2',gl_link_count:'2',classified_count:'2',
  sold_count:'2',mismatch_count:'0',prepared_cost_minor:'2400',gl_cost_minor:'2400'}
});
test('fully reconciled original money and prepared cost is review only, NEVER automatic refund or raw restock',()=>{
 const x=assessRestaurantRefundSource(valid());
 assert.equal(x.sourceReadyForManualReview,true);
 assert.deepEqual(x.blockers,['INDEPENDENT_RECORDED_REFUND_AUTHORITY_REQUIRED']);
 assert.equal(x.canRecordRefund,false);assert.equal(x.canUseRetailRefund,false);
 assert.equal(x.canRestoreRawIngredients,false);assert.equal(x.paymentSentOrBankSettled,false);
 assert.equal(x.preparedCostMinor,'2400');
});
test('missing GL cost receipt or SOLD classification blocks even manual-ready review',()=>{
 const x=valid();x.prepared.gl_link_count='1';x.prepared.sold_count='1';
 const result=assessRestaurantRefundSource(x);
 assert.equal(result.sourceReadyForManualReview,false);
 assert.ok(result.blockers.includes('PREPARED_STOCK_COST_GL_OR_SOLD_SOURCE_INCOMPLETE'));
 assert.equal(result.canRestoreRawIngredients,false);
});
test('mixed or altered prepared-food amount and GL cannot be inferred as equal',()=>{
 const x=valid();x.prepared.gl_cost_minor='2300';
 const result=assessRestaurantRefundSource(x);
 assert.equal(result.sourceReadyForManualReview,false);
 assert.ok(result.blockers.includes('PREPARED_STOCK_COST_GL_OR_SOLD_SOURCE_INCOMPLETE'));
});
test('payment refund or return history blocks another recorded money action',()=>{
 const x=valid();x.money.refund_minor='6000';x.money.refund_count='1';
 x.money.return_count='1';
 const result=assessRestaurantRefundSource(x);
 assert.ok(result.blockers.includes('RETURN_OR_REFUND_ALREADY_EXISTS'));
});
test('partial payment, corrected payments and tracked credit fail closed',()=>{
 const x=valid();x.invoice.tracked_order=true;
 x.invoice.paid_minor='3000';x.money.payment_minor='3000';
 x.money.corrected_payment_count='1';
 const result=assessRestaurantRefundSource(x);
 assert.ok(result.blockers.includes('TRACKED_CREDIT_OR_DELIVERY_UNSUPPORTED'));
 assert.ok(result.blockers.includes('ORIGINAL_PAYMENT_COVERAGE_UNVERIFIED'));
 assert.ok(result.blockers.includes('PAYMENT_CORRECTION_REQUIRES_SPECIALIST'));
});
test('unrecognized or negative money cannot be treated as verified',()=>{
 const x=valid();x.money.payment_minor='-1';
 x.prepared.prepared_cost_minor='99999999999999999999';
 const result=assessRestaurantRefundSource(x);
 assert.ok(result.blockers.includes('ORIGINAL_PAYMENT_COVERAGE_UNVERIFIED'));
 assert.ok(result.blockers.includes('PREPARED_STOCK_COST_GL_OR_SOLD_SOURCE_INCOMPLETE'));
});
test('cancelled or refunded original invoice cannot be refunded a second time',()=>{
 for(const status of ['VOIDED','REFUNDED','CANCELLED']){
  const x=valid();x.invoice.invoice_status=status;
  const result=assessRestaurantRefundSource(x);
  assert.ok(result.blockers.includes('ORIGINAL_RESTAURANT_INVOICE_NOT_POSTED'));
  assert.equal(result.canRecordRefund,false);
 }
});
test('no prepared batch is NOT proof that raw restaurant ingredients should be restocked',()=>{
 const x=valid();x.prepared.batch_count='0';
 x.prepared.gl_link_count='0';x.prepared.sold_count='0';x.prepared.classified_count='0';
 const result=assessRestaurantRefundSource(x);
 assert.ok(result.blockers.includes('PREPARED_STOCK_COST_GL_OR_SOLD_SOURCE_INCOMPLETE'));
 assert.equal(result.canRestoreRawIngredients,false);
});

test('original payment collected by wrong branch or cashier cannot pass refund readiness',()=>{
 const x=valid();x.money.unverified_payment_origin_count='1';
 const result=assessRestaurantRefundSource(x);
 assert.ok(result.blockers.includes('ORIGINAL_PAYMENT_CUSTODY_UNVERIFIED'));
 assert.equal(result.sourceReadyForManualReview,false);
 assert.equal(result.canRecordRefund,false);
 assert.equal(result.canRestoreRawIngredients,false);
});

test('SQL348 original payment allocation limit matches Owner preview: 50 accepted, 51 blocked',()=>{
 const within=valid();within.money.payment_count='50';
 const allowed=assessRestaurantRefundSource(within);
 assert.equal(allowed.sourceReadyForManualReview,true);
 const overflow=valid();overflow.money.payment_count='51';
 const blocked=assessRestaurantRefundSource(overflow);
 assert.equal(blocked.sourceReadyForManualReview,false);
 assert.ok(blocked.blockers.includes('ORIGINAL_PAYMENT_COVERAGE_UNVERIFIED'));
 assert.equal(blocked.canRecordRefund,false);
 assert.equal(blocked.canRestoreRawIngredients,false);
});
