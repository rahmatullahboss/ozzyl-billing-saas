# A00 — Real R2 Restore → PG18 032–039 Migration & Cash Refund Recovery Security

**তারিখ:** ১০ নভেম্বর ২০২৬ (Asia/Dhaka)  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**QA Product Runtime Pinned SHA:** `793b38b99362e08629e9afe7e7357e5c5c49d308`  
**Integration branch:** `integration/pos-039-domain-parity-20261110`  
**Source database:** canonical Ozzyl Billing encrypted R2 backup (2026-11-10T03:25:01.307Z)। Live PostgreSQL/Cloudflare Worker/production app code **অপরিবর্তিত**।

## 1. বাস্তব encrypted R2 backup থেকে স্বাধীন recovery rehearsal

Host-এর existing `.env.production` এবং private R2 credentials শুধু process memory-তে ব্যবহার করা হয়েছে। `OZZYL_A00_R2_RESTORE_REHEARSAL=1` ব্যতীত script কাজ করে না। R2 থেকে existing scheduled *verified* archive **read-only download**, AES-256-GCM authenticated decryption **in-memory only**, PostgreSQL custom dump সরাসরি STDIN দিয়ে unique `--network none` Docker PostgreSQL 18 container-এ restore।

- Encrypted archive: 236,325 bytes; SHA-256 `7fb291261571f669d3ccea37b677b0157afb70846d5c64ca1fd4c68cee2154ff`।
- Source migration ledger restored: **27**, original ordered SHA-256 manifest prefix **MATCH**।
- Applied **all 8 forward migrations 032–039** to the **disconnected copy only**, resulting in **35** ledger entries; checksum/replay 35/35 verified.
- Preserved original pre-existing columns across **40 historical source tables**, canonical sorted row/column fingerprints matched **40/40** after migration. No pre-existing financial or identity-row data was changed by those additive migrations.
- Restored 11 core financial FORCE RLS tables checked, all **11/11**.
- PostgreSQL `ozzyl_app` generic login remains NOSUPERUSER/NOBYPASSRLS; neither `confirm_physical_cash_refund` nor `assert_cash_refund_owner` executable by the generic SQL role.
- No customer, employee, financial, image or credential values in logs or GitHub. Downloaded encrypted archive/temp dir and both disposable PostgreSQL containers were destroyed after tests.
- The existing scheduled backup log separately confirms media restoration: **1 private object + 1 active metadata reference**. A00's independent R2 rehearsal **did not download or reassemble private media bytes**; do not conflate these two gates.

## 2. Critical backup recovery ACL defect found and fixed

Existing `scripts/pilot-restore-check.mjs` used `pg_restore --no-owner --no-acl`. Under fresh PostgreSQL, an otherwise-valid backup restore **lost the app role's table GRANTs**. A00 reproduced both variants on the same authenticated production archive:
- **Old `--no-acl` mode:** restored data and 032–039 migrations PASS, but `appReadAclRestored=false`. That is **NOT application disaster-recovery certification**.
- **ACL-preserving mode:** `appReadAclRestored=true`, matching real `ozzyl_app` read permissions.

**Recovery code fix (candidate only):**
- Create isolated, synthetic `ozzyl_app` LOGIN and strict `ozzyl_cash_refund_executor` NOLOGIN cluster group before restoring; these are new disconnected-container roles with **NO production credentials**.
- Preserve archived ACLs while using `pg_restore --no-owner --exit-on-error`.
- Verify app SELECT on core financial tables, app NOSUPERUSER/NOBYPASSRLS/NOCREATEROLE.
- When 039 schema exists, also verify SELECT privileges for payable, allocations, receivable, credit-note and refund-receipt tables, FORCE RLS on all four 039 financial tables, and deny generic `ozzyl_app` EXECUTE on both 038 privileged functions.
- Retain network-none container, restored financial RLS and existing expense/customer/payment checks.

**Actual repaired `pilot-restore-check.mjs`** ran successfully against the current production encrypted R2 DB archive: `RESTORE PASS`, `app-grants PASS`. After applying 032–039 to the isolated restored production copy, A00 created a **separate QA-encrypted post-039 dump**, then ran the repaired restore-check on that too: `future039EncryptedRecoveryAppGrantsPass=true`. This is an independent **post-039 recovery round-trip** including executor group and added supplier evidence ACL/RLS.

## 3. Restricted Cash Refund production executor readiness

- Added release-only Compose overlay `compose.cash-refund-executor.yml` supplying `CASH_REFUND_DATABASE_URL` to the **app only**; standard `DATABASE_URL`/owner URL unaffected. Password comes from protected `BILLING_CASH_REFUND_PASSWORD` environment variable, NOT committed.
- Compose preflight (with disposable fake password): `docker compose ... -f compose.yml -f compose.retail-media.yml -f compose.cash-refund-executor.yml config --quiet` **PASS**.
- Added `scripts/provision-cash-refund-executor.mjs`. Default `--check` is **read-only**; production `--apply` is fail-closed unless 038 ledger SHA matches and explicit post-release gates authorization variables are present. SQL secret passes via STDIN, not command-line arguments. Application role is excluded from LOGIN membership.
- Actual running production `--check` returned `HOLD_038_NOT_APPLIED` (expected: live has 27 entries). No role was provisioned, and no live secret was generated/stored.
- **Isolated restored PG18 with 039**: dedicated `ozzyl_cash_refund_login` created using random ephemeral QA secret, inherited only strict NOLOGIN `ozzyl_cash_refund_executor`, ordinary app denied membership, and subsequent **independent read-only `LOGIN_READY` recheck PASS**.
- The app's missing production executor password/URL is still a real **deployment blocker**. Do not bypass the 503 fail-closed protection to release.

## 4. Other checks and scope

- New/revised QA and recovery scripts `node --check` PASS.
- `npm run typecheck` PASS; Fastify API + Vite production build PASS (unchanged preexisting Vite >500 kB chunk advisory).
- Previous exact-source full regression retained: **295 native PASS / 0 FAIL / 5 opt-in SKIP** (73 files); **81/81 Browser PASS** (44 specs). No product routes, migrations, manifest or app UI changes in this recovery/provisioning continuation.
- Important distinction: production's current backup job has a successful R2 DB+media restore marker, but the **fixed recovery code is only in this candidate branch**; it is not yet the deployed scheduled backup script.

## 5. Remaining GO/HOLD conditions

1. **Physical merchant UAT still BLOCKED:** real shop cash drawer/count, POS58/POS80 thermal cutter/encoding, 38 mm Code128/QR label, actual barcode scanner, payment/drawer reconciliation, human witness.
2. Production app's dedicated payout LOGIN + **secret must be provisioned only after approval and 038 installed**; the Compose overlay must be included and real Owner payout tested with an explicit synthetic test source. Avoid real money movement or customer charges as a deploy smoke.
3. After signed hardware UAT and clean final release authorization: merge reviewed exact source, take a fresh combined encrypted R2 backup, migrate **032–039** with checksum preflight, provision restricted LOGIN, deploy overlay, re-run health/roles/finance smoke, and independently verify the repaired recovery script is active.
4. This report does NOT authorize running migrations on the live DB or calling physical-hardware tests PASS. Unknown external DB replicas must be reconciled separately.

**Verdict: REAL R2 DATABASE RESTORE & 032–039 MIGRATION PASS; RESTORE ACL BUG FIXED AND TESTED; EXECUTOR QA PROVISIONING PASS; PRODUCTION NO-GO WHILE HARDWARE/SECRET GATES PENDING.**
