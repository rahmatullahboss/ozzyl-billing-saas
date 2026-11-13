# A00 — Storefront + Warranty Integration and Release Gate (13 Nov 2026)

## Source integration (isolated; not production)
- Baseline GitHub main: `ffe6eeec4b20...` (actual integration branch was created from exact `origin/main` after fetch).
- Worktree/branch: `integration/a00-release-ready-20261113`.
- Storefront selectively integrated from `feat/storefront-shared-catalog-20261113`; Warranty from `task/warranty-management-main-sync-20261112`. Maintained shared Fastify checkout/order engine and shared React/Capacitor UI; no second financial writer.
- Forward-only migration namespace: `065_g11_coupon_financial_ledger.sql` (pinned original SHA), `066_storefront_requests.sql`, `067_warranty_management.sql`. Renamed only the **unregistered candidate** Warranty 066 -> 067; historical 001–064 SQL files and checksums untouched.
- `src/app.ts` includes/registrations for both route modules; Storefront and Warranty navigation are owner-scoped.
- Coupon exact-ledger checker now verifies historical 60 + 065 immutable checksum and every appended migration's ordered number and SQL checksum. A missing 066 or 067 after source registration is reported HOLD, never released as success.

## Current isolated automated evidence
- TypeScript and Vite/Fastify production build: **PASS**.
- On disposable localhost PostgreSQL 18: **63/63 migration apply PASS**, re-run **0 applied/63 skipped PASS** (six native isolated shard preparations), actual Storefront API/PG tenant, COD request replay, concurrent stock reservation: **5/5 PASS**.
- Warranty standalone combined-schema QA: all **three** synthetic PG18 SQL fixtures PASS (coverage historical snapshot/handover/tenant RLS; claim duplicate & forgery/security; matching immutable service-event lifecycle). Additional real Fastify HTTP injection using DB-owner-seeded **synthetic, disposable-only** sessions: Owner 200/claim 201, Cashier/foreign/anonymous denied, duplicate claim 409, two immutable status events read back PASS. This does not certify actual login/session issuance. All tests use a newly created `ozzyl_warranty_qa` database with checked cleanup and hard refusal when it already exists.
- Focused Storefront/Warranty/CP80 **14/14 PASS**. G11 exact pinned Coupon 065 + 066/067 ordered/checksum proof **10/10 PASS**. Historical 055/064 release-readiness **22/22 PASS**.
- Storefront actual desktop/mobile Playwright mocked external endpoints **2/2 PASS**. These are browser UX tests, not merchant physical printer tests.
- After `npx cap sync android`, Android release package config **PACKAGE_CONFIG_PASS**. This does **not** certify APK/AAB, native OS behavior or real hardware.

## Full Native six-shard matrix
- Shard 1: **132 PASS, 0 FAIL, 0 SKIP**.
- Shard 2: **134 PASS, 1 FAIL, 2 SKIP**.
- Shard 3: **117 PASS, 0 FAIL, 2 SKIP**.
- Shard 4: **121 PASS, 1 FAIL, 2 SKIP**.
- Shard 5: **156 PASS, 1 FAIL, 1 SKIP**.
- Shard 6: **94 PASS, 0 FAIL, 0 SKIP**.
- Total: **754 PASS / 3 FAIL / 7 SKIP**. All three FAIL are existing Auth-control privileged writer unavailable: actual signup/staff HTTP 503 `AUTH_CONTROL_WRITER_NOT_READY` while legacy tests expect 201. Affected tests: `tests/stock.test.ts`, `tests/retail-staff-restore.test.ts`, `tests/api.test.ts`. This is **NOT PASS**, no test was bypassed, no security guard was weakened. Agent 12 owns privileged auth writer setup and full positive/negative certification.

## Production read-only check, same day
- Live `ozzyl-billing-postgres-1` migration ledger: **60 entries**, last `064_membership_row_lock_anchor.sql`.
- Running image revision: `27f9d44ff6490d10e07feaf4505e6f39a86ecc31`, app **healthy**.
- Production database, media, financial ledger, service flags, gateway, coupon and storefront were **not changed** in this A00 integration.

## Unresolved release gates
1. Agent12 real auth writer + rightful signup/staff/login positive tests and adversarial tenant/role review; 3 failed test cases must become green.
2. A00 independent exact-source restored production-compatible PostgreSQL 18 with **private-media R2 byte-level paired restore** and failback rehearsal. Local synthetic restore is not the production backup gate.
3. Production-safe dedicated Coupon 065 writer LOGIN/secret with verified restricted memberships, authenticated coupon Owner/Cashier HTTP tests and rollback plan, or keep Coupon service explicitly OFF.
4. Full current-main native/browser integration across Owner/Cashier/two shops, including **real login-issued** Warranty identity positive flows and Android native sharing; disposable DB-owner-seeded HTTP roles have passed. Refresh branch if agents advance main.
5. After all software safety gates PASS, controlled production migration sequence 065 -> 066 -> 067, verified image deployment, ledger checksum readback and live health/401/403/financial smoke. Merchant human physical UAT follows software deploy; it is not an automated-test substitute.
6. External courier/provider money, regulated pharmacy, tax/NBR, WhatsApp/SMS and customer outreach remain disabled absent independent credentials/consent/legal gates.

**Decision:** Source integrated and testable; `PRODUCTION_GO=false` due 3 known auth writer FAIL and unrepeated exact-source paired restore. Do not run live migrations blindly.
