import {
  type LocalOfflineCommandType,
  type LocalOfflineCustomer,
  type LocalOfflineProduct,
  type LocalOutboxCommand,
  type OfflineStorageAdapter,
} from './offline-storage-adapter.js';
import { detectOfflinePlatform, desktopBridge, isTauriDesktopRuntime } from './tauri-bridge.js';

export interface StoredOfflineLease {
  payload: {
    leaseVersion: 1;
    shopId: string;
    deviceId: string;
    actorId: string;
    role: 'OWNER' | 'CASHIER';
    platform: string;
    sequencePrefix: string;
    allowedModes: string[];
    issuedAt: string;
    expiresAt: string;
    serverTimeMs: number;
  };
  signature: string;
}

export interface OfflineSaleDraftInput {
  commandType: LocalOfflineCommandType;
  lines: Array<{
    productId: string;
    description: string;
    quantity: number;
    unitPriceMinor: number;
    lineTotalMinor: number;
  }>;
  subtotalMinor: number;
  discountMinor?: number;
  taxMinor?: number;
  totalMinor: number;
  paidMinor: number;
  dueMinor: number;
  paymentMethod?: 'CASH' | 'MOBILE' | 'BANK' | 'CARD' | 'NONE';
  customer?: { id?: string; name: string; phone: string; address?: string | null } | null;
  note?: string | null;
}

export interface OfflineLeaseHealth {
  registered: boolean;
  valid: boolean;
  reason?:
    | 'NOT_REGISTERED'
    | 'LEASE_EXPIRED'
    | 'CLOCK_ROLLBACK_DETECTED'
    | 'SUBSCRIPTION_EXPIRED'
    | 'DEVICE_REVOKED';
  deviceId?: string;
  sequencePrefix?: string;
  expiresAt?: string;
  remainingHours?: number;
}

export interface SyncPushSummary {
  pushed: number;
  confirmed: number;
  conflicts: number;
  unknown: number;
  rejected: number;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

function randomIdempotencyKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return 'off_' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export class OfflineSyncEngine {
  private readonly fetchImpl: FetchLike;

  constructor(
    private readonly shopId: string,
    private readonly storage: OfflineStorageAdapter,
    fetchImpl?: FetchLike,
  ) {
    this.fetchImpl = fetchImpl ?? ((url, init) => fetch(url, init));
  }

  async init(): Promise<void> {
    await this.storage.init();
  }

  async getStoredLease(): Promise<StoredOfflineLease | null> {
    const raw = await this.storage.getMeta(this.shopId, 'signed_lease');
    if (!raw) return null;
    try {
      return JSON.parse(raw) as StoredOfflineLease;
    } catch {
      return null;
    }
  }

  async checkLeaseHealth(nowMs = Date.now()): Promise<OfflineLeaseHealth> {
    const lease = await this.getStoredLease();
    if (!lease) return { registered: false, valid: false, reason: 'NOT_REGISTERED' };
    const lockReason = await this.storage.getMeta(this.shopId, 'lease_lock_reason');
    if (lockReason === 'SUBSCRIPTION_EXPIRED' || lockReason === 'DEVICE_REVOKED') {
      return {
        registered: true,
        valid: false,
        reason: lockReason,
        deviceId: lease.payload.deviceId,
        sequencePrefix: lease.payload.sequencePrefix,
        expiresAt: lease.payload.expiresAt,
        remainingHours: 0,
      };
    }
    const lastSeenMs = Number((await this.storage.getMeta(this.shopId, 'last_monotonic_ms')) ?? '0');
    const floorMs = Math.max(lease.payload.serverTimeMs, lastSeenMs);
    if (nowMs + 5 * 60 * 1000 < floorMs) {
      return {
        registered: true,
        valid: false,
        reason: 'CLOCK_ROLLBACK_DETECTED',
        deviceId: lease.payload.deviceId,
        sequencePrefix: lease.payload.sequencePrefix,
        expiresAt: lease.payload.expiresAt,
      };
    }
    const expiresMs = Date.parse(lease.payload.expiresAt);
    if (!Number.isFinite(expiresMs) || nowMs >= expiresMs) {
      return {
        registered: true,
        valid: false,
        reason: 'LEASE_EXPIRED',
        deviceId: lease.payload.deviceId,
        sequencePrefix: lease.payload.sequencePrefix,
        expiresAt: lease.payload.expiresAt,
        remainingHours: 0,
      };
    }
    if (nowMs > lastSeenMs) {
      await this.storage.setMeta(this.shopId, 'last_monotonic_ms', String(nowMs));
    }
    return {
      registered: true,
      valid: true,
      deviceId: lease.payload.deviceId,
      sequencePrefix: lease.payload.sequencePrefix,
      expiresAt: lease.payload.expiresAt,
      remainingHours: Math.max(0, Math.floor((expiresMs - nowMs) / 3_600_000)),
    };
  }

  async registerDevice(deviceName: string): Promise<StoredOfflineLease> {
    let fingerprint = await this.storage.getMeta(this.shopId, 'device_fingerprint');
    if (!fingerprint) {
      fingerprint = isTauriDesktopRuntime()
        ? await desktopBridge.getDeviceFingerprint()
        : `web_${randomIdempotencyKey()}`;
      await this.storage.setMeta(this.shopId, 'device_fingerprint', fingerprint);
    }
    const res = await this.fetchImpl(
      `/api/shops/${encodeURIComponent(this.shopId)}/offline-sync/devices/register`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          deviceFingerprint: fingerprint,
          deviceName,
          platform: detectOfflinePlatform(),
        }),
      },
    );
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      await this.applyServerLockIfNeeded(res.status, (errBody as { code?: string }).code);
      throw new Error((errBody as { message?: string }).message || `Device registration failed (${res.status})`);
    }
    const data = (await res.json()) as { lease: StoredOfflineLease };
    await this.storage.setMeta(this.shopId, 'signed_lease', JSON.stringify(data.lease));
    await this.storage.setMeta(this.shopId, 'lease_lock_reason', '');
    await this.storage.setMeta(this.shopId, 'last_monotonic_ms', String(data.lease.payload.serverTimeMs));
    return data.lease;
  }

  private async applyServerLockIfNeeded(status: number, code?: string): Promise<void> {
    if (status === 402 || code === 'SUBSCRIPTION_EXPIRED' || (code && code.startsWith('SUBSCRIPTION_'))) {
      await this.storage.setMeta(this.shopId, 'lease_lock_reason', 'SUBSCRIPTION_EXPIRED');
    } else if (status === 403 && code === 'OFFLINE_DEVICE_REVOKED') {
      await this.storage.setMeta(this.shopId, 'lease_lock_reason', 'DEVICE_REVOKED');
    }
  }

  async pullDelta(): Promise<{ productsSynced: number; customersSynced: number; cursor: string }> {
    const lease = await this.getStoredLease();
    if (!lease) throw new Error('OFFLINE_DEVICE_NOT_REGISTERED');
    const cursor = await this.storage.getMeta(this.shopId, 'pull_cursor');
    const qs = new URLSearchParams({ deviceId: lease.payload.deviceId, limit: '250' });
    if (cursor) qs.set('cursor', cursor);

    const res = await this.fetchImpl(
      `/api/shops/${encodeURIComponent(this.shopId)}/offline-sync/pull?${qs.toString()}`,
      { method: 'GET', credentials: 'include' },
    );
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      await this.applyServerLockIfNeeded(res.status, (errBody as { code?: string }).code);
      throw new Error((errBody as { message?: string }).message || `Offline pull failed (${res.status})`);
    }
    await this.storage.setMeta(this.shopId, 'lease_lock_reason', '');
    const data = (await res.json()) as {
      nextCursor: string;
      products: Omit<LocalOfflineProduct, 'shopId'>[];
      customers: Omit<LocalOfflineCustomer, 'shopId'>[];
    };
    await this.storage.upsertProducts(
      this.shopId,
      data.products.map(p => ({ ...p, shopId: this.shopId })),
    );
    await this.storage.upsertCustomers(
      this.shopId,
      data.customers.map(c => ({ ...c, shopId: this.shopId })),
    );
    await this.storage.setMeta(this.shopId, 'pull_cursor', data.nextCursor);
    return {
      productsSynced: data.products.length,
      customersSynced: data.customers.length,
      cursor: data.nextCursor,
    };
  }

  /** Record an offline Cash Sale, Due Sale, or Hold Cart into local durable outbox. */
  async enqueueOfflineSale(input: OfflineSaleDraftInput, nowMs = Date.now()): Promise<LocalOutboxCommand> {
    const health = await this.checkLeaseHealth(nowMs);
    if (!health.valid || !health.deviceId || !health.sequencePrefix) {
      throw new Error(`OFFLINE_LEASE_INVALID:${health.reason ?? 'UNKNOWN'}`);
    }
    if (input.commandType === 'DUE_SALE' && (!input.customer || input.dueMinor <= 0)) {
      throw new Error('DUE_SALE_REQUIRES_CUSTOMER_AND_POSITIVE_DUE');
    }
    const seq = await this.storage.nextSequenceNumber(this.shopId);
    const localReceiptNo = `${health.sequencePrefix}-${String(seq).padStart(5, '0')}`;
    const idempotencyKey = randomIdempotencyKey();
    const clientCreatedAt = new Date(nowMs).toISOString();

    const wirePayload = {
      idempotencyKey,
      commandType: input.commandType,
      localReceiptNo,
      clientCreatedAt,
      lines: input.lines,
      subtotalMinor: input.subtotalMinor,
      discountMinor: input.discountMinor ?? 0,
      taxMinor: input.taxMinor ?? 0,
      totalMinor: input.totalMinor,
      paidMinor: input.paidMinor,
      dueMinor: input.dueMinor,
      paymentMethod: input.paymentMethod ?? (input.commandType === 'HOLD_CART' ? 'NONE' : 'CASH'),
      customer: input.customer ?? null,
      note: input.note ?? null,
    };

    const cmd: LocalOutboxCommand = {
      localCommandId: crypto.randomUUID(),
      idempotencyKey,
      shopId: this.shopId,
      deviceId: health.deviceId,
      commandType: input.commandType,
      localReceiptNo,
      clientCreatedAt,
      payloadJson: JSON.stringify(wirePayload),
      state: 'PENDING_LOCAL',
      attemptCount: 0,
      conflictFlags: [],
      updatedAt: clientCreatedAt,
    };
    await this.storage.enqueueCommand(cmd);
    return cmd;
  }

  /** Push pending outbox commands and resolve any OUTCOME_UNKNOWN via read-only recovery fence. */
  async syncPendingOutbox(): Promise<SyncPushSummary> {
    const lease = await this.getStoredLease();
    if (!lease) throw new Error('OFFLINE_DEVICE_NOT_REGISTERED');

    const summary: SyncPushSummary = { pushed: 0, confirmed: 0, conflicts: 0, unknown: 0, rejected: 0 };

    // Step 1: Reconcile any OUTCOME_UNKNOWN commands via read-only recovery fence first.
    const unknownList = await this.storage.listOutboxCommands(this.shopId, ['OUTCOME_UNKNOWN']);
    for (const item of unknownList) {
      try {
        const res = await this.fetchImpl(
          `/api/shops/${encodeURIComponent(this.shopId)}/offline-sync/commands/${encodeURIComponent(item.idempotencyKey)}`,
          { method: 'GET', credentials: 'include' },
        );
        if (!res.ok) {
          summary.unknown++;
          continue;
        }
        const statusData = (await res.json()) as {
          found: boolean;
          status: string;
          syncCommandId?: string;
          conflictFlags?: string[];
        };
        if (statusData.found) {
          const nextState = statusData.status === 'CONFLICT_REVIEW' ? 'CONFLICT_REVIEW' : 'SERVER_CONFIRMED';
          await this.storage.updateOutboxState(this.shopId, item.idempotencyKey, {
            state: nextState,
            serverSyncCommandId: statusData.syncCommandId ?? null,
            conflictFlags: statusData.conflictFlags ?? [],
          });
          if (nextState === 'CONFLICT_REVIEW') summary.conflicts++;
          else summary.confirmed++;
        } else {
          // Not yet persisted on server; safe to move back to PENDING_LOCAL with SAME idempotencyKey.
          await this.storage.updateOutboxState(this.shopId, item.idempotencyKey, { state: 'PENDING_LOCAL' });
        }
      } catch {
        summary.unknown++;
      }
    }

    // Step 2: Push PENDING_LOCAL commands in batches of 25.
    const pending = (await this.storage.listOutboxCommands(this.shopId, ['PENDING_LOCAL'])).slice(0, 25);
    if (pending.length === 0) return summary;

    for (const item of pending) {
      await this.storage.updateOutboxState(this.shopId, item.idempotencyKey, {
        state: 'SUBMITTING',
        attemptCount: item.attemptCount + 1,
      });
    }

    try {
      const res = await this.fetchImpl(
        `/api/shops/${encodeURIComponent(this.shopId)}/offline-sync/push`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            deviceId: lease.payload.deviceId,
            commands: pending.map(p => JSON.parse(p.payloadJson)),
          }),
        },
      );
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        await this.applyServerLockIfNeeded(res.status, (errBody as { code?: string }).code);
        for (const item of pending) {
          await this.storage.updateOutboxState(this.shopId, item.idempotencyKey, {
            state: 'OUTCOME_UNKNOWN',
            lastError: `HTTP_${res.status}`,
          });
          summary.unknown++;
        }
        return summary;
      }
      const data = (await res.json()) as {
        results: Array<{
          idempotencyKey: string;
          status: 'CONFIRMED' | 'CONFLICT_REVIEW' | 'HASH_CONFLICT' | 'REJECTED';
          syncCommandId?: string;
          conflictFlags: string[];
          errorCode?: string;
        }>;
      };
      summary.pushed = data.results.length;
      for (const r of data.results) {
        const mappedState =
          r.status === 'CONFIRMED'
            ? 'SERVER_CONFIRMED'
            : r.status === 'CONFLICT_REVIEW'
              ? 'CONFLICT_REVIEW'
              : r.status === 'HASH_CONFLICT'
                ? 'HASH_CONFLICT'
                : 'REJECTED';
        await this.storage.updateOutboxState(this.shopId, r.idempotencyKey, {
          state: mappedState,
          serverSyncCommandId: r.syncCommandId ?? null,
          conflictFlags: r.conflictFlags ?? [],
          lastError: r.errorCode ?? null,
        });
        if (mappedState === 'SERVER_CONFIRMED') summary.confirmed++;
        else if (mappedState === 'CONFLICT_REVIEW') summary.conflicts++;
        else summary.rejected++;
      }
      return summary;
    } catch (error) {
      // Network drop mid-flight -> NEVER invent a new idempotencyKey; freeze as OUTCOME_UNKNOWN.
      for (const item of pending) {
        await this.storage.updateOutboxState(this.shopId, item.idempotencyKey, {
          state: 'OUTCOME_UNKNOWN',
          lastError: error instanceof Error ? error.message : 'NETWORK_ERROR',
        });
        summary.unknown++;
      }
      return summary;
    }
  }

  async getPendingOutboxCount(): Promise<number> {
    const list = await this.storage.listOutboxCommands(this.shopId, ['PENDING_LOCAL', 'OUTCOME_UNKNOWN', 'SUBMITTING']);
    return list.length;
  }

  async getLocalStockProjection(productId: string, serverStockOnHand: number): Promise<number> {
    const pending = await this.storage.listOutboxCommands(this.shopId, ['PENDING_LOCAL', 'SUBMITTING', 'OUTCOME_UNKNOWN']);
    let sold = 0;
    for (const cmd of pending) {
      if (cmd.commandType === 'HOLD_CART') continue;
      const parsed = JSON.parse(cmd.payloadJson) as { lines?: Array<{ productId: string; quantity: number }> };
      for (const line of parsed.lines ?? []) {
        if (line.productId === productId) sold += line.quantity;
      }
    }
    return Number((serverStockOnHand - sold).toFixed(3));
  }
}
