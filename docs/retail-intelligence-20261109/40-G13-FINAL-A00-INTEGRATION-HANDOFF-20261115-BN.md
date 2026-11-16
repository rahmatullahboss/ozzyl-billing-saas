# G13 Payment Reconciliation — A00 source handoff (2026-11-15)

## Identity and scope
- Repo: `rahmatullahboss/ozzyl-billing-saas`
- Baseline: `origin/main` commit `31d8e757a5f545039977db9cd517b646f4298dfc`.
- Isolated task branch: `task/g13-payment-reconciliation-finish-20261115`; the final SHA is the pushed commit associated with this file.
- Reused Agent08 provisional `task/agent08-g13-074-main-sync-20261113`, preserving the current main's WarrantyManagement and integrated billing, no parallel invoice/refund/payment engine.
- No shared main change, production deployment, real provider API connection, or external money movement was authorized by this task.
- A00 is the **sole final integration and release owner**. Existing `065_g11_coupon_financial_ledger.sql` remains canonical and unchanged.

## Implemented on task branch
- Operator-imported statements for bank/mobile, provider/account label, transaction reference, IN/OUT direction, exact BDT poisha amount, date, fee, and reported POSTED/PENDING/PARTIAL/FAILED/REVERSAL status.
- G13 manual matching reuses existing `invoice_payments`, `refund_records`, `expense_payments`, `purchase_supplier_payments`, `purchase_supplier_refund_receipts` as read-only sources. Owner-only review and exceptions; source is never changed.
- Gross/net policy for preview AND database trigger: inbound source gross = booked statement IN + fee; outbound financial source amount = bank-statement OUT - fee. Fees are evidence, **not an expense or ledger write**; split/partial events remain exceptions rather than hypothetical successful settlement.
- Duplicate refs, concurrent SQL inserts and manual idempotent imports/matches/reversal protected by unique indexes, shop-scoped RLS, database checks/triggers and advisory account locks. Manual match reversal is append-only.
- An owner React report module, shared for Web and Capacitor Android build, with Bangla/English, responsive error/exceptions/import/review and explicit `providerVerified:false`.
- Official PSP boundary at `src/retail/g13-provider-adapters.ts`: EMPTY registry, required owner-approved per-shop contract and approved credential reference, raw byte signed webhook verification interface, structured event status/payment/refund fields, per-merchant/shop dedupe identity and exact event hash. **No real adapter or webhook endpoint is active.** Test doubles do not assert real provider compliance.
- Provisional `sql/074_g13_manual_settlement_reconciliation.sql` adds three append-only manual evidence tables plus a separate append-only authenticated-provider-event evidence table. The **generic app SQL role has SELECT only** on provider-event table; no INSERT (there is no provider issuer yet).
- Provider event schema captures `PAYMENT`/`REFUND`, PENDING/SUCCEEDED/FAILED/REVERSED, gross, fee, reference/settlement reference, merchant account, immutable event id/hash. It **does not** post a refund or payment. Pending manual bKash/Nagad/bank values cannot acquire verified status.
- Both flags default OFF: `OZZYL_G13_EVIDENCE_ENABLED` (API) and `VITE_G13_RECONCILIATION_ENABLED` (Web/Android UI). A00 must keep off in production until approved migrations, rollback and release.

## Local QA evidence (not production)
- `npm ci --ignore-scripts --no-audit --no-fund` — PASS.
- `npm run typecheck` — PASS.
- `npm run build` — PASS, web and API.
- `node --import tsx --test tests/g13-reconciliation.test.ts tests/g13-provider-adapters.test.ts` — focused contracts/provider mock PASS.
- `node --import tsx scripts/verify-g13-isolated-qa.ts` — PASS against isolated PG18 `127.0.0.1:55492`. Created disposable DB, migrated main twice (apply + replay), then applied provisional 074 only within disposable database, exercised original ledger parity/RLS/adversarial duplicate and race tests, dropped database.
- `OZZYL_G13_CROSS_FINANCE_QA=1 node --import tsx scripts/verify-g13-isolated-qa.ts` — PASS, 72 cross-finance regression tests in addition to the focused tests.
- `OZZYL_G13_BROWSER_QA=1 node --import tsx scripts/verify-g13-isolated-qa.ts` — PASS, 1 full Chromium Owner/cashier/browser responsive+Bangla/English path, plus focused PG18 tests.
- QA above tests mock signatures only; no actual bank/bKash/Nagad/PSP transaction is verified. None of these runs used production data or provider credentials.

## External blockers and A00 release gate
1. Obtain formal bank/bKash/Nagad/other **published provider contract**, merchant credentials, merchant account mapping, approval, callback signing/replay specification, refund settlement semantics and data retention rules from each provider. Do not invent details.
2. A00 must resolve migration namespace and immutable ledger lineage; `074` remains **PROVISIONAL / NOT in `src/migration-manifest.ts`**. Canonical 065 belongs to coupons, the older G13 065 is retired. Verify original migration checksums and authorization of 070–073 before reserving 074. No live schema mutation.
3. Provider event evidence cannot be INSERTed by `ozzyl_app`. Design a narrowly scoped issuer role with audited approval, verifiable signed ingress, atomic dedupe (unique tenant/provider/account/event ID + digest comparison), replay/retry semantics and immutable evidence while continuing to deny direct financial writers. No money-moving calls from this reconciler.
4. Before real provider status displays, independently test the published callback signature + timestamp/replay behavior, pending-to-success/cancel/reversal transitions, duplicate callbacks (same and changed payload), mismatches, partial settlements/fees, refunds, two-shop RLS and failure recovery.
5. Run exact combined-main SHA review, PostgreSQL 18 combined migration, concurrency and finance parity tests, backup and **independent encrypted R2 DB+private media restore**, secured release approvals, read-only production preflight, rollback and post-release smoke. New Android APK/version needed only if distributing this changed UI inside Capacitor. No APK built here.
6. Keep external payments, payouts, refunds, and automated settlements **OFF**. Existing manual cash, bank and mobile money entries must never become provider-verified due to mere reconciliation or uploaded operator statement.

## Integration ownership
- G13 task owns `src/retail/g13-*`, `web/retail/OwnerReconciliation.tsx`, CSS, provisional 074, G13 tests/QA harness.
- A00 owns contested `src/app.ts`, `web/main.tsx`, canonical migration manifest and deployment.
- No branch history should be force-pushed. Cherry-pick reviewed G13 files onto current A00 integration candidate, resolve upstream changes and verify exact combined SHA before a main merge.
