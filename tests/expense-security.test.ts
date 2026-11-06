import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {
  expenseDate,expenseMoney,expenseCreateInput,expensePaymentInput,
  expenseListQuery,expenseMetadataInput,expenseVoidInput,validateExpenseRange
} from '../src/expense-schema.js';

const id=randomUUID(),valid={categoryId:id,title:'Rent',amountMinor:100_000,spentOn:'2026-11-06'};

test('Expense schema: calendar-valid dates, including leap years',()=>{
  assert.equal(expenseDate.parse('2024-02-29'),'2024-02-29');
  for(const date of ['2026-02-29','2026-02-30','2026-13-01','2026-00-12','2026-11-31','2026/11/06'])
    assert.equal(expenseDate.safeParse(date).success,false,date);
});
test('Expense schema: no floating/negative/unsafe money',()=>{
  for(const value of [0,-1,0.1,Infinity,-Infinity,NaN,Number.MAX_SAFE_INTEGER,1_000_000_000_001,'100'])
    assert.equal(expenseMoney.safeParse(value).success,false,String(value));
  assert.equal(expenseMoney.parse(1_000_000_000_000),1_000_000_000_000);
});
test('Expense schema: initial partial payments cannot exceed incurrence',()=>{
  assert.equal(expenseCreateInput.safeParse({...valid,initialPayment:{amountMinor:30_000,method:'CASH',paidOn:'2026-11-06'}}).success,true);
  assert.equal(expenseCreateInput.safeParse({...valid,initialPayment:{amountMinor:100_001,method:'CASH',paidOn:'2026-11-06'}}).success,false);
});
test('Expense schema: reject unknown payload fields and payment methods',()=>{
  assert.equal(expenseCreateInput.safeParse({...valid,shopId:randomUUID()}).success,false);
  assert.equal(expensePaymentInput.safeParse({amountMinor:100,method:'CARD',paidOn:'2026-11-06'}).success,false);
});
test('Expense schema: metadata correction needs reason, cannot change money',()=>{
  const base={title:'Rent',categoryId:id,reason:'Correct payee'};
  assert.equal(expenseMetadataInput.safeParse(base).success,true);
  assert.equal(expenseMetadataInput.safeParse({...base,amountMinor:200}).success,false);
  assert.equal(expenseMetadataInput.safeParse({...base,reason:'oops'}).success,false);
  assert.equal(expenseVoidInput.safeParse({reason:'Incorrect expense'}).success,true);
});
test('Expense schema: query pagination, dates and search are bounded',()=>{
  assert.deepEqual(expenseListQuery.parse({}),{page:1,limit:25});
  assert.equal(expenseListQuery.safeParse({page:0}).success,false);
  assert.equal(expenseListQuery.safeParse({limit:101}).success,false);
  assert.equal(expenseListQuery.safeParse({q:'x'.repeat(101)}).success,false);
  assert.equal(expenseListQuery.safeParse({from:'2026-02-30'}).success,false);
});
test('Expense schema: no inverted or overlong periods',()=>{
  assert.doesNotThrow(()=>validateExpenseRange('2026-01-01','2027-01-01'));
  assert.throws(()=>validateExpenseRange('2026-01-01','2027-01-02'));
  assert.throws(()=>validateExpenseRange('2026-11-07','2026-11-06'));
});
