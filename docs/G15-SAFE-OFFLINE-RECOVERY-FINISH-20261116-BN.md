# G15 — Safe Offline Draft Recovery Finish / A00 Handoff

**Date:** 2026-11-16
**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Branch:** `task/g15-offline-recovery-finish-20261116`
**Canonical start:** `origin/main@31d8e757a5f545039977db9cd517b646f4298dfc`
**Reused:** `task/g15-safe-offline-sync-20261115@29fa714afd5bd9b043a8ba3a415812261b4bbe27` (three cherry-picked source commits)
**Decision:** SOURCE CANDIDATE; G15 and G12 DEFAULT OFF; NO MAIN MERGE; NO PROD / PAYMENT / STOCK / INVOICE ACTIVATION.

## Shipped on this feature branch

1. Preserved the existing nonfinancial G15 IndexedDB storage, operation UUID, revision CAS, privacy and reviewed UI.
2. Added **foreground, operator-approved same-ID G12 Hold replay** to recover after interrupted HTTP/Android WebView process restart:
   - Always authenticated GET first; a 404 means **UNKNOWN**, not a definitive failure/clearance.
   - If GET returns a verified exact draft, acknowledge without a second create.
   - If GET returns 404 **only**, the operator can explicitly opt into replay. The 404 is **not** considered a proof the original POST failed. Existing G12 transaction/actor advisory lock and `(shop_id,id)` unique key with JSONB exact editor comparison ensure a delayed POST and this replay cannot create two distinct Holds. **Additionally**, G12 create checks the append-only shop-scoped `HELD_CART_CREATED`/`HELD_CART_DISCARDED` audit evidence *under that same lock after checking for a live exact replay*. If the UUID was committed and later discarded or retention-purged, it is permanently fenced as `DRAFT_ID_DISCARDED` or `DRAFT_ID_RETIRED`. Discard first acquires the actual row-owner's actor lock before FOR UPDATE, preventing lock inversion and create/discard resurrection races. No new SQL table/migration.
   - Reconstruct the original G12 editor using fresh authoritative active product/unit/price/stock evidence; require SHA-256 equality with the pre-send persisted editor digest, original UUID, same shop/actor, and within the 7-day draft window. Reject changes to price, product, stock/active flag, missing item, identity, stale/revoked session, or unsupported MUS selected unit.
   - Unknown errors remain UNKNOWN with the original UUID; an authoritative G12 discard/retirement fence becomes local `TERMINALLY_RETIRED` (no sale), and the operator may remove only that terminal local copy. No re-key, no implicit retry, no auto-sync and absolutely no POST `/bills`.
   - No unknown G12 attempt can be edited, discarded, or converted into a posted sale.
3. Added exact selected-product server lookup `GET /api/shops/:shopId/held-carts/reconnect-products?ids=...`; reuse current G12 RLS and same transaction-local verified HttpOnly bearer; no second catalog or financial database service. Disabled unless **both** server `OZZYL_G12_HOLD_ENABLED=true` and `OZZYL_G15_OFFLINE_ENABLED=true`.
4. Connected a new thin adapter (not a second billing UI) to **existing** `web/main.tsx` Billing screen via compile-time **default-OFF** `VITE_OZZYL_G15_OFFLINE_ENABLED=true`. React key binds actual user/shop/role, `GET /api/me` confirms the current user, member role and active shop entitlement before any G12 upload. Offline drafts can be saved separately from checkout, no customer, discount, payment, negotiated price or invoice body in IndexedDB. Immediate list refresh after save. Browser account-switch and delayed-response privacy guards retained.
5. G12 held-cart editor preserves optional paired `sellingUnitId` / `sellingUnitRevision`, and existing CAS saves them exactly; restore code issues `MUS_UNIT_RECHECK`. G15 local draft also persists selected MUS identity/version, but **does not allow syncing selected MUS units** until the complete authoritative MUS unit-resolution/pack conversion/pricing contract lands in a reviewed main. The existing `main` has legacy `PCS/KG/G/L/ML/M/CM` only. Never derive MUS pack price/qty from legacy product unit price.
6. Web and Capacitor use identical React feature and IndexedDB adapter, no extra Android financial writer, native bridge or timers.

## Server and financial boundaries

- `src/app.ts` canonical bill POST, invoice payment, stock, reserve, refunds, ledger and idempotency engine are untouched.
- Current G12 schema `sql/candidates/070_g12_held_carts.sql` is provisional **not registered in canonical migration manifest**. This feature branch does **not** apply/migrate the production database.
- G12 create is nonfinancial, actor-scoped; any future financial intent needs its own signed-off idempotency/terminal-fence specification and independently tested real transaction.
- GET 404 cannot prove a delayed POST did not commit, and retention expiry cannot prove safe new-key retry. Same-key replay uses G12 idempotent, row-owner-locked create with append-only audit tombstones after deletion. Neither `audit_events` nor this G12-specific protocol is authorization for financial offline posting. Do not generalize to financial transactions.

## QA and acceptance evidence

Targeted:
- `node --import tsx --test tests/g15-recovery-finish.test.ts` — recovery/process-restart, revoked session, lost ACK, price/stock change, concurrent same-UUID, MUS/tenant refusal.
- `node --import tsx --test tests/agent06-held-cart-routes-mock.test.ts tests/agent06-held-cart-contract.test.ts` — protected G12 RLS/HTTP façade, MUS editor/CAS, new read-only lookup and default-off.
- Existing `tests/g15-offline-sync.test.ts`, `tests/g15-offline-concurrency.test.ts` reused for IndexedDB/CRC/owner scope.
- `node scripts/verify-g15-browser-idb.mjs` — real Chromium IndexedDB offline/reload/tenant CAS/PII.
- `node scripts/verify-g15-panel-privacy.mjs` — real Chromium React login/shop switches, late response and refresh signal.
- `npm run typecheck`, `npm run build`.
- `node --import tsx scripts/agent06-g12-070-pg18.mjs --isolated-only <exact-clean-HEAD-SHA>` — actual locally isolated, random labelled PostgreSQL 18 Docker; canonical migrations plus provisional 070 are applied **only inside that ephemeral QA DB**; validates real SQL RLS, CAS, race, idempotent replay, cross-tenant and new G15 exact-product endpoint. This is not real production auth middleware certification.
- Independently review final changed SHA, record any open findings. Reuse unchanged tests rather than repeating unrelated app suites.

## Remaining release BLOCKERS for A00

1. **G12 not yet production active**: provisional migration 070, independent real session issuer/revoke hardening, FORCE RLS app-role grants, A00 release acceptance required. Flags stay OFF.
2. **Real Android process-kill and WebView lifecycle**: local Chromium reload tests are not actual Android hardware tests. Need Android device/emulator with ADB/WebView build and fresh-login/revoked-session tests; device offline→force-stop→restart→same-ID reconciliation; no automatically resumed financial posts. This task does not assert native Android PASS.
3. **MUS full master contract**: unit IDs, revisions, conversion, per-unit barcode, historical unit snapshot and server-authoritative quotation must be integrated and verified before selected MUS drafts can transition beyond local review. G15 intentionally hard-blocks these cases.
4. **Sensitive financial offline intent**: NOT implemented and NOT approved. If later required, assign a separate Android Agent10 scope: hardware-backed Android Keystore AEAD for app-private encrypted payload, per-actor/shop binding, Android Auto Backup/data-extraction exclusions, biometric/lock reset, invalidated key, lost/stolen device recovery, key rotation and secure deletion, real-device tests, plus A00 finance team signed idempotent transaction and status-fence protocol. Browser IndexedDB is **not** a sensitive financial vault.
5. **G12 retention**: preserving UNKNOWN forever after expiry is intentional fail-closed; beyond 7-day replay window, owner-assisted investigation is required. Do not invent a positive terminal answer or assign a new key automatically.
6. **Human UAT** under two shop sessions and original cashier membership, buyer checkout and Android hardware before toggling any live G15/G12 flag.

**Handoff to A00:** review exact SHA and changed-file ownership; verify deployed G12 migration and session gate separately; integrate behind OFF flags; do not merge to `main` or enable G15/G12 without the specific acceptance decisions. No production activation or APK publication in this task.
