# A00 Electronics — Final Source Integration Review (2026-11-16)

Repository: `rahmatullahboss/ozzyl-billing-saas`
Branch: `integration/a00-electronics-final-review-20261116`
Base: `origin/main@58977612` (source reviewed at branch creation)
Source: `integration/a00-crossshop-capabilities-20261116@ed390e62`

## Completed in this A00 review

1. Conflict-free, non-fast-forward merge of all staged Electronics sources
   (installments, serial/IMEI, warranty, customer digital invoice, transactional
   SMS, cross-shop opt-in policy) onto the most recent reviewed main lineage.
   Retains all new MUS/G11 pure components already merged to main.
   Uncommitted changes in other agents' A00 Electronics release worktree were
   **not read as an authority, copied, reset, merged or overwritten**.
2. Real user-facing bug fix in EMI UI and independent browser QA: there are two
   tables containing `.emi-table` once historical revision rows are visible.
   Marked the canonical **current** schedule `data-testid="emi-active-schedule"`
   and scoped the two E06 desktop/mobile assertions to that table. The old
   selector counted original historical schedule rows as current rows and
   incorrectly failed at eight instead of four.
3. New explicit-only, loopback-only disposable PG18 gate:
   `scripts/verify-electronics-disposable-pg18.mjs`. A fresh random-password
   `postgres:18-alpine` Docker container binds local port 55492, each existing
   test creates a fresh synthetic database, and the runner verifies the label
   and force-removes only its **own named container** on completion. No vendor
   SMS, live merchant/production data or production migrations were touched.
   If port 55492 is occupied, the script **refuses** to connect to or stop the
   other owner's database. CI-supplied `CI=1` still requires explicit local
   `OZZYL_ELECTRONICS_DISPOSABLE_QA=YES`, with production/GitHub Actions
   forbidden and module flags kept OFF.

## Exact integrated source checks (this turn)

- `npm ci --ignore-scripts --no-audit --no-fund`: PASS
- `npm run typecheck`: PASS, including after the browser fix
- `npm run build`: PASS (before the scoped test-only selector fix)
- Nine focused domain suites: **52/52 PASS, 0 FAIL, 0 SKIP**
- Separate Chromium harnesses: serial/IMEI chooser **3/3 PASS**;
  EMI customer browse/search/history **3/3 PASS**; Digital Invoice
  read-only/PDF/revoke **3/3 PASS**, total **9/9 PASS**.
- **Real disposable PG18 gate with no skipped tests**:
  - `migration`: 087/088 migration/sha replay/RLS/grants/Fastify **1 PASS**
  - `serial`: canonical supplier GRN/stock/reserve/sell/partial handover/
    return/refund/claim/tenant RLS **1 PASS**
  - `sms`: outbox/EMI reminder/duplicate guard/RLS/non-revoking links
    **1 PASS**, no outbound traffic
  - `elec06`: real Fastify/PG18 + real Chrome **11 named checks PASS**,
    including 1000+ full-shop EMI report (1002 plans), owner/cashier and
    cross-shop denial, desktop+390px responsive, canonical full payment,
    payment collection, secure public invoice and revoke.
- Temporary Docker PG18 container removal was reported after each gate.
- A later attempt to run the six-shard full-repo QA was **not executed**
  because another process was listening on 127.0.0.1:55492. The new
  runner refused to touch it. Do not count this as PASS.

## Mandatory release HOLD

1. Electronics currently registers 087/088, but separate unmerged MUS source
   also proposes 087–094, so schema identities collide. Electronics
   serial / nonrevoking-link / SMS 089–091 are still unnumbered in this review;
   one other uncommitted A00 worktree staged draft migrations of those names.
   A00 must select one **immutable forward-only migration lineage** and
   independent prefix/hash/replay certification before main/production.
2. Multi-shop persisted capability enrollment (not merely global env flags)
   must be built with tenant-specific owner access, audit, RLS, policy changes,
   and fail-closed writes. The existing shop/product/invoice authorization
   remains authoritative; the new policy registry alone is NOT entitlement.
3. A real contracted SMS provider, approved sender, explicit recipient consent,
   Unicode segment costs/caps, signed delivery callbacks, unknown-acceptance
   reconciliation, restricted cluster roles and durable scheduler install
   are NOT signed off. All live SMS flags remain OFF.
4. Real Capacitor Android and hardware barcode/thermal Bluetooth/POS printer,
   app package/release signing, receipt rendering and user acceptance are
   NOT tested on this exact candidate.
5. G10 atomic exchange physical refunds remain separately gated; never
   activate a second stock or payment writer.
6. A final *entire-repository*, six-shard native QA, all forward migrations,
   backup/restore/RLS/security and production-like performance must pass on
   one exact merge SHA. Historical default local suite has known
   unprovisioned Auth Control writer and stale fixture failures; do not weaken
   those authorization checks to make tests green.

## Suggested safe acceptance sequence

1. Coordinate with the owner of the dirty A00 Electronics release worktree;
   require committed exact SHAs and no concurrent silent file overwrites.
2. A00 decides migration authority across MUS + Electronics + Pharmacy and
   creates **new** forward-only registered SQL only after reviewing history.
3. Use the disposable runner as explicit local QA, one suite at a time:
   `OZZYL_ELECTRONICS_DISPOSABLE_QA=YES node scripts/verify-electronics-disposable-pg18.mjs migration`;
   similarly `serial`, `sms`, `elec06`, or `native-1` through `native-6`.
   Never override a busy QA port.
4. Re-run the real tests under the final integrated SHA, approve a recent
   encrypted backup and independently validated restore, secure provider
   and hardware credentials, then human UAT.
5. Only then consider main merge, production rollout and per-shop activation.

## Continued A00 review — forward SMS authority candidate (2026-11-16 evening)

- Brought in committed reviewed work from
  `origin/integration/a00-electronics-release-20261116@12ad36b7`
  to the current Draft PR #64 worktree without overwriting the parallel
  release workspace. Resolved six source conflicts conservatively:
  (a) preserve immutable historical migration checks and add 092 to the
  explicit, allowlisted suffix; (b) preserve precise PostgreSQL microsecond
  EMI cursor from the release branch; (c) keep E06's semantic current-schedule
  selector rather than matching historical schedule rows.
- New A00 candidate manifest is 78 SQL files: historical production 001–086
  plus **087 showroom EMI, 088 customer invoice shares, 089 serial,
  090 nonrevoking links, 091 SMS outbox, 092 restricted SMS roles**.
  Migration 092 creates NOLOGIN/NOINHERIT role groups and tenant-bound
  security-barrier control views; it does **not** create operator LOGIN
  credentials, grant broad shops/memberships access or enable any send.
- **Actual merged-tree real disposable PostgreSQL 18 tests**
  (opt-in, no skips, disposable containers removed):
  `migration` 1/1 PASS with 78 migrations and replay;
  `serial` 1/1 PASS; `sms` 1/1 PASS;
  `elec06` 11/11 PASS, including 1,002 EMI plans and secure
  checkout/browser/shop isolation.
  TypeScript PASS, full Web/API build PASS; 29 focused unit tests PASS
  and 20 migration/prefix/readiness tests PASS.
- `native-1` whole-system shard was **not run**: the local QA
  port 55492 became occupied by another independent process. Safety
  refusal was verified; no force kill, existing DB edits or synthetic PASS.
- **Remaining release blockers:** MUS still proposes another 087–094 on
  a separate unmerged branch, no shared approved registry; independent
  SMS provider/LOGIN credential authorization, per-shop persisted capability
  authority, serial-linked G10 physical exchange, real scanner/printer and
  one final six-shard full-system/Android release SHA signoff remain pending.
  Do not deploy this manifest until A00 resolves the namespace.

## After-merge exact-branch Android / browser follow-up

- Head before this documentation-only update:
  `d22c1380691190c645e2450d5f7549e75d625d14`.
  Dedicated merged source QA: 78/78 schema/checksum RLS and NOLOGIN
  role controls PASS in real disposable PostgreSQL 18; independent
  Serial and SMS real PG18 PASS and E06 actual Chrome/PG18 **11/11 PASS**.
- Browser harnesses on this merged branch: Serial **3/3**, EMI **3/3**,
  Digital Invoice **3/3** PASS (nine exact UI tests).
- `npm run mobile:android:sync`: PASS, no tracked file changes.
  `npm run mobile:android:release:preflight`: PASS.
  `npx cap doctor android`: PASS.
  `ANDROID_HOME=/opt/android-sdk ./gradlew :app:assembleDebug --offline`:
  **BUILD SUCCESSFUL**, 112 tasks, source-compiled debug APK only.
  The first attempt without `ANDROID_HOME` was correctly reported as
  missing local SDK path, **not a source failure**. No release signing or
  real handheld/barcode/thermal printer device was certified.
- `native-1` full-system QA retry was refused because another program
  held 127.0.0.1:55492. Nothing was killed, reset or overwritten.
- **A00 release still HOLD**: MUS source proposes conflicting 087–094,
  G10 downgrade physical payout/credit is not qualified, persisted
  per-shop capability enrollment requires its own schema/owner/RLS
  authority, external SMS provider and dedicated LOGIN/consent contract
  are unapproved, and full six-shard/actual device UAT is incomplete.

**Verdict: tested source-review integration; release HOLD, no main merge,
production DB migration or live provider activation.**
