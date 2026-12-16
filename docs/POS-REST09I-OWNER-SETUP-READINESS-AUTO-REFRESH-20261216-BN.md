# REST-09I — Owner Setup Readiness Auto-refresh (16 December 2026)

## What was missing
Restaurant Workspace's previous REST-09H Owner Readiness checklist only refreshed on first mount or when its own **Refresh** button was pressed. Verified changes to the same Shop's Restaurant setting, Floor/Table, published Recipe and prepared/refund financial activation could leave a stale **MISSING/READY/UNKNOWN** state until manual refresh. Owner Financial Activation also needed to reflect a Restaurant setting that had just been changed without leaving the page.

## Source changes
- `RestaurantWorkspace` now owns a separate **readiness revision**, signaled only after each related original server-confirmed operation: successful Restaurant setting publish, verified Finance Activation reload after toggle, Floor/Table create and Recipe publish/reload.
- `RestaurantMerchantReadinessPanel` accepts `refreshRevision` and re-fetches the same authenticated, tenant-scoped **GET-only** dependencies on revision change. All preexisting abort and unmount cleanup remains; stale Shop results cannot be used as current state.
- `RestaurantFinancialActivationSettings` has a **separate finance refresh revision**, updated when the Restaurant Setting changes. It does **not** reload simply because Recipe/Table readiness changes. An unresolved **idempotent activation request is never cleared by an external refresh**, preserving its exact original Request Key and Same Request Retry. This code does not toggle any authority by itself.
- `RestaurantRecipePanel` calls optional `onPublished` only after the existing publish request and reload both complete successfully. `RestaurantFloorTablePanel` already emitted its confirmed `onChanged`, now consumed by the parent.
- Independent Prepared and Recorded Refund states remain Owner-only. The pre-existing REST-09G PostgreSQL18.6 KOT/Refund posting and REST-09H Production release are unmodified. No new SQL migration or Finance/Stock writer.

## Actual pcare QA
- `npm run typecheck`: **PASS** (full TypeScript source, after final changes).
- `npm run build`: **PASS** (full Web and API bundles; no compilation errors).
- Real Chromium mobile **5/5 PASS**, local 375px viewport: empty-Shop state, complete prerequisite state, automatic refresh after verified Owner change (GET-only), forged financial authority fail-closed, and previously unresolved Finance Activation request retained across unrelated verified settings refresh with the **exact same request key** on retry. The mock models first request returning an unknown HTTP status, then exact replay: there are only two POST attempts with identical idempotency payload and no duplicate identity. This browser test is not actual Production financial posting.
- The test-only Vite server uses a file-watcher-reduced local QA configuration. Production host runtime and watch limits not modified.

## Release policy
The release is **Web-only**, based on the previously verified safe REST-09H Production parent image. A source-pinned image must keep backend+SQL hashes, all existing Compose overlays, original credentials/runtime, PostgreSQL container, financial and stock row counts, and Shop authorities. Releasing concurrent Main SQL/GL changes is explicitly **out of scope**. Production live is not claimed until an actual guarded deployment and post-cutover verification.

## Final merchant-UAT boundary
Production currently had **8 Shops, 0 Restaurant-enabled Shops, 0 Restaurant Tickets and 0 opted-in prepared/refund Shop authorities** when last inspected read-only. First genuine Merchant UAT remains dependent on a real authorized Shop Owner configuring Restaurant/Cafe, G16, Menu/Recipe/Stock/GL and transacting a bona fide KOT, canonical Invoice/Payment and (when appropriate) recorded-only Refund. Do not fabricate live Production financial records or conflate Recorded Refund with a real external bank/cash/mobile transfer.

## Verified Production Web-only release — 16 December 2026

**STATUS: `REST09I_WEB_ONLY_PRODUCTION_LIVE_VERIFIED`.** [PR #187](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/187) merged to Main at **`79a168169bd47ac01c2396dcfbf072e386acdf11`**. All **four modified Web source files** were byte-compared against that exact Main merge. Original REST09H backend and independent concurrent Finance/GL work were not incorporated.

- Deployed image: **`ozzyl-billing:rest09i-web-79a168-20261216`**, healthy. `org.ozzyl.rest09i.web_source_sha=79a168169bd47ac01c2396dcfbf072e386acdf11`; parent REST09H Web source remains `c2ed2e943b03966fca8a514d7a0847f7b3ac45a0`; unchanged original backend source `2fddbcab728ac48705555223c2e921aea6a9e79b`.
- **Chromium 5/5 PASS** (including exact same-key Finance Activation retry across independent setting refresh); full TypeScript typecheck and Web/API build PASS. Image built from verified QA Web build, only copying `dist/web` onto the prior REST09H Production image.
- Guarded `REST09I_WEB_ONLY_PREFLIGHT_PASS`, 140 existing Compose overlays preserved, no PG migration or backend/SQL file changes. Safety gate independently verified existing image configuration/environment, rootfs and mount policy, current PostgreSQL service config hash, catalog/refund anonymous access denial, source-only financial and stock row-count parity. **No production mutation during preflight.**
- Guarded Production cutover **`REST09I_WEB_ONLY_PRODUCTION_LIVE_VERIFIED`** exit 0, no rollback needed. Final live configuration **141 overlays**, direct `/api/ready` **HTTP 200 / ok=true**.
- Independent post-release readback: **PostgreSQL 335/335**, 8 Shops, **0** enabled Restaurant Shops, **0** Restaurant Tickets, **0** Restaurant Finance Activation Events, **0** enabled Prepared Ingredient Shop authorities, **0** enabled Restaurant Recorded Refund Shop authorities; financial and stock source counts unchanged.
- Encrypted paired R2 database + private media restore freshness **PASS** on 16 Dec 2026: latest verified UTC backup marker `2026-12-16T03:25:02.094Z`; no new restore, no production database or credential changes.
- Guarded deployment audit receipt (private pcare host): `/data/pos/ozzyl-billing-production/logs/rest09i-79a-web-release-20261216.log`.

**No actual merchant Production UAT is claimed.** The single external operational dependency remains a genuinely operated Restaurant Shop with actual menu/recipe, G16 source stock and GL, a real order and canonical payment/refund. Web setup readiness and isolated synthetic PG18 financial acceptance do not authorize artificial live Production transactions.
