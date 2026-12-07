# OPS01 — Preserve system-wide G07/G08 in ordinary builds (2026-12-07)

Scope: canonical deployment/build configuration, existing read-only OPS07 probe, tests, and owner policy documentation. Base Main `5a3f5c2a991d656e95ac109054e5632d6eef509e`; tested candidate `9f91af9216845d4e590206df7a9d94ba956c5fc7`. Existing system-wide production release remains live; no new runtime business logic, migrations, data changes, or service restart.

## Finding and changes

- Historical `compose.yml`, `compose.pilot.yml` and `Dockerfile.pilot` defaults still supplied false frontend and backend flags. Ordinary Vite/Capacitor build without environment flags also hid the new tools. Canonical Compose now pairs both true build/runtime flags, defaults to ALL_SHOPS, preserves empty allowlists and accepts the existing restricted Commerce writer URL through the appropriate server-only environment binding. It does not create a credential or grant generic app access.
- Docker image labels now reflect actual G07/G08 build arguments. Default both true. Vite production-build config (including standard Android shared web build) defaults both flags true, respects explicit environment/.env overrides; dev-server behavior and authenticated backend availability remain unchanged. Independent emergency OFF switches remain supported. No new per-shop approval.
- Reused `scripts/ops07-g07g08-production-readonly.mjs` and its pure policy; system-wide LIVE is recognized by actual metadata, compiled labels, auth responses, FORCE RLS, Settings migration and restricted writer configuration. Legacy OFF and intentional emergency-switch states remain distinct. No merchant rows, credentials, or writes.
- `AGENTS.md` records owner directive: all existing/future shops default ON; preserve system-wide overlay on future releases. Historical image-pinned OFF-only scripts are retained as historical evidence; do not run them on new live lineage. Next application release must carry the current source and flags forward. No additional approval gate.

## Actual local QA

- `node --import tsx --test tests/inventory-pilot-policy.test.ts tests/ops07-g07g08-live-readonly-policy.test.mjs tests/ops01-inventory-release-defaults.test.mjs`: **20/20 PASS**. Real Docker Compose rendering uses only synthetic environment and no running services; both canonical files, paired migrate/app build switches, default ALL_SHOPS, independent OFF, explicit bounded compatibility, configured writer, absence of owner DB credential. Real Vite config resolution checks ordinary and independent OFF builds. Legacy readback and new live negative cases tested.
- `npm run build` with no explicit inventory build args: TypeScript, Vite and server bundle PASS. Existing Rollup/chunk-size warnings remain nonfatal. No new native APK or signing performed.
- `node scripts/ops07-g07g08-production-readonly.mjs`: **G07_G08_SYSTEMWIDE_LIVE_CONFIRMED**, exit 0. Current image `ozzyl-billing:ops01-systemwide-85af031053f2` source `85af031053f23e65e8eaf084639ada963c470487`. Both backend and compiled flags true; ALL_SHOPS; empty lists; restricted writer configured, owner credential absent; 262 migration receipts, G07/G08 and all 3 Settings tables FORCE RLS, SQL275 installed. HTTP health 200, normal catalog and all inventory/Settings anonymous requests 401.

**No redeploy necessary for this scoped configuration/verification follow-up:** actual production already runs both features enabled; canonical defaults apply to future builds. Preserve separate concurrent GL changes and use the current live rollback/backup workflow for the next runtime release. Actual merchant authenticated business use and physical/native device testing remain optional follow-up, not release prerequisites.

[Prior production deployment](POS-OPS01-G07G08-SYSTEMWIDE-LIVE-20261207-BN.md) · [Master tracker](POS-MASTER-TRACKER-BN.md).
