import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertDraftOnlyOfflineQueueEntry,
  OFFLINE_QUEUE_FORBIDDEN_FINANCIAL_FIELDS,
  validateDraftOnlyOfflineQueueEntry,
  validateOfflineQueueEntry,
} from '../src/offline/offline-queue-contract.js';

const NOW = '2026-12-11T12:00:00.000Z';

function validDraftEntry() {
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

test('offline queue hardening: rejects forbidden financial/sync fields (no cached price reuse / no unsafe financial sync)', () => {
  for (const field of OFFLINE_QUEUE_FORBIDDEN_FINANCIAL_FIELDS) {
    const input = { ...validDraftEntry(), [field]: 123 };
    const r = validateOfflineQueueEntry(input, { now: NOW });
    assert.equal(r.ok, false, `expected forbidden field ${field} to be rejected`);
    if (!r.ok) {
      assert.equal(r.code, 'FORBIDDEN_FINANCIAL_FIELD');
      assert.match(r.message, /Forbidden financial\/sync field/);
      assert.match(r.message, new RegExp(field));
    }
  }
});

test('offline queue hardening: forbidden-field guard is fail-closed even when value is null/empty', () => {
  const withNullPrice = { ...validDraftEntry(), price: null };
  const r = validateOfflineQueueEntry(withNullPrice, { now: NOW });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.code, 'FORBIDDEN_FINANCIAL_FIELD');

  const withEmptyLines = { ...validDraftEntry(), lines: [] };
  const r2 = validateOfflineQueueEntry(withEmptyLines, { now: NOW });
  assert.equal(r2.ok, false);
  if (!r2.ok) assert.equal(r2.code, 'FORBIDDEN_FINANCIAL_FIELD');
});

test('offline queue hardening: draft-only validator accepts draft and rejects non-draft statuses', () => {
  const ok = validateDraftOnlyOfflineQueueEntry(validDraftEntry(), { now: NOW });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.entry.status, 'draft');

  for (const status of ['pending_sync', 'rejected', 'synced'] as const) {
    const r = validateDraftOnlyOfflineQueueEntry({ ...validDraftEntry(), status }, { now: NOW });
    assert.equal(r.ok, false, `expected ${status} to be rejected for draft-only admission`);
    if (!r.ok) {
      assert.equal(r.code, 'INVALID_DRAFT_STATUS');
      assert.match(r.message, /draft-only/);
    }
  }
});

test('offline queue hardening: draft-only assert throws fail-closed error with code', () => {
  assert.throws(
    () => assertDraftOnlyOfflineQueueEntry({ ...validDraftEntry(), status: 'pending_sync' }, { now: NOW }),
    (e: unknown) => {
      const err = e as Error & { code?: string };
      assert.equal(err.code, 'INVALID_DRAFT_STATUS');
      return true;
    },
  );

  const ok = assertDraftOnlyOfflineQueueEntry(validDraftEntry(), { now: NOW });
  assert.equal(ok.status, 'draft');
});

test('offline queue hardening: sanitized accepted entry does not expose extra fields (no price leak)', () => {
  // A clean entry validates and the returned object only contains the contract fields.
  const r = validateOfflineQueueEntry({ ...validDraftEntry() }, { now: NOW });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  const keys = Object.keys(r.entry).sort();
  assert.deepEqual(keys, [
    'authExpiresAt',
    'createdAt',
    'deviceId',
    'idempotencyKey',
    'payloadHash',
    'sessionId',
    'shopId',
    'status',
  ]);
  // No price/money/sync keys present on the sanitized entry.
  for (const forbidden of OFFLINE_QUEUE_FORBIDDEN_FINANCIAL_FIELDS) {
    assert.equal(Object.prototype.hasOwnProperty.call(r.entry, forbidden), false);
  }
});
