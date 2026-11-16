# Pharmacy post-094 safety — A00 integration handoff (2026-11-16)

Repository: rahmatullahboss/ozzyl-billing-saas
Source reviewed: PR #45 \`integration/a00-mus-release-review-20261115\` at \`1bfe5f7dea3145414c5da541d3a6040fab3751e4\`.
Original safety patch reviewed: \`7418bca5f8f465e1b0ad885b128ae3dc5db1593c\`.
Candidate branch: \`task/pharmacy-hardening-20261116\`.
**Real pharmacy commerce: OFF — do not merge/deploy or claim regulatory readiness.**

## Implementation by ownership boundary

- **UNCHANGED:** numbered migrations \`sql/092_pharmacy_batch_custody.sql\`,
  \`sql/093_pharmacy_supplier_grn_custody.sql\`,
  \`sql/094_pharmacy_partial_original_return.sql\`;
  existing original-lot FEFO, supplier GRN receiving, source-based returned-lot quarantine,
  whole/shared physical stock and supplier AP/refund writers.
- **NEW unnumbered A00 SQL proposal:** \`docs/pharmacy/sql/UNNUMBERED_PHARMACY_POST094_CUSTODY_SAFETY.sql\`.
  It is not included in the migration manifest and is **not executable at deployment** until A00 independently reviews, reserves a new forward-only number, runs migration/replay PG18 tests and accepts it. It rejects \`IN\` for enrolled medicine and any correction without original custody, requires source GRN for new batches, verifies current independent operator status, fences recalled/expired/unprovenanced saleable lots, and preserves exact-sale source on repeated partial returns.
- **Immutable custody evidence:** \`pharmacy_lot_custody_actions\` records recall, expiry hold, quarantine or verified disposal. An internal hold moves saleable pieces to quarantine with **zero physical stock change**. A controlled disposal enters the **existing \`catalog_products\` balance and one \`stock_movements\` DAMAGE**, never a second physical ledger. Product/batch locks and the existing deferred parity trigger must agree before commit.
- **Supplier exact lot and financial linkage:** \`pharmacy_supplier_lot_return_evidence\` connects the existing \`purchase_supplier_returns\`, original GRN \`purchase_receipt_line_id\`, physical \`SUPPLIER_RETURN\` movement, batch ID, quantity and existing \`purchase_supplier_return_allocations\`. The prior core supplier route continues to calculate AP offset versus refund receivable and record manual refund receipts. The pharmacy route is read-only evidence. Neither a supplier credit note nor a bank/payment confirmation is fabricated.
- **Operator lifecycle:** pending merchant request is permitted, but neither a merchant API nor the generic \`ozzyl_app\` DB role can approve it. Independent \`VERIFIED\` status and non-self reviewer identity are required before an operator may be active; each request/status transition is recorded in an append-only \`pharmacy_operator_verification_events\` table. Rejected/revoked/latest unverified status must block future dispensing.
- **Pharmacy-specific Fastify API:** existing \`src/pharmacy/batch-routes.ts\` now exposes owner/tenant-scoped batch hold, disposal, action history, supplier lot return reconciliation, operator candidates and verification requests/status/history. All mutations require an idempotency key, re-check active OWNER/subscription in the transaction, and return 503 if the unnumbered SQL is not installed. The old standalone unprovenanced stock-in remains HTTP 409.
- **Shared Web/Capacitor component:** \`web/retail/PharmacyCustodyPanel.tsx\` and \`pharmacy-custody.css\` show lot expiry/recall/GRN, saleable versus quarantined stock, audit timeline, exact supplier refund evidence, operator verification requests, recall/hold and controlled physical disposal. Strong client-generated idempotency IDs and retry fencing are included. The module is not independently mounted or packaged as an Android update.

## A00-owned integration boundaries and mandatory safety checks

1. Review current \`origin/main\`, PR #45, this task branch and all other changes. Never rewrite SQL 092–094 or overwrite another agent's shared file. A00 solely owns the migration number, \`src/migration-manifest.ts\` and any \`web/main.tsx\` mount/navigation change. Keep feature flags disabled by default.
2. Review the **unnumbered SQL candidate** for dependencies and lock order against current PG18. Reconcile any pre-existing NULL original GRN batches **without inventing a GRN foreign key**; quarantine or hold orphan stock until a separately evidenced physical audit. Reject backward incompatible DDL and migration checksum drift. A00 must establish separate regulated-authority credentials/roles; the proposal currently provides no independent external verification service, only its guarded request/status lifecycle.
3. Apply numbered SQL only to a **disposable PG18 database** with canonical 092–094 and schema_migrations history, then replay from the exact SHA with zero changed checksum. Confirm prospective migration ownership, FORCE RLS, table permissions, SECURITY DEFINER privilege, no surprise generic stock writes, and no bypass via \`IN\`, \`INITIAL\`, \`CORRECTION\`, \`OUT\`, \`DAMAGE\`, \`SUPPLIER_RETURN\` or import. Verify unfounded stock updates roll back.
4. After A00 approves the migration, run \`scripts/pharmacy-post094-pg18-qa.mjs\` in its **whitelisted disposable localhost PG18 database only**. It tests the real schema, corrections/GRN denials, operator impersonation, tenant RLS, HTTP owner/foreign tenant denial, simultaneous same-key HTTP submissions and replay. This script itself is **not independently executed/PG-certified** on this task branch.
5. Extend actual isolated PG18 tests with *two original GRN batches*, concurrent sale versus recall/expiry, multiple partial original-SALE returns and over-return/duplicate event races, same-transaction supplier return+credit+refund and rollback injection, exact physical conservation and no unrelated SKUs impacted. These remain **NOT demonstrated** by the source-only evidence below.
6. A00 alone may add gated route navigation in \`web/main.tsx\` after coordinated review, using the same React component in Web and the existing Capacitor Android WebView. Suggested lazy import:
   \`const PharmacyCustodyPanel=React.lazy(async()=>({default:(await import('./retail/PharmacyCustodyPanel.js')).default}));\`
   Mount only for authenticated OWNER with separately reviewed \`VITE_ENABLE_PHARMACY_CUSTODY\` opt-in and production server pharmacy runtime OFF. This is not new checkout or native app.
7. Real Chrome/Android browser flows must verify owner/cashier isolation, mutation retry after lost response, separate lots, quarantine/expiry, disabled/pending buttons, then scanner/thermal/label hardware tests and actual Android build/version. **Do not distribute a production APK** from source-level QA.
8. Keep production \`ENABLE_MUS04_PHARMACY\` OFF and \`pharmacy_global_authority.approved=false\` until independent evidence of DGDA/medical legal classification, actual licensed operator credentials, prescription/restricted medicine permissions, supplier provenance, signed disposal requirements and real merchant physical testing is available. HMS/MedEx import and a merchant-entered licence reference never qualify.

## Fresh evidence on branch

- TypeScript full typecheck: **PASS**.
- \`npm run test:pharmacy:source\`: **49/49 PASS** (pre-existing HMS import, FEFO, original source attribution, quarantined returns and policy).
- \`node --test tests/mus04-advanced-unit-planners.test.ts\` via TS runtime: **12/12 PASS** (unchanged unit/scale/FEFO planner).
- \`node --test tests/pharmacy-post094-safety-contract.test.mjs\`: **7/7 PASS**, **source assertions only** (not SQL semantics).
- New \`scripts/pharmacy-post094-pg18-qa.mjs\`: \`node --check\` **PASS**. **Real PG18, HTTP/concurrency, populated-migration, hardware and Android build tests: NOT RUN / NOT CERTIFIED**. The migration command for the prior task's disposable PG18 was blocked by environment safety checks; do not conceal this or misrepresent prior PR #45's historical 5/5 GRN and 7/7 partial return tests as newly passed.
- Numbered SQL 092/093/094 **unchanged**. No real database, production branch or live feature flags changed.

## Release classification

**Technical candidate / A00 HOLD.** The reviewed candidate implements additional pharmacy-specific guard paths and reusable UI, but does not prove them functional on real PG18, and Web/Capacitor mounting, external regulatory verification, disposal policy sign-off and hardware acceptance remain outstanding. No live pharmacy selling.
