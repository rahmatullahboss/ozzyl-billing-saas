# Ozzyl Billing — Pharmacy technical-gap safety handoff (2026-11-15)

**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Reviewed source:** PR #45, integration HEAD `dc443fecf6b1218d25eaf4326a9c039f5f999be0`  
**Task branch:** `task/pharmacy-technical-safety-gaps-20261115`  
**Integration / production:** **HOLD**. No migration, no release and no approval activation.

## Immediate provenance bypass closed at the HTTP entrypoint

SQL 093 binds legitimate pharmacy receiving to a supplier `purchase_receipt_lines` row in the **existing canonical PURCHASE movement transaction**. The older owner-only `POST /api/shops/:shopId/pharmacy/products/:productId/batches/receive` endpoint still inserted an `IN` movement and a batch using merchant-entered evidence with **no GRN linkage**. This would undermine the advertised original provenance guarantee when enabled.

The old endpoint now verifies shop identity and owner permission but always returns **HTTP 409 `PHARMACY_SUPPLIER_GRN_REQUIRED`**; it cannot mutate inventory. The canonical supplier PO/GRN handler and SQL 092–094 are **unchanged**. Owner batch history now reports each batch's immutable supplier receipt-line ID, `custody_status` and a separate `provenanced_saleable_base` subtotal. The physical balance, quarantine subtotal and original FEFO custody remain distinct.

An old Android/Web client attempting standalone pharmacy receiving receives the stable error and must use the supplier receiving screen instead; new pharmacy-specific retail screens were not added in this slice.

## Scope review against eleven requested workflows

| Scope | Reviewed candidate / current outcome | Still needed before legal production |
|---|---|---|
| 1. Original supplier GRN provenance | SQL 093 source FK and same-transaction PURCHASE custody; legacy HTTP bypass blocked in this branch | DB-wide bypass prevention and genuine evidence validation |
| 2. Repeated partial return by exact SALE | SQL 094 and source picker; test coverage existed in PR | Fresh independent concurrent PG18/HTTP evidence, physical inspection |
| 3. Tablet/strip/box | Existing MUS unit planner with original factor and batch identity | End-to-end checkout/Android, cash/credit concurrency |
| 4. Expiry/recall | FEFO excludes expired or recalled batches; history classifies status | Authorized, audited recall creation and notifications |
| 5. Saleable/quarantine | SQL 092 separate counts, returned stock defaults to quarantine | Verified operator release/disposition workflow |
| 6. Prescription/restricted | Independent policy planner fails closed | Regulator-approved rules and prescription validation; never activate from merchant inputs |
| 7. Licensed operator/roles | Operator approval table plus checkout policy, no self-approval through merchant API | Independently verified operator/credential lifecycle |
| 8. Expiry/damage disposal | Pure planning helpers only | A00-approved canonical stock write, audit, documented chain of custody |
| 9. Supplier batch-specific return/refund | Canonical general supplier return exists | Batch-level provenance, supplier credit/refund, financial parity |
| 10. Medicine lookup/import | HMS master lookup and opt-in read-only MedEx candidate adapter | Source rights, independently verified product identity, regulatory classification |
| 11. Web/Android QA | Shared React/Capacitor, prior Android QA exists | End-to-end Web/Android pharmacy workflows and real merchant hardware UAT |

## QA evidence scoped to this exact changed worktree

- `npm run typecheck` — **PASS**, full TypeScript check.
- `npm run test:pharmacy:source` — **49 PASS / 0 FAIL** (HMS reference, FEFO, original return attribution, inspection and policy).
- `node --check scripts/mus093-grn-pg18-qa.mjs && node --check scripts/mus04-pharmacy-api-pg18-qa.mjs` — **PASS**.
- Prepared independent disposable PostgreSQL 18 on `127.0.0.1:55558` and updated the two test scripts to refuse other PG endpoints. The migration execution was blocked by the execution environment's safety checks. **No new real PG18/HTTP PASS on this task SHA is claimed.** Previous PR #45 evidence (5/5 GRN, 7/7 partial return) is historical evidence on its own SHA, not a substitute for new certification.
- No production database, schema, global pharmacy authority, DGDA status, live feature flag or financial settlement was modified.

## Required A00-owned changes and stop gates

1. **Contested SQL/stock ownership:** Propose a forward-only migration with a newly reserved A00 migration number to disallow any unprovenanced `IN` or other stock correction from activating pharmacy lot custody, without editing or renumbering SQL 092–094 and without duplicating `stock_movements`. Existing unprovenanced batches need independently documented reconciliation/quarantine; never populate a fabricated GRN foreign key.
2. **Batch lifecycle:** Server-authoritative recall, quarantine/approved release, expiry and damage disposal should generate immutable custody evidence and invoke only the canonical stock writer when physical stock changes; verify quantities and two-shop FORCE RLS.
3. **Refund/supplier reconciliation:** Supplier-return events must point to exact GRN lot provenance, return the precise physical pieces and settle actual approved supplier credit/refund only once. Partial refund is not a second stock movement engine.
4. **Legal identity:** A trusted nonmerchant authority must verify DGDA product registration and legal class, operator licensing and prescription restrictions, with credentials and documented approvals. Imported product names or merchant choices are not approvals.
5. **Real certification:** Run disposable PG18 092–094 checksum/replay/migration with approved migration executor, negative 2-shop RLS tests, simultaneous sale/receive/return tests, real Fastify HTTP tests, Web/Capacitor transaction QA and physical barcode/label/printer UAT. Independently review exact combined SHA and A00 integration first.

**Keep `ENABLE_MUS04_PHARMACY` disabled and `pharmacy_global_authority.approved=false` for real commerce.** Do not merge/deploy PR #45 or this task branch as production from source-only tests.
