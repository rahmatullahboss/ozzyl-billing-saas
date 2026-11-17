import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildShowroomEmiSchedule} from '../shared/showroom-emi-schedule.js';
import {reconcileShowroomEmi} from '../shared/showroom-emi-reconcile.js';

const schedule=(paid=200)=>buildShowroomEmiSchedule({
  invoiceTotalMinor:1000,alreadyPaidMinor:paid,
  installmentCount:4,frequency:'MONTHLY',firstDueOn:'2027-01-31'
});
test('canonical downpayment is baseline; no invented installment collection',()=>{
  const plan=schedule();
  const result=reconcileShowroomEmi(plan.installments,{
    principalMinor:800,baselinePaidMinor:200,netPaidMinor:200,remainingDueMinor:800
  },'2027-01-30');
  assert.deepEqual(result.installments.map(x=>x.paidMinor),[0,0,0,0]);
  assert.equal(result.remainingMinor,800);
});
test('partial payment allocates first installment, not a synthetic full payment',()=>{
  const result=reconcileShowroomEmi(schedule().installments,{
    principalMinor:800,baselinePaidMinor:200,netPaidMinor:275,remainingDueMinor:725
  },'2027-02-01');
  assert.equal(result.installments[0].paymentState,'PARTIAL');
  assert.equal(result.installments[0].paidMinor,75);
  assert.equal(result.overdueMinor,125);
  assert.equal(result.installments[0].overdueDays,1);
});
test('advance payment automatically pays future installments in order',()=>{
  const result=reconcileShowroomEmi(schedule().installments,{
    principalMinor:800,baselinePaidMinor:200,netPaidMinor:750,remainingDueMinor:250
  },'2027-01-01');
  assert.deepEqual(result.installments.map(x=>x.paidMinor),[200,200,150,0]);
  assert.deepEqual(result.installments.map(x=>x.paymentState),['PAID','PAID','PARTIAL','UNPAID']);
});
test('fully paid invoice leaves no due and every installment paid',()=>{
  const result=reconcileShowroomEmi(schedule().installments,{
    principalMinor:800,baselinePaidMinor:200,netPaidMinor:1000,remainingDueMinor:0
  },'2027-06-10');
  assert.equal(result.remainingMinor,0);
  assert.ok(result.installments.every(x=>x.status==='PAID'));
});
test('partial return reduces tail without rewriting signed original amounts',()=>{
  const original=schedule().installments;
  const result=reconcileShowroomEmi(original,{
    principalMinor:800,baselinePaidMinor:200,netPaidMinor:400,remainingDueMinor:400
  },'2027-03-01');
  assert.deepEqual(original.map(x=>x.dueMinor),[200,200,200,200]);
  assert.deepEqual(result.installments.map(x=>x.dueMinor),[200,200,200,0]);
  assert.equal(result.installments[3].status,'CREDIT_ADJUSTED');
  assert.equal(result.installments[3].paymentState,'UNPAID');
  assert.equal(result.installments[3].creditAdjustedMinor,200);
  assert.equal(result.returnCreditAdjustmentMinor,200);
  assert.equal(result.remainingMinor,400);
});
test('refund against initial downpayment with return credit reopens correct due',()=>{
  // Sale=1000, downpayment=200, return credit=200, refund=100;
  // adjusted=800, net paid=100, due=700.
  const result=reconcileShowroomEmi(schedule().installments,{
    principalMinor:800,baselinePaidMinor:200,netPaidMinor:100,remainingDueMinor:700
  },'2027-02-10');
  assert.deepEqual(result.installments.map(x=>x.dueMinor),[200,200,200,100]);
  assert.equal(result.remainingMinor,700);
});
test('excessive refund / extra receivable over signed agreement fails closed',()=>{
  assert.throws(()=>reconcileShowroomEmi(schedule().installments,{
    principalMinor:800,baselinePaidMinor:200,netPaidMinor:0,remainingDueMinor:900
  },'2027-01-01'),/beyond signed/);
});
test('non-authoritative excess collection cannot be counted',()=>{
  assert.throws(()=>reconcileShowroomEmi(schedule().installments,{
    principalMinor:800,baselinePaidMinor:200,netPaidMinor:1100,remainingDueMinor:0
  },'2027-01-01'),/beyond signed/);
});
test('stored schedule mismatch, negative, fractional and unsafe money fail',()=>{
  const p=schedule().installments;
  const valid={principalMinor:800,baselinePaidMinor:200,netPaidMinor:200,remainingDueMinor:800};
  assert.throws(()=>reconcileShowroomEmi(p.slice(1),valid,'2027-01-01'));
  assert.throws(()=>reconcileShowroomEmi(p,{...valid,netPaidMinor:-1},'2027-01-01'));
  assert.throws(()=>reconcileShowroomEmi(p,{...valid,remainingDueMinor:2.5},'2027-01-01'));
  assert.throws(()=>reconcileShowroomEmi(p,{...valid,principalMinor:Number.MAX_SAFE_INTEGER+1},'2027-01-01'));
});
test('calendar boundary and strict calendar validation for aging',()=>{
  const p=schedule(0);
  const b={principalMinor:1000,baselinePaidMinor:0,netPaidMinor:0,remainingDueMinor:1000};
  const r=reconcileShowroomEmi(p.installments,b,'2027-03-01');
  assert.equal(r.installments[0].overdueDays,29);
  assert.equal(r.installments[1].overdueDays,1);
  assert.throws(()=>reconcileShowroomEmi(p.installments,b,'2027-02-29'));
});
test('zero effective balance after full credit has zero installment receivable',()=>{
  const result=reconcileShowroomEmi(schedule().installments,{
    principalMinor:800,baselinePaidMinor:200,netPaidMinor:0,remainingDueMinor:0
  },'2027-05-01');
  assert.ok(result.installments.every(x=>x.remainingMinor===0));
  assert.ok(result.installments.every(x=>x.status==='CREDIT_ADJUSTED'&&x.paymentState==='UNPAID'));
  assert.equal(result.overdueMinor,0);
});
