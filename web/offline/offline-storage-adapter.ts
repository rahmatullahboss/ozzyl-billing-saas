import { desktopBridge, isTauriDesktopRuntime } from './tauri-bridge.js';

export type LocalOfflineCommandType = 'CASH_SALE' | 'DUE_SALE' | 'HOLD_CART';
export type LocalOutboxState =
  | 'PENDING_LOCAL'
  | 'SUBMITTING'
  | 'SERVER_CONFIRMED'
  | 'CONFLICT_REVIEW'
  | 'OUTCOME_UNKNOWN'
  | 'HASH_CONFLICT'
  | 'REJECTED';

export interface LocalOfflineProduct {
  id: string;
  shopId: string;
  name: string;
  sku: string;
  unitPriceMinor: number;
  active: boolean;
  trackStock: boolean;
  stockOnHand: number;
  barcodeCode: string;
  categoryId: string | null;
  updatedAt: string;
}

export interface LocalOfflineCustomer {
  id: string;
  shopId: string;
  name: string;
  phone: string;
  address: string | null;
  active: boolean;
  updatedAt: string;
}

export interface LocalOutboxCommand {
  localCommandId: string;
  idempotencyKey: string;
  shopId: string;
  deviceId: string;
  commandType: LocalOfflineCommandType;
  localReceiptNo: string;
  clientCreatedAt: string;
  payloadJson: string;
  state: LocalOutboxState;
  attemptCount: number;
  conflictFlags: string[];
  serverSyncCommandId?: string | null;
  lastError?: string | null;
  updatedAt: string;
}

export interface OfflineStorageAdapter {
  init(): Promise<void>;
  getMeta(shopId: string, key: string): Promise<string | null>;
  setMeta(shopId: string, key: string, value: string): Promise<void>;
  upsertProducts(shopId: string, products: LocalOfflineProduct[]): Promise<void>;
  searchProducts(shopId: string, query: string, limit?: number): Promise<LocalOfflineProduct[]>;
  upsertCustomers(shopId: string, customers: LocalOfflineCustomer[]): Promise<void>;
  searchCustomers(shopId: string, query: string, limit?: number): Promise<LocalOfflineCustomer[]>;
  enqueueCommand(cmd: LocalOutboxCommand): Promise<void>;
  listOutboxCommands(shopId: string, states?: LocalOutboxState[]): Promise<LocalOutboxCommand[]>;
  updateOutboxState(
    shopId: string,
    idempotencyKey: string,
    patch: Partial<Pick<LocalOutboxCommand, 'state' | 'attemptCount' | 'conflictFlags' | 'serverSyncCommandId' | 'lastError'>>,
  ): Promise<void>;
  nextSequenceNumber(shopId: string): Promise<number>;
}

/** Tauri v2 native SQLite WAL adapter (Windows Desktop). */
export class TauriSqliteOfflineAdapter implements OfflineStorageAdapter {
  async init(): Promise<void> {
    await desktopBridge.sqliteExec(
      `CREATE TABLE IF NOT EXISTS sync_meta (
         shop_id TEXT NOT NULL,
         meta_key TEXT NOT NULL,
         meta_value TEXT NOT NULL,
         updated_at TEXT NOT NULL,
         PRIMARY KEY (shop_id, meta_key)
       )`,
    );
    await desktopBridge.sqliteExec(
      `CREATE TABLE IF NOT EXISTS local_products (
         id TEXT NOT NULL,
         shop_id TEXT NOT NULL,
         name TEXT NOT NULL,
         sku TEXT NOT NULL,
         unit_price_minor INTEGER NOT NULL,
         active INTEGER NOT NULL,
         track_stock INTEGER NOT NULL,
         stock_on_hand REAL NOT NULL,
         barcode_code TEXT NOT NULL,
         category_id TEXT NULL,
         updated_at TEXT NOT NULL,
         PRIMARY KEY (shop_id, id)
       )`,
    );
    await desktopBridge.sqliteExec(
      `CREATE TABLE IF NOT EXISTS local_customers (
         id TEXT NOT NULL,
         shop_id TEXT NOT NULL,
         name TEXT NOT NULL,
         phone TEXT NOT NULL,
         address TEXT NULL,
         active INTEGER NOT NULL,
         updated_at TEXT NOT NULL,
         PRIMARY KEY (shop_id, id)
       )`,
    );
    await desktopBridge.sqliteExec(
      `CREATE TABLE IF NOT EXISTS offline_outbox (
         local_command_id TEXT NOT NULL,
         idempotency_key TEXT NOT NULL,
         shop_id TEXT NOT NULL,
         device_id TEXT NOT NULL,
         command_type TEXT NOT NULL,
         local_receipt_no TEXT NOT NULL,
         client_created_at TEXT NOT NULL,
         payload_json TEXT NOT NULL,
         state TEXT NOT NULL,
         attempt_count INTEGER NOT NULL DEFAULT 0,
         conflict_flags_json TEXT NOT NULL DEFAULT '[]',
         server_sync_command_id TEXT NULL,
         last_error TEXT NULL,
         updated_at TEXT NOT NULL,
         PRIMARY KEY (shop_id, idempotency_key)
       )`,
    );
  }

  async getMeta(shopId: string, key: string): Promise<string | null> {
    const rows = await desktopBridge.sqliteQuery<{ meta_value: string }>(
      'SELECT meta_value FROM sync_meta WHERE shop_id = ?1 AND meta_key = ?2',
      [shopId, key],
    );
    return rows[0]?.meta_value ?? null;
  }

  async setMeta(shopId: string, key: string, value: string): Promise<void> {
    await desktopBridge.sqliteExec(
      `INSERT INTO sync_meta (shop_id, meta_key, meta_value, updated_at)
       VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (shop_id, meta_key) DO UPDATE SET meta_value = excluded.meta_value, updated_at = excluded.updated_at`,
      [shopId, key, value, new Date().toISOString()],
    );
  }

  async upsertProducts(shopId: string, products: LocalOfflineProduct[]): Promise<void> {
    for (const p of products) {
      await desktopBridge.sqliteExec(
        `INSERT INTO local_products
           (id, shop_id, name, sku, unit_price_minor, active, track_stock, stock_on_hand, barcode_code, category_id, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT (shop_id, id) DO UPDATE SET
           name = excluded.name, sku = excluded.sku, unit_price_minor = excluded.unit_price_minor,
           active = excluded.active, track_stock = excluded.track_stock, stock_on_hand = excluded.stock_on_hand,
           barcode_code = excluded.barcode_code, category_id = excluded.category_id, updated_at = excluded.updated_at`,
        [
          p.id, shopId, p.name, p.sku, p.unitPriceMinor,
          p.active ? 1 : 0, p.trackStock ? 1 : 0, p.stockOnHand,
          p.barcodeCode, p.categoryId, p.updatedAt,
        ],
      );
    }
  }

  async searchProducts(shopId: string, query: string, limit = 50): Promise<LocalOfflineProduct[]> {
    const q = `%${query.trim().toLowerCase()}%`;
    const rows = await desktopBridge.sqliteQuery<Record<string, unknown>>(
      `SELECT id, shop_id, name, sku, unit_price_minor, active, track_stock, stock_on_hand, barcode_code, category_id, updated_at
       FROM local_products
       WHERE shop_id = ?1 AND active = 1
         AND (lower(name) LIKE ?2 OR lower(sku) LIKE ?2 OR lower(barcode_code) LIKE ?2)
       ORDER BY name ASC LIMIT ?3`,
      [shopId, q, limit],
    );
    return rows.map(r => ({
      id: String(r.id),
      shopId: String(r.shop_id),
      name: String(r.name),
      sku: String(r.sku ?? ''),
      unitPriceMinor: Number(r.unit_price_minor),
      active: Boolean(r.active),
      trackStock: Boolean(r.track_stock),
      stockOnHand: Number(r.stock_on_hand),
      barcodeCode: String(r.barcode_code ?? ''),
      categoryId: r.category_id ? String(r.category_id) : null,
      updatedAt: String(r.updated_at),
    }));
  }

  async upsertCustomers(shopId: string, customers: LocalOfflineCustomer[]): Promise<void> {
    for (const c of customers) {
      await desktopBridge.sqliteExec(
        `INSERT INTO local_customers (id, shop_id, name, phone, address, active, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT (shop_id, id) DO UPDATE SET
           name = excluded.name, phone = excluded.phone, address = excluded.address,
           active = excluded.active, updated_at = excluded.updated_at`,
        [c.id, shopId, c.name, c.phone, c.address, c.active ? 1 : 0, c.updatedAt],
      );
    }
  }

  async searchCustomers(shopId: string, query: string, limit = 50): Promise<LocalOfflineCustomer[]> {
    const q = `%${query.trim().toLowerCase()}%`;
    const rows = await desktopBridge.sqliteQuery<Record<string, unknown>>(
      `SELECT id, shop_id, name, phone, address, active, updated_at
       FROM local_customers
       WHERE shop_id = ?1 AND active = 1 AND (lower(name) LIKE ?2 OR lower(phone) LIKE ?2)
       ORDER BY name ASC LIMIT ?3`,
      [shopId, q, limit],
    );
    return rows.map(r => ({
      id: String(r.id),
      shopId: String(r.shop_id),
      name: String(r.name),
      phone: String(r.phone),
      address: r.address ? String(r.address) : null,
      active: Boolean(r.active),
      updatedAt: String(r.updated_at),
    }));
  }

  async enqueueCommand(cmd: LocalOutboxCommand): Promise<void> {
    await desktopBridge.sqliteExec(
      `INSERT INTO offline_outbox (
         local_command_id, idempotency_key, shop_id, device_id, command_type,
         local_receipt_no, client_created_at, payload_json, state, attempt_count,
         conflict_flags_json, server_sync_command_id, last_error, updated_at
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`,
      [
        cmd.localCommandId, cmd.idempotencyKey, cmd.shopId, cmd.deviceId, cmd.commandType,
        cmd.localReceiptNo, cmd.clientCreatedAt, cmd.payloadJson, cmd.state, cmd.attemptCount,
        JSON.stringify(cmd.conflictFlags), cmd.serverSyncCommandId ?? null, cmd.lastError ?? null, cmd.updatedAt,
      ],
    );
  }

  async listOutboxCommands(shopId: string, states?: LocalOutboxState[]): Promise<LocalOutboxCommand[]> {
    const rows = await desktopBridge.sqliteQuery<Record<string, unknown>>(
      `SELECT * FROM offline_outbox WHERE shop_id = ?1 ORDER BY client_created_at ASC`,
      [shopId],
    );
    const mapped: LocalOutboxCommand[] = rows.map(r => ({
      localCommandId: String(r.local_command_id),
      idempotencyKey: String(r.idempotency_key),
      shopId: String(r.shop_id),
      deviceId: String(r.device_id),
      commandType: String(r.command_type) as LocalOfflineCommandType,
      localReceiptNo: String(r.local_receipt_no),
      clientCreatedAt: String(r.client_created_at),
      payloadJson: String(r.payload_json),
      state: String(r.state) as LocalOutboxState,
      attemptCount: Number(r.attempt_count ?? 0),
      conflictFlags: JSON.parse(String(r.conflict_flags_json || '[]')) as string[],
      serverSyncCommandId: r.server_sync_command_id ? String(r.server_sync_command_id) : null,
      lastError: r.last_error ? String(r.last_error) : null,
      updatedAt: String(r.updated_at),
    }));
    return states && states.length > 0 ? mapped.filter(m => states.includes(m.state)) : mapped;
  }

  async updateOutboxState(
    shopId: string,
    idempotencyKey: string,
    patch: Partial<Pick<LocalOutboxCommand, 'state' | 'attemptCount' | 'conflictFlags' | 'serverSyncCommandId' | 'lastError'>>,
  ): Promise<void> {
    const rows = await this.listOutboxCommands(shopId);
    const existing = rows.find(r => r.idempotencyKey === idempotencyKey);
    if (!existing) return;
    await desktopBridge.sqliteExec(
      `UPDATE offline_outbox
       SET state = ?3, attempt_count = ?4, conflict_flags_json = ?5,
           server_sync_command_id = ?6, last_error = ?7, updated_at = ?8
       WHERE shop_id = ?1 AND idempotency_key = ?2`,
      [
        shopId,
        idempotencyKey,
        patch.state ?? existing.state,
        patch.attemptCount ?? existing.attemptCount,
        JSON.stringify(patch.conflictFlags ?? existing.conflictFlags),
        patch.serverSyncCommandId !== undefined ? patch.serverSyncCommandId : (existing.serverSyncCommandId ?? null),
        patch.lastError !== undefined ? patch.lastError : (existing.lastError ?? null),
        new Date().toISOString(),
      ],
    );
  }

  async nextSequenceNumber(shopId: string): Promise<number> {
    const current = Number((await this.getMeta(shopId, 'local_receipt_seq')) ?? '0');
    const next = current + 1;
    await this.setMeta(shopId, 'local_receipt_seq', String(next));
    return next;
  }
}

/** In-memory adapter for unit tests and non-Tauri browser fallback. */
export class MemoryOfflineStorageAdapter implements OfflineStorageAdapter {
  private meta = new Map<string, string>();
  private products = new Map<string, LocalOfflineProduct>();
  private customers = new Map<string, LocalOfflineCustomer>();
  private outbox = new Map<string, LocalOutboxCommand>();

  async init(): Promise<void> {}

  async getMeta(shopId: string, key: string): Promise<string | null> {
    return this.meta.get(`${shopId}:${key}`) ?? null;
  }
  async setMeta(shopId: string, key: string, value: string): Promise<void> {
    this.meta.set(`${shopId}:${key}`, value);
  }
  async upsertProducts(shopId: string, products: LocalOfflineProduct[]): Promise<void> {
    for (const p of products) this.products.set(`${shopId}:${p.id}`, { ...p, shopId });
  }
  async searchProducts(shopId: string, query: string, limit = 50): Promise<LocalOfflineProduct[]> {
    const q = query.trim().toLowerCase();
    return [...this.products.values()]
      .filter(p => p.shopId === shopId && p.active && (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.barcodeCode.toLowerCase().includes(q)))
      .slice(0, limit);
  }
  async upsertCustomers(shopId: string, customers: LocalOfflineCustomer[]): Promise<void> {
    for (const c of customers) this.customers.set(`${shopId}:${c.id}`, { ...c, shopId });
  }
  async searchCustomers(shopId: string, query: string, limit = 50): Promise<LocalOfflineCustomer[]> {
    const q = query.trim().toLowerCase();
    return [...this.customers.values()]
      .filter(c => c.shopId === shopId && c.active && (!q || c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q)))
      .slice(0, limit);
  }
  async enqueueCommand(cmd: LocalOutboxCommand): Promise<void> {
    this.outbox.set(`${cmd.shopId}:${cmd.idempotencyKey}`, { ...cmd });
  }
  async listOutboxCommands(shopId: string, states?: LocalOutboxState[]): Promise<LocalOutboxCommand[]> {
    return [...this.outbox.values()]
      .filter(c => c.shopId === shopId && (!states || states.length === 0 || states.includes(c.state)))
      .sort((a, b) => a.clientCreatedAt.localeCompare(b.clientCreatedAt));
  }
  async updateOutboxState(
    shopId: string,
    idempotencyKey: string,
    patch: Partial<Pick<LocalOutboxCommand, 'state' | 'attemptCount' | 'conflictFlags' | 'serverSyncCommandId' | 'lastError'>>,
  ): Promise<void> {
    const key = `${shopId}:${idempotencyKey}`;
    const existing = this.outbox.get(key);
    if (!existing) return;
    this.outbox.set(key, { ...existing, ...patch, updatedAt: new Date().toISOString() });
  }
  async nextSequenceNumber(shopId: string): Promise<number> {
    const cur = Number((await this.getMeta(shopId, 'local_receipt_seq')) ?? '0');
    const next = cur + 1;
    await this.setMeta(shopId, 'local_receipt_seq', String(next));
    return next;
  }
}

export function createDefaultOfflineStorageAdapter(): OfflineStorageAdapter {
  if (isTauriDesktopRuntime()) {
    return new TauriSqliteOfflineAdapter();
  }
  return new MemoryOfflineStorageAdapter();
}
