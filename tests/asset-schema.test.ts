import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  ASSET_STATUSES,
  MAX_ASSET_COST_MINOR,
  assetRegisterSchema,
  parseAssetRegister,
  safeParseAssetRegister
} from '../src/assets/asset-schema.ts';

const base = {
  assetId: '11111111-1111-4111-8111-111111111111',
  shopId: '22222222-2222-4222-8222-222222222222',
  name: '  Front Counter Laptop  ',
  category: '  Electronics  ',
  acquisitionDate: '2026-12-01',
  acquisitionCostMinor: 150000,
  residualValueMinor: 10000,
  usefulLifeMonths: 36,
  status: 'draft' as const
};

test('asset statuses are the fixed foundation set', () => {
  assert.deepEqual([...ASSET_STATUSES], ['draft', 'active', 'disposed']);
});

test('parses a valid asset register record and trims text', () => {
  const parsed = parseAssetRegister(base);
  assert.equal(parsed.name, 'Front Counter Laptop');
  assert.equal(parsed.category, 'Electronics');
  assert.equal(parsed.status, 'draft');
  assert.equal(parsed.branchId, undefined);
});

test('accepts optional branchId as uuid or null and all statuses', () => {
  for (const status of ASSET_STATUSES) {
    const withNull = assetRegisterSchema.parse({...base, status, branchId: null});
    assert.equal(withNull.branchId, null);
    const withId = assetRegisterSchema.parse({
      ...base,
      status,
      branchId: '33333333-3333-4333-8333-333333333333'
    });
    assert.equal(withId.branchId, '33333333-3333-4333-8333-333333333333');
  }
});

test('accepts zero-cost and zero-residual values at schema boundary', () => {
  const parsed = parseAssetRegister({
    ...base,
    acquisitionCostMinor: 0,
    residualValueMinor: 0,
    usefulLifeMonths: 1
  });
  assert.equal(parsed.acquisitionCostMinor, 0);
  assert.equal(parsed.residualValueMinor, 0);
});

test('rejects unknown keys (strict contract)', () => {
  const result = safeParseAssetRegister({...base, ledgerAccountId: 'x'});
  assert.equal(result.success, false);
});

test('rejects missing required fields and invalid ids', () => {
  const missing = safeParseAssetRegister({...base, shopId: undefined});
  assert.equal(missing.success, false);

  const badId = safeParseAssetRegister({...base, assetId: 'not-a-uuid'});
  assert.equal(badId.success, false);
});

test('rejects invalid acquisitionDate format and impossible calendar date', () => {
  assert.equal(safeParseAssetRegister({...base, acquisitionDate: '20261201'}).success, false);
  assert.equal(safeParseAssetRegister({...base, acquisitionDate: '2026-02-31'}).success, false);
  assert.equal(safeParseAssetRegister({...base, acquisitionDate: '2026-13-01'}).success, false);
});

test('rejects non-integer, negative, or unsafe money values', () => {
  assert.equal(safeParseAssetRegister({...base, acquisitionCostMinor: -1}).success, false);
  assert.equal(safeParseAssetRegister({...base, acquisitionCostMinor: 10.5}).success, false);
  assert.equal(safeParseAssetRegister({...base, residualValueMinor: -1}).success, false);
  assert.equal(safeParseAssetRegister({...base, acquisitionCostMinor: Number.MAX_SAFE_INTEGER + 1}).success, false);
  assert.equal(safeParseAssetRegister({...base, acquisitionCostMinor: MAX_ASSET_COST_MINOR + 1}).success, false);
});

test('rejects residual value greater than acquisition cost', () => {
  const result = safeParseAssetRegister({...base, acquisitionCostMinor: 1000, residualValueMinor: 1001});
  assert.equal(result.success, false);
  if (!result.success) {
    assert.equal(result.error.issues.some((issue) => issue.path.join('.') === 'residualValueMinor'), true);
  }
});

test('rejects invalid useful life and status', () => {
  assert.equal(safeParseAssetRegister({...base, usefulLifeMonths: 0}).success, false);
  assert.equal(safeParseAssetRegister({...base, usefulLifeMonths: 1.2}).success, false);
  assert.equal(safeParseAssetRegister({...base, usefulLifeMonths: 1201}).success, false);
  assert.equal(safeParseAssetRegister({...base, status: 'retired'}).success, false);
});
