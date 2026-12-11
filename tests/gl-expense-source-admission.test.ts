import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {
  assessExpenseRecordedSource,
  assessExpensePaymentRecordedSource,
  compareExpenseSourceReceipt,
  computeExpenseRecordedSourceDigest,
  computeExpensePaymentRecordedSourceDigest,
  expenseSourceKey,
} from '../src/retail/gl-expense-source.js';

const shopId=randomUUID();
const expenseId=randomUUID();
const expensePaymentId=randomUUID();
const baseRecorded={shopId,expenseId,amountMinor:'1500',occurredOn:'2026-12-10',
  recordedAt:'2026-12-10T10:15:30.123456Z',recordedDhakaDay:'2026-12-10',status:'RECORDED' as const};
const basePayment={shopId,expensePaymentId,expenseId,amountMinor:'1500',occurredOn:'2026-12-10',
  recordedAt:'2026-12-10T10:20:30.123456Z',recordedDhakaDay:'2026-12-10',status:'RECORDED' as const};

test('GL expense recorded: deterministic digest and blocked-by-default admission',()=>{
  const a=assessExpenseRecordedSource(baseRecorded);
  const b=assessExpenseRecordedSource({...baseRecorded});
  assert.equal(a.status,'BLOCKED');
  assert.deepEqual(a.blockers,['NO_ACCOUNT_MAPPING']);
  assert.equal(a.canPostJournal,false);
  assert.equal(a.noAccountMapping,true);
  assert.equal(a.proposal,null);
  assert.equal(a.check,null);
  assert.equal(a.sourceKind,'EXPENSE_RECORDED');
  assert.equal(a.sourceId,expenseId);
  assert.equal(a.shopId,shopId);
  assert.equal(a.effectiveDay,'2026-12-10');
  assert.match(a.sourceKey??'',/^[0-9a-f]{64}$/);
  assert.match(a.sourceDigest??'',/^[0-9a-f]{64}$/);
  assert.equal(a.sourceKey,b.sourceKey);
  assert.equal(a.sourceDigest,b.sourceDigest);
  assert.equal(a.sourceDigest,computeExpenseRecordedSourceDigest(baseRecorded));
  assert.equal(a.sourceKey,expenseSourceKey('EXPENSE_RECORDED',shopId,expenseId));
});

test('GL expense payment recorded: deterministic digest and blocked-by-default admission',()=>{
  const a=assessExpensePaymentRecordedSource(basePayment);
  assert.equal(a.status,'BLOCKED');
  assert.deepEqual(a.blockers,['NO_ACCOUNT_MAPPING']);
  assert.equal(a.canPostJournal,false);
  assert.equal(a.noAccountMapping,true);
  assert.equal(a.proposal,null);
  assert.equal(a.sourceKind,'EXPENSE_PAYMENT_RECORDED');
  assert.equal(a.sourceId,expensePaymentId);
  assert.equal(a.sourceDigest,computeExpensePaymentRecordedSourceDigest(basePayment));
  assert.equal(a.sourceKey,expenseSourceKey('EXPENSE_PAYMENT_RECORDED',shopId,expensePaymentId));
});

test('GL expense source digest changes when meaningful payload changes',()=>{
  const d=computeExpenseRecordedSourceDigest(baseRecorded);
  assert.notEqual(d,computeExpenseRecordedSourceDigest({...baseRecorded,amountMinor:'1501'}));
  assert.notEqual(d,computeExpenseRecordedSourceDigest({...baseRecorded,occurredOn:'2026-12-09',recordedAt:'2026-12-10T10:15:30.123456Z',recordedDhakaDay:'2026-12-10'}));
  assert.notEqual(d,computeExpenseRecordedSourceDigest({...baseRecorded,expenseId:randomUUID()}));
  assert.notEqual(d,computeExpenseRecordedSourceDigest({...baseRecorded,status:'VOIDED'}));
  const p=computeExpensePaymentRecordedSourceDigest(basePayment);
  assert.notEqual(p,computeExpensePaymentRecordedSourceDigest({...basePayment,expensePaymentId:randomUUID()}));
  assert.notEqual(p,computeExpensePaymentRecordedSourceDigest({...basePayment,expenseId:randomUUID()}));
});

test('GL expense replay/conflict: exact replay, conflict, no receipt, invalid',()=>{
  const a=assessExpenseRecordedSource(baseRecorded);
  const receipt={sourceKey:a.sourceKey!,sourceDigest:a.sourceDigest!};
  assert.equal(compareExpenseSourceReceipt(a,receipt),'EXACT_REPLAY');
  assert.equal(compareExpenseSourceReceipt(a,null),'NO_RECEIPT');
  const changed=assessExpenseRecordedSource({...baseRecorded,amountMinor:'999'});
  assert.equal(compareExpenseSourceReceipt(changed,receipt),'SOURCE_CONFLICT');
  const differentSource=assessExpenseRecordedSource({...baseRecorded,expenseId:randomUUID()});
  assert.equal(compareExpenseSourceReceipt(differentSource,receipt),'SOURCE_CONFLICT');

  const voided=assessExpenseRecordedSource({...baseRecorded,status:'VOIDED'});
  assert.equal(compareExpenseSourceReceipt(voided,receipt),'INVALID');
  const badId=assessExpenseRecordedSource({...baseRecorded,expenseId:'not-a-uuid'});
  assert.equal(compareExpenseSourceReceipt(badId,receipt),'INVALID');
});

test('GL expense voided source is blocked and not comparable',()=>{
  for(const status of ['VOIDED','DRAFT','POSTED',''] as const){
    const a=assessExpenseRecordedSource({...baseRecorded,status:status as any});
    assert.equal(a.status,'BLOCKED');
    assert.equal(a.canPostJournal,false);
    assert.equal(a.noAccountMapping,true);
    assert.ok(a.blockers.includes(status==='VOIDED'?'EXPENSE_SOURCE_VOIDED':'EXPENSE_SOURCE_STATUS_INVALID'));
    assert.notEqual(a.blockers[0],'NO_ACCOUNT_MAPPING');
  }
});

test('GL expense tenant mismatch / invalid ids are guarded',()=>{
  const otherShop=randomUUID();
  const mismatch=assessExpenseRecordedSource(baseRecorded,otherShop);
  assert.equal(mismatch.status,'BLOCKED');
  assert.ok(mismatch.blockers.includes('EXPENSE_TENANT_MISMATCH'));
  assert.equal(mismatch.sourceKey,null);
  assert.equal(mismatch.sourceDigest,null);
  assert.equal(mismatch.canPostJournal,false);

  const badShop=assessExpenseRecordedSource({...baseRecorded,shopId:'bad'});
  assert.ok(badShop.blockers.includes('EXPENSE_TENANT_OR_ID_INVALID'));
  assert.equal(badShop.sourceKey,null);

  const badExpense=assessExpenseRecordedSource({...baseRecorded,expenseId:''});
  assert.ok(badExpense.blockers.includes('EXPENSE_TENANT_OR_ID_INVALID'));

  const badPayment=assessExpensePaymentRecordedSource({...basePayment,expensePaymentId:'nope'});
  assert.ok(badPayment.blockers.includes('EXPENSE_TENANT_OR_ID_INVALID'));
  const badLinkedExpense=assessExpensePaymentRecordedSource({...basePayment,expenseId:'nope'});
  assert.ok(badLinkedExpense.blockers.includes('EXPENSE_TENANT_OR_ID_INVALID'));
});

test('GL expense invalid amount and date guards fail closed',()=>{
  const badAmounts=['0','-1','1.5','01','', '99999999999999999999','NaN','1e3'];
  for(const amountMinor of badAmounts){
    const a=assessExpenseRecordedSource({...baseRecorded,amountMinor});
    assert.equal(a.status,'BLOCKED');
    assert.ok(a.blockers.includes('NONPOSITIVE_OR_INVALID_AMOUNT'));
    assert.equal(a.canPostJournal,false);
  }

  const badDates=[
    {...baseRecorded,occurredOn:'2026-2-10'},
    {...baseRecorded,occurredOn:'2026-12-32'},
    {...baseRecorded,recordedAt:'2026-12-10T10:15:30Z'}, // missing micros
    {...baseRecorded,recordedAt:'2026-12-10 10:15:30.123456Z'},
    {...baseRecorded,recordedDhakaDay:'2026-12-09'}, // mismatch with recordedAt
    {...baseRecorded,occurredOn:'2026-12-11',recordedAt:'2026-12-10T10:15:30.123456Z',recordedDhakaDay:'2026-12-10'}, // occurred after recorded day
    {...baseRecorded,occurredOn:'',recordedDhakaDay:''},
  ];
  for(const src of badDates){
    const a=assessExpenseRecordedSource(src as any);
    assert.equal(a.status,'BLOCKED');
    assert.ok(a.blockers.includes('EXPENSE_DATE_EVIDENCE_INCOMPLETE'));
    assert.equal(a.canPostJournal,false);
  }
});

test('GL expense admission never becomes postable and never proposes journal',()=>{
  const recorded=assessExpenseRecordedSource(baseRecorded);
  const paid=assessExpensePaymentRecordedSource(basePayment);
  for(const a of [recorded,paid]){
    assert.equal(a.canPostJournal,false);
    assert.equal(a.noAccountMapping,true);
    assert.equal(a.proposal,null);
    assert.equal(a.check,null);
    assert.ok(a.blockers.includes('NO_ACCOUNT_MAPPING'));
  }
  // even when source identity is valid, missing mapping keeps it blocked (not invalid for compare)
  assert.equal(compareExpenseSourceReceipt(recorded,{sourceKey:recorded.sourceKey!,sourceDigest:recorded.sourceDigest!}),'EXACT_REPLAY');
});

test('GL expense Dhaka day boundary is enforced deterministically',()=>{
  // 20:00:00Z is next day in Asia/Dhaka (+06:00)
  const utcLate={...baseRecorded,occurredOn:'2026-12-11',recordedAt:'2026-12-10T20:00:00.000000Z',recordedDhakaDay:'2026-12-11'};
  const ok=assessExpenseRecordedSource(utcLate);
  assert.deepEqual(ok.blockers,['NO_ACCOUNT_MAPPING']);
  assert.equal(ok.sourceDigest,computeExpenseRecordedSourceDigest(utcLate));

  const wrongDay={...utcLate,recordedDhakaDay:'2026-12-10'};
  const bad=assessExpenseRecordedSource(wrongDay);
  assert.ok(bad.blockers.includes('EXPENSE_DATE_EVIDENCE_INCOMPLETE'));
  assert.equal(compareExpenseSourceReceipt(bad,null),'INVALID');
});

test('GL expense backdated occurredOn is allowed only up to recorded Dhaka day',()=>{
  const backdated={...baseRecorded,occurredOn:'2026-12-01',recordedAt:'2026-12-10T10:15:30.123456Z',recordedDhakaDay:'2026-12-10'};
  const ok=assessExpenseRecordedSource(backdated);
  assert.deepEqual(ok.blockers,['NO_ACCOUNT_MAPPING']);
  assert.equal(ok.effectiveDay,'2026-12-01');
  const futureOccurred={...baseRecorded,occurredOn:'2026-12-11'};
  const bad=assessExpenseRecordedSource(futureOccurred);
  assert.ok(bad.blockers.includes('EXPENSE_DATE_EVIDENCE_INCOMPLETE'));
});
