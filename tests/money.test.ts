import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateLines, quantityMills, takaToMinor, formatBDT } from '../src/money.js';

test('bill totals are exact in poisha for qty x unit price', () => {
  const result = calculateLines([
    { description: 'চা', quantity: '2', unitPriceMinor: 1500 },
    { description: 'বিস্কুট', quantity: '1', unitPriceMinor: 2000 }
  ]);
  assert.equal(result.totalMinor, 5000);
  assert.deepEqual(result.lines.map((x) => x.lineTotalMinor), [3000, 2000]);
});
test('fractional quantity rounds once per line half-up', () => {
  assert.equal(calculateLines([{ description: 'W', quantity: '0.333', unitPriceMinor: 1001 }]).totalMinor, 333);
  assert.equal(calculateLines([{ description: 'X', quantity: '0.001', unitPriceMinor: 500 }]).totalMinor, 1);
});
test('bad quantity and amount are rejected', () => {
  for (const x of ['0', '-1', 'NaN', '0.000', '1.0000', '01']) assert.throws(() => quantityMills(x));
  assert.throws(() => calculateLines([{ description: '', quantity: '1', unitPriceMinor: 100 }]));
  assert.throws(() => calculateLines([{ description: 'x', quantity: '1', unitPriceMinor: -50 }]));
  assert.throws(() => takaToMinor('1.222'));
});
test('BDT display and parsing', () => {
  assert.equal(takaToMinor('19.99'), 1999);
  assert.equal(formatBDT(1999), '৳19.99');
});
