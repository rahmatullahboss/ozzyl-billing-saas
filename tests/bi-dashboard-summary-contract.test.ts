import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBiDashboardSummary,
  validateBiDashboardSummary,
  type BiDashboardSummaryInput,
} from '../src/bi/dashboard-summary-contract.js';

const baseInput = (): BiDashboardSummaryInput => ({
  from: '2026-12-01',
  to: '2026-12-11',
  salesMinor: '12500',
  cashMinor: '8000',
  apDueMinor: '3000',
  arDueMinor: '4500',
  unknown: { sales: false, cash: false, apDue: false, arDue: false },
});

test('builds a typed read-only dashboard summary for known integer minor values', () => {
  const actual = buildBiDashboardSummary(baseInput());
  assert.deepEqual(actual, {
    version: 1,
    scope: 'SHOP_READ_ONLY',
    from: '2026-12-01',
    to: '2026-12-11',
    salesMinor: '12500',
    cashMinor: '8000',
    apDueMinor: '3000',
    arDueMinor: '4500',
    unknown: { sales: false, cash: false, apDue: false, arDue: false },
    ready: true,
    blockerCodes: [],
  });
  assert.equal(validateBiDashboardSummary(actual).ok, true);
});

test('known zero is allowed; unknown is explicit null and makes summary not ready', () => {
  const input = baseInput();
  input.salesMinor = '0';
  input.cashMinor = null;
  input.unknown = { sales: false, cash: true, apDue: false, arDue: false };
  const actual = buildBiDashboardSummary(input);
  assert.equal(actual.salesMinor, '0');
  assert.equal(actual.cashMinor, null);
  assert.equal(actual.unknown.cash, true);
  assert.equal(actual.ready, false);
  assert.ok(actual.blockerCodes.includes('METRIC_UNKNOWN_CASH'));
  assert.equal(validateBiDashboardSummary(actual).ok, true);
});

test('fails closed when unknown values are represented as zero', () => {
  const cases: Array<{ key: keyof BiDashboardSummaryInput; value: unknown }> = [
    { key: 'salesMinor', value: '0' },
    { key: 'cashMinor', value: 0 },
    { key: 'apDueMinor', value: '-0' },
    { key: 'arDueMinor', value: '00' },
  ];
  for (const c of cases) {
    const input = baseInput();
    (input as any)[c.key] = c.value;
    input.unknown = { sales: true, cash: true, apDue: true, arDue: true };
    const actual = buildBiDashboardSummary(input);
    assert.equal(actual.ready, false);
    assert.equal(actual[`${String(c.key)}` as 'salesMinor'], null);
  }

  const salesZero = buildBiDashboardSummary({
    ...baseInput(),
    salesMinor: '0',
    unknown: { sales: true, cash: false, apDue: false, arDue: false },
  });
  assert.equal(salesZero.ready, false);
  assert.deepEqual(salesZero.blockerCodes, ['UNKNOWN_REPRESENTED_AS_ZERO_SALES', 'METRIC_UNKNOWN_SALES']);
  assert.equal(salesZero.salesMinor, null);

  const arZeroNumber = buildBiDashboardSummary({
    ...baseInput(),
    arDueMinor: 0,
    unknown: { sales: false, cash: false, apDue: false, arDue: true },
  });
  assert.ok(arZeroNumber.blockerCodes.includes('UNKNOWN_REPRESENTED_AS_ZERO_ARDUE'));
  assert.equal(arZeroNumber.arDueMinor, null);
  assert.equal(arZeroNumber.ready, false);
});

test('fails closed when money values are non-integer', () => {
  const badValues: unknown[] = ['12.5', '1,000', '1e3', 'abc', '', ' ', 12.5, NaN, Infinity, -Infinity, -1.1];
  for (const bad of badValues) {
    const input = baseInput();
    input.salesMinor = bad;
    const actual = buildBiDashboardSummary(input);
    assert.equal(actual.ready, false, `expected fail-closed for ${String(bad)}`);
    assert.ok(actual.blockerCodes.includes('MONEY_NOT_INTEGER_SALES'), `missing blocker for ${String(bad)}`);
    assert.equal(actual.salesMinor, null);
  }
});

test('fails closed on bad dates, missing input, or invalid unknown flags', () => {
  assert.equal(buildBiDashboardSummary(null).ready, false);
  assert.ok(buildBiDashboardSummary(null).blockerCodes.includes('INPUT_INVALID'));

  const badDate = buildBiDashboardSummary({ ...baseInput(), from: '2026-02-30' });
  assert.equal(badDate.ready, false);
  assert.ok(badDate.blockerCodes.includes('DATE_RANGE_INVALID'));

  const reversed = buildBiDashboardSummary({ ...baseInput(), from: '2026-12-12', to: '2026-12-01' });
  assert.equal(reversed.ready, false);
  assert.ok(reversed.blockerCodes.includes('DATE_RANGE_INVALID'));

  const badFlags = buildBiDashboardSummary({ ...baseInput(), unknown: { sales: 'yes' } as any });
  assert.equal(badFlags.ready, false);
  assert.ok(badFlags.blockerCodes.includes('UNKNOWN_FLAGS_INVALID'));
  // unknown defaults to fail-closed when flags invalid
  assert.equal(badFlags.unknown.sales, true);
});

test('validator rejects unknown represented as zero or inconsistent ready flag', () => {
  const forged = {
    version: 1,
    scope: 'SHOP_READ_ONLY',
    from: '2026-12-01',
    to: '2026-12-11',
    salesMinor: '0',
    cashMinor: '100',
    apDueMinor: '200',
    arDueMinor: '300',
    unknown: { sales: true, cash: false, apDue: false, arDue: false },
    ready: true,
    blockerCodes: [],
  };
  const result = validateBiDashboardSummary(forged);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.blockerCodes.includes('UNKNOWN_REPRESENTED_AS_ZERO_SALES'));
  }

  const nonInt = validateBiDashboardSummary({
    ...buildBiDashboardSummary(baseInput()),
    cashMinor: '10.00',
    ready: true,
    blockerCodes: [],
  });
  assert.equal(nonInt.ok, false);
  if (!nonInt.ok) assert.ok(nonInt.blockerCodes.includes('MONEY_NOT_INTEGER_CASH'));

  const badReady = validateBiDashboardSummary({
    ...buildBiDashboardSummary(baseInput()),
    ready: false,
    blockerCodes: ['X'],
  });
  assert.equal(badReady.ok, false);
});

test('unknown with non-null value fails closed (not silently treated as known)', () => {
  const actual = buildBiDashboardSummary({
    ...baseInput(),
    apDueMinor: '500',
    unknown: { sales: false, cash: false, apDue: true, arDue: false },
  });
  assert.equal(actual.ready, false);
  assert.equal(actual.apDueMinor, null);
  assert.ok(actual.blockerCodes.includes('UNKNOWN_VALUE_MUST_BE_NULL_APDUE'));
});
