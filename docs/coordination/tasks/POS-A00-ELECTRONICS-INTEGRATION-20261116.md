# POS A00 Electronics — Isolated integration and release gate (2026-11-16)

Repository: `rahmatullahboss/ozzyl-billing-saas`
Branch: `integration/a00-electronics-showroom-20261116`
Base: `origin/main` at `31d8e757a5f545039977db9cd517b646f4298dfc`
Decision: **NO-GO for full Electronics Showroom release**; source candidate staged, not on main or production.

## Provenance

| Dependency | Branch | Reviewed head SHA | Integration |
| --- | --- | --- | --- |
| Foundation | `task/electronics-showroom-emi-foundation-20261115` | `4f84532df3d34ba628b77b5a82b9e2e5da016d31` | Non-force merge into candidate |
| POS-EMI-01 | `task/pos-emi-01-backend-20261115` | `cfbbcfde205faad9db2cf170e7244bb2506705b2` | Non-force merge; A00 wiring |
| POS-EMI-02 | `task/pos-emi-02-ui-20261116` | `9d2c355d562a6487fc55741b82ce1905978cf76a` | Non-force merge; release-gated Web/mobile nav and optional checkout |
| POS-INVOICE-03 | `task/pos-invoice-03-secure-digital-20261115` | `983f4c71004bae5606eb48c5cfaa4f52e79d40e6` | Non-force merge; A00 public SPA + shop-scoped API wiring |
| POS-SMS-04 | `task/pos-sms-04-transactional-20261116` | `e010c5e705fc797031d645af4bbcd2e8a2023031` | Non-force source merge; **no external dispatch/route registration** |
| POS-ELEC-05 | `task/pos-elec05-serial-warranty-20261115` | `278c993558c99a8226b18afe0fe20c663543461e` | Non-force source merge; **tracking OFF**, canonical stock writer not fully integrated |
| POS-ELEC-06 | Independent QA | No completed SHA verified | **NOT DELIVERED**, cannot certify |

Original local `main` was 1,472 commits behind `origin/main`; original and concurrent agent worktrees were not reset or overwritten.

## A00 glue completed

- `src/app.ts`: install EMI APIs only when `OZZYL_SHOWROOM_EMI_ENABLED=true`. They reuse `collectOrder` for payments, with owner membership/subscription and scoped transaction checks.
- `src/app.ts`: install customer invoice issue/revoke/public-view API only when `OZZYL_CUSTOMER_INVOICE_ENABLED=true`; use the trusted application origin and read canonical EMI plan rows, not a duplicate receivables writer.
- `web/main.tsx`, `web/retail/app-location.ts`, `web/MobileAppNavigation.tsx` and `web/i18n.tsx`: owner-only optional EMI dashboard, Android-friendly navigation and Advanced Checkout opt-in, all hidden by default unless `VITE_SHOWROOM_EMI_ENABLED=true`.
- Public invoice viewer mounts in the existing React SPA at `/invoice/:shopId#capability` without a customer login. Private URL fragment is not used as a query string; public HTML carries no-cache, no-index and no-referrer response headers.
- `sql/087_showroom_emi.sql`, `sql/088_customer_invoice_shares.sql`: forward-only copies of the reviewed agent candidates; both appended to the canonical migration manifest without changing any pre-existing SQL/checksum. SMS/serial candidates have **no manifest number and have not been applied**.
- `tests/a00-electronics-migration-pg.test.ts` and `tests/a00-electronics-http-pg-smoke.ts`: fail-closed localhost-only isolated PG18 migration, checksum, FORCE RLS, canonical checkout/collection, concurrency and digital invoice regression evidence.

## Executed QA

All below on isolated candidate worktree; no live tenant/customer data touched.

| Actual command/suite | Result | Scope and caveat |
| --- | --- | --- |
| `npm run typecheck` | PASS | Combined Fastify/React TypeScript |
| `npm run build` | PASS | Production-style Web/API bundle; non-blocking chunk-size warnings |
| Nine domain/API-policy test files (EMI, invoice, SMS, serial) | **61 PASS / 0 FAIL** | Combined source, SMS provider mocked/disabled |
| `EMI_PG_TEST=1 ... tests/showroom-emi-pg.test.ts` | **7 PASS / 0 FAIL** | Native PG18 synthetic schema, real canonical `collectOrder` |
| `OZZYL_A00_MIGRATION_QA=YES ... tests/a00-electronics-migration-pg.test.ts` | **1 PASS / 0 FAIL** | Fresh disposable full 74-migration PG18 bootstrap; second run 0 applied / 74 skipped, checksum verification, FORCE RLS, immutable columns, actual Fastify HTTP checkout, EMI, concurrent collection, invoice issue/read/revoke/expiry, two-shop isolation |
| Migration namespace regression (`cp80`, manifest, POSNEXT) | **15 PASS / 0 FAIL** | Existing historical prefix and explicit new versions |
| Web navigation/i18n/native API/mobile release-policy tests | **27 PASS / 0 FAIL** | Source/API contract; not an Android emulator run |
| Standard finance/stock/order unit regression tests | **23 PASS / 0 FAIL / 1 SKIP** | Includes canonical stock conservation |
| Supplier receiving and warranty regression tests | **12 PASS / 0 FAIL** | Generic warranty/receiving; not serial-exchange E2E |
| Whitespace validation (`git diff --check`) | PASS | No patch whitespace errors |

The first migration-namespace test failed solely because its original historical 72-entry assertion did not anticipate additive 087/088. It was changed to assert the original 72-entry prefix verbatim and separately validate the two new scripts. The first public expiry QA fixture violated `expires_at > created_at`; it was corrected without weakening production constraints and full Fastify/PG18 acceptance then passed.

## Required NO-GO blockers

1. **POS-ELEC-05 P0:** Serial inventory is not wired to the canonical sale, exact unit handover, partial return, full return and exchange transaction boundaries. Enable neither `OZZYL_ELECTRONICS_SERIAL_ENABLED` nor its unnumbered SQL candidate.
2. **POS-SMS-04 P0:** Automatic outbox hooks, approved provider, scoped SMS writer and failure/retry proof are not end-to-end certified. No SMS route, scheduler, dispatch or provider send was activated. Invoice link reissue currently revokes the previous token; this conflicts with previously sent SMS links remaining valid. Resolve contract before enabling SMS.
3. **POS-ELEC-06:** Independent 22-scenario QA and combined real Chromium desktop/mobile plus Capacitor Android tests were not delivered. Chromium binary absent from the tested workspace.
4. **Release safety:** Production schema-history, automatic backup/recovery freshness, live-release tenant/financial gates and the actual production rollout/critical merchant smoke were not performed because this candidate is held from release.
5. **EMI report pagination:** `emiAgingReport` returns explicit partial totals after the first 100 plans; do not represent partial results as shop-wide totals. Resolve or qualify UX before Human UAT acceptance.
6. **Customer issuance UI / SMS linking:** Direct authenticated issue/revoke API and public viewer are tested; merchant click-through UI for issuance and automatic SMS link lifecycle is not end-to-end delivered.

## Release and migration status

- `087` and `088` applied **only inside a disposable PG18 database** and automatically dropped in the same test; production application: **PENDING**.
- Outbound SMS: **OFF**. Serial tracking: **OFF**. EMI service flag: **OFF by default**. Customer Invoice service flag: **OFF by default**. EMI Vite UI flag: **OFF by default**.
- No main merge; no production deploy; no user data modification; no real SMS sent; no live service version claim.
- **Human UAT:** Blocked for the complete Electronics Showroom module. Only isolated EMI/Digital Invoice API + PG18 acceptance is certified; real browser/Android UAT remains SKIP.
- **Final status:** **NO-GO for production and full Human UAT**. Complete remaining dependencies and rerun applicable gates before non-force merge and deployment.
