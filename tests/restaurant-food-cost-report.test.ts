import assert from 'node:assert/strict';
import {test} from 'node:test';
import {reconcileRestaurantFoodCostMonth} from '../src/restaurant-food-cost-report.js';
const source=()=>({
 batch_count:'4',journal_count:'4',sold_batches:'2',waste_batches:'1',
 refunded_batches:'0',
 unclassified_batches:'1',verified_total_minor:'10000',
 sold_minor:'6000',waste_minor:'3000',refunded_minor:'0',unclassified_minor:'1000',
 missing_journal_batches:'0'
});
test('Original Food Cost and Food Waste are disjoint classification slices, never a new expense',()=>{
 const r=reconcileRestaurantFoodCostMonth('2026-12',source());
 assert.equal(r.totalOriginalPreparedCostMinor,'10000');
 assert.equal(r.foodSoldCostMinor,'6000');assert.equal(r.foodWasteCostMinor,'3000');
 assert.equal(r.unclassifiedPreparedCostMinor,'1000');
 assert.equal(r.additionalWasteExpensePosted,false);
 assert.equal(r.wasteCostIsSubsetOfOriginalExpense,true);
 assert.equal(r.rawIngredientRestocked,false);
 assert.equal(r.complete,true);
});
test('zero batches produce zero report without inventing missing cost',()=>{
 const row=source();Object.assign(row,{
  batch_count:'0',journal_count:'0',sold_batches:'0',waste_batches:'0',
  unclassified_batches:'0',refunded_batches:'0',
  verified_total_minor:'0',sold_minor:'0',waste_minor:'0',refunded_minor:'0',
  unclassified_minor:'0',missing_journal_batches:'0'
 });
 const r=reconcileRestaurantFoodCostMonth('2026-12',row);
 assert.equal(r.complete,true);assert.equal(r.preparedBatches,0);
});
test('missing original journal source is explicitly incomplete and never false-certified',()=>{
 const row=source();row.journal_count='3';row.missing_journal_batches='1';
 const r=reconcileRestaurantFoodCostMonth('2026-12',row);
 assert.equal(r.complete,false);
});
test('any financial classification mismatch fails closed',()=>{
 const row=source();row.waste_minor='4000';
 assert.throws(()=>reconcileRestaurantFoodCostMonth('2026-12',row),/Food Cost/);
});
test('any missing disposition or duplicate counts fail closed',()=>{
 const row=source();row.sold_batches='3';
 assert.throws(()=>reconcileRestaurantFoodCostMonth('2026-12',row),/Food Cost/);
});
test('missing GL counts must reconcile to original preparation batches',()=>{
 const row=source();row.journal_count='2';row.missing_journal_batches='1';
 assert.throws(()=>reconcileRestaurantFoodCostMonth('2026-12',row),/Food Cost/);
});
test('unbounded source amount and invalid month must fail without inventing totals',()=>{
 const row=source();row.verified_total_minor='-100';
 assert.throws(()=>reconcileRestaurantFoodCostMonth('2026-12',row));
 assert.throws(()=>reconcileRestaurantFoodCostMonth('2026-13',source()));
});

test('customer refund reclassifies original cost out of SOLD without a second expense',()=>{
 const row=source();
 row.sold_batches='1';row.refunded_batches='1';
 row.sold_minor='3000';row.refunded_minor='3000';
 const r=reconcileRestaurantFoodCostMonth('2026-12',row);
 assert.equal(r.totalOriginalPreparedCostMinor,'10000');
 assert.equal(r.foodSoldCostMinor,'3000');
 assert.equal(r.foodRefundedCostMinor,'3000');
 assert.equal(r.foodWasteCostMinor,'3000');
 assert.equal(r.refundedBatches,1);
 assert.equal(r.refundedCostIsSubsetOfOriginalExpense,true);
 assert.equal(r.additionalWasteExpensePosted,false);
});
test('refunded cost cannot be counted as both SOLD and REFUNDED',()=>{
 const row=source();row.refunded_batches='1';row.refunded_minor='3000';
 assert.throws(()=>reconcileRestaurantFoodCostMonth('2026-12',row),/Food Cost/);
});
