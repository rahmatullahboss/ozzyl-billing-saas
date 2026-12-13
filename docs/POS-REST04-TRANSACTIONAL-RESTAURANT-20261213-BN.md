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

**Production:** Not claimed until guarded deploy receipt appended.