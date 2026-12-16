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
