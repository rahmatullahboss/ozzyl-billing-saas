import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ENTITLEMENT_SOURCES,
  evaluateEntitlement,
  isEntitlementSource,
  type EntitlementRecord
} from '../src/commercial/entitlement-contract.js';

const baseEntitlements: readonly EntitlementRecord[] = [
  { planCode: 'starter', featureKey: 'pos.billing', enabled: true, source: 'system' },
  { planCode: 'starter', featureKey: 'inventory.basic', enabled: true, source: 'admin', limits: [{ key: 'products', value: 500 }] },
  { planCode: 'starter', featureKey: 'pharmacy.batch', enabled: false, source: 'manual' },
  { planCode: 'business', featureKey: 'pos.billing', enabled: true, source: 'system' },
  { planCode: 'business', featureKey: 'inventory.advanced', enabled: true, source: 'admin', limits: [{ key: 'warehouses', value: 2 }] }
];

test('entitlement sources contract is explicit and stable', () => {
  assert.deepEqual(ENTITLEMENT_SOURCES, ['manual', 'admin', 'system']);
  assert.equal(isEntitlementSource('manual'), true);
  assert.equal(isEntitlementSource('admin'), true);
  assert.equal(isEntitlementSource('system'), true);
  assert.equal(isEntitlementSource('owner'), false);
  assert.equal(isEntitlementSource(''), false);
});

test('known enabled entitlement is entitled with source and limits', () => {
  const result = evaluateEntitlement({
    planCode: 'starter',
    featureKey: 'inventory.basic',
    entitlements: baseEntitlements
  });
  assert.deepEqual(result, {
    planCode: 'starter',
    featureKey: 'inventory.basic',
    entitled: true,
    enabled: true,
    reason: 'entitled',
    source: 'admin',
    limits: [{ key: 'products', value: 500 }]
  });
});

test('known disabled entitlement is fail-closed as disabled', () => {
  const result = evaluateEntitlement({
    planCode: 'starter',
    featureKey: 'pharmacy.batch',
    entitlements: baseEntitlements
  });
  assert.equal(result.entitled, false);
  assert.equal(result.enabled, false);
  assert.equal(result.reason, 'disabled');
  assert.equal(result.source, 'manual');
});

test('unknown plan is fail-closed', () => {
  const result = evaluateEntitlement({
    planCode: 'enterprise',
    featureKey: 'pos.billing',
    entitlements: baseEntitlements
  });
  assert.deepEqual(result, {
    planCode: 'enterprise',
    featureKey: 'pos.billing',
    entitled: false,
    enabled: false,
    reason: 'unknown_plan'
  });
});

test('unknown feature for a known plan is fail-closed', () => {
  const result = evaluateEntitlement({
    planCode: 'starter',
    featureKey: 'inventory.advanced',
    entitlements: baseEntitlements
  });
  assert.deepEqual(result, {
    planCode: 'starter',
    featureKey: 'inventory.advanced',
    entitled: false,
    enabled: false,
    reason: 'unknown_feature'
  });
});

test('invalid input is fail-closed', () => {
  const missingPlan = evaluateEntitlement({ planCode: '', featureKey: 'pos.billing', entitlements: baseEntitlements });
  assert.equal(missingPlan.entitled, false);
  assert.equal(missingPlan.reason, 'invalid_input');

  const missingFeature = evaluateEntitlement({ planCode: 'starter', featureKey: '   ', entitlements: baseEntitlements });
  assert.equal(missingFeature.entitled, false);
  assert.equal(missingFeature.reason, 'invalid_input');

  const badEntitlements = evaluateEntitlement({
    planCode: 'starter',
    featureKey: 'pos.billing',
    entitlements: null as unknown as EntitlementRecord[]
  });
  assert.equal(badEntitlements.entitled, false);
  assert.equal(badEntitlements.reason, 'invalid_input');
});

test('malformed matching record is fail-closed', () => {
  const badSource = evaluateEntitlement({
    planCode: 'starter',
    featureKey: 'pos.billing',
    entitlements: [{ planCode: 'starter', featureKey: 'pos.billing', enabled: true, source: 'owner' as unknown as EntitlementRecord['source'] }]
  });
  assert.equal(badSource.entitled, false);
  assert.equal(badSource.reason, 'invalid_record');

  const badLimits = evaluateEntitlement({
    planCode: 'starter',
    featureKey: 'pos.billing',
    entitlements: [{ planCode: 'starter', featureKey: 'pos.billing', enabled: true, source: 'admin', limits: [{ key: 'x', value: Number.NaN }] }]
  });
  assert.equal(badLimits.entitled, false);
  assert.equal(badLimits.reason, 'invalid_record');
});

test('duplicate matching records are ambiguous and fail-closed', () => {
  const result = evaluateEntitlement({
    planCode: 'starter',
    featureKey: 'pos.billing',
    entitlements: [
      { planCode: 'starter', featureKey: 'pos.billing', enabled: true, source: 'admin' },
      { planCode: 'starter', featureKey: 'pos.billing', enabled: false, source: 'system' }
    ]
  });
  assert.equal(result.entitled, false);
  assert.equal(result.reason, 'invalid_record');
});

test('evaluation does not mutate input', () => {
  const entitlements: EntitlementRecord[] = [
    { planCode: 'starter', featureKey: 'pos.billing', enabled: true, source: 'system', limits: [{ key: 'shops', value: 1 }] }
  ];
  const snapshot = structuredClone(entitlements);
  const result = evaluateEntitlement({ planCode: 'starter', featureKey: 'pos.billing', entitlements });
  assert.equal(result.entitled, true);
  assert.deepEqual(entitlements, snapshot);
});
