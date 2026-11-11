# G11 — Dealer Privilege, Atomic Cutover এবং Revocation-Race Security QA
**তারিখ:** ১১ নভেম্বর ২০২৬ · **Release সিদ্ধান্ত:** QA PASS / Production HOLD

## Tested source (exact)
- **Runtime + QA SHA:** `0795447d8974ba0b970f5a2dbbda6056e3a946b7`.
- `main` comparison: above branch was 46 commits ahead / **0 behind**, without force push.
- Previous exact-source regression: `a4e13e67677996d49da181ceacb84115e276427d` → **126 Native files: 576 PASS / 8 SKIP / 0 FAIL**; **51 Browser specs: 87 PASS / 2 SKIP / 0 FAIL**; 2 standalone RI-02/07 Chromium components PASS, TypeScript/build PASS.
- From `a4e13e6` to `0795447`, only QA scripts were added/strengthened. **No application runtime, migrations, frontend, billing/finance tables, migration engine or public route modified.** These new QA scripts were executed on the exact new SHA; the 126/51 full regression belongs to the unchanged runtime source `a4e13e6` and is **not re-labelled as a new exact-SHA full rerun**.

## 1 — Real PostgreSQL 18 role/function/view verification

Command under isolated QA env:
`flock -w 30 /data/pos/.pos-next-pg18-heavy-qa.lock env -u CI -u GITHUB_ACTIONS -u NODE_ENV G11_DEALER_AUDIT_LOCAL_ONLY=YES G11_AUDIT_EXPECTED_SHA=<exact-sha> node --import tsx scripts/g11-main055-dealer-db-boundary-audit.mjs`

**Result:** `G11_MAIN055_DB_ISOLATION_PASS`, exit 0, disposable Docker removed.
- 54/54 immutable migration apply and 54/54 checksum replay.
- Ordinary POS app denied direct table/column access to **30 Dealer/Manual SaaS Finance tables**.
- All **13 shop_id** Dealer tables: ENABLE + FORCE RLS.
- **19 Dealer function signatures**: no ordinary `ozzyl_app` or `PUBLIC` EXECUTE grants.
- **4 private control-plane views**: no ordinary `ozzyl_app` or `PUBLIC` SELECT grants.
- Dedicated Platform NOLOGIN group has 13 restricted policies and no role escalation; cannot read POS invoices, sessions or users.password_hash.
- Synthetic Platform login passed actual Dealer registration/approval/member-view/foreign-access-denied/suspension/revocation tests, including real Fastify HTTP authorization. Disabled Admin and expired session denial PASS.

## 2 — Revocation while a transaction is already running
- New child QA script: `scripts/g11-admin-revoke-race-qa.mjs`.
- Create synthetic verified Admin session and independent restricted Platform LOGIN **inside disposable PG18 only**.
- Start an authorized transaction via `withDealerAuthorityTx`. Handler waits after row locks are obtained.
- Concurrent owner `UPDATE platform_admins SET enabled=false` must block while the authorized transaction holds the live Admin grant's `FOR SHARE` lock.
- After the transaction commits, revocation succeeds and a **fresh request is denied**.
- **Result:** `adminRevokeRace=true`; race, stale session bypass and time-of-check/time-of-use leakage did not occur in the tested path.

## 3 — Negative control: prove QA refuses an actual privilege leak
- `G11_QA_INJECT_DANGEROUS_GRANT=YES` deliberately runs `GRANT SELECT ON public.dealers TO ozzyl_app` in **disposable** PG18 after all migrations.
- **Result:** `G11_MAIN055_DB_ISOLATION_HOLD`, **exit 2**, the leaked `dealers` relation identified, Docker removed.
- This proves that the audit does not accidentally return green status on a positive leak. The injection **never reaches live DB**.

## 4 — Atomic migration fault injection at the final 058 migration
- New script: `scripts/g11-040-058-atomic-rollback-qa.mjs`.
- In isolated PG18, apply the **35 historical 001–039 migrations** with canonical SHA-256 ledger. Preserve normal POS invoice read permission.
- Create a synthetic `public.dealer_lock_verified_user(uuid)` function to collide only with the **last migration 058**, not earlier DDL.
- Call **unmodified `src/migrate.ts`** (its existing single transaction and advisory lock). An expected last-migration failure must rollback **all 19 migration steps 040–058**.
- **Observed:** `G11_040_058_ATOMIC_ROLLBACK_RECOVERY_PASS`, exit 0.
- After failure: ledger **still 35**, `dealers` table absent, new Consent table absent, new Platform role absent; ordinary POS invoice read right preserved.
- Remove synthetic collision. Unmodified migrator applies **19** pending migrations to reach **54**; next invocation skips/replays **54** entries. All assertions PASS; Docker removed.

**Important distinction:** This proves **failure before final COMMIT** is all-or-nothing. It does **NOT** mean a migration that has already COMMITTED can be reversed with `ROLLBACK`. Post-commit recovery is a separate approved backup/restore and service cutover procedure.

## Release window runbook (do NOT execute without owner GO)

1. **Freeze:** approve exact runtime SHA, review role grant matrix and verify that `DEALER_PLATFORM_ENABLED` remains OFF and public Dealer intake/finance/commission/payout/sender flags remain OFF. Do not introduce real Platform DB LOGIN. No concurrent release jobs; enforce a single migrate owner.
2. **Preflight:** validate live canonical ledger (currently **35 entries, 040–058 unapplied**, no drift), back up encrypted DB and private media under the same recovery manifest. Independently restore DB **and actual media bytes**, verify SHA-256 and operator recovery steps. Existing CP88 paired marker and G11 restored DB-copy PASS are supportive evidence, not a substitute for final release-window checks.
3. **Maintenance/cutover:** prevent concurrent application traffic into evolving Dealer interfaces, keep Dealer routes completely disabled. Invoke the normal owner `migrate()` once with 040–058 as a **single transaction**. No cherry-picking migrations and no standalone `psql` application of 040–055.
4. **Before opening traffic:** verify 54 ledger entries and checksums, 30 Dealer table app ACLs denied, 13 FORCE RLS, 19 function and 4 view grants denied, Platform role NOLOGIN/no app membership, verified-user lock exclusive to Platform group, POS/finance rights unchanged. If the transaction fails, verify the ledger is still 35 and abort immediately; **do not attempt manual partial commits**.
5. **Functional smoke:** Owner/Cashier sign in and bill, stock and refund checks; tenant isolation, historical invoice/expense balance, receipts printing and test email non-leak. Keep provider Finance settlement and marketing outbox OFF.
6. **If COMMIT succeeded but acceptance later fails:** keep Dealer features OFF, preserve incident evidence and recover through the **approved restored DB+media plan**, accounting for any intervening business writes; **never claim transaction ROLLBACK after COMMIT** and never overwrite running customer updates with a stale backup.
7. **Remaining hard gate:** real [POS58/POS80 + 38 mm label + barcode/drawer hardware UAT #11](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/11) and independent owner/release-security approval. Without these, **NO GO**.

## Production protection
- Tests require exact SHA, explicit local-only environment flags, loopback PostgreSQL, disposable random credentials, container label verification and cleanup. No production write operations or GitHub Actions production deploy.
- **Live Ozzyl Billing, real Customer, Stock, Cash, Bank and Dealer data were not modified by these tests.**
