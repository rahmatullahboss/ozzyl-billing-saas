import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createEmiAgingAccumulator} from '../src/showroom-emi-report.js';

test('full-shop accumulator covers all 151 plans without first-100 truncation',()=>{
  const acc=createEmiAgingAccumulator('2026-11-16');
  for(let i=0;i<151;i++){
    acc.add({effectiveStatus:'ACTIVE',remainingMinor:100,overdueMinor:20,installments:[
      {dueOn:'2026-11-16',remainingMinor:30,status:'DUE_TODAY',overdueDays:0},
      {dueOn:'2026-11-18',remainingMinor:50,status:'UPCOMING',overdueDays:0},
      {dueOn:'2026-11-10',remainingMinor:20,status:'OVERDUE',overdueDays:6}
    ]});
  }
  const r=acc.finish();
  assert.equal(r.totalPlans,151);
  assert.equal(r.scope,'ALL_PLANS');
  assert.equal(r.partial,false);
  assert.equal(r.receivableMinor,15100);
  assert.equal(r.dueTodayMinor,4530);
  assert.equal(r.overdueMinor,3020);
  assert.equal(r.upcoming30Minor,7550);
  assert.equal(r.aging.days1To7Minor,3020);
});

test('nonactive agreements never contribute to receivable or aging, but are counted',()=>{
  const acc=createEmiAgingAccumulator('2026-11-16');
  acc.add({effectiveStatus:'CANCELLED',remainingMinor:100,overdueMinor:50,installments:[
    {dueOn:'2026-11-15',remainingMinor:50,status:'OVERDUE',overdueDays:1}
  ]});
  const r=acc.finish();
  assert.equal(r.totalPlans,1);
  assert.equal(r.receivableMinor,0);
  assert.equal(r.overdueMinor,0);
});

test('overdue buckets, scheduled dates and large exact BDT amounts stay correct',()=>{
  const acc=createEmiAgingAccumulator('2026-11-16');
  acc.add({effectiveStatus:'ACTIVE',remainingMinor:400,overdueMinor:400,installments:[
    {dueOn:'2026-11-15',remainingMinor:100,status:'OVERDUE',overdueDays:1},
    {dueOn:'2026-10-20',remainingMinor:100,status:'OVERDUE',overdueDays:27},
    {dueOn:'2026-09-19',remainingMinor:100,status:'OVERDUE',overdueDays:58},
    {dueOn:'2026-09-01',remainingMinor:100,status:'OVERDUE',overdueDays:76}
  ]});
  assert.deepEqual(acc.finish().aging,{days1To7Minor:100,days8To30Minor:100,days31To60Minor:100,days61PlusMinor:100});
});

test('fail closed if aggregate totals exceed safe integer precision',()=>{
  const acc=createEmiAgingAccumulator('2026-11-16');
  const v=Number.MAX_SAFE_INTEGER;
  acc.add({effectiveStatus:'ACTIVE',remainingMinor:v,overdueMinor:0,installments:[]});
  acc.add({effectiveStatus:'ACTIVE',remainingMinor:1,overdueMinor:0,installments:[]});
  assert.throws(()=>acc.finish(),RangeError);
});

test('reject malformed dates, negative balances and impossible overdue counts',()=>{
  assert.throws(()=>createEmiAgingAccumulator('2026-02-30'),RangeError);
  const acc=createEmiAgingAccumulator('2026-11-16');
  assert.throws(()=>acc.add({effectiveStatus:'ACTIVE',remainingMinor:-1,overdueMinor:0,installments:[]}),RangeError);
  const valid=createEmiAgingAccumulator('2026-11-16');
  assert.throws(()=>valid.add({effectiveStatus:'ACTIVE',remainingMinor:100,overdueMinor:0,installments:[
    {dueOn:'2026-11-11',remainingMinor:100,status:'OVERDUE',overdueDays:-5}
  ]}),RangeError);
});
