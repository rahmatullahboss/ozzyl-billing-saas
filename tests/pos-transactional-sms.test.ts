import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SMS_TEMPLATES,calendarDaysBetween,currencyMinor,dhakaDate,
  isTransactionalSmsEvent,normalizedBdPhone,reminderStillEligible,
  renderTransactionalSms,retryDelaySeconds,smsDedupeKey,
  type TransactionalSmsEvent
} from '../shared/pos-transactional-sms.js';

const link='https://billing.ozzyl.com/invoice/123e4567-e89b-12d3-a456-426614174000#privateCapability';
const variables={shopName:'Demo Electronics',invoiceNo:'INV-151',
  amountMinor:350050,dueDate:'2026-11-17',invoiceUrl:link};
test('Dhaka day transitions at 18:00 UTC and crosses a new year',()=>{
  assert.equal(dhakaDate(new Date('2026-11-15T17:59:59Z')),'2026-11-15');
  assert.equal(dhakaDate(new Date('2026-11-15T18:00:00Z')),'2026-11-16');
  assert.equal(dhakaDate(new Date('2026-12-31T18:00:00Z')),'2027-01-01');
  assert.throws(()=>dhakaDate(new Date('wrong')));
});
test('calendar day offsets do not depend on server timezone/DST',()=>{
  assert.equal(calendarDaysBetween('2026-11-16','2026-11-19'),3);
  assert.equal(calendarDaysBetween('2026-11-16','2026-11-15'),-1);
  assert.equal(calendarDaysBetween('2026-12-31','2027-01-01'),1);
  assert.throws(()=>calendarDaysBetween('2026-02-30','2026-03-01'));
});
test('only Bangladesh mobile numbers are canonicalized',()=>{
  assert.equal(normalizedBdPhone('01712345678'),'+8801712345678');
  assert.equal(normalizedBdPhone('8801712345678'),'+8801712345678');
  assert.equal(normalizedBdPhone('+880 1712 345678'),'+8801712345678');
  assert.equal(normalizedBdPhone('0191234567'),null);
  assert.equal(normalizedBdPhone('017123456789'),null);
  assert.equal(normalizedBdPhone('not a phone'),null);
});
test('invoice/source/event/shop dedupe remains deterministic and isolated',()=>{
  const source=['shop-A','invoice-A','SALE_CONFIRMED','sale:invoice-A'];
  assert.equal(smsDedupeKey(source),smsDedupeKey(source));
  assert.match(smsDedupeKey(source),/^[a-f0-9]{64}$/);
  assert.notEqual(smsDedupeKey(source),
    smsDedupeKey(['shop-B',...source.slice(1)]));
  assert.notEqual(smsDedupeKey(source),
    smsDedupeKey(['shop-A','invoice-A','EMI_DUE','sale:invoice-A']));
  assert.throws(()=>smsDedupeKey(['']));
});
test('all required events have Bangla and English default templates',()=>{
  const events:TransactionalSmsEvent[]=['SALE_CONFIRMED','EMI_DUE',
    'EMI_EARLY_3','EMI_EARLY_1','EMI_OVERDUE','PAYMENT_RECEIVED','EMI_COMPLETED'];
  for(const event of events){
    assert.equal(isTransactionalSmsEvent(event),true);
    for(const locale of ['bn','en'] as const){
      assert.ok(DEFAULT_SMS_TEMPLATES[locale][event]);
      const text=renderTransactionalSms(event,locale,variables);
      assert.ok(text.includes(link));
      assert.ok(text.includes('Demo Electronics'));
      assert.ok(!/\[[A-Za-z ]+\]/.test(text));
    }
  }
  assert.equal(isTransactionalSmsEvent('PROMOTIONAL_OFFERS'),false);
});
test('server-side amount rendering preserves exact minor units',()=>{
  assert.equal(currencyMinor(0),'0.00');
  assert.equal(currencyMinor(125),'1.25');
  assert.equal(currencyMinor(123456789),'1,234,567.89');
  assert.throws(()=>currencyMinor(-1));
  assert.throws(()=>currencyMinor('9007199254740992'));
});
test('unsafe or missing link is never rendered',()=>{
  assert.throws(()=>renderTransactionalSms('SALE_CONFIRMED','en',
    {...variables,invoiceUrl:'http://billing.example/invoice/x'}));
  assert.throws(()=>renderTransactionalSms('SALE_CONFIRMED','en',
    {...variables,invoiceUrl:'https://u:p@billing.example/invoice/x'}));
  assert.throws(()=>renderTransactionalSms('EMI_DUE','en',
    {...variables,dueDate:''}));
  assert.throws(()=>renderTransactionalSms('SALE_CONFIRMED','en',
    variables,'test [Not Approved]'));
});
test('provider retries are bounded; ambiguous provider acceptance must not retry',()=>{
  assert.equal(retryDelaySeconds(1),60);
  assert.equal(retryDelaySeconds(2),120);
  assert.equal(retryDelaySeconds(5),960);
  assert.throws(()=>retryDelaySeconds(0));
  assert.throws(()=>retryDelaySeconds(6));
});
const eligible={
  invoiceStatus:'POSTED',deliveryStage:'READY',
  planStatus:'ACTIVE',effectiveStatus:'ACTIVE',
  revision:3,currentRevision:3,installmentRemainingMinor:12500,
  invoiceRemainingMinor:28000,hasReturnsOrRefunds:false,
  customerActive:true,transactionAllowed:true,
  phoneAtSend:'+8801712345678',phoneAtQueue:'01712345678'
};
test('pending EMI eligibility is derived from current evidence',()=>{
  assert.equal(reminderStillEligible(eligible),true);
  for(const changed of [
    {invoiceStatus:'VOIDED'},{invoiceStatus:'REFUNDED'},
    {deliveryStage:'CANCELLED'},{planStatus:'CANCELLED'},
    {effectiveStatus:'SETTLED'},{revision:2},
    {installmentRemainingMinor:0},{invoiceRemainingMinor:0},
    {hasReturnsOrRefunds:true},{customerActive:false},
    {transactionAllowed:false},{phoneAtSend:'01912345678'}
  ]){
    assert.equal(reminderStillEligible({...eligible,...changed}),false,
      JSON.stringify(changed));
  }
});
