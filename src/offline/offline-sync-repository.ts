import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { ShopActor } from '../auth.js';
import { config } from '../config.js';
import { scopedTx } from '../db.js';
import {
  OFFLINE_ALLOWED_MODES,
  computeOfflineCommandHash,
  computeOfflineLeaseExpiry,
  detectOfflineSaleConflicts,
  signOfflinePolicyLease,
  type OfflineAllowedMode,
  type OfflinePlatform,
  type OfflinePullQuery,
  type OfflinePushBatchInput,
  type RegisterOfflineDeviceInput,
  type ResolveConflictInput,
  type ServerProductSnapshot,
  type SignedOfflinePolicyLease,
} from './offline-sync-schema.js';

export class OfflineSyncError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'OfflineSyncError';
  }
}

function getLeaseSigningKey(): string {
  const configured = process.env.OFFLINE_LEASE_SIGNING_KEY?.trim();
  if (configured && configured.length >= 32) return configured;
  if (config.production) {
    throw new OfflineSyncError(
      503,
      'OFFLINE_LEASE_KEY_NOT_CONFIGURED',
      'অফলাইন সিঙ্ক সাইনিং কী কনফিগার করা হয়নি',
    );
  }
  // Deterministic local/QA fallback derived from local config; never used in production.
  return createHash('sha256').update(`ozzyl-local-offline-lease:${config.appOrigin}`).digest('hex');
}

async function recheckActorInTx(tx: PoolClient, actor: ShopActor, ownerOnly = false) {
  const r = await tx.query(
    `SELECT m.role, m.active, s.active_until, s.subscription_mode, s.subscription_disabled_at
     FROM memberships m
     JOIN shops s ON s.id = m.shop_id
     WHERE m.shop_id = $1 AND m.user_id = $2 AND m.invite_revoked_at IS NULL
     FOR SHARE`,
    [actor.shopId, actor.id],
  );
  const row = r.rows[0];
  if (!row || !row.active) {
    throw new OfflineSyncError(403, 'FORBIDDEN', 'দোকানের অনুমতি বাতিল হয়েছে');
  }
  if (ownerOnly && row.role !== 'OWNER') {
    throw new OfflineSyncError(403, 'OWNER_REQUIRED', 'শুধু দোকানের মালিক এই কাজটি করতে পারবেন');
  }
  if (
    row.subscription_disabled_at ||
    (row.subscription_mode !== 'ONGOING' && new Date(row.active_until).getTime() <= Date.now())
  ) {
    throw new OfflineSyncError(403, 'SUBSCRIPTION_EXPIRED', 'দোকানের সাবস্ক্রিপশন মেয়াদ শেষ হয়েছে');
  }
  return {
    role: row.role as 'OWNER' | 'CASHIER',
    subscriptionMode: row.subscription_mode as 'FIXED' | 'ONGOING',
    activeUntil: new Date(row.active_until),
  };
}

export interface RegisteredOfflineDeviceResult {
  device: {
    id: string;
    shopId: string;
    deviceName: string;
    platform: OfflinePlatform;
    sequencePrefix: string;
    status: 'ACTIVE' | 'REVOKED';
    allowedModes: readonly OfflineAllowedMode[];
    leaseExpiresAt: string;
  };
  lease: SignedOfflinePolicyLease;
}

export async function registerOfflineDevice(
  actor: ShopActor,
  input: RegisterOfflineDeviceInput,
): Promise<RegisteredOfflineDeviceResult> {
  const signingKey = getLeaseSigningKey();
  return scopedTx(actor.shopId, async tx => {
    const auth = await recheckActorInTx(tx, actor, false);
    const nowMs = Date.now();
    const leaseExpires = computeOfflineLeaseExpiry(nowMs, auth.subscriptionMode, auth.activeUntil);
    if (leaseExpires.getTime() <= nowMs) {
      throw new OfflineSyncError(403, 'SUBSCRIPTION_EXPIRED', 'অফলাইন লিজ ইস্যু করার জন্য সাবস্ক্রিপশন সক্রিয় নেই');
    }

    const existing = await tx.query(
      `SELECT id, device_name, platform, sequence_prefix, status
       FROM offline_devices
       WHERE shop_id = $1 AND device_fingerprint = $2
       FOR UPDATE`,
      [actor.shopId, input.deviceFingerprint],
    );

    let deviceRow: {
      id: string;
      device_name: string;
      platform: OfflinePlatform;
      sequence_prefix: string;
      status: 'ACTIVE' | 'REVOKED';
    };

    if (existing.rowCount) {
      const current = existing.rows[0];
      if (current.status === 'REVOKED') {
        throw new OfflineSyncError(403, 'OFFLINE_DEVICE_REVOKED', 'এই ডিভাইসটির অফলাইন অনুমতি বাতিল করা হয়েছে');
      }
      const updated = await tx.query(
        `UPDATE offline_devices
         SET device_name = $3,
             allowed_modes = $4::jsonb,
             lease_expires_at = $5,
             updated_at = now()
         WHERE shop_id = $1 AND id = $2
         RETURNING id, device_name, platform, sequence_prefix, status`,
        [actor.shopId, current.id, input.deviceName, JSON.stringify(OFFLINE_ALLOWED_MODES), leaseExpires],
      );
      deviceRow = updated.rows[0];
    } else {
      const countRes = await tx.query<{ cnt: string }>(
        'SELECT COUNT(*)::text AS cnt FROM offline_devices WHERE shop_id = $1',
        [actor.shopId],
      );
      const nextNum = Number(countRes.rows[0]?.cnt ?? '0') + 1;
      const prefix = `OFF-D${nextNum}`;
      const inserted = await tx.query(
        `INSERT INTO offline_devices (
           shop_id, registered_by_user_id, device_fingerprint, device_name,
           platform, sequence_prefix, status, allowed_modes, lease_expires_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE', $7::jsonb, $8)
         RETURNING id, device_name, platform, sequence_prefix, status`,
        [
          actor.shopId,
          actor.id,
          input.deviceFingerprint,
          input.deviceName,
          input.platform,
          prefix,
          JSON.stringify(OFFLINE_ALLOWED_MODES),
          leaseExpires,
        ],
      );
      deviceRow = inserted.rows[0];
      await tx.query(
        `INSERT INTO audit_events (shop_id, user_id, action, target_id, detail)
         VALUES ($1, $2, 'OFFLINE_DEVICE_REGISTERED', $3, $4::jsonb)`,
        [
          actor.shopId,
          actor.id,
          deviceRow.id,
          JSON.stringify({ platform: input.platform, deviceName: input.deviceName, sequencePrefix: prefix }),
        ],
      );
    }

    const lease = signOfflinePolicyLease(
      {
        leaseVersion: 1,
        shopId: actor.shopId,
        deviceId: deviceRow.id,
        actorId: actor.id,
        role: auth.role,
        platform: deviceRow.platform,
        sequencePrefix: deviceRow.sequence_prefix,
        allowedModes: OFFLINE_ALLOWED_MODES,
        issuedAt: new Date(nowMs).toISOString(),
        expiresAt: leaseExpires.toISOString(),
        serverTimeMs: nowMs,
      },
      signingKey,
    );

    return {
      device: {
        id: deviceRow.id,
        shopId: actor.shopId,
        deviceName: deviceRow.device_name,
        platform: deviceRow.platform,
        sequencePrefix: deviceRow.sequence_prefix,
        status: deviceRow.status,
        allowedModes: OFFLINE_ALLOWED_MODES,
        leaseExpiresAt: leaseExpires.toISOString(),
      },
      lease,
    };
  });
}

export async function listOfflineDevices(shopId: string) {
  return scopedTx(
    shopId,
    async tx => {
      const r = await tx.query(
        `SELECT id, device_name, platform, sequence_prefix, status, allowed_modes,
                lease_expires_at, last_pull_cursor, last_sync_at, revoked_at, created_at
         FROM offline_devices
         WHERE shop_id = $1
         ORDER BY status ASC, created_at DESC
         LIMIT 100`,
        [shopId],
      );
      return {
        devices: r.rows.map(row => ({
          id: String(row.id),
          deviceName: String(row.device_name),
          platform: String(row.platform),
          sequencePrefix: String(row.sequence_prefix),
          status: String(row.status),
          allowedModes: row.allowed_modes,
          leaseExpiresAt: new Date(row.lease_expires_at).toISOString(),
          lastPullCursor: row.last_pull_cursor ? new Date(row.last_pull_cursor).toISOString() : null,
          lastSyncAt: row.last_sync_at ? new Date(row.last_sync_at).toISOString() : null,
          revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
          createdAt: new Date(row.created_at).toISOString(),
        })),
      };
    },
    { readOnly: true },
  );
}

export async function revokeOfflineDevice(actor: ShopActor, deviceId: string) {
  return scopedTx(actor.shopId, async tx => {
    await recheckActorInTx(tx, actor, true);
    const updated = await tx.query(
      `UPDATE offline_devices
       SET status = 'REVOKED', revoked_at = now(), revoked_by = $3, updated_at = now()
       WHERE shop_id = $1 AND id = $2
       RETURNING id, device_name, status, revoked_at`,
      [actor.shopId, deviceId, actor.id],
    );
    if (!updated.rowCount) {
      throw new OfflineSyncError(404, 'OFFLINE_DEVICE_NOT_FOUND', 'ডিভাইসটি পাওয়া যায়নি');
    }
    await tx.query(
      `INSERT INTO audit_events (shop_id, user_id, action, target_id, detail)
       VALUES ($1, $2, 'OFFLINE_DEVICE_REVOKED', $3, $4::jsonb)`,
      [actor.shopId, actor.id, deviceId, JSON.stringify({ deviceName: updated.rows[0].device_name })],
    );
    return {
      ok: true,
      deviceId,
      status: 'REVOKED' as const,
      revokedAt: new Date(updated.rows[0].revoked_at).toISOString(),
    };
  });
}

/**
 * Delta Pull (Server -> Local SQLite).
 * Security invariant: NEVER selects cost_price_minor so cashier devices never hold cost margins at rest.
 */
export async function pullOfflineDelta(actor: ShopActor, query: OfflinePullQuery) {
  return scopedTx(actor.shopId, async tx => {
    await recheckActorInTx(tx, actor, false);
    const dev = await tx.query(
      'SELECT id, status FROM offline_devices WHERE shop_id = $1 AND id = $2 FOR SHARE',
      [actor.shopId, query.deviceId],
    );
    if (!dev.rowCount || dev.rows[0].status !== 'ACTIVE') {
      throw new OfflineSyncError(403, 'OFFLINE_DEVICE_INACTIVE', 'সক্রিয় অফলাইন ডিভাইস পাওয়া যায়নি');
    }

    const cursorDate = query.cursor ? new Date(query.cursor) : new Date(0);
    const serverNow = new Date();

    const productsRes = await tx.query(
      `SELECT p.id, p.name, p.sku, p.unit_price_minor, p.active, p.track_stock,
              p.stock_on_hand, p.barcode_code, p.category_id, p.updated_at
       FROM catalog_products p
       WHERE p.shop_id = $1 AND p.updated_at > $2
       ORDER BY p.updated_at ASC, p.id ASC
       LIMIT $3`,
      [actor.shopId, cursorDate, query.limit],
    );

    const customersRes = await tx.query(
      `SELECT c.id, c.name, c.phone, c.address, c.active, c.updated_at
       FROM customers c
       WHERE c.shop_id = $1 AND c.updated_at > $2
       ORDER BY c.updated_at ASC, c.id ASC
       LIMIT $3`,
      [actor.shopId, cursorDate, query.limit],
    );

    await tx.query(
      'UPDATE offline_devices SET last_pull_cursor = $3, updated_at = now() WHERE shop_id = $1 AND id = $2',
      [actor.shopId, query.deviceId, serverNow],
    );

    return {
      serverTime: serverNow.toISOString(),
      nextCursor: serverNow.toISOString(),
      hasMore: productsRes.rows.length === query.limit || customersRes.rows.length === query.limit,
      products: productsRes.rows.map(r => ({
        id: String(r.id),
        name: String(r.name),
        sku: String(r.sku ?? ''),
        unitPriceMinor: Number(r.unit_price_minor),
        active: Boolean(r.active),
        trackStock: Boolean(r.track_stock),
        stockOnHand: Number(r.stock_on_hand),
        barcodeCode: String(r.barcode_code ?? ''),
        categoryId: r.category_id ? String(r.category_id) : null,
        updatedAt: new Date(r.updated_at).toISOString(),
      })),
      customers: customersRes.rows.map(r => ({
        id: String(r.id),
        name: String(r.name),
        phone: String(r.phone),
        address: r.address ? String(r.address) : null,
        active: Boolean(r.active),
        updatedAt: new Date(r.updated_at).toISOString(),
      })),
    };
  });
}

export interface OfflinePushCommandOutcome {
  idempotencyKey: string;
  localReceiptNo: string;
  status: 'CONFIRMED' | 'CONFLICT_REVIEW' | 'HASH_CONFLICT' | 'REJECTED';
  replayed: boolean;
  syncCommandId?: string;
  conflictFlags: string[];
  errorCode?: string;
}

/**
 * Idempotent Upstream Push (Local SQLite Outbox -> PostgreSQL 18).
 * Processes each command in chronological order inside shop-scoped RLS transactions.
 */
export async function pushOfflineCommandBatch(
  actor: ShopActor,
  input: OfflinePushBatchInput,
): Promise<{ serverTime: string; results: OfflinePushCommandOutcome[] }> {
  const results: OfflinePushCommandOutcome[] = [];

  for (const cmd of input.commands) {
    const payloadHash = computeOfflineCommandHash(cmd);
    const outcome = await scopedTx(actor.shopId, async tx => {
      await recheckActorInTx(tx, actor, false);

      const dev = await tx.query(
        'SELECT id, status, sequence_prefix FROM offline_devices WHERE shop_id = $1 AND id = $2 FOR SHARE',
        [actor.shopId, input.deviceId],
      );
      if (!dev.rowCount || dev.rows[0].status !== 'ACTIVE') {
        throw new OfflineSyncError(403, 'OFFLINE_DEVICE_INACTIVE', 'ডিভাইসটি সক্রিয় নয় বা বাতিল করা হয়েছে');
      }

      const existing = await tx.query(
        `SELECT id, payload_sha256, status, conflict_flags, error_code
         FROM offline_sync_commands
         WHERE shop_id = $1 AND idempotency_key = $2
         FOR UPDATE`,
        [actor.shopId, cmd.idempotencyKey],
      );

      if (existing.rowCount) {
        const row = existing.rows[0];
        if (row.payload_sha256 !== payloadHash) {
          return {
            idempotencyKey: cmd.idempotencyKey,
            localReceiptNo: cmd.localReceiptNo,
            status: 'HASH_CONFLICT' as const,
            replayed: false,
            syncCommandId: String(row.id),
            conflictFlags: [],
            errorCode: 'IDEMPOTENCY_HASH_MISMATCH',
          };
        }
        return {
          idempotencyKey: cmd.idempotencyKey,
          localReceiptNo: cmd.localReceiptNo,
          status: row.status as 'CONFIRMED' | 'CONFLICT_REVIEW' | 'REJECTED',
          replayed: true,
          syncCommandId: String(row.id),
          conflictFlags: Array.isArray(row.conflict_flags) ? (row.conflict_flags as string[]) : [],
          errorCode: row.error_code ? String(row.error_code) : undefined,
        };
      }

      const productIds = [...new Set(cmd.lines.map(l => l.productId))];
      const prodRes = await tx.query(
        `SELECT id, name, unit_price_minor, active, track_stock, stock_on_hand
         FROM catalog_products
         WHERE shop_id = $1 AND id = ANY($2::uuid[])`,
        [actor.shopId, productIds],
      );
      const prodMap = new Map<string, ServerProductSnapshot>();
      for (const r of prodRes.rows) {
        prodMap.set(String(r.id), {
          id: String(r.id),
          name: String(r.name),
          unitPriceMinor: Number(r.unit_price_minor),
          active: Boolean(r.active),
          trackStock: Boolean(r.track_stock),
          stockOnHand: Number(r.stock_on_hand),
        });
      }

      const conflicts = detectOfflineSaleConflicts(cmd, prodMap);
      const conflictFlags = [...new Set(conflicts.map(c => c.type))];
      const finalStatus = conflicts.length > 0 ? 'CONFLICT_REVIEW' : 'CONFIRMED';

      const inserted = await tx.query(
        `INSERT INTO offline_sync_commands (
           shop_id, device_id, actor_id, idempotency_key, command_type,
           local_receipt_no, payload_sha256, payload_json, client_created_at,
           status, conflict_flags
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11::jsonb)
         RETURNING id`,
        [
          actor.shopId,
          input.deviceId,
          actor.id,
          cmd.idempotencyKey,
          cmd.commandType,
          cmd.localReceiptNo,
          payloadHash,
          JSON.stringify(cmd),
          new Date(cmd.clientCreatedAt),
          finalStatus,
          JSON.stringify(conflictFlags),
        ],
      );
      const syncCommandId = String(inserted.rows[0].id);

      for (const c of conflicts) {
        await tx.query(
          `INSERT INTO offline_conflict_reviews (shop_id, sync_command_id, conflict_type, details)
           VALUES ($1, $2, $3, $4::jsonb)`,
          [actor.shopId, syncCommandId, c.type, JSON.stringify(c.details)],
        );
      }

      await tx.query(
        'UPDATE offline_devices SET last_sync_at = now(), updated_at = now() WHERE shop_id = $1 AND id = $2',
        [actor.shopId, input.deviceId],
      );

      await tx.query(
        `INSERT INTO audit_events (shop_id, user_id, action, target_id, detail)
         VALUES ($1, $2, 'OFFLINE_COMMAND_SYNCED', $3, $4::jsonb)`,
        [
          actor.shopId,
          actor.id,
          syncCommandId,
          JSON.stringify({
            commandType: cmd.commandType,
            localReceiptNo: cmd.localReceiptNo,
            status: finalStatus,
            conflictFlags,
          }),
        ],
      );

      return {
        idempotencyKey: cmd.idempotencyKey,
        localReceiptNo: cmd.localReceiptNo,
        status: finalStatus as 'CONFIRMED' | 'CONFLICT_REVIEW',
        replayed: false,
        syncCommandId,
        conflictFlags,
      };
    });

    results.push(outcome);
  }

  return { serverTime: new Date().toISOString(), results };
}

/** G15-O2 compliant read-only recovery fence for OUTCOME_UNKNOWN resolution. */
export async function getOfflineCommandStatus(shopId: string, idempotencyKey: string) {
  return scopedTx(
    shopId,
    async tx => {
      const r = await tx.query(
        `SELECT id, command_type, local_receipt_no, payload_sha256, status,
                server_invoice_id, server_invoice_no, conflict_flags, error_code, processed_at
         FROM offline_sync_commands
         WHERE shop_id = $1 AND idempotency_key = $2`,
        [shopId, idempotencyKey],
      );
      if (!r.rowCount) {
        return { found: false as const, status: 'UNRESOLVED_NOT_FOUND' as const };
      }
      const row = r.rows[0];
      return {
        found: true as const,
        syncCommandId: String(row.id),
        commandType: String(row.command_type),
        localReceiptNo: String(row.local_receipt_no),
        payloadSha256: String(row.payload_sha256),
        status: String(row.status),
        serverInvoiceId: row.server_invoice_id ? String(row.server_invoice_id) : null,
        serverInvoiceNo: row.server_invoice_no ? String(row.server_invoice_no) : null,
        conflictFlags: Array.isArray(row.conflict_flags) ? row.conflict_flags : [],
        errorCode: row.error_code ? String(row.error_code) : null,
        processedAt: new Date(row.processed_at).toISOString(),
      };
    },
    { readOnly: true },
  );
}

export async function listOfflineConflicts(shopId: string, onlyOpen = true) {
  return scopedTx(
    shopId,
    async tx => {
      const r = await tx.query(
        `SELECT r.id, r.sync_command_id, r.conflict_type, r.details, r.resolution_status,
                r.resolution_note, r.resolved_at, r.created_at,
                c.local_receipt_no, c.command_type, c.idempotency_key
         FROM offline_conflict_reviews r
         JOIN offline_sync_commands c ON c.shop_id = r.shop_id AND c.id = r.sync_command_id
         WHERE r.shop_id = $1 AND ($2::boolean = false OR r.resolution_status = 'OPEN')
         ORDER BY r.created_at DESC, r.id DESC
         LIMIT 200`,
        [shopId, onlyOpen],
      );
      return {
        conflicts: r.rows.map(row => ({
          id: String(row.id),
          syncCommandId: String(row.sync_command_id),
          localReceiptNo: String(row.local_receipt_no),
          commandType: String(row.command_type),
          idempotencyKey: String(row.idempotency_key),
          conflictType: String(row.conflict_type),
          details: row.details,
          resolutionStatus: String(row.resolution_status),
          resolutionNote: row.resolution_note ? String(row.resolution_note) : null,
          resolvedAt: row.resolved_at ? new Date(row.resolved_at).toISOString() : null,
          createdAt: new Date(row.created_at).toISOString(),
        })),
      };
    },
    { readOnly: true },
  );
}

export async function resolveOfflineConflict(
  actor: ShopActor,
  conflictId: string,
  input: ResolveConflictInput,
) {
  return scopedTx(actor.shopId, async tx => {
    await recheckActorInTx(tx, actor, true);
    const updated = await tx.query(
      `UPDATE offline_conflict_reviews
       SET resolution_status = $3,
           resolution_note = $4,
           resolved_by = $5,
           resolved_at = now()
       WHERE shop_id = $1 AND id = $2
       RETURNING id, resolution_status, resolved_at`,
      [actor.shopId, conflictId, input.resolutionStatus, input.resolutionNote ?? null, actor.id],
    );
    if (!updated.rowCount) {
      throw new OfflineSyncError(404, 'OFFLINE_CONFLICT_NOT_FOUND', 'কনফ্লিক্ট রেকর্ড পাওয়া যায়নি');
    }
    await tx.query(
      `INSERT INTO audit_events (shop_id, user_id, action, target_id, detail)
       VALUES ($1, $2, 'OFFLINE_CONFLICT_RESOLVED', $3, $4::jsonb)`,
      [
        actor.shopId,
        actor.id,
        conflictId,
        JSON.stringify({ resolutionStatus: input.resolutionStatus, note: input.resolutionNote ?? null }),
      ],
    );
    return {
      ok: true,
      conflictId,
      resolutionStatus: String(updated.rows[0].resolution_status),
      resolvedAt: new Date(updated.rows[0].resolved_at).toISOString(),
    };
  });
}
