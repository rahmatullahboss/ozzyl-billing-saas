# REST-09D — Shop Owner-controlled Financial Activation (15 December 2026)

**Owner directive:** REST-09 must be usable when a restaurant owner enables it. A generic Restaurant ON/OFF preference must never silently grant inventory/finance posting. Use **`$pos` connector only** for local and PKR/pcare host operations.

## Features and authority

- **Restaurant/Cafe preference** remains a separate, non-financial setting.
- The Restaurant workspace now includes **Financial Activation — Owner only**. Owner can separately enable/disable **Prepared Ingredient Posting + Prepared Billing** and **Full Recorded-only Refund**, one shop at a time. Both begin OFF on every new tenant and remain OFF without the Owner explicitly switching on.
- Enable requires the published Restaurant setting, active G16 authority, current signed Owner session, separate server release flag and source-verification gates. Disabling either option remains available even if a server-level emergency OFF flag is set.
- The recorded-only Refund **never transmits actual Cash/Bank/Mobile Money** and never returns consumed food ingredients as raw stock. Prepared posting still requires signed original KOT, actual ingredient cost/provenance, stock location and original GL. Bill and Refund verify their sources independently.
- New PostgreSQL 18 forward-only `349_restaurant_owner_finance_activation.sql` includes immutable events, optimistic revision, idempotent request replay, per-Shop advisory lock, exact Owner bearer/session checks, tenant FORCE RLS, limited auth-control EXECUTE, **no ordinary app or auth-control direct DML**, and fail-closed mismatch detection if an authority was changed outside the authorized event path.
- The Owner UI shows platform availability, Restaurant setting, G16 readiness, separate controls and safe retry of the **same** request after an uncertain response. Mobile layout and denied/corrupt responses are verified. No buttons silently finalize/refund a financial transaction.

## Risk-based QA on approved local `pcare`

1. `npm ci --no-audit --no-fund` — PASS, 333 dependencies.
2. `npm run typecheck` and `npm run build` — PASS, full API, TypeScript and Web bundle.
3. `env OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare node --import tsx scripts/qa/rest09d-owner-activation-pg18-http.mjs` — PASS. Full **335/335** genuine SQL migration chain on isolated native PG18; synthetic two-Shop Owner/Cashier HTTP sessions, locked/refused cross-tenant state, exact POST replay, same-version concurrent state conflict, future-shop default OFF, safe disable, full SQL348 Refund exact-once source/GL/stock invariant, direct app authority mutation denied, immutable audit triggers and out-of-band authority drift fail-closed. No production merchant write.
4. `env -u CI -u GITHUB_ACTIONS -u CODESPACES OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare npx playwright test --config browser-tests/rest09d-owner.config.ts` — PASS **4/4** actual Chromium mobile Owner UI interaction, same-key network retry, release/G16 disabled controls, emergency disable and forged state refusal.

## Final Production release boundary

- Verify current Main, image and database ledger; run restored-production forward migration rehearsal 334→335, existing paired R2 backup freshness and no-credential/overlay drift checks.
- Release only forward-additive schema and reviewed code, preserving all existing financial/stock rows. If server-level controls are enabled, they **only allow authorized Owners to opt in**; SQL authority rows remain OFF until a specific Owner uses the UI. Do not auto-activate any shop, including demo shops.
- A live restaurant user does not currently exist in Production (0 opted-in Restaurant settings/tickets at the start of this phase); therefore a real merchant/browser transaction is separate from successful synthetic acceptance and must not be invented.
- Keep an app-image-only rollback; 349 is not destructively reversed. Never perform a real external Refund for UAT.

## REST-09D — Verified Production Release (15 December 2026)

**Status: `REST09D_PRODUCTION_LIVE_VERIFIED`**. Owner Activation code, UI and SQL349 have been **merged and deployed**. [Owner Activation PR #170](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/170), merge `19c7e4384504b9d06150be96e20c6c874bc9ab98`. The Backup Restore role fix, [PR #171](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/171), merged at `9fc5db852f4cf181674ee91bea1153b3be844657`, which is the **exact deployed Main revision**.

- Production image: `ozzyl-billing:rest09d-9fc5db-20261215`, healthy, exact source SHA label `9fc5db852f4cf181674ee91bea1153b3be844657`.
- PostgreSQL18 canonical migrator: **334→335**, one additive migration `349_restaurant_owner_finance_activation.sql`, previous 334 immutable migration checksums preserved. Independently verified live ledger **335/335**. PostgreSQL container unchanged.
- Existing **137** Production Compose overlay files, image security settings, mounted paths and prior runtime variables preserved; one additional version-pinned overlay added, with these server-only platform enable flags set true: `OZZYL_RESTAURANT_PREPARED_WRITER_ENABLED`, `OZZYL_RESTAURANT_PREPARED_BILLING_ENABLED`, and `OZZYL_RESTAURANT_PREPARED_REFUND_ENABLED`.
- **Critical distinction**: platform-enabled means authenticated Shop Owners **can choose** to opt in; it is **not** a merchant posting grant. Independent Production post-release SQL count: **0 activation state rows, 0 audit events, 0 enabled Refund Shop authorities and 0 enabled Prepared Ingredient Shop authorities**. **No Shop was activated by this deployment.** Existing financial/stock row counts unchanged; anonymous new activation GET/POST denied. Recorded-only Refund still performs NO actual cash/bank/mobile settlement or raw food ingredient restock.
- Evidence gate: local disposable PostgreSQL18 **335/335**, synthetic two-Shop authenticated Fastify concurrent Owner/Cashier cases, immutable audit/authority-drift rejection and 4/4 real Chromium mobile UI tests PASS. A restored current Production encrypted database was migrated **334→335** with canonical migrator PASS; second run applied zero; original financial/stock counts unchanged and both authorities OFF.
- Restore backup fix: `ozzyl_restaurant_refund_poster` included as a NOLOGIN role when isolated `pg_restore` recreates existing roles (source merged to Main via #171). Encrypted Production database and private-media joined R2 backup / download checksum / isolated PG18 restore PASS, current `FRESH_DB_MEDIA_RESTORE_MARKER` timestamp `2026-12-15T10:41:59.176Z`, audit exit 0. Scheduled backup/Watchdog remain stable. Storage preflight after release HEALTHY, ~104.57 GiB / 7.38% free.
- Release execution: connector-only on approved `pcare` via `$pos`, audited run `scripts/qa/rest09d-production-guarded-apply.mjs`, private release receipt `/data/pos/ozzyl-billing-production/logs/rest09d-9fc-release-20261215.log`. Verified app health, schema, runtime isolation and shop-default-OFF after cutover. **Rollback not required**. Former code image `ozzyl-billing:rest09c-b29aa8-20261215` retained for app-only rollback; additive SQL349 is intentionally not destructively reverted.

**Owner usage:** In a Shop's **Restaurant Workspace**, first publish that Shop's Restaurant/Cafe setting and ensure its separate G16 stock authority is ACTIVE. The Owner-only **Restaurant Financial Activation** section then exposes two independent toggles: (1) Prepared Ingredient Posting + Billing, (2) Full Recorded-only Refund. Each must be enabled separately by the authenticated Owner. Missing original KOT, signed Stock Location/COGS, GL, eligible invoice/payment evidence, cross-tenant identity or closed fiscal period fails closed. Owner may disable each option independently, including when platform is emergency-disabled.

**Merchant UAT limitation:** At release-time, there were **no opted-in Restaurant shops or real KOTs on Production**. Real merchant transaction UAT and external payout verification are *not* claimed. The test scenario was synthetic and isolated. The running product is deployed and ready for Owner per-Shop configuration, not automatically executing financial operations.


