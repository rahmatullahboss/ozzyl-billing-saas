# A00 MUS shared contracts, ownership and migration ledger — 2026-11-15

**Status: FROZEN FOR CONTRIBUTOR IMPLEMENTATION; NOT A RUNTIME RELEASE.**
Repository `rahmatullahboss/ozzyl-billing-saas`.
Verified baseline `a32fa4781cf326df990640a14c8e385f0897c852`; foundation `f19ec8f8767645dc481276794d9c5df4859f94eb`.
A00 genuine two-parent reconciliation commit: `3d6818f26f44a92a2a24f176244978d4b7752039`.
Source of truth: `docs/commerce/MULTI-UNIT-SELLING-MASTER-20261115-BN.md`, `AGENTS.md`, guardrails, risk-based QA and shared Web/Capacitor runbooks. Any incompatible wire/schema change requires A00 review **before** a contributor writes it.

## 1. Immutable invariants

- Single Fastify/PostgreSQL server, one React/Vite UI reused by Capacitor. Native Android is an adapter only. Do not duplicate checkout/scanner/printer/finance/stock services.
- `catalog_products.stock_on_hand` and the canonical stock movement writer remain the **only** physical stock total. All units, sealed allocation and bundles reconcile back to that total; no second stock balance.
- Money in integer poisha, JSON wire money as unsigned decimal strings for new MUS fields; quantity as canonical decimal string of 0–3 dp; factor and canonical base quantity as bounded decimal integer strings. Existing legacy numeric fields and receipts remain backward-compatible. Never divide a pack price into implied per-piece poisha.
- Server authorizes shop, membership, permission, active selling unit/version and price tier *inside* the transaction. Client factor, quoted amount, wholesale authorization and scanned embedded price are untrusted. Preserve discounts/commission/tax/refunds/COGS policies exactly.
- Invoice, line/snapshot, payment, reservations, stock movement, audit, idempotency and any bundle components commit atomically. No invalid/historical backfill and no duplicate events on replay/uncertain COMMIT.
- Every tenant table: `shop_id` scope, composite tenant FKs, FORCE RLS, tested least-privilege grants. Original invoice/GRN money, conversion and status evidence append-only.
- 1 default selling profile per product equals legacy unit/price/factor; old POST/receipt path remains functional without opt-in or rewritten invoices.

## 2. Frozen shared contract v1 (wire semantics)

Types below are additive **contracts**, not proof of implemented endpoints. Implementers must reuse the existing authenticated catalog/bills/orders/scan routes; A00 alone approves any shared route mounting in `src/app.ts`. Existing fields remain backward-compatible.

### Unit profile — authoritative catalog read
```ts
type SellingUnitV1 = {
  id: string; productId: string; code: string; label: string;
  baseUnitsPerUnit: string; // positive base-unit integer
  retailPriceMinor: string; wholesalePriceMinor: string | null;
  wholesaleMinQuantity: string | null; // canonical quantity string
  parentUnitId: string | null; barcode: string | null;
  isDefault: boolean; active: boolean; version: number;
};
```
- `shopId` comes from authenticated context; do not accept a browser-supplied tenant identity. Catalog update requires OWNER authorization, reason and archived immutable price/version events.
- Profile `id` and `version` are durable; code/label are display only. Reject cyclic hierarchy, duplicate active code/barcode per shop, conflicting legacy alias or invalid cross-unit factors. Revalidate quote against current locked profile.

### Quote → sale/post
```ts
type MusLineSelectionV1 = {
  productId: string;
  sellingUnitId?: string; // omit ONLY for legacy default-unit flow
  sellingQuantity: string; // exact decimal 0–3dp, >0
  priceMode?: 'RETAIL' | 'WHOLESALE'; // request, NEVER authorization
};
type MusAuthoritativeQuoteV1 = {
  productId: string; sellingUnitId: string; sellingUnitVersion: number;
  sellingUnitCode: string; sellingQuantity: string; sellingFactor: string;
  sellingUnitPriceMinor: string; priceMode: 'RETAIL' | 'WHOLESALE';
  baseStockUnits: string; lineTotalMinor: string;
};
type MusInvoiceLineSnapshotV1 = MusAuthoritativeQuoteV1 & {
  invoiceLineId: string; // immutable after post
};
```
- New sale selector supplies *identity and quantity*, not money/factor/discount override. The server quotes and posts under the same authorized catalog, stock, payment and order locks. A previous preview is not proof of price at post time. Stale/archived unit yields an explicit conflict, no fallback to a different unit.
- Existing `invoice_lines.quantity/unit_code/unit_price_minor/total_minor` continue to work for legacy and measured-UOM readers. Additive fields store the immutable selected selling identity/quantity/factor/base-stock/pricing snapshots for new invoices; historical invoices use an explicit legacy rendering branch.
- Stock/reservation/handover/return boundaries use **baseStockUnits**, not selling quantity or display code. A return uses original immutable base/sale/hand-over evidence, not mutable current catalog price/factor.

### Barcode / scanner
```ts
type MusBarcodeResolutionV1 = {
  productId: string; sellingUnitId: string | null;
  sellingUnitCode: string | null; source: 'SELLING_UNIT' | 'LEGACY_ALIAS' | 'SKU' | 'SCALE';
  scannedCode: string; // never trusted monetary payload
};
```
- In the same shop, a code must not ambiguously map to two products/units/sources. Two codes for one product may resolve to different units; cross-shop reuse is allowed. Legacy aliases/SKU resolve the default unit; scan never grants wholesale.
- Scanner resolves to the existing shared Web billing state; Capacitor camera/hardware keyboard path invokes the same server resolution. Print/reprint records original selling unit and old legacy receipts remain unchanged.

### Sealed allocation / bundle and returns
```ts
type MusPackStateV1 = {
  productId: string; physicalBaseUnits: string; reservedBaseUnits: string;
  sealedPackCount: string; looseBaseUnits: string;
  baseUnitsPerSealedPack: string; revision: string;
};
type MusBundleComponentV1 = {
  productId: string; sellingUnitId: string; sellingUnitVersion: number;
  quantityPerBundle: string; totalBaseUnits: string;
};
```
- Under the same canonical product row lock, enforce `sealedPackCount * baseUnitsPerSealedPack + looseBaseUnits = physicalBaseUnits`. OPEN/REPACK changes allocation only (physical delta zero); reservation ambiguity must fail closed. Damaged units move through existing audited physical-loss authority.
- Bundle recipe versions and component profiles are immutable at invoice time. Sorted distinct product locks, exact component base movements, and one price snapshot, never phantom bundle stock. Refunding/releasing/restocking components must be event-idempotent and bounded by original actual delivery/return evidence.
- Advanced-scale GS1/weight/price input: verify format, prefix, check digit, bounds and exact unit; reject inconsistent embedded money. Pharmacy batch identity, expiry/FEFO and supplier-specific GRN factor are separately immutable.

## 3. Exclusive ownership — one writer per shared file

| Stream | Exclusive source ownership | Integration boundary |
|---|---|---|
| **A00** | `src/app.ts` route mounting; `src/migration-manifest.ts`; all numbered `sql/087_*.sql`–`sql/091_*.sql`; this contract and final release docs; final conflict resolution | **Only** A00 writes shared app/manifest/numbered SQL. Review other agents' proposed patches; do not overwrite concurrent REA edits |
| **MUS-01** | `src/selling-unit-*.ts` (excluding A00 contract), catalog-unit configuration UI, unit-specific tests | May propose unnumbered SQL; reuses `shared/selling-units.ts` without rewriting it; no edits to `src/app.ts` |
| **MUS-02A** | Existing canonical `src/stock.ts`, `src/order-delivery-repository.ts`, `src/order-partial-return-preview.ts`, new `src/mus-checkout-*.ts`, `src/mus-barcode-*.ts`, targeted server tests | Sole writer of stock/order transaction files. Expose route registration function to A00; MUS-03/04 submit contained integration patches to this owner |
| **MUS-02B** | `web/BillingWorkspace.tsx`, billing UI, existing Web scanner and invoice/label print modules, Android adapter if needed; focused Web/native tests | Does not edit server writers or `src/app.ts`. Catalog editor belongs to MUS-01 |
| **MUS-03** | New `src/mus-pack-*.ts`, `src/mus-bundle-*.ts`, related pure helper tests; optional pack/bundle screens outside BillingWorkspace | Does not edit `src/stock.ts` or order writer: provide explicit integration patch to MUS-02A/A00 |
| **MUS-04** | Existing `src/pharmacy/**`, purchase receiving/GRN + retail stock-alert/scale modules **except** contested source; new advanced-unit tests | Does not edit `src/stock.ts`, `src/app.ts` or `web/BillingWorkspace.tsx` |
| **MUS-QA** | `tests/mus-qa-*.test.ts`, `browser-tests/mus-qa-*.spec.ts`, isolated SQL PG18 test fixtures/evidence and review report | Read-only on implementation, shared SQL and production. Unique disposable DB/ports; exact SHA reports only |

Any touched file outside the owning row needs an A00-approved handoff before commit. Each agent supplies branch/base/exact SHA, changed-file list, tests and explicit SKIPs; no agent merges to main/deploys.

## 4. Centrally reserved migration namespace

Latest verified main manifest ends at `086_auth_session_delete_lockdown.sql`. A00 reserves the following **identities only**; they are **NOT created, approved, tested, applied or deployed** by this document:

| Reserved slot | Planned concern | SQL author |
|---|---|---|
| 087 | Product selling-unit profiles, price history, barcode keys, default backfill | A00 from MUS-01 unnumbered SQL |
| 088 | Additive invoice-line unit + immutable base movement/reservation/return snapshot | A00 from MUS-02A unnumbered SQL |
| 089 | Physical sealed/loose allocations + events | A00 from MUS-03 unnumbered SQL |
| 090 | Versioned mixed bundle recipes, components and invoice evidence | A00 from MUS-03 unnumbered SQL |
| 091 | Advanced scale/pharmacy/supplier-unit additive contract **only if strictly necessary** | A00 from MUS-04 unnumbered SQL |

Before writing any SQL: A00 rechecks latest `origin/main`, active branches and the live migration ledger; if a slot is occupied, **HOLD and re-reserve new forward-only numbers**. Never rename/rewrite already applied SQL. Apply/replay/old-data/transactional RLS tests must pass before live cutover. No table or migration is created by this reservation.

## 5. Independent gates before production

1. Review each agent branch exact SHA, ancestry, scope, permissions and diff against current main; no overlapping write and no unreviewed code copied from GPLv3 NexoPOS.
2. Exact combined SHA targeted typecheck; unit arithmetic plus checkout/wholesale/barcode/finance/returns; local PG18 atomicity, concurrent retries, tenant RLS/roles, forward + replay + populated data; browser scanner, bill/receipt/reprint and shared Web/Capacitor compatibility; advanced pharmacy/pack/bundle boundary tests.
3. Read-only audit of latest successful **scheduled** encrypted PostgreSQL + private-media R2 paired receipt, live checksum and prior independently restored evidence. No extra development backup/restore drill. Invalid/stale evidence is a live-release HOLD.
4. Only after all mandatory gates PASS: A00 non-force merges to `main`, pushes, uses existing controlled Docker/VPS deploy and independently checks live health, unit scanning, full/partial checkout, reservation/return/stock/tenant denial and historical invoice.
5. Until then status is **FOUNDATION ONLY; PRODUCTION HOLD**. Neither passing pure tests nor this document activates selling units.
