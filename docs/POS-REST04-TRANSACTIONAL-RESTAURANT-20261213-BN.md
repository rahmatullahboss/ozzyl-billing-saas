# REST-04 — Transactional Restaurant setting fence (2026-12-13)

**Scope:** Close the in-flight setting-disable race documented in REST-03. Existing SQL301 Owner setting and SQL302/303 nonposting Floor/Ticket remain authoritative. New additive SQL326 only; no billing, kitchen, stock or payment activation.

## Verified implementation
- `restaurant_scaffold_write_allowed_locked` SECURITY DEFINER function takes the authenticated actor, signed session hash, shop ID and Owner-only flag. It rejects any non-app login or mismatched `app.shop_id` transaction scope; rechecks live membership, session and subscription under SQL301 `restaurant_feature_setting_actor_locked`.
- Uses `pg_advisory_xact_lock_shared(hashtextextended('restaurant-setting:'||p_shop,0))`, the identical per-shop key whose exclusive mode SQL301 Owner publisher takes. The shared lock persists until the actual scopedTx COMMIT; after Owner OFF commits, a later transaction sees OFF and cannot mutate.
- Function executable only by `ozzyl_app`. App cannot directly SELECT shop Restaurant preferences, isolated auth-control role cannot invoke the new function. SQL injection or caller-controlled shop field cannot bypass the signed session/membership/scope checks.
- Every Restaurant Floor/Table and Ticket/Item/status repository write checks permission inside its existing database transaction after role and subscription check and before any DML. Existing HTTP Owner-activation gate from REST-03 remains. Unavailable/revoked/expired roles fail closed, lock timeout returns a retryable 503, OFF returns HTTP409.
- Versioned Owner publish and ticket numbering/idempotency behavior remain unchanged. Existing routes, frontend and database structure except SQL326 unchanged; all Restaurant business operations remain nonposting.

## Fresh local QA
- Isolated PostgreSQL 18 canonical migration: 312/312 applied; replay 0 applied/310 skipped.
- Ticket and Floor/Table authenticated Fastify integration suites PASS, including Owner/Cashier role and tenant isolation, OFF denials, item void/updates, KOT/Bill Draft, and zero invoices/payments/stock movement.
- Concurrency race A: in-flight `ozzyl_app` transaction holds shared key, Owner OFF via real HTTP waits until COMMIT, then succeeds.
- Race B: Owner OFF takes exclusive key first in isolated privileged control transaction, subsequent `ozzyl_app` validation waits, returns OFF after Owner COMMIT, and cannot continue with stale approval.
- Privilege assertions: app executes only locked writer function, control role cannot; both have no direct setting-table SELECT.
- TypeScript clean. SQL326 is forward-only, additive, no old migration modified.

## Invariants and boundaries
- Zero new financial/kitchen authority, no automatic Restaurant shop opt-in, and Pharmacy dispensing remains OFF.
- Existing POS operational flows are safe under REST-04 only if they use the existing Floor/Ticket repositories. Any future Ticket → Canonical Bill, KOT dispatch or recipe decrement must implement their own identical atomic authorization/idempotency and accounting acceptance; REST-04 is not permission to release those workflows.
- Physical printers and real merchant UAT remain separately outstanding.

## Production verification receipt — 2026-12-13
- Main implementation/release source: `aa7afe484737be4e1dcea2d2fc1a8905367691be`. New Docker image: `ozzyl-billing:rest04-transactional-setting-20261213` built from exact prior HR325 live image at `ab9c51942a533b7b57b954828f82ad248854a1b2`; existing Web bundle inherited unchanged.
- Guarded preflight `REST04_TRANSACTIONAL_PREFLIGHT_PASS`: 311 original migration checksums/manifest prefix matched, image/server artifact hashes verified, paired backup/recovery freshness and storage preflight passed, Compose, PostgreSQL container and isolation preserved.
- Apply `REST04_TRANSACTIONAL_LIVE_VERIFIED`: canonical forward-only `326_restaurant_transactional_activation.sql` installed, schema 312; latest HR SQL324/325 preserved, all prior migration checksums unchanged. No Finance, Invoice, Payroll, Stock, Restaurant or Pharmacy row mutations. No Docker PostgreSQL recreation or credential changes.
- Image/host configuration exact, app ready and healthy. Anonymous Restaurant/Pharmacy endpoints HTTP401. `ozzyl_app` executes REST04 function; `ozzyl_auth_control_writer` denied. Independent readback: schema312; 32,777 BDMedData reference rows intact; 0 shops with Restaurant enabled; 0 live Restaurant tickets; `/api/ready` returned `{\"ok\":true}`. No rollback required.
- Actual positive merchant write on Production was **not** performed. Local real PostgreSQL18 concurrency test proves both ordering cases, including an actual committed Table update. The REST01 Ticket/Floor authenticated HTTP suites and migration replay 312/312 passed.
- Release is specifically Restaurant nonposting CRUD transaction safety. It **does not** activate any shop or enable Kitchen KOT dispatch, canonical financial billing, payment, recipes, or Pharmacy dispensing.

## Next task
Build signed, canonical Restaurant ticket-to-bill draft/order linkage with explicit item/product prices, tax, stock authority and idempotency; avoid parallel invoice/stock writer. Thermal KOT and physical operator acceptance are separate.
