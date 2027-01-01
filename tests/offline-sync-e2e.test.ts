import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFLINE_LEASE_TTL_MS,
  signOfflinePolicyLease,
  verifyOfflinePolicyLease,
  computeOfflineCommandHash,
  type OfflinePolicyLeasePayload,
  type OfflinePushCommand,
} from '../src/offline/offline-sync-schema.js';
import { OfflineSyncEngine, type FetchLike } from '../web/offline/offline-sync-client.js';
import { MemoryOfflineStorageAdapter } from '../web/offline/offline-storage-adapter.js';
import { buildEscPosReceiptBytes } from '../web/offline/escpos-receipt.js';

const SHOP_ID = '11111111-1111-4111-8111-111111111111';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const ACTOR_ID = '33333333-3333-4333-8333-333333333333';
const PROD_RICE_ID = '44444444-4444-4444-8444-444444444444';
const CUST_RAHIM_ID = '55555555-5555-4555-8555-555555555555';
const TEST_SIGNING_MATERIAL = 'test-off01-e2e-hmac-material-for-unit-suite-only';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

interface SimulatedServerState {
  subscriptionActive: boolean;
  deviceRevoked: boolean;
  serverTimeMs: number;
  dropNextPushAfterPersist: boolean;
  recordedCommands: Map<string, { syncCommandId: string; payloadHash: string; status: string }>;
}

function createSimulatedServerFetch(state: SimulatedServerState): FetchLike {
  let commandCounter = 0;
  return async (url, init) => {
    if (!state.subscriptionActive) {
      return jsonResponse(
        { code: 'SUBSCRIPTION_EXPIRED', message: 'দোকানের সাবস্ক্রিপশন শেষ হয়েছে' },
        403,
      );
    }
    if (state.deviceRevoked) {
      return jsonResponse(
        { code: 'OFFLINE_DEVICE_REVOKED', message: 'ডিভাইসটি বাতিল করা হয়েছে' },
        403,
      );
    }

    if (url.endsWith('/devices/register')) {
      const payload: OfflinePolicyLeasePayload = {
        leaseVersion: 1,
        shopId: SHOP_ID,
        deviceId: DEVICE_ID,
        actorId: ACTOR_ID,
        role: 'CASHIER',
        platform: 'WINDOWS_TAURI',
        sequencePrefix: 'OFF-WIN1',
        allowedModes: ['CASH_SALE', 'DUE_SALE', 'HOLD_CART'],
        issuedAt: new Date(state.serverTimeMs).toISOString(),
        expiresAt: new Date(state.serverTimeMs + OFFLINE_LEASE_TTL_MS).toISOString(),
        serverTimeMs: state.serverTimeMs,
      };
      return jsonResponse({
        lease: signOfflinePolicyLease(payload, TEST_SIGNING_MATERIAL),
      });
    }

    if (url.includes('/offline-sync/pull')) {
      return jsonResponse({
        nextCursor: new Date(state.serverTimeMs).toISOString(),
        products: [
          {
            id: PROD_RICE_ID,
            name: 'Miniket Rice 5kg',
            sku: 'RICE-5K',
            unitPriceMinor: 42000,
            active: true,
            trackStock: true,
            stockOnHand: 20,
            barcodeCode: '8941234567890',
            categoryId: null,
            updatedAt: new Date(state.serverTimeMs).toISOString(),
          },
        ],
        customers: [
          {
            id: CUST_RAHIM_ID,
            name: 'Rahim General Store',
            phone: '01711000099',
            address: 'Barguna Sadar',
            active: true,
            updatedAt: new Date(state.serverTimeMs).toISOString(),
          },
        ],
      });
    }

    if (url.includes('/offline-sync/commands/')) {
      const key = decodeURIComponent(url.split('/offline-sync/commands/')[1] ?? '');
      const found = state.recordedCommands.get(key);
      if (!found) {
        return jsonResponse({ found: false, status: 'NOT_FOUND' });
      }
      return jsonResponse({
        found: true,
        status: found.status,
        syncCommandId: found.syncCommandId,
        conflictFlags: [],
      });
    }

    if (url.endsWith('/offline-sync/push')) {
      const body = JSON.parse(String(init?.body)) as {
        commands: OfflinePushCommand[];
      };
      const results: Array<{
        idempotencyKey: string;
        status: 'CONFIRMED' | 'CONFLICT_REVIEW' | 'HASH_CONFLICT' | 'REJECTED';
        syncCommandId: string;
        conflictFlags: string[];
      }> = [];

      for (const cmd of body.commands) {
        const hash = computeOfflineCommandHash(cmd);
        const existing = state.recordedCommands.get(cmd.idempotencyKey);
        if (existing) {
          results.push({
            idempotencyKey: cmd.idempotencyKey,
            status: existing.payloadHash === hash ? 'CONFIRMED' : 'HASH_CONFLICT',
            syncCommandId: existing.syncCommandId,
            conflictFlags: [],
          });
        } else {
          commandCounter += 1;
          const syncCommandId = `sync-cmd-${commandCounter}`;
          state.recordedCommands.set(cmd.idempotencyKey, {
            syncCommandId,
            payloadHash: hash,
            status: 'CONFIRMED',
          });
          results.push({
            idempotencyKey: cmd.idempotencyKey,
            status: 'CONFIRMED',
            syncCommandId,
            conflictFlags: [],
          });
        }
      }

      // Simulate network drop AFTER server persisted the commands so recovery fence is exercised.
      if (state.dropNextPushAfterPersist) {
        state.dropNextPushAfterPersist = false;
        throw new Error('Simulated TCP reset after server commit');
      }

      return jsonResponse({ results });
    }

    return jsonResponse({ message: 'Not found' }, 404);
  };
}

test('OFF-01 Full E2E Lifecycle: unregistered block -> expired plan block -> 7-day offline Cash/Due/Hold -> clock rollback -> Day 7+ expiry -> reconnect sync & renewal -> online subscription kill-switch', async () => {
  const storage = new MemoryOfflineStorageAdapter();
  const day0Ms = Date.parse('2027-01-01T08:00:00.000Z');
  const serverState: SimulatedServerState = {
    subscriptionActive: false,
    deviceRevoked: false,
    serverTimeMs: day0Ms,
    dropNextPushAfterPersist: false,
    recordedCommands: new Map(),
  };

  const engine = new OfflineSyncEngine(SHOP_ID, storage, createSimulatedServerFetch(serverState));
  await engine.init();

  // 1. Fresh Windows install (unregistered): offline billing MUST be blocked.
  const initialHealth = await engine.checkLeaseHealth(day0Ms);
  assert.equal(initialHealth.registered, false);
  assert.equal(initialHealth.valid, false);
  assert.equal(initialHealth.reason, 'NOT_REGISTERED');
  await assert.rejects(
    () =>
      engine.enqueueOfflineSale(
        {
          commandType: 'CASH_SALE',
          lines: [
            {
              productId: PROD_RICE_ID,
              description: 'Miniket Rice 5kg',
              quantity: 1,
              unitPriceMinor: 42000,
              lineTotalMinor: 42000,
            },
          ],
          subtotalMinor: 42000,
          totalMinor: 42000,
          paidMinor: 42000,
          dueMinor: 0,
        },
        day0Ms,
      ),
    /OFFLINE_LEASE_INVALID:NOT_REGISTERED/,
  );

  // 2. Expired subscription on first activation: server returns 403 SUBSCRIPTION_EXPIRED.
  await assert.rejects(() => engine.registerDevice('Counter-PC-1'), /সাবস্ক্রিপশন/);
  assert.equal(await engine.getStoredLease(), null);

  // 3. Plan activated online -> device registers and receives HMAC-signed 7-day lease + catalog/customers.
  serverState.subscriptionActive = true;
  const lease = await engine.registerDevice('Counter-PC-1');
  const verifyResult = verifyOfflinePolicyLease(
    lease as Parameters<typeof verifyOfflinePolicyLease>[0],
    TEST_SIGNING_MATERIAL,
    { nowMs: day0Ms },
  );
  assert.equal(verifyResult.ok, true);

  const pullResult = await engine.pullDelta();
  assert.equal(pullResult.productsSynced, 1);
  assert.equal(pullResult.customersSynced, 1);
  const cachedProducts = await storage.searchProducts(SHOP_ID, '');
  assert.equal(cachedProducts.length, 1);
  assert.equal('costPriceMinor' in (cachedProducts[0] as unknown as Record<string, unknown>), false);
  assert.equal('cost_price_minor' in (cachedProducts[0] as unknown as Record<string, unknown>), false);

  // 4. Offline for 6 full days: Cash Sale, Customer Due Sale (বাকি), Hold Cart, stock projection, ESC/POS receipt.
  const day6Ms = day0Ms + 6 * 24 * 3600 * 1000;
  const day6Health = await engine.checkLeaseHealth(day6Ms);
  assert.equal(day6Health.valid, true);
  assert.equal(day6Health.remainingHours, 24);

  const cashCmd = await engine.enqueueOfflineSale(
    {
      commandType: 'CASH_SALE',
      lines: [
        {
          productId: PROD_RICE_ID,
          description: 'Miniket Rice 5kg',
          quantity: 2,
          unitPriceMinor: 42000,
          lineTotalMinor: 84000,
        },
      ],
      subtotalMinor: 84000,
      totalMinor: 84000,
      paidMinor: 84000,
      dueMinor: 0,
      paymentMethod: 'CASH',
    },
    day6Ms,
  );
  assert.equal(cashCmd.localReceiptNo, 'OFF-WIN1-00001');

  const dueCmd = await engine.enqueueOfflineSale(
    {
      commandType: 'DUE_SALE',
      lines: [
        {
          productId: PROD_RICE_ID,
          description: 'Miniket Rice 5kg',
          quantity: 3,
          unitPriceMinor: 42000,
          lineTotalMinor: 126000,
        },
      ],
      subtotalMinor: 126000,
      totalMinor: 126000,
      paidMinor: 26000,
      dueMinor: 100000,
      paymentMethod: 'CASH',
      customer: { id: CUST_RAHIM_ID, name: 'Rahim General Store', phone: '01711000099' },
    },
    day6Ms + 60_000,
  );
  assert.equal(dueCmd.localReceiptNo, 'OFF-WIN1-00002');

  const holdCmd = await engine.enqueueOfflineSale(
    {
      commandType: 'HOLD_CART',
      lines: [
        {
          productId: PROD_RICE_ID,
          description: 'Miniket Rice 5kg',
          quantity: 4,
          unitPriceMinor: 42000,
          lineTotalMinor: 168000,
        },
      ],
      subtotalMinor: 168000,
      totalMinor: 168000,
      paidMinor: 0,
      dueMinor: 0,
      paymentMethod: 'NONE',
    },
    day6Ms + 120_000,
  );
  assert.equal(holdCmd.localReceiptNo, 'OFF-WIN1-00003');

  // Local stock projection: 20 - 2 (cash) - 3 (due) = 15 (HOLD_CART does NOT deduct stock).
  const projectedStock = await engine.getLocalStockProjection(PROD_RICE_ID, 20);
  assert.equal(projectedStock, 15);
  assert.equal(await engine.getPendingOutboxCount(), 3);

  // ESC/POS thermal receipt must include non-fiscal disclaimer and never claim NBR/EFD.
  const receiptBytes = buildEscPosReceiptBytes({
    shopName: 'Ozzyl Demo Mart',
    localReceiptNo: dueCmd.localReceiptNo,
    createdAtIso: dueCmd.clientCreatedAt,
    customerName: 'Rahim General Store',
    paymentType: 'DUE_SALE',
    items: [{ name: 'Miniket Rice 5kg', quantity: 3, unitPriceMinor: 42000, lineTotalMinor: 126000 }],
    subtotalMinor: 126000,
    discountMinor: 0,
    totalMinor: 126000,
    paidMinor: 26000,
    dueMinor: 100000,
    isOfflineQueued: true,
  });
  const receiptText = new TextDecoder().decode(receiptBytes);
  assert.match(receiptText, /OFF-WIN1-00002/);
  assert.match(receiptText, /Ordinary Receipt \(Non-Fiscal\)/);
  assert.doesNotMatch(receiptText, /NBR|EFD/i);

  // 5. Clock rollback tampering guard: setting Windows clock back 2 hours MUST block offline billing.
  const rolledBackMs = day6Ms - 2 * 3600 * 1000;
  const rollbackHealth = await engine.checkLeaseHealth(rolledBackMs);
  assert.equal(rollbackHealth.valid, false);
  assert.equal(rollbackHealth.reason, 'CLOCK_ROLLBACK_DETECTED');

  // 6. Day 8 (after 7-day lease expires): offline billing MUST pause until reconnected.
  const day8Ms = day0Ms + 8 * 24 * 3600 * 1000;
  const day8Health = await engine.checkLeaseHealth(day8Ms);
  assert.equal(day8Health.valid, false);
  assert.equal(day8Health.reason, 'LEASE_EXPIRED');
  await assert.rejects(
    () =>
      engine.enqueueOfflineSale(
        {
          commandType: 'CASH_SALE',
          lines: [
            {
              productId: PROD_RICE_ID,
              description: 'Miniket Rice 5kg',
              quantity: 1,
              unitPriceMinor: 42000,
              lineTotalMinor: 42000,
            },
          ],
          subtotalMinor: 42000,
          totalMinor: 42000,
          paidMinor: 42000,
          dueMinor: 0,
        },
        day8Ms,
      ),
    /OFFLINE_LEASE_INVALID:LEASE_EXPIRED/,
  );

  // 7. Reconnect on Day 8: mid-flight TCP drop -> OUTCOME_UNKNOWN -> recovery fence reconciles with ZERO duplicate bills -> renew 7-day lease.
  serverState.serverTimeMs = day8Ms;
  serverState.dropNextPushAfterPersist = true;
  const droppedPush = await engine.syncPendingOutbox();
  assert.equal(droppedPush.unknown, 3);
  assert.equal(serverState.recordedCommands.size, 3);

  const reconciledPush = await engine.syncPendingOutbox();
  assert.equal(reconciledPush.confirmed, 3);
  assert.equal(await engine.getPendingOutboxCount(), 0);
  // Server still has exactly 3 commands (zero duplicates).
  assert.equal(serverState.recordedCommands.size, 3);

  // Renew 7-day lease on Day 8 -> valid again for another 7 days.
  const renewedLease = await engine.registerDevice('Counter-PC-1');
  const renewedHealth = await engine.checkLeaseHealth(day8Ms + 3600 * 1000);
  assert.equal(renewedHealth.valid, true);
  assert.equal(Date.parse(renewedLease.payload.expiresAt) > day8Ms + 6 * 24 * 3600 * 1000, true);

  // 8. Mid-lease online subscription expiry: server returns 403 SUBSCRIPTION_EXPIRED -> offline billing locks IMMEDIATELY.
  serverState.subscriptionActive = false;
  await assert.rejects(() => engine.pullDelta(), /সাবস্ক্রিপশন/);
  const lockedHealth = await engine.checkLeaseHealth(day8Ms + 2 * 3600 * 1000);
  assert.equal(lockedHealth.valid, false);
  assert.equal(lockedHealth.reason, 'SUBSCRIPTION_EXPIRED');
  await assert.rejects(
    () =>
      engine.enqueueOfflineSale(
        {
          commandType: 'CASH_SALE',
          lines: [
            {
              productId: PROD_RICE_ID,
              description: 'Miniket Rice 5kg',
              quantity: 1,
              unitPriceMinor: 42000,
              lineTotalMinor: 42000,
            },
          ],
          subtotalMinor: 42000,
          totalMinor: 42000,
          paidMinor: 42000,
          dueMinor: 0,
        },
        day8Ms + 2 * 3600 * 1000,
      ),
    /OFFLINE_LEASE_INVALID:SUBSCRIPTION_EXPIRED/,
  );
});
