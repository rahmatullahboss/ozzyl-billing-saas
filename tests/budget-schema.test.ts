import {test} from 'node:test';
import assert from 'node:assert/strict';
import {budgetPlanCreateSchema} from '../src/budget/budget-schema.ts';

test('budget schema accepts valid input', ()=>{
  const v=budgetPlanCreateSchema.parse({shopId:'11111111-1111-4111-8111-111111111111',name:'Dec Ops',periodStart:'2026-12-01',periodEnd:'2026-12-31',amountMinor:500000,status:'draft'});
  assert.equal(v.amountMinor,500000);
});
test('budget schema rejects bad range/amount', ()=>{
  assert.throws(()=>budgetPlanCreateSchema.parse({shopId:'11111111-1111-4111-8111-111111111111',name:'Bad',periodStart:'2026-12-31',periodEnd:'2026-12-01',amountMinor:1,status:'draft'}));
  assert.throws(()=>budgetPlanCreateSchema.parse({shopId:'11111111-1111-4111-8111-111111111111',name:'Bad',periodStart:'2026-12-01',periodEnd:'2026-12-31',amountMinor:-1,status:'draft'}));
});
