# A00 — Recovery Source Compatibility Gate & Agent13 Handoff

**Latest 2026-11-14 update:** The last two obsolete 51-ledger checks have now been replaced in A00 source by `assertJoinedRestoredDbReceipt`, using the exact candidate manifest. All four historical static-source blockers below are resolved; `scripts/a00-audit-recovery-source-compatibility.mjs` still fails closed with `INDEPENDENT_R2_PRIVATE_MEDIA_RESTORE_NOT_PROVEN`. See the updated `docs/A00-CP88-RESTORE-PREFLIGHT-HARDENING-20261114-BN.md`. Nothing below should be interpreted as a completed independent R2 restore or production GO.

**Later A00 source-only update (2026-11-14):** the restore bootstrap of six restricted NOLOGIN groups, 040–069 source lineage, and actual pre-upgrade archive SHA256 prefix guard have since been implemented in the existing preflight; see `docs/A00-CP88-RESTORE-PREFLIGHT-HARDENING-20261114-BN.md`. The four blockers listed below are a historical finding, not the latest source status. The CP88 51-era outer counts and independent real R2/media restore remain release HOLD.
**Date:** 2026-11-14. **Scope:** Ozzyl Billing A00 branch; no live restore, migration or R2 mutation.

## Current verified baseline
- GitHub main last observed `649492e87a7d1009d4261227313e3fd983efbd69`.
- Integrated candidate canonical source manifest: 65 entries through `069_g08_product_variants.sql`; historical Coupon `065_g11_coupon_financial_ledger.sql` at index 60.
- Production read-only ledger last verified: 61 entries through 065. Running application healthy, older Docker image.
- A00 source integration had 918 native PG18 tests: 903 PASS, 0 FAIL, 15 SKIP on previous exact SHA. All local restores explicitly omit **offsite private R2 media bytes** and full effective ACL restoration.
- Production encrypted backup log last inspected: 2026-11-13T03:25:01.465Z DB+media restore marker, 1 media object/reference; a marker is **not** a fresh independent source-SHA R2 GET, decrypt, production-derived restore and authenticated application certification.

## Four recovery-source blockers found by A00
1. `scripts/cp88-r2-joined-media-restore-qa.mjs` explicitly asserts `db.verifiedMigrationLedgerEntries!==51` and `db.secondRunSkipped!==51`. Neither proves 61-live or 65-candidate recovery; a constant swap alone is not certification.
2. `scripts/verify-production-copy-preflight.mjs` includes an outdated `MIGRATION_FILES.length!==54` Dealer security source assertion. Preserve the original 054/055 provenance and Dealer 056–058 RLS/role/grants, while explicitly verifying newly added 059–069 tables/functions/groups.
3. The restored-copy setup currently bootstraps only `ozzyl_app` and `ozzyl_cash_refund_executor` before `pg_restore --exit-on-error`. The current canonical lineage includes at least five more restricted NOLOGIN groups referenced by grants: `ozzyl_dealer_platform`, `ozzyl_auth_session_writer`, `ozzyl_auth_control_writer`, `ozzyl_consent_writer`, `ozzyl_coupon_writer`. PostgreSQL `pg_dump` does not include cluster-global role creation. The recovery process must reconstruct each role with **only the historically approved, least-privileged** attributes and verify no generic app role membership, no extra SET/ADMIN, and full restored ACL parity before a restore PASS is credible.
4. An exact migration ledger needs two distinct proofs: **(a)** archived rows pre-upgrade must match the correct immutable canonical **source prefix SHA-256**, not merely a number; **(b)** post-upgrade ledger must equal all 65 candidate files/checksums, and rerun must apply zero / skip 65. Never write a guessed archive row count, and never infer an archive snapshot from the currently running live database.

## Work A00 completed safely
- Updated `tests/cp88-current-main-namespace.test.mjs` from obsolete 61-file expectation to explicitly preserve 054–065 and ordered 066–069.
- Added `scripts/a00-audit-recovery-source-compatibility.mjs`, a *read-only local repository source audit* that returns `A00_RECOVERY_RELEASE_HOLD` with exact detected static gaps; exits non-zero when unresolved. It uses no credentials, Postgres, R2 or network and never declares production GO.
- Added `tests/a00-recovery-source-compatibility.test.mjs`: exact 51/54 drift detection, fail-closed missing checksum/replay guard, and proof that a superficial 51→65/54→65 rewrite never establishes actual independent restore. Combined static/CP88 namespace **6 PASS / 0 FAIL**. Coupon 065 checksum/CP80 tests 16/16 PASS; TypeScript PASS.
- No change to `verify-production-copy-preflight.mjs`, backup scripts, CP88 R2 behavior or production databases because real production-derived archive/role/media security acceptance has NOT occurred.

## Agent13 implementation request (not A00 source-only QA)
Continue existing Agent13 F6/recovery task, do not create a new backup pipeline. Implement a **source- and archive-pinned** read-only independent restore verifier using existing CP87 `verifyMigrationLedger`, `assertMigrationCommandResults` and CP88 actual WebP byte restore with real R2 GET/list. Remove obsolete 51/54 expectations **only after** independently proving snapshot baseline, immutable prefix, and restored post-upgrade exact 65 SHA-256 ledger. Recreate and verify all required restricted NOLOGIN roles on disposable PG18 before pg_restore. Add real 059–069 table grants and FORCE RLS tests, identity/consent/coupon writer role separation, financial fingerprints, two-shop session probes, private WebP byte SHA+reference parity, real bounded application login/receipt readback, measured RPO/RTO and failback.

No PROD PUT/DELETE/archive overwrite. R2 access only with separately approved operator connection and least-privileged read/list credentials. If no legitimate source archive/privileged role-proof or approved operator exists, mark `HOLD`, do not manufacture evidence. Agent12 security migration (generic app session DELETE REVOKE) remains unnumbered and must be coordinated separately with A00.

**Decision: Production GO = false.** No auto-retrofit of backup verifier and no fallback to synthetic DB-only restore. Main feature merge and live Docker deployment remain HOLD.
