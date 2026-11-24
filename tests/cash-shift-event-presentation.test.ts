import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cashShiftEventPresentation} from '../web/retail/cash-shift-event-presentation.js';
import {translate} from '../web/i18n.js';

test('original drawer event presentation agrees with source accounting direction',()=>{
 for(const kind of ['CASH_SALE','CASH_COLLECTION','CASH_TOPUP'])
  assert.equal(cashShiftEventPresentation(kind).sign,'+',kind);
 for(const kind of ['CASH_REFUND','CASH_PAID_OUT','CASH_RECORD_CORRECTION'])
  assert.equal(cashShiftEventPresentation(kind).sign,'-',kind);
 const correction=cashShiftEventPresentation('CASH_RECORD_CORRECTION');
 assert.equal(correction.translationKey,'shift.recordCorrectionEvent');
 assert.match(translate(correction.translationKey,'bn'),/রিফান্ড নয়/);
 assert.match(translate(correction.translationKey,'en'),/not a refund/);
 assert.notEqual(correction.translationKey,cashShiftEventPresentation('CASH_REFUND').translationKey);
});

test('unknown future event does not masquerade as refund or positive collection',()=>{
 const unknown=cashShiftEventPresentation('OTHER_FUTURE_TYPE');
 assert.equal(unknown.sign,'?');
 assert.equal(unknown.translationKey,'shift.unknownEvent');
 assert.match(translate(unknown.translationKey,'en'),/review required/);
});
