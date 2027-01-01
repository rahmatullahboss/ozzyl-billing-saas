import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

/** Approved owner policy (2027-01-01): 7-day offline lease TTL, Cash + Due + Hold Cart. */
export const OFFLINE_LEASE_TTL_DAYS = 7;
export const OFFLINE_LEASE_TTL_MS = OFFLINE_LEASE_TTL_DAYS * 24 * 60 * 60 * 1000;
export const OFFLINE_ALLOWED_MODES = ['CASH_SALE', 'DUE_SALE', 'HOLD_CART'] as const;
export type OfflineAllowedMode = (typeof OFFLINE_ALLOWED_MODES)[number];

export const OFFLINE_PLATFORMS = ['WINDOWS_TAURI', 'ANDROID_CAPACITOR', 'WEB_PWA'] as const;
export type OfflinePlatform = (typeof OFFLINE_PLATFORMS)[number];

export const OFFLINE_CONFLICT_TYPES = [
  'PRICE_DRIFT',
  'STOCK_OVERSELL',
  'DISABLED_PRODUCT',
  'CUSTOMER_MISMATCH',
  'DUE_LIMIT_WARNING',
  'REVOKED_ACTOR',
] as const;
export type OfflineConflictType = (typeof OFFLINE_CONFLICT_TYPES)[number];

const uuid = z.string().uuid();
const nonNegInt = z.number().int().safe().min(0);
const posQty = z.number().positive().max(1_000_000);
const idempotencyKeySchema = z.string().regex(/^[A-Za-z0-9_-]{16,100}$/);

export const registerOfflineDeviceInput = z.strictObject({
  deviceFingerprint: z.string().trim().min(8).max(128),
  deviceName: z.string().trim().min(1).max(120),
  platform: z.enum(OFFLINE_PLATFORMS),
});
export type RegisterOfflineDeviceInput = z.infer<typeof registerOfflineDeviceInput>;

export const offlinePullQuery = z.strictObject({
  deviceId: uuid,
  cursor: z.string().datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(250),
});
export type OfflinePullQuery = z.infer<typeof offlinePullQuery>;

export const offlineSaleLineSchema = z.strictObject({
  productId: uuid,
  description: z.string().trim().min(1).max(200),
  quantity: posQty,
  unitPriceMinor: nonNegInt,
  lineTotalMinor: nonNegInt,
});
export type OfflineSaleLine = z.infer<typeof offlineSaleLineSchema>;

export const offlineCustomerRefSchema = z.strictObject({
  id: uuid.optional(),
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(6).max(40),
  address: z.string().trim().max(240).nullable().optional(),
});
export type OfflineCustomerRef = z.infer<typeof offlineCustomerRefSchema>;

export const offlinePushCommandSchema = z.strictObject({
  idempotencyKey: idempotencyKeySchema,
  commandType: z.enum(OFFLINE_ALLOWED_MODES),
  localReceiptNo: z.string().trim().min(4).max(48),
  clientCreatedAt: z.string().datetime({ offset: true }),
  lines: z.array(offlineSaleLineSchema).min(1).max(100),
  subtotalMinor: nonNegInt,
  discountMinor: nonNegInt.default(0),
  taxMinor: nonNegInt.default(0),
  totalMinor: nonNegInt,
  paidMinor: nonNegInt,
  dueMinor: nonNegInt,
  paymentMethod: z.enum(['CASH', 'MOBILE', 'BANK', 'CARD', 'NONE']).default('CASH'),
  customer: offlineCustomerRefSchema.nullable().default(null),
  note: z.string().trim().max(300).nullable().optional(),
}).superRefine((cmd, ctx) => {
  const expectedTotal = cmd.subtotalMinor - cmd.discountMinor + cmd.taxMinor;
  if (expectedTotal < 0 || expectedTotal !== cmd.totalMinor) {
    ctx.addIssue({ code: 'custom', message: 'OFFLINE_TOTAL_ARITHMETIC_MISMATCH', path: ['totalMinor'] });
  }
  if (cmd.commandType === 'CASH_SALE') {
    if (cmd.dueMinor !== 0 || cmd.paidMinor !== cmd.totalMinor) {
      ctx.addIssue({ code: 'custom', message: 'CASH_SALE_MUST_BE_FULL_PAID', path: ['paidMinor'] });
    }
  } else if (cmd.commandType === 'DUE_SALE') {
    if (cmd.paidMinor + cmd.dueMinor !== cmd.totalMinor) {
      ctx.addIssue({ code: 'custom', message: 'DUE_SALE_PAYMENT_SPLIT_MISMATCH', path: ['dueMinor'] });
    }
    if (cmd.dueMinor <= 0) {
      ctx.addIssue({ code: 'custom', message: 'DUE_SALE_REQUIRES_POSITIVE_DUE', path: ['dueMinor'] });
    }
    if (!cmd.customer) {
      ctx.addIssue({ code: 'custom', message: 'DUE_SALE_REQUIRES_CUSTOMER', path: ['customer'] });
    }
  } else if (cmd.commandType === 'HOLD_CART') {
    if (cmd.paidMinor !== 0) {
      ctx.addIssue({ code: 'custom', message: 'HOLD_CART_MUST_HAVE_ZERO_PAYMENT', path: ['paidMinor'] });
    }
  }
});
export type OfflinePushCommand = z.infer<typeof offlinePushCommandSchema>;

export const offlinePushBatchInput = z.strictObject({
  deviceId: uuid,
  commands: z.array(offlinePushCommandSchema).min(1).max(25),
});
export type OfflinePushBatchInput = z.infer<typeof offlinePushBatchInput>;

export const resolveConflictInput = z.strictObject({
  resolutionStatus: z.enum(['ACKNOWLEDGED', 'ADJUSTED']),
  resolutionNote: z.string().trim().max(500).optional(),
});
export type ResolveConflictInput = z.infer<typeof resolveConflictInput>;

export interface OfflinePolicyLeasePayload {
  leaseVersion: 1;
  shopId: string;
  deviceId: string;
  actorId: string;
  role: 'OWNER' | 'CASHIER';
  platform: OfflinePlatform;
  sequencePrefix: string;
  allowedModes: readonly OfflineAllowedMode[];
  issuedAt: string;
  expiresAt: string;
  serverTimeMs: number;
}

export interface SignedOfflinePolicyLease {
  payload: OfflinePolicyLeasePayload;
  signature: string;
}

/** Compute effective 7-day lease expiry, capped by shop subscription activeUntil when fixed. */
export function computeOfflineLeaseExpiry(
  nowMs: number,
  subscriptionMode: 'FIXED' | 'ONGOING',
  subscriptionActiveUntil: Date,
): Date {
  const maxLeaseMs = nowMs + OFFLINE_LEASE_TTL_MS;
  if (subscriptionMode === 'ONGOING') {
    return new Date(maxLeaseMs);
  }
  const subMs = subscriptionActiveUntil.getTime();
  return new Date(Math.min(maxLeaseMs, subMs));
}

function canonicalLeaseString(payload: OfflinePolicyLeasePayload): string {
  return JSON.stringify({
    leaseVersion: payload.leaseVersion,
    shopId: payload.shopId,
    deviceId: payload.deviceId,
    actorId: payload.actorId,
    role: payload.role,
    platform: payload.platform,
    sequencePrefix: payload.sequencePrefix,
    allowedModes: [...payload.allowedModes],
    issuedAt: payload.issuedAt,
    expiresAt: payload.expiresAt,
    serverTimeMs: payload.serverTimeMs,
  });
}

export function signOfflinePolicyLease(
  payload: OfflinePolicyLeasePayload,
  secret: string,
): SignedOfflinePolicyLease {
  const sig = createHmac('sha256', secret).update(canonicalLeaseString(payload)).digest('hex');
  return { payload, signature: sig };
}

export type LeaseVerificationResult =
  | { ok: true; payload: OfflinePolicyLeasePayload }
  | { ok: false; code: 'INVALID_SIGNATURE' | 'LEASE_EXPIRED' | 'CLOCK_ROLLBACK_DETECTED' };

export function verifyOfflinePolicyLease(
  lease: SignedOfflinePolicyLease,
  secret: string,
  opts: { nowMs: number; lastObservedMonotonicServerMs?: number },
): LeaseVerificationResult {
  const expected = createHmac('sha256', secret).update(canonicalLeaseString(lease.payload)).digest('hex');
  const providedBuf = Buffer.from(lease.signature, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return { ok: false, code: 'INVALID_SIGNATURE' };
  }
  const minAllowedMs = Math.max(
    lease.payload.serverTimeMs,
    opts.lastObservedMonotonicServerMs ?? 0,
  );
  // Allow 5-minute clock skew tolerance; larger backward jump indicates clock rollback.
  if (opts.nowMs + 5 * 60 * 1000 < minAllowedMs) {
    return { ok: false, code: 'CLOCK_ROLLBACK_DETECTED' };
  }
  const expiresMs = Date.parse(lease.payload.expiresAt);
  if (!Number.isFinite(expiresMs) || opts.nowMs >= expiresMs) {
    return { ok: false, code: 'LEASE_EXPIRED' };
  }
  return { ok: true, payload: lease.payload };
}

export function computeOfflineCommandHash(command: OfflinePushCommand): string {
  const canonical = {
    idempotencyKey: command.idempotencyKey,
    commandType: command.commandType,
    localReceiptNo: command.localReceiptNo,
    clientCreatedAt: command.clientCreatedAt,
    lines: command.lines.map(l => ({
      productId: l.productId,
      description: l.description,
      quantity: l.quantity,
      unitPriceMinor: l.unitPriceMinor,
      lineTotalMinor: l.lineTotalMinor,
    })),
    subtotalMinor: command.subtotalMinor,
    discountMinor: command.discountMinor,
    taxMinor: command.taxMinor,
    totalMinor: command.totalMinor,
    paidMinor: command.paidMinor,
    dueMinor: command.dueMinor,
    paymentMethod: command.paymentMethod,
    customer: command.customer
      ? { id: command.customer.id ?? null, name: command.customer.name, phone: command.customer.phone }
      : null,
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export interface ServerProductSnapshot {
  id: string;
  name: string;
  unitPriceMinor: number;
  active: boolean;
  trackStock: boolean;
  stockOnHand: number;
}

export interface DetectedOfflineConflict {
  type: OfflineConflictType;
  details: Record<string, unknown>;
}

/**
 * Compare offline command lines against live server catalog snapshot.
 * Sales are never silently dropped on price drift or stock oversell; conflicts are flagged for owner review.
 */
export function detectOfflineSaleConflicts(
  command: OfflinePushCommand,
  serverProducts: ReadonlyMap<string, ServerProductSnapshot>,
): DetectedOfflineConflict[] {
  const conflicts: DetectedOfflineConflict[] = [];
  if (command.commandType === 'HOLD_CART') return conflicts;

  for (const line of command.lines) {
    const prod = serverProducts.get(line.productId);
    if (!prod || !prod.active) {
      conflicts.push({
        type: 'DISABLED_PRODUCT',
        details: {
          productId: line.productId,
          description: line.description,
          found: Boolean(prod),
          active: prod?.active ?? false,
        },
      });
      continue;
    }
    if (prod.unitPriceMinor !== line.unitPriceMinor) {
      conflicts.push({
        type: 'PRICE_DRIFT',
        details: {
          productId: line.productId,
          productName: prod.name,
          offlineUnitPriceMinor: line.unitPriceMinor,
          serverUnitPriceMinor: prod.unitPriceMinor,
          quantity: line.quantity,
        },
      });
    }
    if (prod.trackStock && prod.stockOnHand < line.quantity) {
      conflicts.push({
        type: 'STOCK_OVERSELL',
        details: {
          productId: line.productId,
          productName: prod.name,
          soldQuantity: line.quantity,
          serverStockOnHand: prod.stockOnHand,
          shortfall: Number((line.quantity - prod.stockOnHand).toFixed(3)),
        },
      });
    }
  }
  return conflicts;
}
