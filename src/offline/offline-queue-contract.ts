/**
 * OFF-01 / A07 — draft-only offline queue entry contract (pure, no DB, no sync).
 *
 * This module defines a fail-closed validation contract for a local draft queue
 * entry. It does NOT execute sync, does NOT commit money/stock, and does NOT
 * authorize offline financial posting. Server remains the only authority for
 * any real sale/stock/payment effect.
 */

export const OFFLINE_QUEUE_STATUSES = ['draft', 'pending_sync', 'rejected', 'synced'] as const;
export type OfflineQueueStatus = (typeof OFFLINE_QUEUE_STATUSES)[number];

export type OfflineQueueEntry = Readonly<{
  shopId: string;
  deviceId: string;
  sessionId: string;
  idempotencyKey: string;
  createdAt: string;
  payloadHash: string;
  /** Auth marker expiry (ISO timestamp). Missing or expired => fail-closed. */
  authExpiresAt: string;
  status: OfflineQueueStatus;
}>;

export type OfflineQueueValidationOk = Readonly<{ ok: true; entry: OfflineQueueEntry }>;
export type OfflineQueueValidationErr = Readonly<{ ok: false; code: OfflineQueueRejectCode; message: string }>;
export type OfflineQueueValidationResult = OfflineQueueValidationOk | OfflineQueueValidationErr;

export const OFFLINE_QUEUE_REJECT_CODES = [
  'INVALID_ENTRY',
  'MISSING_BINDING',
  'MISSING_AUTH_MARKER',
  'EXPIRED_AUTH_MARKER',
  'INVALID_CREATED_AT',
  'INVALID_IDEMPOTENCY_KEY',
  'INVALID_PAYLOAD_HASH',
  'INVALID_STATUS',
  'FORBIDDEN_FINANCIAL_FIELD',
  'INVALID_DRAFT_STATUS',
] as const;
export type OfflineQueueRejectCode = (typeof OFFLINE_QUEUE_REJECT_CODES)[number];

const MAX_ID = 128;
const MAX_HASH = 256;

/**
 * Fields that must never be present on a draft-only offline queue entry.
 * Offline safety gate: no cached price reuse / no unsafe financial sync.
 * Presence of any of these is fail-closed rejected.
 */
export const OFFLINE_QUEUE_FORBIDDEN_FINANCIAL_FIELDS = [
  'price',
  'prices',
  'unitPrice',
  'unitPriceMinor',
  'total',
  'totalMinor',
  'subtotal',
  'subtotalMinor',
  'grandTotal',
  'amount',
  'amountMinor',
  'payment',
  'paymentMethod',
  'cashAmount',
  'changeAmount',
  'stock',
  'inventory',
  'availableStock',
  'sync',
  'syncNow',
  'commit',
  'payload',
  'cart',
  'lines',
  'items',
] as const;

function findForbiddenOfflineFinancialField(input: Record<string, unknown>): string | null {
  for (const field of OFFLINE_QUEUE_FORBIDDEN_FINANCIAL_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(input, field)) return field;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown, max = MAX_ID): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max;
}

function parseIsoMs(value: unknown): number | null {
  if (typeof value !== 'string' || value.trim().length === 0) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function err(code: OfflineQueueRejectCode, message: string): OfflineQueueValidationErr {
  return { ok: false, code, message };
}

/**
 * Validate a draft-only offline queue entry. Fail-closed: any missing/invalid
 * binding or missing/expired auth marker is rejected. Pure function, no IO.
 */
export function validateOfflineQueueEntry(
  input: unknown,
  opts: Readonly<{ now?: Date | string | number }> = {},
): OfflineQueueValidationResult {
  if (!isRecord(input)) return err('INVALID_ENTRY', 'Entry must be an object.');

  const shopId = input.shopId;
  const deviceId = input.deviceId;
  const sessionId = input.sessionId;
  if (!isNonEmptyString(shopId) || !isNonEmptyString(deviceId) || !isNonEmptyString(sessionId)) {
    return err('MISSING_BINDING', 'shopId, deviceId, and sessionId are required bindings.');
  }

  const authExpiresAt = input.authExpiresAt;
  const authExpiresMs = parseIsoMs(authExpiresAt);
  if (authExpiresMs === null) {
    return err('MISSING_AUTH_MARKER', 'authExpiresAt is required and must be a valid ISO timestamp.');
  }

  const nowMs = opts.now === undefined ? Date.now() : (opts.now instanceof Date ? opts.now.getTime() : typeof opts.now === 'number' ? opts.now : Date.parse(opts.now));
  if (!Number.isFinite(nowMs)) {
    return err('EXPIRED_AUTH_MARKER', 'Validation time is invalid.');
  }
  if (authExpiresMs <= nowMs) {
    return err('EXPIRED_AUTH_MARKER', 'Auth marker is expired; offline queue entry is rejected.');
  }

  const idempotencyKey = input.idempotencyKey;
  if (!isNonEmptyString(idempotencyKey)) {
    return err('INVALID_IDEMPOTENCY_KEY', 'idempotencyKey is required.');
  }

  const createdAt = input.createdAt;
  const createdMs = parseIsoMs(createdAt);
  if (createdMs === null) {
    return err('INVALID_CREATED_AT', 'createdAt must be a valid ISO timestamp.');
  }

  const payloadHash = input.payloadHash;
  if (!isNonEmptyString(payloadHash, MAX_HASH)) {
    return err('INVALID_PAYLOAD_HASH', 'payloadHash is required.');
  }

  const status = input.status;
  if (typeof status !== 'string' || !(OFFLINE_QUEUE_STATUSES as readonly string[]).includes(status)) {
    return err('INVALID_STATUS', 'status must be draft, pending_sync, rejected, or synced.');
  }

  const forbidden = findForbiddenOfflineFinancialField(input);
  if (forbidden) {
    return err(
      'FORBIDDEN_FINANCIAL_FIELD',
      `Forbidden financial/sync field "${forbidden}" is not allowed on offline queue entries.`,
    );
  }

  const entry: OfflineQueueEntry = Object.freeze({
    shopId: shopId.trim(),
    deviceId: deviceId.trim(),
    sessionId: sessionId.trim(),
    idempotencyKey: idempotencyKey.trim(),
    createdAt: new Date(createdMs).toISOString(),
    payloadHash: payloadHash.trim(),
    authExpiresAt: new Date(authExpiresMs).toISOString(),
    status: status as OfflineQueueStatus,
  });

  // Draft-only contract: a valid entry must carry a real binding and unexpired auth.
  // No sync execution is performed here.
  return { ok: true, entry };
}

/** Throwing convenience for callers that want fail-closed hard errors. */
export function assertOfflineQueueEntry(
  input: unknown,
  opts: Readonly<{ now?: Date | string | number }> = {},
): OfflineQueueEntry {
  const result = validateOfflineQueueEntry(input, opts);
  if (!result.ok) {
    const error = new Error(result.message);
    (error as Error & { code?: string }).code = result.code;
    throw error;
  }
  return result.entry;
}

/** Validate and require draft-only status. Fail-closed: non-draft statuses are rejected. */
export function validateDraftOnlyOfflineQueueEntry(
  input: unknown,
  opts: Readonly<{ now?: Date | string | number }> = {},
): OfflineQueueValidationResult {
  const result = validateOfflineQueueEntry(input, opts);
  if (!result.ok) return result;
  if (result.entry.status !== 'draft') {
    return err('INVALID_DRAFT_STATUS', 'Offline queue entry must be draft-only.');
  }
  return result;
}

export function assertDraftOnlyOfflineQueueEntry(
  input: unknown,
  opts: Readonly<{ now?: Date | string | number }> = {},
): OfflineQueueEntry {
  const result = validateDraftOnlyOfflineQueueEntry(input, opts);
  if (!result.ok) {
    const error = new Error(result.message);
    (error as Error & { code?: string }).code = result.code;
    throw error;
  }
  return result.entry;
}

/** Pure helper: checks only the auth marker expiry against now. */
export function isOfflineAuthMarkerExpired(
  authExpiresAt: unknown,
  now: Date | string | number = Date.now(),
): boolean {
  const authExpiresMs = parseIsoMs(authExpiresAt);
  if (authExpiresMs === null) return true; // fail-closed
  const nowMs = now instanceof Date ? now.getTime() : typeof now === 'number' ? now : Date.parse(now);
  if (!Number.isFinite(nowMs)) return true; // fail-closed
  return authExpiresMs <= nowMs;
}
