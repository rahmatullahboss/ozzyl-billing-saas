import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFLINE_ALLOWED_MODES,
  OFFLINE_LEASE_TTL_DAYS,
  OFFLINE_LEASE_TTL_MS,
  computeOfflineCommandHash,
  computeOfflineLeaseExpiry,
  detectOfflineSaleConflicts,
  offlinePushCommandSchema,
  signOfflinePolicyLease,
  verifyOfflinePolicyLease,
  type ServerProductSnapshot,
} from '../src/offline/offline-sync-schema.js';

const TEST_SIGNING_KEY = 'unit-test-hmac-key-for-offline-lease-v1';
const SHOP_ID = '11111111-1111-4111-8111-111111111111';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const ACTOR_ID = '33333333-3333-4333-8333-333333333333';
const PROD_ID = '44444444-4444-4444-8444-444444444444';

test('offline lease: 7-day TTL is enforced and capped by FIXED subscription activeUntil', () => {
  assert.equal(OFFLINE_LEASE_TTL_DAYS, 7);
  const nowMs = Date.parse('2027-01-01T10:00:00.000Z');

  const ongoingExpiry = computeOfflineLeaseExpiry(nowMs, 'ONGOING', new Date('2027-01-02T00:00:00.000Z'));
  assert.equal(ongoingExpiry.getTime(), nowMs + OFFLINE_LEASE_TTL_MS);

  const shortSub = new Date('2027-01-03T10:00:00.000Z');
  const cappedExpiry = computeOfflineLeaseExpiry(nowMs, 'FIXED', shortSub);
  assert.equal(cappedExpiry.getTime(), shortSub.getTime());
});

test('offline lease: sign & verify succeeds, rejects tampering, expiry, and clock rollback', () => {
  const nowMs = Date.parse('2027-01-01T10:00:00.000Z');
  const lease = signOfflinePolicyLease(
    {
      leaseVersion: 1,
      shopId: SHOP_ID,
      deviceId: DEVICE_ID,
      actorId: ACTOR_ID,
      role: 'CASHIER',
      platform: 'WINDOWS_TAURI',
      sequencePrefix: 'OFF-D1',
      allowedModes: OFFLINE_ALLOWED_MODES,
      issuedAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + OFFLINE_LEASE_TTL_MS).toISOString(),
      serverTimeMs: nowMs,
    },
    TEST_SIGNING_KEY,
  );

  const ok = verifyOfflinePolicyLease(lease, TEST_SIGNING_KEY, { nowMs: nowMs + 3 * 24 * 3600 * 1000 });
  assert.equal(ok.ok, true);

  const tampered = { ...lease, payload: { ...lease.payload, role: 'OWNER' as const } };
  assert.deepEqual(verifyOfflinePolicyLease(tampered, TEST_SIGNING_KEY, { nowMs: nowMs + 1000 }), {
    ok: false,
    code: 'INVALID_SIGNATURE',
  });

  assert.deepEqual(verifyOfflinePolicyLease(lease, TEST_SIGNING_KEY, { nowMs: nowMs + OFFLINE_LEASE_TTL_MS }), {
    ok: false,
    code: 'LEASE_EXPIRED',
  });

  assert.deepEqual(verifyOfflinePolicyLease(lease, TEST_SIGNING_KEY, { nowMs: nowMs - 10 * 60 * 1000 }), {
    ok: false,
    code: 'CLOCK_ROLLBACK_DETECTED',
  });
});

test('offline command schema: validates CASH_SALE, DUE_SALE (with customer), and HOLD_CART', () => {
  const cash = offlinePushCommandSchema.parse({
    idempotencyKey: 'off_cmd_cash_00000001',
    commandType: 'CASH_SALE',
    localReceiptNo: 'OFF-D1-00001',
    clientCreatedAt: '2027-01-01T10:05:00.000Z',
    lines: [{ productId: PROD_ID, description: 'Napa 500mg', quantity: 2, unitPriceMinor: 1200, lineTotalMinor: 2400 }],
    subtotalMinor: 2400,
    discountMinor: 0,
    taxMinor: 0,
    totalMinor: 2400,
    paidMinor: 2400,
    dueMinor: 0,
    paymentMethod: 'CASH',
    customer: null,
  });
  assert.equal(cash.commandType, 'CASH_SALE');

  assert.throws(() =>
    offlinePushCommandSchema.parse({
      ...cash,
      idempotencyKey: 'off_cmd_due_00000001',
      commandType: 'DUE_SALE',
      paidMinor: 1000,
      dueMinor: 1400,
      customer: null,
    }),
  );

  const due = offlinePushCommandSchema.parse({
    ...cash,
    idempotencyKey: 'off_cmd_due_00000002',
    commandType: 'DUE_SALE',
    paidMinor: 1000,
    dueMinor: 1400,
    customer: { name: 'Karim Traders', phone: '01711000001' },
  });
  assert.equal(due.dueMinor, 1400);
  assert.equal(computeOfflineCommandHash(due).length, 64);

  assert.throws(() =>
    offlinePushCommandSchema.parse({
      ...cash,
      idempotencyKey: 'off_cmd_hold_00000001',
      commandType: 'HOLD_CART',
      paidMinor: 100,
      dueMinor: 0,
    }),
  );
});

test('offline conflict detection: flags PRICE_DRIFT, STOCK_OVERSELL, and DISABLED_PRODUCT', () => {
  const cmd = offlinePushCommandSchema.parse({
    idempotencyKey: 'off_cmd_conf_00000001',
    commandType: 'CASH_SALE',
    localReceiptNo: 'OFF-D1-00009',
    clientCreatedAt: '2027-01-01T11:00:00.000Z',
    lines: [{ productId: PROD_ID, description: 'Rice 5kg', quantity: 5, unitPriceMinor: 40000, lineTotalMinor: 200000 }],
    subtotalMinor: 200000,
    discountMinor: 0,
    taxMinor: 0,
    totalMinor: 200000,
    paidMinor: 200000,
    dueMinor: 0,
    paymentMethod: 'CASH',
    customer: null,
  });

  const serverMap = new Map<string, ServerProductSnapshot>([
    [
      PROD_ID,
      {
        id: PROD_ID,
        name: 'Rice 5kg',
        unitPriceMinor: 42000,
        active: true,
        trackStock: true,
        stockOnHand: 2,
      },
    ],
  ]);

  const conflicts = detectOfflineSaleConflicts(cmd, serverMap);
  const types = conflicts.map(c => c.type).sort();
  assert.deepEqual(types, ['PRICE_DRIFT', 'STOCK_OVERSELL']);

  const disabledMap = new Map<string, ServerProductSnapshot>([
    [PROD_ID, { id: PROD_ID, name: 'Rice 5kg', unitPriceMinor: 40000, active: false, trackStock: false, stockOnHand: 0 }],
  ]);
  assert.deepEqual(
    detectOfflineSaleConflicts(cmd, disabledMap).map(c => c.type),
    ['DISABLED_PRODUCT'],
  );
});
