# A00 — Integration QA closure and module owners, 13 November 2026

## Scope and release reality
- Integration branch: `integration/a00-release-ready-20261113`, draft PR #30; latest `main` at the last reconciliation `ab3f593f499e56a754dd1a20a9f676ae24211437`.
- Incorporated: Storefront 066, Warranty 067, COGS verified historical margin, Pharmacy FEFO non-posting planner, Inventory G07 068/G08 069, G15 ephemeral offline draft and G16 read-only branch-grant contracts (no schema/route activated for G15/G16).
- Canonical migrations in this candidate: **65** (historical 001–064 unchanged, Coupon 065 pinned, Storefront 066, Warranty 067, G07 068, G08 069). Live DB last observed **61/065**, app healthy on an older image; no A00 live 066–069 deployment.
- Marketing, Loyalty, Exchange, Hold, F6 network reliability, G13 settlement, full Pharmacy/Branch/Offline, Invoice Maker and regulatory/VAT modules are **not claimed complete or activated**.

## A00 finishing fix: genuine disposable Auth Control/Session writer for tests
- Source: `scripts/verify-retail-qa.ts`. After each random local PG18 disposable database migrates, create separate cryptographically random per-run LOGINs for `ozzyl_auth_control_writer` and `ozzyl_auth_session_writer`, each exact one inherited NOLOGIN group; not the ordinary `ozzyl_app`, migration Owner or refund executor. No generic SQL grants, production credentials, or new application authentication logic.
- Inject those credentials into **isolated child QA processes only**; use `WITH INHERIT TRUE, SET FALSE, ADMIN FALSE`; remove ephemeral logins and database in guarded `finally`. The running production container already advertises presence of dedicated Auth Control/Session URL variables, but their actual production positive/auth-adversarial acceptance is separately unproven.
- Earlier 65-schema full regression had 3 failures `AUTH_CONTROL_WRITER_NOT_READY`. Re-run after A00 harness fix on the same combined source: **all six native shards PASS**: shard1 171/171, shard2 146 pass/4 skip, shard3 129 pass/3 skip, shard4 135 pass/2 skip, shard5 101 pass/4 skip, shard6 118/118. **Total 813 tests, 800 PASS, 0 FAIL, 13 SKIP.** Each shard applied/replayed migrations on its own disposable PG18 and passed local data-only restore/role/RLS checks; `aclRestorationVerified=false`, `mediaObjectBytesIncluded=false`, `productionCopy=false`.
- Additional: Agent14 source 12/12 and dedicated ephemeral Docker PostgreSQL 18 branch-grant role/FORCE-RLS/tenant/cashier 7/7 PASS; TypeScript and Vite/Fastify build PASS. Disposable Docker container was stopped. No G15 offline checkout or G16 branch UI/API activated.
- This is **QA harness closure, not proof of production identity/security rollout or full live deployment**. Live app environment has dedicated Auth Control/Session URL variables present and PG has restricted NOLOGIN groups; presence is not itself a working end-to-end login certificate.
- **Recovery code gap discovered by A00:** `scripts/cp88-r2-joined-media-restore-qa.mjs` still hard-requires `verifiedMigrationLedgerEntries===51` and `secondRunSkipped===51`. Those conditions cannot certify the current live 61-entry/065 backup or planned 65-entry/069 restored candidate. Agent13 must use an independently measured archive ledger with historical SHA checks, not simply substitute a larger literal count. No R2 restore PASS claimed.

## Pending critical release gates — A00 versus agents
| Owner | Must deliver | A00 acceptance |
| --- | --- | --- |
| Agent12 P0 | Positive real signup/login/staff/Google/password reset + multi-shop adversarial session/identity writer security and production effective grants | exact branch SHA; verify 061–064, 65 migrations + PG18 two-tenant HTTP + browser; no broader app role GRANT |
| Agent13 P0 | F6 unknown COMMIT/timeout safe recovery and fresh independently restored encrypted PG + **real private-media R2 bytes**; measured RPO/RTO/restore plan | exact combined SHA, offsite read-only privilege, restore source/target, role/ledger/media hashes, failback before Docker deploy |
| Agent06 P1 | G12 physical persistent Hold and its same-shop cashier data isolation; G10 atomic Exchange reused financial writers | only scoped-numbered migration and exact PG18/browser/CAS, no duplicate money writer; G10 remains OFF |
| Agent09-L P1 | Actual loyalty earn/redeem/fraud/refund reversal with coupon precedence and immutable PG18 | two new forward-only migrations; actual authenticated invoice/void/refund replay, two shops; posting OFF until certificate |
| Agent09-M P1 | Draft persistence is safe-off; implement verified consent/STOP, trusted provider identities, durable queue retries/webhooks and budget cap | independent writer, current runtime RI07 channels, two-shop security; sending OFF until provider credentials, consent, templates |
| Agent08 P1 | G13 manual settlement/reconciliation; original branch wrongly tries 065, now occupied by Coupon | new allocated version; immutable and exactly-once settlement, no verified gateway claim without provider |
| Agent03 P1 | Current-main guest Invoice Maker, local drafts/PDF/share | rebuild on latest React/Vite/Capacitor, no second billing backend; real browser + Android file-sharing QA |
| Agent11 P1 | Actual Pharmacy batch receipt/dispensing/return safe transaction + DGDA/legal classification | non-posting planner already integrated, full mode OFF; batch evidence, stock/refund concurrency, RLS, rights |
| Agent14 P2 | G16 real branch authorization, per-branch stock, G15 secure authenticated offline queue | read-only/ephemeral foundations integrated; all live branch/offline sale OFF |
| Agent15/16 P2/P1 | NBR VAT gap + i18n/dark/mobile/a11y gap | current-source evidence and scope-specific UI tests; no unsupported legal certification |

## Provisional A00 SQL reservation roster (NOT active migrations)
Current numbered source ends with **069**. To prevent overlapping names while agents are working, use this provisional assignment; A00 must audit exact candidate before converting a reservation to a numbered SQL file. **Do not add any of these slots to the manifest or modify production merely from this table.**
- **070**: G12 persistent Hold — Agent06, subject to same-shop cashier identity/security remediation.
- **071–072**: G11 Loyalty rewards/pricing — Agent09-L, subject to financial/RLS review.
- **073**: G11 Marketing draft/consent — Agent09-M, subject to verified RI07 identity and independent writer.
- **074**: G13 settlement/reconciliation — Agent08, replacing historic conflicting 065.
- **075**: G16 branch grants — Agent14, no activation until authenticated grant writer and two-shop proof.
- **076–078**: Pharmacy batch, dispensing and partial return — Agent11, subject to legal and financial acceptance; these are an upper-bound reservation, not permission to invent duplicate ledgers.
- **079**: G10 Exchange ledger (if required) — Agent06, only after single existing checkout/refund writer integration approved.
- Any additional schema beyond these or changed ordering is an A00-owned new reservation; no agent may independently commit a numbered SQL migration or broaden existing 061–069.

## Remaining A00 activities before production GO
1. Re-fetch latest main and agent refs; preserve unmerged dirty worktree, certify exact candidate SHA, post status to PR #30.
2. Run independent real encrypted **DB + private R2 media** paired backup/readback/restore/failback, not just local synthetic DB restore; inspect current live schema and privileges with read-only verification.
3. Validate production-size 061–069 lock/latency, role separation, invoice/refund/Coupon writer transaction boundaries, cross-shop RLS, foreign sessions and real hardware print tests separately.
4. After Agent12 and Agent13 certificates, run full no-Fail combined regression including targeted UI/Android and operator smoke before non-force main merge and controlled Docker update.
5. Do not claim manual/physical merchant UAT until owner's human team tests the deployed candidate.
