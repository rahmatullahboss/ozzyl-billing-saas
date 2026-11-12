# A00 G11 Coupon 065 — Dedicated PostgreSQL Login: Preflight, Provisioning Contract & HOLD (12 Nov 2026)

**Source scope:** G11 coupon runtime privilege proof and read-only production audit. **Production release status: HOLD.** Does not register/apply migration 065, create live LOGIN, configure secret, alter business rows, restart live app or enable Coupon posting.

## Reused authoritative implementation

- Candidate `sql/065_g11_coupon_financial_ledger.sql`: three shop-scoped FORCE RLS tables, immutable append-only coupon evidence, `ozzyl_coupon_writer` NOLOGIN permission group, transaction-integrity constraints. **Candidate only, unregistered**.
- `src/g11-coupon-checkout-db.ts`: same physical PostgreSQL transaction/connection as invoice, inventory, payment, audit and idempotency; independent optional `G11_COUPON_CHECKOUT_DATABASE_URL`, no fallback to generic POS or OWNER database credentials.
- `src/g11-coupon-routes.ts`: current Owner/Cashier coupon management and quote APIs; when the dedicated role is absent/unsafe, coupon-only calls now return stable **503** `G11_COUPON_CHECKOUT_WRITER_NOT_READY` (no credential/SQL detail disclosed). General POS Billing does not depend on this optional service.
- `scripts/g11-coupon065-disposable-pg18.mjs`: existing real PostgreSQL 18 + Fastify HTTP Coupon acceptance test, now extended for simulated privilege escalation/revocation.

## Security hardening implemented

On **every** Coupon-capable transaction, the DB connection must prove:

1. `session_user=current_user`; login is neither `ozzyl_app` nor `ozzyl_owner`; same canonical database as both, unique credential.
2. LOGIN, INHERIT, NOSUPERUSER, NOBYPASSRLS, NOCREATEDB, NOCREATEROLE, NOREPLICATION.
3. Exactly **two direct memberships**: `ozzyl_app` and `ozzyl_coupon_writer`. Each membership must have **INHERIT TRUE, SET FALSE, ADMIN FALSE**. Third-party/group privileges, SET ROLE and role-admin delegation are rejected, even if `pg_has_role` still reports valid required roles.
4. No Auth Session, Auth Control, Consent, Refund Executor or Dealer Platform membership, direct or inherited.
5. Tenant-scoped `set_config('app.shop_id', shopId, true)` happens inside the same BEGIN/COMMIT; rollback and connection release on failures.

**Disposable PG18 attack simulation PASS:** accepted valid login, granted unauthorized Auth Control role and rejected coupon GET with 503, revoked and recovered; enabled SET ROLE on coupon group and got 503, disabled and recovered; enabled ADMIN option on app group and got 503, disabled and recovered. Ordinary invoice, refund, void, 333/667 proportional partial return and zero-poisha credit regression remained PASS. No live credential/role was touched.

## Independent production read-only readiness command

`node scripts/g11-coupon065-production-login-readonly.mjs`

Optionally name a future expected login with `G11_COUPON_EXPECTED_LOGIN_ROLE`, an identifier allowlist. The script confirms canonical Docker project, runs one **BEGIN READ ONLY** SQL snapshot and emits only counts/booleans; does **not** print role names, hashes, secrets, customer data or SQL result rows.

At source review on 12 Nov 2026, the live result was:

```json
{"status":"G11_COUPON065_LOGIN_SCHEMA_HOLD","canonicalMigrations":60,"couponTables":0,"forceRlsTables":0,"migration065Registered":false,"writerGroupNoLogin":false,"dedicatedLoginLeastPrivilege":false,"exactTwoInheritedNonSetNonAdminRoles":false,"writesPerformed":false,"credentialsLogged":false,"couponPostingAuthorized":false,"productionGo":false}
```

This is the **correct fail-closed baseline** before schema migration and provisioning. The audit can only report schema/login readiness for *independent signoff* after the specified 61st migration, not grant activation approval.

## Future authorized provisioning — operational gate, not executed

**Prerequisites:** signed release/rollback window and image digest, exact checksum-verified manifest and 60-prefix lineage, new encrypted R2 DB + private-media backup (both object bytes independently restored), documented DDL migration approval, merchant physical printer/scanner and financial UAT witness. This checklist **does not itself authorize** production writes.

1. Freeze source/image SHA. Apply forward-only `065_g11_coupon_financial_ledger.sql` once after independent 60-prefix verification, register its exact immutable checksum as migration 61, and verify three FORCE RLS tables and two deferred finance triggers. Do not improvise `065` renaming or replay.
2. Provision a **new, unique**, secret-managed LOGIN at the same PostgreSQL target as existing POS. Approved capability shape:

```sql
-- Illustrative privilege contract only. Not a runnable production script.
CREATE ROLE ozzyl_coupon_checkout LOGIN INHERIT NOSUPERUSER
  NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  CONNECTION LIMIT 3;
-- Set the unique password out-of-band via a protected secret-injection
-- mechanism; never place it in Git, logs, chat, shell history or CLI argv.
GRANT ozzyl_app TO ozzyl_coupon_checkout
  WITH INHERIT TRUE, SET FALSE, ADMIN FALSE;
GRANT ozzyl_coupon_writer TO ozzyl_coupon_checkout
  WITH INHERIT TRUE, SET FALSE, ADMIN FALSE;
```

3. Independently verify **exactly two** memberships in `pg_auth_members`; any additional role, changed SET/ADMIN option, elevated attribute or mismatched DB host must fail the app transaction. Keep this connection private to the existing Fastify backend; restrict network exposure, connection count and rotate secret through approved secret manager.
4. Configure `G11_COUPON_CHECKOUT_DATABASE_URL` only after authorization; **leave** `G11_COUPON_MANAGEMENT_ENABLED=false` and `G11_COUPON_POSTING_ENABLED=false`. After migration, set and retain `G11_COUPON_LEDGER_PRESENT=true` on **every active application instance** before any real coupon redemption, since refund/void need immutable coupon evidence.
5. Authorize a shop-scoped synthetic merchant verification only with documented safety/consent; one-use concurrency, same-invoice money, full/partial refund/void, receipt, RLS and original ordinary Billing. Real physical scanner/POS58/POS80/cutter and latest Android are independent release blockers.
6. Once coupon redemption exists, **never switch ledger-present OFF**, delete coupon evidence or run a destructive schema rollback. To suspend coupon activity, disable **posting and management only**, preserve coupon refund/reversal readback and dedicated writer until all historical claims resolve.

**Remaining blockers:** migration authorization and its exact 61st-ledger checksum, real dedicated LOGIN/secret provisioning, signed release window, current-source independent physical merchant UAT, final rollout review. The completed combined encrypted DB+private-media restore drill is historical evidence for its tested SHA; source changes after that require a fresh exact-candidate check. Live Coupon remains OFF.

**Testing/merging:** source-only security hardening is forward-compatible with shared React/Vite and Capacitor Android; no new app/native UI. Preserve latest agent branches through non-force `main` integration; run exact combined-SHA PostgreSQL 18, native, browser, build and recovery gates.


## A00 Follow-up — Checksum-locked 60→61 migration readiness (12 Nov 2026)

**Implementation:** `scripts/g11-coupon065-ledger-proof.mjs`, the existing read-only `scripts/g11-coupon065-production-login-readonly.mjs`, and `tests/g11-coupon065-ledger-proof.test.mjs`.

Why: checking only migration **count 61**, filename `065_g11_coupon_financial_ledger.sql` and presence of three tables could incorrectly approve an incompatible historical SQL ledger or a modified candidate. A correctly named but modified financial migration is **not** acceptable.

The revised read-only audit takes the PostgreSQL migration rows and role/trigger status within one `REPEATABLE READ, READ ONLY` transaction. It compares each of the original **60 filename+SHA-256 pairs** to the exact source SQL and pins candidate 065 SHA-256:

`6eb09bfc6e04c4f671093dc115ab3ba78341c6f59f471288eb51d6b1a65048e6`

The release history is valid only after 61 exact, unique entries, `065` at the end of the **registered source manifest** and no conflicting migration number. Additionally the audit requires all three FORCE RLS coupon tables, the dedicated login's exact two non-SET/non-ADMIN memberships, 2 **enabled, deferred** financial constraints and no coupon-writer inheritance by generic `ozzyl_app`. It never changes production schema, secrets, feature flags or user data.

**Pre-migration expected result:** `G11_065_EXACT_60_PREFIX_PREINSTALL`, with 60/60 checksum matches and `G11_COUPON065_LOGIN_SCHEMA_HOLD`. A valid prefix is evidence of migration history integrity, **not a GO**.

**Future installed expected result:** `G11_065_EXACT_LEDGER_INSTALLED`, all 61 checksums matched, manifest registered, role and deferred guards intact. Even then the script returns `productionGo:false`, because merchant/hardware UAT, signed release authorization and rollback gates are separate.

**Negative testing:** 9/9 PASS — altered 065 SHA, historical checksum mismatch, wrong 060/065 owner, missing 064, duplicate rows, missing source manifest registration, pending installation and corrupted query output. Disposable PostgreSQL acceptance already covers the real 065 transaction, FORCE RLS, deferred triggers, refund/partial return and physical role privilege boundaries; no live DDL was executed.

**Remaining release gates:** physical POS58/POS80 + scanner and merchant witness, exact migration acceptance, separately approved credential creation/secret storage and final controlled activation. No automatic migration was added to `src/migration-manifest.ts`.
