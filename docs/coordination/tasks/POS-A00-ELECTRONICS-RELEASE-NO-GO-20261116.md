# A00 Electronics Showroom — Release Candidate / NO-GO (2026-11-16)

## Source lineage
- Original canonical input: origin/main `31d8e757a5f545039977db9cd517b646f4298dfc`.
- Refreshed against later canonical main `58977612` by a separate, clean non-force merge. The refreshed main adds 34 commits in unrelated G11/MUS/G16 pure modules; no historical SQL or electronics transaction-writer conflicts.
- Reviewed A00 `44d1621d92f3fd9a98f0026da96c61801f163205`.
- Full-shop EMI report `e8fba9a6ad506d6ab9d2d8e421554703f3a29fd6`.
- Serial P0 `efea7fcf7a1ca9057eacf505a4c0129212315903`.
- SMS E2E sandbox `5fdd85559738cc58874f5f3516940c8b9fc7f1db`.
- Customer EMI/Digital Invoice `3814fb805b4625048434065254aeaef96838f71b`.
- Independent PG18 + Chromium QA `fcb9dd31871ddab2309c69f17c3a4e73ed64d179`.
- Only one content conflict, `web/TrackedOrders.tsx`: preserve serial selector and link controls.

## Corrections from independent QA
- Fix EMI keyset cursor loss of PostgreSQL microseconds; JavaScript Date silently skipped same-transaction plans. Use exact `created_at::text`.
- Preserve 390px/UI assertions despite newly added historical schedule tables by scoping test selector to the active schedule.
- Forward-only numbered additions: `089_electronics_serial.sql`, `090_customer_invoice_nonrevoking_links.sql`, `091_pos_transactional_sms.sql`. Historical `001–088` contents left untouched.
- Update tests to pin immutable historical migration prefixes while allowing reviewed additive migrations.

## A00 continuation — SMS restricted-role security closure (2026-11-16)
- Allocated forward-only **092_pos_sms_restricted_roles.sql** after 091; migrations 001–091 and their checksums remain unchanged. The role migration creates **NOLOGIN, NOINHERIT** SMS admin/dispatcher privilege groups, no provider secrets, no LOGIN credentials, and no live sending.
- Removed dangerous broad global-control-table access: restricted roles have **no raw SELECT** on unprotected global `shops`/`memberships`. Security-barrier `pos_sms_shop_identity` and `pos_sms_owner_membership` views enforce the transaction-local `app.shop_id` bound. The existing SMS customer-lookup and owner recheck use those views; no duplicate business writer.
- Actual disposable PostgreSQL 18 test: **78/78 schema migrations from scratch, 78/78 checksum replay, NOLOGIN attributes, ACL denials, shop A/B views and FORCE RLS PASS**. POS-SMS PG18 outbox/dedupe/reissue acceptance **1/1 PASS**, TypeScript **PASS**, targeted SMS/customer-invoice contracts **29/29 PASS**, historical manifest/readiness contracts **23/23 PASS**.
- Role activation is **still blocked**: operator must separately authorize and configure secure dedicated LOGIN credentials; no real provider adapter, approved sender, live callback, physical hardware or customer UAT exists. The authoritative production ledger remains **72** until a separately approved live migration. This continuation **does not certify deployment**.

## Independently executed, isolated/local
- PG18.6 full 77-file bootstrap, SHA256 ledger validation and no-op replay: PASS.
- PG18.6 serial canonical GRN/sale/delivery/returns, stock conservation, provenance, RLS: PASS.
- PG18.6 SMS outbox, invoice link reissue, EMI scheduler dedupe, RLS, no external send: PASS.
- Chromium real Fastify/PG18 E06: 11/11 PASS. 1,002 EMI plans reported without clipping; report API 4,598 ms. Desktop sale, collection, 390px mobile dashboard, secure public invoice/revoke and owner/shop isolation passed.
- Focused unit tests: 68/68 PASS.
- Additional Playwright (mocked service browser tests): serial 3/3, EMI customer 3/3, Digital Invoice 3/3 PASS.
- Ops safety tests: 18/18 PASS. Android package preflight/Capacitor Doctor: PASS after assets sync.
- After latest `main` refresh: strict TypeScript check PASS, Web/API build PASS, 52/52 G11/MUS/G16 pure regression tests PASS. These additional source files do not modify electronics migrations.
- Latest combined source (`5082360434384bea1215440aab2a501a4cce085b`) was independently rechecked in a newly started, isolated **in-memory** PG18 container bound to `127.0.0.1:55492`: full 087–091 replay/checksum/RLS PASS; real serial GRN/checkout/handover/returns PASS; SMS outbox/no-live-send/RLS PASS; E06 real PG18+Chromium **11/11 PASS**. **1,002 plans** reported `ALL_PLANS` / `partial=false` in **4,163 ms**; Web billing/collection, 390px view, public invoice/revoke and cross-shop denial also passed. Only the synthetic base database remained; the container was stopped after testing. No production database/container was touched.
- An initial unprovisioned `npm test` run reported **953 PASS, 5 FAIL, 54 SKIP** (1,012 reported). Its five failures were environment-related: missing dedicated Auth Control writer, incomplete shared QA database, and missing dedicated Order Credit port `55502`. **All five previously failing test cases were later rerun and PASS** with the project's existing isolated Retail runner and genuine restricted auth/session roles: shard 3 **166 PASS / 0 FAIL / 4 SKIP**; shard 4 **187 PASS / 0 FAIL / 1 SKIP**; shard 5 **155 PASS / 0 FAIL / 2 SKIP**. Test-assertion total **508 PASS / 0 FAIL / 7 SKIP**. Runner-level completion is **FAIL/SKIP**: its separate, redundant restore-helper requires the stopped named `ozzyl-billing-local-postgres-1` container rather than the disposable in-memory PG instance. Earlier unsharded serial run also timed out at 110 seconds. Do not falsely claim the entire runner was green.
- Android on the exact merged source: Capacitor sync and package preflight PASS; offline Gradle `:app:assembleDebug` PASS (112 tasks, synthetic debug APK only); emulator `emulator-5560` launched and **6/6 native instrumentation PASS** (cookie persistence, real native HTTPS session transport, private-cache PDF Share URI, camera layout, visible login WebView). Android → isolated real Fastify/PG18 QA **PASS**, 2/2 instrumentation, 3 verified synthetic users, 2 shops, 3 posted invoices, idempotency and tenant/cashier boundaries. **NOT tested:** real handheld barcode scanner, Bluetooth/USB thermal printer, signed release AAB/APK or production credentials.

## Release controls
- PostgreSQL and web source integration is a **candidate only**. No production migration, deployment, main merge, or live activation.
- Runtime flags default OFF: `OZZYL_SHOWROOM_EMI_ENABLED`, `OZZYL_CUSTOMER_INVOICE_ENABLED`, `OZZYL_ELECTRONICS_SERIAL_ENABLED`, `OZZYL_POS_SMS_OUTBOX_ENABLED`, customer/EMI/SMS UI opt-in flags.
- SMS dispatcher/admin restricted NOLOGIN role/grant migration 092 is now numbered and independently tested on disposable PG18; operator LOGIN/credential and production privilege review remain HOLD. Provider callback route is intentionally not mounted; provider credentials, signing, approved consent/templates and live send remain HOLD.
- The **authoritative production cron** was located read-only at `/data/pos/ozzyl-billing-release-a00-20261114-57645113`. Its `logs/offsite-backup.log` contains the most recent **2026-11-16 03:25:02 UTC** successful encrypted PostgreSQL R2 checksum/download + isolated restore, paired with **03:25:24 UTC** private-media R2 checksum and isolated media restore (`independentDbAndMediaRestorePass=true`, hashes structurally verified). The watchdog's freshness evaluator reports **HEALTHY** when media is required; no backup or restore was manually executed. The first inspected *development checkout* log was empty and was correctly disregarded as non-authoritative.
- Production PostgreSQL 18.6 migration ledger was inspected **read-only**: **72 applied**, last `086_auth_session_delete_lockdown.sql`. Comparing all 72 recorded SHA256 checksums to the exact release candidate SQL gave **0 mismatches, 0 unknown filenames, valid manifest prefix**. `087–092` are unapplied on production. Production-specific lock/DDL window, operator approval and post-deploy acceptance are still required before applying them.
- Serial-linked G10 exchange and real Android hardware/printer/UAT require explicit final acceptance. Verify ordinary POS and full-shop reporting performance under production-like 1,000–2,000+ plans before approval.

## Final A00 release matrix

| Required field | Verified value |
| --- | --- |
| Integration branch | `integration/a00-electronics-release-20261116`, pushed non-force to origin |
| Exact executable-source certification SHA | `5082360434384bea1215440aab2a501a4cce085b` (subsequent commits only update this report) |
| Canonical upstream | `58977612` incorporated; latest inspected `origin/main` remains independent |
| Main merge SHA | **NONE** — main intentionally unchanged by Electronics A00 |
| Migration | 78/78 disposable PG18 replay/checksum/RLS/role-denial PASS; production 72/72 historical checksums match; 087–092 not applied live |
| Feature state | EMI API/UI OFF; serial/warranty OFF; Digital Invoice API/UI OFF; transactional SMS outbox/scheduler/callback/live provider OFF; G10 serial exchange OFF |
| Deployment | **NOT DEPLOYED**; no live schema/cron/provider changes |
| Report test | Whole shop 1,002 plans exact, `ALL_PLANS`, `partial=false`, ~4.2 s in local acceptance |
| Security | Two-shop RLS, owner/cashier denial, invoice bearer revoke/expiry, serial physical provenance, payment/return conservation and SMS dedupe passed scoped tests |
| Native | Debug build + 6/6 emulator instrumentation + isolated Fastify/PG18 authenticated QA PASS; physical scanner/printer and signed release SKIP |
| Ops | Current automatic encrypted DB+private-media R2 paired backup & isolated restore evidence PASS; preproduction schema history read-only PASS |
| Human UAT | Internal synthetic Web/Android readiness PASS; **external merchant hardware/real-device UAT NOT READY** |
| External dependencies | Approved SMS provider and tariff/Unicode/callback contract, consent/sender, restricted SMS LOGIN credentials/permission activation, physical printer/scanner verification, G10 exchange release gate |

**Decision: NO-GO for main merge, production deployment and human merchant UAT release.** Keep this reviewed source on the pushed isolated release-candidate branch until the remaining source/operational acceptance gates pass. No force push, no live SMS send, no silent activation.
