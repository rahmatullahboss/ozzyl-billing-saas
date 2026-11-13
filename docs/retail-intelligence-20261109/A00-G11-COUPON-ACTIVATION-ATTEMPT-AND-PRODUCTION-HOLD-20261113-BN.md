# G11 Coupon — Activation Attempt, Production Safety HOLD (13 November 2026)

**Owner asked to activate Coupons.** Verified the actual running Billing stack rather than assuming that merging UI automatically activates checkout. Coupon **NOT activated**; the current production DB has 60 canonical migrations, 0 Coupon tables, no dedicated writer LOGIN, and no G11 capability flags. Running app remains healthy and ordinary billing is available.

## Verified live and backup evidence

- GitHub source before work: `8c097283086c85741f812fdbd6fd2543dd7f6e2f`; production release checkout is a different source revision `8da2013d5b49895d9f3682a0248b01c1f0703b01`, and active Docker image was `sha256:b2c4ee315bb8fe8bb07bd5842a5e91333d31906b86b8a882c2031c3afff394c1`. A source-only merge must never be called a live deploy.
- `GET http://127.0.0.1:18788/api/ready` -> `{"ok":true}`.
- Read-only live `g11-coupon065-production-login-readonly.mjs`: 60/60 canonical SQL SHA checks MATCH, `G11_065_EXACT_60_PREFIX_PREINSTALL`, `G11_COUPON065_LOGIN_SCHEMA_HOLD`, no 065 schema/force-RLS triggers or dedicated Coupon login.
- Source-exact new authenticated encrypted R2 PostgreSQL+private media backup pair, independently re-downloaded and restored under `8c09728...`:
  `G11_065_EXACT_R2_DB_AND_MEDIA_PAIRED_RECOVERY_PASS`; 1 private object and **44,198 actual restored media bytes**, 20 historical finance fingerprint groups preserved; candidate 065 applied only to disposable PG18. Existing live database, image and media remained untouched. New encrypted private R2 backups intentionally retained.
- Existing daily backup marker for 13 November 2026 also fresh. Neither freshness nor restored copy is permission to mutate a live financial ledger without the other gates.

## Real runtime defect discovered and fixed in SOURCE

1. Production `app` service intentionally does **not** receive `DATABASE_OWNER_URL` (and must NEVER receive the owner's DB password). Previous `safeCredential()` wrongly required a Coupon login to match `config.ownerUrl`, whose production HTTP default points to a local test address. Coupon owner/cashier operations would therefore 503 even with the correct restricted writer credential. Fix: always match canonical `DATABASE_URL`; match owner target **only when** explicitly configured in a local migration/test context; reject `ozzyl_owner` username, generic app username, any Auth/Consent/Dealer/Refund credentials, and every DB role escalation as before.
2. Production `compose.yml` omitted G11 login and feature flags for the app. Fixed by adding `BILLING_G11_COUPON_CHECKOUT_DATABASE_URL` to **app only**, plus separate ledger/management/posting environment gates, all with explicit **OFF** defaults. No owner credential or password committed.
3. Real disposable PostgreSQL 18 + authenticated Fastify HTTP QA **PASS with `DATABASE_OWNER_URL` actually deleted from the application runtime**, including Coupon Owner create/activate/close, Cashier quote, actual 9,000 poisha bill/1,000 poisha coupon, refund/void, 333/667 partial compensation, replay and cross-shop restrictions. Test output `ownerDbCredentialAbsentFromHttpRuntime:true`.
4. Full native **720 total / 682 PASS / 0 FAIL**, Coupon browser **5/5**, TypeScript/production build and operations **18/18 PASS**. Compose **syntax** using `config --no-interpolate --quiet` PASS. The canonical production env-file alone does **not** populate all existing Auth/Consent writer variables for `docker compose config`; blindly recreating the app with it would be unsafe.

## Why production activation was stopped (NO production writes)

- **Forward-only 065 is absent from the canonical migration manifest.** Running 065 manually and leaving source manifest at 60 would cause future official migration/replay to report UNKNOWN_MIGRATION, so no ad-hoc live SQL was attempted.
- The real running Compose stack was created with a separate/mixed set of configuration files and secret injection. A verification using only the ordinary production backup env file fails for the required Consent writer; trying the release checkout env file fails for the required Auth Control writer. This must be reconciled **without exposing secrets or dropping Auth/Consent database writers**. Do not force-recreate containers based on an incomplete env file.
- Dedicated restricted Coupon writer LOGIN and stored unique secret do not yet exist. Provisioning requires the approved independent credentials, the correct PostgreSQL app host and exact non-SET/non-ADMIN two-role access; no production role write was attempted.
- **Merchant physical UAT has not been performed.** Browser simulations (Coupon 5/5; scanner/print 2/2) cannot certify real POS58/POS80/Bangla/cutter/Android. There is no witnessed physical and merchant-finance evidence for this release source.
- The running production image and checkout source are older/different from GitHub main; a full app swap would also ship unrelated unreleased modules. An exact-image/scope release plan must be prepared before one-way 065 deployment and irreversible Coupon redemption.

**Scope of this change:** only source-level ownerless Coupon writer compatibility, Compose pass-through **default OFF**, real HTTP no-owner credential QA and a narrow fail-closed regression test. No production migration, role, secret, app deploy or feature flag change.

## Safe release order when remaining blockers are genuinely satisfied

1. Freeze a reviewed exact image/source candidate and reconcile production's actual existing Compose overlays + Auth/Control/Consent/Cash Refund secret injection. Verify only intended changes, no unrelated feature activation.
2. Fresh encrypted R2 DB+media backup, independent byte restore and historical finance reconciliation for that exact candidate SHA.
3. Register the pinned `065_g11_coupon_financial_ledger.sql` exactly once in the **canonical** 61st manifest and run the normal transactional advisory-locked migrator; verify 61 immutable hashes, 3 FORCE RLS tables and 2 active deferred financial guards.
4. Create unique restricted `ozzyl_coupon_checkout` LOGIN and privately inject its secret through approved server secret handling; verify exactly two INHERIT TRUE / SET FALSE / ADMIN FALSE roles. Never pass DB-owner credentials to HTTP runtime.
5. Deploy with `G11_COUPON_LEDGER_PRESENT=true` but Posting/Management OFF, independently confirm old invoices/refunds and in-shop role/recovery. Once a real coupon redemption happens, ledger-present can never be switched OFF without breaking compensation.
6. Obtain actual merchant + printer/scanner witness, signoff and bounded rollback procedure. Finally turn Management/Posting ON, smoke-test Owner/Cashier scopes, original coupon invoice + refund compensation and public Billing. On failure disable new posting/management while preserving ledger and dedicated reversal capability.

**Verdict:** User request received; activation **NOT performed** because existing live Auth/Consent secret source, forward-only 065 and mandatory physical acceptance cannot be certified as safe in the current release. General Billing remains available.
