# POS-SMS-04 — End-to-End Sandbox Integration, A00 Handoff

Date: 2026-11-16
Repository: rahmatullahboss/ozzyl-billing-saas
Issue: #48
Branch: task/pos-sms-04-e2e-20261116
Source baseline: integration/a00-electronics-showroom-20261116 @ 44d1621d92f3fd9a98f0026da96c61801f163205
Earlier SMS foundation: task/pos-sms-04-transactional-20261116 @ e010c5e705fc797031d645af4bbcd2e8a2023031

## Decision

**A00 REVIEW / ISOLATED PG18 QA PASS. No live provider GO.**
The SMS outbox, canonical checkout/collection hooks, EMI due scan, non-revoking digital invoice link issuance, restricted-writer contract and owner SMS UI are integrated on this **isolated candidate branch**, NOT on main or production.
Existing G11 promotional campaigns were NOT reused as a transactional sender. No independent SMS engine was created.
NO real SMS messages, cloud deployment, production migration, cron installation, production credentials or account activation occurred.

## Source changes for A00 to review

- src/app.ts: quick posted bill enqueues SALE_CONFIRMED in canonical transaction when OZZYL_POS_SMS_OUTBOX_ENABLED=true; opt-in owner API registration through dedicated admin writer.
- src/order-delivery-routes.ts: tracked order sale and collection enqueue inside existing idempotent canonical transactions; no second invoice/payment/stock writer.
- src/showroom-emi-routes.ts: installment collection enqueues receipt plus verified settlement event in original collection transaction.
- src/pos-transactional-sms.ts: reused existing SMS foundation, added the shared post-collection notification orchestration; rejects internal EXCHANGE_CREDIT as external receipt; rechecks authoritative EMI reconciliation for completion. Existing bounded leases, retry, scheduling and receipt dedupe preserved.
- src/customer-invoice-routes.ts: independent 256-bit viewer token issue method for a transaction; plaintext URL only in memory. A new link does NOT revoke previous valid links; explicit revoke still closes all. Manual issue uses actual authorized actor identity.
- sql/candidates/pos_sms_04_share_links_nonrevoking_UNNUMBERED.sql: forward-only drop of 088's one-active-link index; retained unique token hash; active-link lookup index.
- sql/candidates/pos_sms_04_forward_only_UNNUMBERED.sql: shop-scoped durable schema with unique provider-account binding, evidence, audit, limits and FORCE RLS.
- sql/candidates/pos_sms_04_restricted_roles_UNNUMBERED.sql: A00/operator review only. Two NOLOGIN roles with minimum column grants. These are CLUSTER-WIDE ROLE operations, so the disposable database test **intentionally did not apply them**. Do not install unreviewed roles or turn them into LOGIN credentials automatically.
- src/pos-sms-write-db.ts: separate dispatcher/admin DSN, explicit login identity and least privilege checks, no fallback to ozzyl_app, owner role or G11 marketing credentials; shop-local transactions, bounded DB timeouts and uncertain-COMMIT stop.
- scripts/pos-sms-schedule-once.ts: bounded single-shop scheduler entrypoint, explicitly gated, uses existing EMI reconciliation and PostgreSQL outbox, safe on repeated execution; no new timer, installed cron, provider activation or automatic service startup.
- scripts/pos-sms-sandbox-dispatch-once.ts: fake provider only; NODE_ENV=test + POS_SMS_SANDBOX=YES. No external transport.
- src/pos-sms-provider-callback-routes.ts: requires a separately trusted provider-specific cryptographic verifier injected by A00; raw-body bound receipt, timestamp validation, shop/account matching, signed persistence. **Not registered by default.**
- src/pos-sms-sandbox-signature.ts: sandbox-only HMAC verifier for tests; NOT a claim about any real Bangladeshi gateway.
- web/TransactionalSmsPanel.tsx + web/ShowroomEmiDashboard.tsx: optional, owner-only Bengali/English SMS settings, unknown-vs-verified cost, failures, resend and EMI history inside EXISTING Web/Capacitor app. Feature gate off by default.
- web/order-delivery-api.ts: minimal existing authenticated client change to support PUT settings.
- Focused tests for customer link lifecycle, provider signature/replay, repeated scheduler, worker risk, real PG18 migration/RLS and Fastify tracked sale/payment/EMI.

## Verified local QA

Executed only in an independent worktree (ozzyl-pos-sms-04-e2e-qa); never altered A00's existing workspace.

| Command / category | Result | Evidence |
| --- | --- | --- |
| npm run typecheck | PASS | Full app React/Fastify TS |
| npm run build | PASS | Full Vite + esbuild API build. Existing non-fatal chunksize and zod comment warnings only |
| 6 focused unit/contract suites | **40 PASS / 0 FAIL** | SMS policy, fake worker/timeout, sandbox signed webhook, customer public invoice lifecycle, EMI schedule reconciliation |
| POS_SMS_PG_TEST=YES node --import tsx --test tests/pos-sms-e2e-pg.test.ts | **1 PASS / 0 FAIL** | Fresh local PG18 database: canonical migrations; candidate SMS schema; FORCE RLS; app role cannot UPDATE Delivered or forge provider receipts; linked invoice issue/reissue; duplicate due scan |
| Embedded real Fastify PG18 smoke from preceding test | **PASS** | Authenticated tracked order checkout, payment replay, EMI creation & settlement, unique transactional outbox events, no due when settled |
| Native PG18 race/worker crash tests in same preceding test | **PASS** | Two concurrent due scheduler calls insert only one new due event; expired lease goes UNKNOWN_ACCEPTANCE; restart does not duplicate |
| Callback signed fake provider | **3 PASS** (included in 40) | Wrong signature, stale timestamp, unbound account and duplicate signed DELIVERED |
| Actual licensed SMS gateway callbacks, sender approval, real delivery and tariff reconciliation | **SKIP — external credentials/contract unavailable** | No real HTTP provider send |
| Independent restricted-login role permissions from own DSNs | **SKIP — operator setup required** | Role migration is unnumbered and must be approved cluster-wide |
| Real scheduled-job installation, browser/mobile device flow | **SKIP — A00 operator/UAT stage** | Scripts and UI prepared but no live scheduler or Android APK release |
| Main merge, production deployment, live SQL migrations | **NOT DONE** | A00 only |

All generated test users/shops/invoices use synthetic disposable records. The PostgreSQL test refuses anything except 127.0.0.1:55492/ozzyl_billing, creates a uniquely named temporary database and drops it afterward.

## Safe source/migration integration order

1. Refresh and confirm canonical main SHA; compare this candidate against the reviewed A00 branch, preserve every concurrent change. Do not replace A00's live main or staged branch without diff review.
2. Confirm numbered 087_showroom_emi.sql and 088_customer_invoice_shares.sql already accepted. A00 must allocate unique forward-only numbers/checksums for **non-revoking share index first**, then **SMS outbox schema**, then **restricted role grant contract**. Existing 087/088 historical checksums MUST NOT change.
3. Independently review and provision the two NOLOGIN roles. Only an approved operator may configure LOGIN credentials with limited grants. Check role's effective RLS on all new AND canonical referenced tables. Never grant global invoice/payment/refund/stock or G11 Finance mutations. Verify shop-specific negative paths.
4. Re-run PG18 disposable exact combined-SHA smoke, runtime permission and migration replay. Verify power-loss/unknown acknowledgment can never trigger a duplicate.
5. Keep all feature flags OFF in production. A00 owns app registration, cron wiring, release approvals, backup/recovery gates, rollout and Android build/test.

## Configuration contract

All values OFF or unavailable by default. No actual gateway credentials or identifiers are stored in source.

| Setting | Purpose / restriction |
| --- | --- |
| OZZYL_POS_SMS_OUTBOX_ENABLED | Enable canonical invoice/collection outbox hooks ONLY after numbered SMS SQL + consumer/consent acceptance |
| OZZYL_POS_SMS_ADMIN_API_ENABLED | Opt-in owner settings/failed/history APIs; requires dedicated SMS admin writer |
| VITE_POS_SMS_ADMIN_UI_ENABLED | Opt-in existing EMI dashboard SMS panel; not an Android-native fork |
| OZZYL_POS_SMS_SCHEDULER_ENABLED + POS_SMS_SCHEDULER_SHOP_ID | Explicit tenant-local durable scan; A00 must schedule using existing operator-managed cron runner. Repeated daily scans are deduped |
| POS_SMS_PHONE_HMAC_KEY | 32+ byte backend HMAC key for recipient snapshots; never log. Plan rotation/drain of queued HMAC hashes |
| POS_SMS_DISPATCH_DATABASE_URL | Dedicated restricted ozzyl_pos_sms_dispatcher LOGIN, same approved PG host/db as app, distinct from owner/app |
| POS_SMS_ADMIN_DATABASE_URL | Dedicated restricted ozzyl_pos_sms_admin LOGIN for safe preferences and audited owner resend |
| NODE_ENV=test + POS_SMS_SANDBOX=YES | Both required for fake dispatch and fake HMAC callback; never use real destination or provider |
| pos_sms_settings.enabled / approved provider & sender fields | Controlled per shop by independent operator, disabled by default; owner API cannot self-approve |
| language / template_overrides | bn/en with approved, bounded placeholder set; no promotional marketing in the same event path |
| early_3_days, early_1_day, overdue_enabled | Optional, disabled by default |
| max_per_hour, max_per_day, monthly_cost_cap_minor | Tenant caps; zero cost cap blocks sending. Missing verified cost is UNKNOWN, never represented as zero |
| pos_sms_suppressions | Customer-specific transactional consent evidence; absent or revoked consent blocks sending; G11 marketing consent not interchangeable |

## External gateway activation details REQUIRED

Before any real adapter can be implemented and approved, A00/operator must collect ALL of:

1. Exact gateway legal/provider name, merchant account/contract ID, API documentation and official supported HTTPS send endpoint; sandbox endpoint and allowed IP ranges if relevant.
2. Approved and registered sender name/number, the shop(s) authorized for that sender, and written approval/time of activation.
3. Per-shop credentials/API authentication method; secure secret storage/rotation, environment mapping, unique account -> one shop binding, and revoke capability.
4. Vendor documented idempotency header, request/response schema, provider message ID, accepted versus delivered versus failed definitions and unknown-response reconciliation process.
5. Vendor documented signed delivery callback: signature algorithm, raw payload and exact headers, signed timestamp window, event uniqueness/replay, account identity, retry behavior and receipt audit.
6. Pricing for Bangla Unicode SMS: encoding, per-segment calculation, sender tariffs, taxes/fees, cost/quantity reservation, provider bill reconciliation and cost-limit policy. Unknown cost must not be fabricated.
7. Bangladesh-specific customer notification permissions, opt-in wording/evidence, STOP/suppression workflow, privacy/data-retention policy and authorized overdue-reminder policy.
8. Gateway owner approval and an explicit per-shop activation action after A00's security/PG/UAT certification. No silent activation from a test env, template selection or an owner settings update.

**Current provider adapter status:** no concrete real-provider adapter because none of these provider details were supplied. The callback is an unregistered cryptographic contract; sandbox HMAC is intentionally not a real vendor protocol. Real delivery status CANNOT be asserted today.

## Remaining A00 acceptance / SKIP

- [ ] Number and review migrations and restricted role credentials; certify minimum grants + FORCE RLS for the actual deployed role.
- [ ] Register the operator-managed durable scheduled job for each approved shop, with monitoring that does not conflate a queued SMS with delivered.
- [ ] Implement the REAL provider-specific adapter and signed delivery-verifier according to independently supplied provider documentation. Enable callback only after approved CSRF exemption and account binding; no generic unverified callback accepted.
- [ ] Test live-provider sandbox including idempotency, ambiguity recovery, Unicode segmentation price, low-balance/rate limits and signed cost reconciliation.
- [ ] Run actual desktop/mobile Chromium and Capacitor Android SMS owner UI flows, use A00 combined exact SHA and independent QA.
- [ ] Verify operator backup/recovery freshness and production schema history before any cutover; SMS stays OFF and A00 retains main merge/release authority.

## A00 continuation: reviewed NOLOGIN role migration 092 (2026-11-16)

The A00 release candidate now contains forward-only `092_pos_sms_restricted_roles.sql`, replacing the earlier **unapplied** unnumbered role candidate for release sequencing. The revised grant model denies raw global `shops`/`memberships` SELECT to SMS-only roles; `pos_sms_shop_identity` and `pos_sms_owner_membership` are security-barrier views restricted by `app.shop_id`. Dedicated roles are created NOLOGIN with no password and no provider account. Existing `ozzyl_app` billing and authentication grants are unchanged.

Disposable PostgreSQL 18 exact-source verification: 78 migration bootstrap/replay and checksum PASS; role attributes and effective ACL denials PASS; real restricted-role shop A/B isolation PASS; 29 SMS/invoice contract tests and 23 migration/history tests PASS; POS-SMS real PG18 outbox/dedupe/reissue PASS. Source is a **candidate only**. An authorized operator must separately approve restricted LOGIN credentials, controlled provider activation and real gateway/physical-device acceptance; feature flags remain OFF. A successful role migration does not approve live SMS sending.

## No-go safeguards

- No active fake or real SMS gateway in normal POS startup; no network send was made by this work.
- POS-SMS transaction purpose remains entirely separate from G11 promotional consent/campaigns.
- Unknown provider acceptance is quarantined and not retried blindly; delivery requires a matched signed provider receipt.
- Settled, voided, cancelled, refunded, returned, unconsented, changed-phone, invalid invoice and old-revision EMI reminders are blocked by current evidence checks.
- Existing valid digital invoice links survive independent reissue until their own TTL or explicit revocation.
- Main, production services, live customer data and existing cron were not changed.

**Decision: A00 may source-review this candidate. No real provider release GO without external approvals, role permission proof, and A00-owned live change gates.**
