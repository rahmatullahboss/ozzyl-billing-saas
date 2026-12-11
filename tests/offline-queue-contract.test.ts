import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertOfflineQueueEntry,
  isOfflineAuthMarkerExpired,
  OFFLINE_QUEUE_STATUSES,
  validateOfflineQueueEntry,
} from '../src/offline/offline-queue-contract.js';

const NOW = '2026-12-11T12:00:00.000Z';

function validEntry() {
  return {
    shopId: 'shop-1',
    deviceId: 'device-1',
    sessionId: 'session-1',
    idempotencyKey: 'idem-123',
    createdAt: '2026-12-11T11:59:30.000Z',
    payloadHash: 'sha256:abc123',
    authExpiresAt: '2026-12-11T12:05:00.000Z',
    status: 'draft' as const,
  };
}

test('offline queue contract: accepts valid draft-only entry with required bindings', () => {
  const r = validateOfflineQueueEntry(validEntry(), { now: NOW });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.entry.shopId, 'shop-1');
  assert.equal(r.entry.deviceId, 'device-1');
  assert.equal(r.entry.sessionId, 'session-1');
  assert.equal(r.entry.idempotencyKey, 'idem-123');
  assert.equal(r.entry.payloadHash, 'sha256:abc123');
  assert.equal(r.entry.status, 'draft');
  assert.equal(r.entry.createdAt, '2026-12-11T11:59:30.000Z');
  assert.equal(r.entry.authExpiresAt, '2026-12-11T12:05:00.000Z');
  assert.equal(Object.isFrozen(r.entry), true);
});

test('offline queue contract: accepts all declared statuses', () => {
  for (const status of OFFLINE_QUEUE_STATUSES) {
    const r = validateOfflineQueueEntry({ ...validEntry(), status }, { now: NOW });
    assert.equal(r.ok, true, `expected status ${status} to be accepted`);
  }
});

test('offline queue contract: rejects missing binding fields (fail-closed)', () => {
  for (const field of ['shopId', 'deviceId', 'sessionId'] as const) {
    const input = { ...validEntry() } as Record<string, unknown>;
    delete input[field];
    const r = validateOfflineQueueEntry(input, { now: NOW });
    assert.deepEqual(r, {
      ok: false,
      code: 'MISSING_BINDING',
      message: 'shopId, deviceId, and sessionId are required bindings.',
    });
  }
  const blank = validateOfflineQueueEntry({ ...validEntry(), shopId: '   ' }, { now: NOW });
  assert.equal(blank.ok, false);
  if (!blank.ok) assert.equal(blank.code, 'MISSING_BINDING');
});

test('offline queue contract: rejects missing auth marker', () => {
  const missing = { ...validEntry() } as Record<string, unknown>;
  delete missing.authExpiresAt;
  const r = validateOfflineQueueEntry(missing, { now: NOW });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.code, 'MISSING_AUTH_MARKER');

  const invalid = validateOfflineQueueEntry({ ...validEntry(), authExpiresAt: 'not-a-date' }, { now: NOW });
  assert.equal(invalid.ok, false);
  if (!invalid.ok) assert.equal(invalid.code, 'MISSING_AUTH_MARKER');
});

test('offline queue contract: rejects expired auth marker (fail-closed)', () => {
  const expired = validateOfflineQueueEntry(
    { ...validEntry(), authExpiresAt: '2026-12-11T11:59:59.000Z' },
    { now: NOW },
  );
  assert.equal(expired.ok, false);
  if (!expired.ok) assert.equal(expired.code, 'EXPIRED_AUTH_MARKER');

  // boundary: equal to now is expired (fail-closed)
  const boundary = validateOfflineQueueEntry(
    { ...validEntry(), authExpiresAt: NOW },
    { now: NOW },
  );
  assert.equal(boundary.ok, false);
  if (!boundary.ok) assert.equal(boundary.code, 'EXPIRED_AUTH_MARKER');
});

test('offline queue contract: rejects invalid entry shape and required fields', () => {
  assert.equal(validateOfflineQueueEntry(null, { now: NOW }).ok, false);
  assert.equal(validateOfflineQueueEntry([], { now: NOW }).ok, false);

  const noIdem = validateOfflineQueueEntry({ ...validEntry(), idempotencyKey: '' }, { now: NOW });
  assert.equal(noIdem.ok, false);
  if (!noIdem.ok) assert.equal(noIdem.code, 'INVALID_IDEMPOTENCY_KEY');

  const badCreated = validateOfflineQueueEntry({ ...validEntry(), createdAt: 'yesterday' }, { now: NOW });
  assert.equal(badCreated.ok, false);
  if (!badCreated.ok) assert.equal(badCreated.code, 'INVALID_CREATED_AT');

  const noHash = validateOfflineQueueEntry({ ...validEntry(), payloadHash: '' }, { now: NOW });
  assert.equal(noHash.ok, false);
  if (!noHash.ok) assert.equal(noHash.code, 'INVALID_PAYLOAD_HASH');

  const badStatus = validateOfflineQueueEntry({ ...validEntry(), status: 'committed' }, { now: NOW });
  assert.equal(badStatus.ok, false);
  if (!badStatus.ok) assert.equal(badStatus.code, 'INVALID_STATUS');
});

test('offline queue contract: assert helper throws fail-closed error with code', () => {
  assert.throws(
    () => assertOfflineQueueEntry({ ...validEntry(), sessionId: '' }, { now: NOW }),
    (e: unknown) => {
      const err = e as Error & { code?: string };
      assert.equal(err.code, 'MISSING_BINDING');
      assert.match(err.message, /required bindings/);
      return true;
    },
  );

  const ok = assertOfflineQueueEntry(validEntry(), { now: NOW });
  assert.equal(ok.status, 'draft');
});

test('offline queue contract: auth marker expiry helper is fail-closed', () => {
  assert.equal(isOfflineAuthMarkerExpired('2026-12-11T12:05:00.000Z', NOW), false);
  assert.equal(isOfflineAuthMarkerExpired('2026-12-11T11:00:00.000Z', NOW), true);
  assert.equal(isOfflineAuthMarkerExpired(undefined, NOW), true);
  assert.equal(isOfflineAuthMarkerExpired('bad', NOW), true);
  assert.equal(isOfflineAuthMarkerExpired('2026-12-11T12:05:00.000Z', 'bad-now'), true);
});
