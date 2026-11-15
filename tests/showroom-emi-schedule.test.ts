import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildShowroomEmiSchedule,projectShowroomEmi} from '../shared/showroom-emi-schedule.js';

test('integer poisha split reconciles exactly, including uneven last amount',()=>{
  const p=buildShowroomEmiSchedule({
    invoiceTotalMinor:2001,alreadyPaidMinor:1000,
    installmentCount:3,firstDueOn:'2027-01-31',frequency:'MONTHLY'
  });
  assert.equal(p.financedMinor,1001);
  assert.deepEqual(p.installments.map(x=>x.dueMinor),[334,334,333]);
  assert.deepEqual(p.installments.map(x=>x.dueOn),['2027-01-31','2027-02-28','2027-03-31']);
});

test('non-month-end anchor clamps February then returns to the anchor',()=>{
  const p=buildShowroomEmiSchedule({
    invoiceTotalMinor:300,alreadyPaidMinor:0,
    installmentCount:3,firstDueOn:'2028-01-30',frequency:'MONTHLY'
  });
  assert.deepEqual(p.installments.map(x=>x.dueOn),['2028-01-30','2028-02-29','2028-03-30']);
});

test('weekly schedule crosses year without timezone or DST drift',()=>{
  const p=buildShowroomEmiSchedule({
    invoiceTotalMinor:300,alreadyPaidMinor:0,
    installmentCount:3,firstDueOn:'2026-12-25',frequency:'WEEKLY'
  });
  assert.deepEqual(p.installments.map(x=>x.dueOn),['2026-12-25','2027-01-01','2027-01-08']);
});

test('authoritative partial collections pay earliest dues; overdue depends on date',()=>{
  const p=buildShowroomEmiSchedule({
    invoiceTotalMinor:1001,alreadyPaidMinor:0,
    installmentCount:3,firstDueOn:'2027-01-10',frequency:'MONTHLY'
  });
  const rows=projectShowroomEmi(p,500,'2027-02-12');
  assert.deepEqual(rows.map(x=>x.paidMinor),[334,166,0]);
  assert.deepEqual(rows.map(x=>x.status),['PAID','OVERDUE','UPCOMING']);
  assert.equal(rows.reduce((n,x)=>n+x.remainingMinor,0),501);
  assert.ok(projectShowroomEmi(p,1001,'2027-06-01').every(x=>x.status==='PAID'));
});

test('due today has a distinct state, not false overdue',()=>{
  const p=buildShowroomEmiSchedule({
    invoiceTotalMinor:100,alreadyPaidMinor:0,
    installmentCount:1,firstDueOn:'2027-06-01',frequency:'MONTHLY'
  });
  assert.equal(projectShowroomEmi(p,0,'2027-06-01')[0].status,'DUE_TODAY');
});

test('invalid money, calendar, terms and excessive allocations fail closed',()=>{
  const base={invoiceTotalMinor:1000,alreadyPaidMinor:0,installmentCount:3,
    firstDueOn:'2027-01-31',frequency:'MONTHLY' as const};
  assert.throws(()=>buildShowroomEmiSchedule({...base,invoiceTotalMinor:1.5}));
  assert.throws(()=>buildShowroomEmiSchedule({...base,alreadyPaidMinor:1000}));
  assert.throws(()=>buildShowroomEmiSchedule({...base,installmentCount:61}));
  assert.throws(()=>buildShowroomEmiSchedule({...base,firstDueOn:'2027-02-29'}));
  assert.throws(()=>buildShowroomEmiSchedule({...base,invoiceTotalMinor:2}));
  assert.throws(()=>buildShowroomEmiSchedule({...base,firstDueOn:'9999-12-31',installmentCount:2}));
  const p=buildShowroomEmiSchedule(base);
  assert.throws(()=>projectShowroomEmi(p,1001,'2027-03-01'));
  assert.throws(()=>projectShowroomEmi(p,0,'bad'));
});
