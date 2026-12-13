# REST-02 / PHARM-01 — Restaurant operations UI and pharmacy read-only custody (2026-12-13)

**Owner:** A00; **Branch:** `task/rest02-restaurant-operations-ui-20261213`; **Base:** `82f3e4c16835421bf182d0c9d6593810c6a7ea5c`. **Latest live at review:** HR payroll GL323 release, source `8e47657a`, schema 309. Preserve unrelated concurrent Main changes.

## Existing-first functionality delivered
**Restaurant:**
- Reused existing SQL301–303, shop-scoped floor/table CRUD, ticket/list/items/status, KOT and canonical bill handoff. No new database schema, checkout, ledger or price writer.
- Owner's Restaurant workspace now exposes actual Floor/Table management (previous APIs unused in UI). Cashier may open existing restaurant ticket workflow, but cannot create/edit Floor/Table or toggle Restaurant Owner setting.
- Fixed critical ticket-list mismatch: REST-01 list endpoint returns `{tickets:[...]}`, not an array. UI handles canonical structure and separately fetches all active tables via `/restaurant/floors`; vacant tables can start a ticket.
- Ticket details, add/soft-void items, status progression controls, read-only Bill Draft, KOT preview and print-targeted draft styling. All clearly say kitchen dispatch, canonical bill, payment and stock **NOT POSTED**. The KOT print is a browser print preview, not physical thermal-printer acceptance. Handoff JSON does not set prices; no automatic ticket→canonical bill posting.
- REST-01 feature remains independently server-flagged and Owner opted-in; selecting `RESTAURANT` business focus does not turn it on. The existing REST-01 backend has not been newly authorized for unrestricted global activation. Server-side feature write authorization was investigated; incomplete privilege-role QA work was reverted and is **not shipped**. Its per-shop write-gate improvement remains a separate open security requirement before global enablement.

**Pharmacy:**
- Reused existing owner-only and non-authorizing `PharmacyReadinessPanel` in Medicine Master for Pharmacy focus. Counts labelled HMS source only, deliberately distinct from CC0 BDMedData public reference. `saleAllowed=false`.
- Added Owner-only on-demand read-only batch/expiry/custody panel to pharmacy Stock page, using existing `GET /pharmacy/batches` contract. Shows original lot, expiry, recall/quarantine/unprovenanced status, location provenance hints, near-expiry and truncated-result warnings, no guess of current MRP and no stock writes.
- Actual pharmacy dispensing remains OFF until separately verifiable authority; disabled API HTTP 404 is explicitly interpreted as unavailable, **not** as no medicine. Any invalid response fails closed. No FEFO sale-time activation, dispensing, lot movement or customer data disclosure.

## Local QA / scope
- Existing isolated REST01 canonical PG18 ticket QA: PASS (migration 308/replay; auth, tenant, CRUD, KOT/handoff, no financial side effects).
- Existing isolated REST01 canonical PG18 floor/table QA: PASS (migration 308/replay; RLS, cross-shop, privileged writes, no finance changes).
- Focused unit suite: 14/14 PASS.
- Browser/React mock E2E: 5/5 PASS, including: owner creates floor/table on empty floor, ticket list canonical response, ticket item+status+KOT preview; cashier view with no Owner floor controls; pharmacy readiness while disabled and batch alert filters/owner-only access, old onboarding/workspace regressions.
- TypeScript 0 error. No actual production merchant records used for tests. Physical thermal printer, Android APK and authorized live REST restaurant or pharmacy writes **not tested**.
- No schema, auth model, price, stock, invoice, bank, payroll or HR source changes in this scoped UI release.

## Production release receipt — 2026-12-13
Exact source `580cbe6e66c6b72a65c97e398c570e0b7dddd7c8`; built `ozzyl-billing:rest02-pharma-custody-ui-20261213` from the prior live payroll-GL323 image `hr-payroll-gl-323-20261213` at `8e47657a`. Only Web bundle replaced; original API server and migrations inherited byte-for-byte from the live parent. Fresh build after Main merge, TypeScript PASS and browser 5/5 PASS. Guarded preflight `REST02_PHARM01_PREFLIGHT_PASS` (schema309, exact ledger checksums, backup/restore evidence, storage, Compose/env and image config). Guarded app-only apply `REST02_PHARM01_LIVE_VERIFIED`: same 309 migrations, 32,777 BDMedData references, PostgreSQL container unchanged, protected invoices, floor/table/tickets, pharmacy batches and HR expense linkage row counts unchanged, environment and host security unchanged, anonymous Restaurant and Pharmacy readiness HTTP401, no rollback needed.

Independent post-release readback: current image label exact source; app healthy; `/api/ready` `{"ok":true}`; schema309, 32,777 BDMedData references, **zero** shop restaurant preferences set to enabled. REST01 module stays disabled in production; no actual live Restaurant create/ticket or Pharmacy dispensing performed. Authenticated browser scenario was isolated mocked API, not merchant production UAT. No claim of KOT printer certification or canonical bill posting.

## Remaining high-priority implementation
1. Restaurant authenticated **shop-setting enabled** server-side for all Floor/Ticket writes, race-safe revisions and idempotency; then owner-controlled opt-in and observed Production acceptance.
2. Canonical Restaurant ticket→bill posting without second money/stock writer; reconcile status/void/return and kitchen dispatch/thermal printer with immutable evidence.
3. Pharmacy verified regulated sourcing, operator/OTC authorization, batch/FEFO sale-time and return replay testing; do not auto-enable CC0 medicine references as dispensing.
4. Signup business-type selector in existing secure auth form, plus physical Android and printer checks.

This bounded UI delivery is not a claim that the eight vertical business systems are complete.
