import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfflineSyncEngine, type FetchLike } from '../web/offline/offline-sync-client.js';
import { buildEscPosReceiptBytes, encodeEscPosBase64 } from '../web/offline/escpos-receipt.js';
import { MemoryOfflineStorageAdapter } from '../web/offline/offline-storage-adapter.js';

const SHOP_ID = '11111111-1111-4111-8111-111111111111';
const DEVICE_ID = '22222222-2222-4222-8222-222222222222';
const PROD_ID = '44444444-4444-4444-8444-444444444444';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

test('OfflineSyncEngine: registers 7-day lease, pulls delta, enqueues CASH + DUE sales, and pushes idempotently', async () => {
  const storage = new MemoryOfflineStorageAdapter();
  const nowMs = Date.parse('2027-01-01T12:00:00.000Z');
  const expiresAt = new Date(nowMs + 7 * 24 * 3600 * 1000).toISOString();
  let dropNextPush = true;
  const serverRecorded = new Map<string, string>();

  const mockFetch: FetchLike = async (url, init) => {
    if (url.endsWith('/devices/register')) {
      return jsonResponse({
        lease: {
          payload: {
            leaseVersion: 1,
            shopId: SHOP_ID,
            deviceId: DEVICE_ID,
            actorId: '33333333-3333-4333-8333-333333333333',
            role: 'CASHIER',
            platform: 'WINDOWS_TAURI',
            sequencePrefix: 'OFF-D1',
            allowedModes: ['CASH_SALE', 'DUE_SALE', 'HOLD_CART'],
            issuedAt: new Date(nowMs).toISOString(),
            expiresAt,
            serverTimeMs: nowMs,
          },
          signature: 'mock-sig',
        },
      });
    }
    if (url.includes('/offline-sync/pull')) {
      return jsonResponse({
        nextCursor: '2027-01-01T12:01:00.000Z',
        products: [
          {
            id: PROD_ID,
            name: 'Miniket Rice 5kg',
            sku: 'RICE-5K',
            unitPriceMinor: 40000,
            active: true,
            trackStock: true,
            stockOnHand: 10,
            barcodeCode: '8941234567890',
            categoryId: null,
            updatedAt: '2027-01-01T12:00:00.000Z',
          },
        ],
        customers: [
          {
            id: '55555555-5555-4555-8555-555555555555',
            name: 'Rahim Store',
            phone: '01711000099',
            address: 'Barguna',
            active: true,
            updatedAt: '2027-01-01T12:00:00.000Z',
          },
        ],
      });
    }
    if (url.endsWith('/offline-sync/push')) {
      const body = JSON.parse(String(init?.body)) as { commands: Array<{ idempotencyKey: string }> };
      if (dropNextPush) {
        dropNextPush = false;
        throw new Error('Simulated network drop mid-flight');
      }
      return jsonResponse({
        serverTime: new Date(nowMs + 60_000).toISOString(),
        results: body.commands.map(c => {
          serverRecorded.set(c.idempotencyKey, 'CONFIRMED');
          return {
            idempotencyKey: c.idempotencyKey,
            status: 'CONFIRMED',
            syncCommandId: 'cmd-server-1',
            conflictFlags: [],
          };
        }),
      });
    }
    if (url.includes('/offline-sync/commands/')) {
      const key = decodeURIComponent(url.split('/').pop() ?? '');
      const found = serverRecorded.has(key);
      return jsonResponse(found ? { found: true, status: 'CONFIRMED' } : { found: false, status: 'UNRESOLVED_NOT_FOUND' });
    }
    return jsonResponse({ code: 'NOT_FOUND' }, 404);
  };

  const engine = new OfflineSyncEngine(SHOP_ID, storage, mockFetch);
  await engine.init();
  await engine.registerDevice('Counter 1');
  const pull = await engine.pullDelta();
  assert.equal(pull.productsSynced, 1);
  assert.equal(pull.customersSynced, 1);

  const products = await storage.searchProducts(SHOP_ID, '8941234567890');
  assert.equal(products.length, 1);

  // Enqueue offline CASH_SALE and DUE_SALE
  const cashCmd = await engine.enqueueOfflineSale(
    {
      commandType: 'CASH_SALE',
      lines: [{ productId: PROD_ID, description: 'Miniket Rice 5kg', quantity: 2, unitPriceMinor: 40000, lineTotalMinor: 80000 }],
      subtotalMinor: 80000,
      totalMinor: 80000,
      paidMinor: 80000,
      dueMinor: 0,
    },
    nowMs + 5000,
  );
  assert.equal(cashCmd.localReceiptNo, 'OFF-D1-00001');

  const dueCmd = await engine.enqueueOfflineSale(
    {
      commandType: 'DUE_SALE',
      lines: [{ productId: PROD_ID, description: 'Miniket Rice 5kg', quantity: 1, unitPriceMinor: 40000, lineTotalMinor: 40000 }],
      subtotalMinor: 40000,
      totalMinor: 40000,
      paidMinor: 15000,
      dueMinor: 25000,
      customer: { name: 'Rahim Store', phone: '01711000099' },
    },
    nowMs + 10000,
  );
  assert.equal(dueCmd.localReceiptNo, 'OFF-D1-00002');

  // Local stock projection reflects 10 - (2 + 1) = 7
  assert.equal(await engine.getLocalStockProjection(PROD_ID, 10), 7);
  assert.equal(await engine.getPendingOutboxCount(), 2);

  // First sync simulates network drop -> frozen as OUTCOME_UNKNOWN
  const dropSummary = await engine.syncPendingOutbox();
  assert.equal(dropSummary.unknown, 2);
  assert.equal(await engine.getPendingOutboxCount(), 2);

  // Second sync checks recovery fence (not found -> returns to PENDING_LOCAL) and pushes cleanly
  const okSummary = await engine.syncPendingOutbox();
  assert.equal(okSummary.confirmed, 2);
  assert.equal(await engine.getPendingOutboxCount(), 0);
});

test('OFF-01 ESC/POS thermal receipt builder formats exact minor units and marks offline non-fiscal notice', () => {
  const bytes = buildEscPosReceiptBytes({
    shopName: 'Ozzyl Super Mart',
    shopPhone: '01711000000',
    localReceiptNo: 'OFF-D1-00002',
    createdAtIso: '2027-01-01T10:30:00.000Z',
    cashierName: 'Kamal',
    customerName: 'Rahim Store',
    paymentType: 'DUE_SALE',
    items: [{ name: 'Miniket Rice 5kg', quantity: 1, unitPriceMinor: 40000, lineTotalMinor: 40000 }],
    subtotalMinor: 40000,
    discountMinor: 0,
    totalMinor: 40000,
    paidMinor: 15000,
    dueMinor: 25000,
    isOfflineQueued: true,
  });

  // Starts with ESC @ (printer init) and ends with GS V 66 0 (partial cut)
  assert.equal(bytes[0], 0x1b);
  assert.equal(bytes[1], 0x40);
  assert.equal(bytes[bytes.length - 4], 0x1d);
  assert.equal(bytes[bytes.length - 3], 0x56);

  const text = Buffer.from(bytes).toString('latin1');
  assert.match(text, /Ozzyl Super Mart/);
  assert.match(text, /OFF-D1-00002/);
  assert.match(text, /DUE SALE/);
  assert.match(text, /BDT 400\.00/);
  assert.match(text, /BDT 250\.00/);
  assert.match(text, /OFFLINE RECEIPT - PENDING SYNC/);
  assert.match(text, /Ordinary Receipt \(Non-Fiscal\)/);

  const b64 = encodeEscPosBase64(bytes);
  assert.equal(Buffer.from(b64, 'base64').length, bytes.length);
});

test('OFF-01 online subscription expiry (403 SUBSCRIPTION_EXPIRED) immediately locks local offline billing', async () => {
  const storage = new MemoryOfflineStorageAdapter();
  const nowMs = Date.parse('2027-01-01T10:00:00.000Z');
  const expiresAt = new Date(nowMs + 7 * 24 * 3600_000).toISOString();

  let expired = false;
  const mockFetch: FetchLike = async url => {
    if (url.endsWith('/devices/register')) {
      return jsonResponse({
        lease: {
          payload: {
            leaseVersion: 1,
            shopId: SHOP_ID,
            deviceId: DEVICE_ID,
            actorId: '33333333-3333-4333-8333-333333333333',
            role: 'OWNER',
            platform: 'WINDOWS_TAURI',
            sequencePrefix: 'OFF-D2',
            allowedModes: ['CASH_SALE', 'DUE_SALE', 'HOLD_CART'],
            issuedAt: new Date(nowMs).toISOString(),
            expiresAt,
            serverTimeMs: nowMs,
          },
          signature: 'sig',
        },
      });
    }
    if (url.includes('/offline-sync/pull')) {
      if (expired) {
        return jsonResponse({ code: 'SUBSCRIPTION_EXPIRED', message: 'দোকানের সাবস্ক্রিপশন শেষ হয়েছে' }, 403);
      }
      return jsonResponse({ nextCursor: '2027-01-01T10:00:00.000Z', products: [], customers: [] });
    }
    return jsonResponse({}, 404);
  };

  const engine = new OfflineSyncEngine(SHOP_ID, storage, mockFetch);
  await engine.init();
  await engine.registerDevice('Counter PC 2');

  // Active subscription: lease is valid
  assert.equal((await engine.checkLeaseHealth(nowMs + 1000)).valid, true);

  // Shop subscription expires on server -> next online pull locks local lease immediately
  expired = true;
  await assert.rejects(() => engine.pullDelta(), /সাবস্ক্রিপশন/);

  const lockedHealth = await engine.checkLeaseHealth(nowMs + 2000);
  assert.equal(lockedHealth.valid, false);
  assert.equal(lockedHealth.reason, 'SUBSCRIPTION_EXPIRED');

  // Offline billing is now strictly blocked even though 7-day TTL has not elapsed
  await assert.rejects(
    () =>
      engine.enqueueOfflineSale(
        {
          commandType: 'CASH_SALE',
          lines: [{ productId: PROD_ID, description: 'Tea', quantity: 1, unitPriceMinor: 1000, lineTotalMinor: 1000 }],
          subtotalMinor: 1000,
          totalMinor: 1000,
          paidMinor: 1000,
          dueMinor: 0,
        },
        nowMs + 3000,
      ),
    /OFFLINE_LEASE_INVALID:SUBSCRIPTION_EXPIRED/,
  );

  // Once subscription is renewed and online check succeeds, lock clears automatically
  expired = false;
  await engine.pullDelta();
  assert.equal((await engine.checkLeaseHealth(nowMs + 4000)).valid, true);
});


