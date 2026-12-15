# REST-09H — Restaurant Owner Setup Readiness (15 December 2026)

## Scope
The source, PostgreSQL migrations, authenticated Restaurant KOT/Recipe, prepared ingredient/COGS/GL, Owner financial activation and recorded-only Refund were already deployed. The remaining **real merchant-operated Production UAT** cannot be fabricated: read-only Production query before this task showed **8 Shops**, all with `business_focus=GENERAL`, **0** Restaurant Settings enabled, **0** G16 `ACTIVE` shops, **0** published Recipe, **0** active SALEABLE Stock Locations, **0** GL Chart Accounts, and **0** Restaurant Tickets/financial authority events. No user identity, account, invoice or customer data was changed.

## What REST-09H adds
The Owner Restaurant Workspace now displays a **read-only merchant setup checklist**, with an explicit Refresh and existing navigation to Catalog and G16 Branch/Stock/GL settings. It checks only the authenticated current Shop, via existing endpoints; it does not create a Shop, upgrade G16, grant permissions, or issue transactions.

The six prerequisites shown are:
1. Owner's Restaurant/Cafe setting is enabled and published.
2. The same Shop's G16 inventory authority is ACTIVE.
3. An ACTIVE G16 runtime with a real SALEABLE source location exists.
4. A non-stock-tracked active Catalog Menu Product has a published Recipe link (not simply any unrelated Product + any unrelated Recipe).
5. At least one published Recipe exists.
6. There is an active floor containing at least one active table.

The independent Owner-only Prepared Ingredient Posting/Billing and Full Recorded-only Refund switches are displayed separately. Even when all read-only prerequisites say Ready, original KOT source, actual location stock/cost proof, GL posting, invoice/payment evidence and real merchant operation **have not been attested** by this checklist. It intentionally never claims full financial UAT, cash/bank transfer, or raw-food restock.

All data comes from tenant-scoped authenticated existing APIs: `restaurant-setting`, `restaurant-finance-activation`, `restaurant/floors`, `restaurant/recipes`, `restaurant/ingredient-locations` and `restaurant/menu-catalog?limit=50`. If Restaurant isn't enabled, protected downstream steps stay BLOCKED, not guessed. Any failed, malformed or inconsistent response remains UNKNOWN/fail-closed. Paged Catalog records without a Recipe link cannot produce false READY. Calls are **GET only**, no mutations.

## QA on actual pcare via $pos
- Full TypeScript `npm run typecheck` PASS after initial union-type correction.
- Full `npm run build` PASS for Web, backend API and migration bundle.
- Real Chromium mobile (375px) `npx playwright test --config browser-tests/rest09h-readiness.config.ts`: **3/3 PASS**. Empty Shop displays missing and blocked setup, full source evidence displays readiness but keeps finance OFF, forged authority response stays unverified. Catalog and Branch navigation tested; all intercepted API calls are GET, **zero POST**.
- The isolated browser fixture deliberately disables file hot-watchers because the shared pcare host reached inotify watcher capacity; tested with a fresh dedicated localhost port to avoid stale cached QA source. Host-wide watcher settings were not modified.
- Earlier REST-09G real PostgreSQL18.6 authenticated Fastify HTTP synthetic Catalog→Ticket→KOT→Recorded Refund QA PASS remains valid. It is a separate source-specific integration result; it is **not merchant-operated Production UAT**.

## Release and safety
This feature is **Owner-only presentation using existing GET APIs**, with no schema or source-level Finance/Stock writer changes. It must not be bundled with unrelated concurrently developing GL source from Main. Produce a source-pinned App image, preserve existing POS security/env/Compose overlays, and keep actual merchant authority rows unchanged. The Production rollout status must be recorded only after exact image/health verification; merge alone does not mean release.

**Real Merchant UAT dependency remains:** a legitimate Owner must enable Restaurant/Cafe and G16, create real tables/menu/ingredient stock, publish Recipe and perform a bona fide KOT, prepared posting, canonical bill and a recorded refund if applicable. No synthetic Production financial record should ever be used to fake this gate.

## REST-09H — Verified Web-only Production release (15 December 2026)

**Production release status: `REST09H_WEB_ONLY_PRODUCTION_LIVE_VERIFIED`.** Source PR [#182](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/182) merged to Main at `c2ed2e943b03966fca8a514d7a0847f7b3ac45a0`; the three modified Web source files were byte-for-byte compared with this exact Main merge SHA before the image build.

- Running image **`ozzyl-billing:rest09h-web-c2ed2e-20261215`** is healthy. The Web source label `org.ozzyl.rest09h.web_source_sha` is `c2ed2e943b03966fca8a514d7a0847f7b3ac45a0`. The inherited **backend/API** source label deliberately remains `2fddbcab728ac48705555223c2e921aea6a9e79b`, as this was **Web-only** and did not deploy unrelated concurrent GL financial preview changes from Main.
- New image inherits existing runtime security, all original `org.ozzyl.*` labels, server/migration/SQL file hashes and environment; only the compiled Web directory is replaced. Docker source-pinned build PASS. Guarded preflight `REST09H_WEB_ONLY_PREFLIGHT_PASS`: existing **139** Compose overlays present, PostgreSQL original hash unchanged, R2 DB+private-media backup freshness and storage PASS, no financial/stock data or Shop authority mutation.
- Actual guarded Compose app-only cutover succeeded without rollback; added one app-image overlay (**140** in the final running configuration). Container health and `/api/ready` HTTP 200. Existing backend, PostgreSQL container, all current financial/stock record counts, original runtime settings, rootfs security and mounts unchanged. Anonymous Menu and Financial Activation GET requests denied as expected.
- Independent post-release readback: PostgreSQL **335/335** migrations, **0** enabled Restaurant Shops, **0** Restaurant Tickets, **0** Restaurant Finance Activation Events, **0** enabled Ingredient Posting Shop authorities and **0** enabled Recorded Refund Shop authorities. The last verified paired encrypted R2 DB+private-media restore freshness audit is **PASS** (`2026-12-15T10:41:59.176Z`).
- Real Chromium QA **3/3 PASS**, full TypeScript `npm run typecheck` and full Web/API `npm run build` **PASS** on the final candidate. Earlier temporary inotify watcher saturation was isolated within test-only Vite configuration and a fresh local QA port; no host-wide watcher setting or Production service changed.
- Production release receipt: `/data/pos/ozzyl-billing-production/logs/rest09h-c2ed-web-release-20261215.log`. The receipt records the correct `REST09H_WEB_ONLY_PRODUCTION_LIVE_VERIFIED`; an initial local console summary inherited an obsolete REST09F display label, subsequently corrected in the local QA script without re-running Production cutover. This log-label typo did not affect the verified deployment or financial data.

**Only external UAT dependency remains**: a real Restaurant Shop Owner must opt in and provide genuine Menu, Recipe, G16 Stock/Cost/GL evidence and a bona fide order/payment/recorded refund to complete live merchant-operated UAT. The new Owner checklist is intentionally read-only; synthetic PG18 financial acceptance cannot substitute for a real merchant transaction, and the app never initiates external payout.
