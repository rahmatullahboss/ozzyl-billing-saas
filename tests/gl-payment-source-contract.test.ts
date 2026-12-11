import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessPaymentSourceContract,
  type PaymentGlSourceCandidate,
} from '../src/retail/gl-payment-source-contract.js';

const shopId = '11111111-1111-4111-8111-111111111111';
const mappingId = '22222222-2222-4222-8222-222222222222';
const sourceKey = 'a'.repeat(64);

const valid: PaymentGlSourceCandidate = {
  shopId,
  sourceKey,
  mappingId,
  currency: 'BDT',
  debitMinor: '1500',
  creditMinor: '1500',
};

test('valid candidate is fail-closed by default with explicit not-admitted reason', () => {
  const d = assessPaymentSourceContract(valid);
  assert.deepEqual(d, {
    mode: 'PAYMENT_SOURCE_ADMISSION_CONTRACT_ONLY',
    status: 'BLOCKED',
    canPost: false,
    shopId,
    sourceKey,
    mappingId,
    currency: 'BDT',
    debitMinor: '1500',
    creditMinor: '1500',
    reasonCodes: ['PAYMENT_SOURCE_NOT_ADMITTED'],
  });
});

test('canPost is always false and status always BLOCKED even when fields are valid', () => {
  const d = assessPaymentSourceContract(valid);
  assert.equal(d.canPost, false);
  assert.equal(d.status, 'BLOCKED');
  assert.ok(d.reasonCodes.includes('PAYMENT_SOURCE_NOT_ADMITTED'));
});

test('requires explicit shopId uuid', () => {
  for (const shopId of [undefined, null, '', 'shop-1', '11111111-1111-4111-8111-11111111111G', 123]) {
    const d = assessPaymentSourceContract({ ...valid, shopId });
    assert.equal(d.shopId, null);
    assert.ok(d.reasonCodes.includes('SHOP_ID_INVALID'));
    assert.equal(d.canPost, false);
  }
});

test('requires explicit sourceKey (64-char lowercase hex digest)', () => {
  for (const sourceKey of [undefined, null, '', 'abc', 'A'.repeat(64), 'g'.repeat(64), 'a'.repeat(63), 'a'.repeat(65)]) {
    const d = assessPaymentSourceContract({ ...valid, sourceKey });
    assert.equal(d.sourceKey, null);
    assert.ok(d.reasonCodes.includes('SOURCE_KEY_INVALID'));
    assert.equal(d.canPost, false);
  }
});

test('requires explicit mappingId uuid', () => {
  for (const mappingId of [undefined, null, '', 'map-1', 'not-a-uuid']) {
    const d = assessPaymentSourceContract({ ...valid, mappingId });
    assert.equal(d.mappingId, null);
    assert.ok(d.reasonCodes.includes('MAPPING_ID_INVALID'));
    assert.equal(d.canPost, false);
  }
});

test('requires currency BDT (fail-closed for missing/wrong currency)', () => {
  for (const currency of [undefined, null, '', 'bdt', 'USD', 'BDT ', 'EUR', 'INR']) {
    const d = assessPaymentSourceContract({ ...valid, currency });
    assert.equal(d.currency, null);
    assert.ok(d.reasonCodes.includes('CURRENCY_NOT_BDT'));
    assert.equal(d.canPost, false);
  }
  assert.equal(assessPaymentSourceContract({ ...valid, currency: 'BDT' }).currency, 'BDT');
});

test('rejects invalid minor amount formats', () => {
  for (const bad of ['-1', '1.0', '01', '', ' ', '1,000', null, undefined, 100, 1n]) {
    const d = assessPaymentSourceContract({ ...valid, debitMinor: bad, creditMinor: '100' });
    assert.equal(d.debitMinor, null);
    assert.ok(d.reasonCodes.includes('AMOUNT_INVALID'));
    assert.equal(d.canPost, false);
  }
});

test('rejects overflow minor amount', () => {
  const d = assessPaymentSourceContract({ ...valid, debitMinor: '9223372036854775808', creditMinor: '9223372036854775808' });
  assert.equal(d.debitMinor, null);
  assert.equal(d.creditMinor, null);
  assert.ok(d.reasonCodes.includes('AMOUNT_INVALID'));
});

test('rejects non-positive amounts (zero) as explicit reason', () => {
  const d = assessPaymentSourceContract({ ...valid, debitMinor: '0', creditMinor: '0' });
  assert.equal(d.debitMinor, '0');
  assert.equal(d.creditMinor, '0');
  assert.ok(d.reasonCodes.includes('AMOUNT_NOT_POSITIVE'));
  assert.equal(d.canPost, false);
});

test('rejects unbalanced minor amounts', () => {
  const d = assessPaymentSourceContract({ ...valid, debitMinor: '1500', creditMinor: '1400' });
  assert.equal(d.debitMinor, '1500');
  assert.equal(d.creditMinor, '1400');
  assert.ok(d.reasonCodes.includes('AMOUNTS_UNBALANCED'));
  assert.ok(!d.reasonCodes.includes('AMOUNT_INVALID'));
  assert.equal(d.canPost, false);
});

test('accepts max safe positive minor amount when balanced', () => {
  const max = '9223372036854775807';
  const d = assessPaymentSourceContract({ ...valid, debitMinor: max, creditMinor: max });
  assert.equal(d.debitMinor, max);
  assert.equal(d.creditMinor, max);
  assert.deepEqual(d.reasonCodes, ['PAYMENT_SOURCE_NOT_ADMITTED']);
});

test('accumulates multiple reason codes for an empty/invalid candidate', () => {
  const d = assessPaymentSourceContract({
    shopId: '',
    sourceKey: '',
    mappingId: '',
    currency: 'USD',
    debitMinor: '-1',
    creditMinor: 'x',
  });
  assert.equal(d.canPost, false);
  assert.equal(d.status, 'BLOCKED');
  assert.equal(d.shopId, null);
  assert.equal(d.sourceKey, null);
  assert.equal(d.mappingId, null);
  assert.equal(d.currency, null);
  assert.deepEqual(d.reasonCodes, [
    'SHOP_ID_INVALID',
    'SOURCE_KEY_INVALID',
    'MAPPING_ID_INVALID',
    'CURRENCY_NOT_BDT',
    'AMOUNT_INVALID',
    'PAYMENT_SOURCE_NOT_ADMITTED',
  ]);
});

test('unbalanced but otherwise valid amounts report both not-positive? no, and unbalanced', () => {
  const d = assessPaymentSourceContract({ ...valid, debitMinor: '100', creditMinor: '200' });
  assert.deepEqual(d.reasonCodes, ['AMOUNTS_UNBALANCED', 'PAYMENT_SOURCE_NOT_ADMITTED']);
});

test('one zero one positive is unbalanced and non-positive (explicit)', () => {
  const d = assessPaymentSourceContract({ ...valid, debitMinor: '0', creditMinor: '100' });
  assert.ok(d.reasonCodes.includes('AMOUNT_NOT_POSITIVE'));
  assert.ok(d.reasonCodes.includes('AMOUNTS_UNBALANCED'));
  assert.equal(d.canPost, false);
});
