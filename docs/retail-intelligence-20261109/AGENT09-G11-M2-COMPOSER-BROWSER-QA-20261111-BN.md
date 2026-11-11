# Ozzyl Billing Agent 09 — G11 M2 Campaign Draft Composer Local QA and A00 Handoff

**Date:** 2026-11-11 Asia/Dhaka  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Current verified base main:** `6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df`  
**Source/browser code QA SHA:** `61da11a47a3995091e8106a62e5d6b9313b32c34`  
**Task branch:** `task/g11-agent09-m1-coupon-transaction-20261111`  
**State:** ISOLATED M1/M2 CANDIDATE; **NOT MERGED, NOT DEPLOYED, NO EXTERNAL SEND**.

## M2 changes and reuse

1. `shared/g11-campaign-draft.ts`: strict draft shape for `NEW_ARRIVAL | SEASONAL | BIRTHDAY`, SMS/EMAIL only, per-purpose consent scope, RI-03 customer segment and 30/60/90-day or lifetime filter, selected catalog product UUID, language, title, message, Dhaka start/end dates, BigInt BDT/poisha quote and budget bounds. Rejects missing new-arrival product, invalid times/control chars/unsupported channels. Review output ALWAYS has `previewOnly=true`, `sendingEnabled=false`, `approvalStatus=NOT_REQUESTED`, and no recipient/phone/provider credential.
2. `web/G11CampaignDraftPanel.tsx` + scoped CSS: optional OWNER-visible form. Reuses the **existing** `LanguageProvider`, `ProductImageThumbnail`, RI-03 segment enum, RI-07 channel/purpose types and `CampaignDraftPreview` aggregate contract. Supports 320px/390px responsive layouts, light/dark variables, change invalidation/cancelled preview races, estimated-vs-actual provider cost distinction, no send/approve/export control, no persistence. Product photo is through the existing catalog media endpoint, not a duplicate upload system.
3. `tests/g11-campaign-draft.test.ts`: 12 native tests for safety, exact money/time, scope and content.
4. Browser isolated harness/spec/config: 5 Chromium tests at 320/390, OWNER vs CASHIER, missing product, no external requests, stale preview discard, bilingual render.
5. Carried unchanged: `shared/g11-coupon-quote.ts` and 16 tests; `src/g11-coupon-checkout-contract.ts` and 16 synthetic tests; `shared/g11-campaign-preview.ts` and 10 unit tests.

**Caveat:** `G11CampaignDraftPanel` is **not mounted in the live app** and has no production preview transport, draft DB or promotion activation. The browser harness returns explicitly test-only synthetic counts; it is not evidence of real consented recipients. `previewTransport` is an injectable port with no production implementation. OWNER prop is **presentation only**; a future server must recheck active membership/entitlement under shop RLS before preview, mutation, or any financial action. Local in-memory state disappears on reload.

## Exact local QA evidence

Disposable, pre-existing G11 QA checkout: `/data/pos/ozzyl-billing-g11-coupon-qa-20261110` detached at the exact SHA `61da11a47a3995091e8106a62e5d6b9313b32c34`. Used a **symlink** to previously installed dependencies at `../ozzyl-billing-a00-i18n-reconcile-20261111/node_modules`; did not change any peer source/DB. First test attempt on `74fb464...` could not load `tsx` (environment setup, 0 code assertions). Dependency link resolved it. No remote/GitHub CI/Actions runs.

| Verification | Result |
|---|---|
| `node --import tsx --test tests/g11-coupon-quote.test.ts tests/g11-coupon-checkout-contract.test.ts tests/g11-campaign-preview.test.ts tests/g11-campaign-draft.test.ts` | **54 PASS, 0 FAIL, 0 SKIP** on code QA SHA; includes 4,004 quote bound scenarios |
| `npm run typecheck` | **PASS** at code QA SHA |
| `npm run build` | **PASS** at code QA SHA; existing Vite/zod annotation and large chunk advisories only |
| `npx playwright test --config browser-tests/g11-campaign-draft.config.ts` | **5/5 Chromium PASS**, no external message requests; isolated mock UI only |
| PG18 two-shop RLS and concurrency for actual coupon ledger | **NOT RUN** — real schema/adapter not yet implemented |
| Live provider webhook, STOP, real delivery and cost | **NOT RUN** — no approved sender/provider |
| Full repo native + production browser/regression and restored DB/media release gate | **NOT RUN** — no main merge/deploy authorized from partial functionality |

## 15-slice DONE/PARTIAL/OPEN

| Slice | Status | Truth / remaining acceptance |
|---|---|---|
| G11-01 | DONE (already LIVE) | Existing RI-03 segmentation, no duplicate engine |
| G11-02 | PARTIAL | Main 054 owner-recorded SMS/EMAIL; verified customer self-service, STOP/WhatsApp, 059 production migration authority gate |
| G11-03 | PARTIAL | Pure promotion/quote validation; no persisted offer lifecycle |
| G11-04 | PARTIAL | Transaction port + fake transactional tests; no PG ledger or real invoice/return integration |
| G11-05 | PARTIAL | React M2 draft composer/browser QA; not mounted, no saved server draft or approved campaign |
| G11-06 | PARTIAL | Safe aggregate preview pure helper; no server-backed frozen recipient snapshot, nonce/dedupe, complete RI-03 paging, pre-send re-check |
| G11-07 | OPEN | Official WhatsApp Business/templates/verified channel opt-in |
| G11-08 | OPEN | Bangladesh approved SMS sender/gateway/STOP |
| G11-09 | OPEN | Durable outbox, signed webhook, idempotency, real budget/kill-switch |
| G11-10 | OPEN | Immutable loyalty earn/redeem/reversal |
| G11-11 | OPEN | Tier entitlements separate from SaaS subscription |
| G11-12 | OPEN | Referral proof and abuse limits |
| G11-13 | OPEN | Quiet hours/frequency cap/automation |
| G11-14 | OPEN | Verified delivery, real provider charges and genuine conversion linkage |
| G11-15 | OPEN | Wholesale precedence/price snapshot |

**Counts: 1 DONE / 5 PARTIAL / 9 OPEN.** Counting branch code as PARTIAL never implies live availability.

## A00 next integration gate

1. Reconcile current main/branch and migration ledger first. A00's `task/a00-g11-cp86-consent-059-20261111` retains **sole ownership** of `059_marketing_consent_authority_row_locks.sql`; do not rewrite or blindly merge. Existing main has only 054/055, and 056–058 Dealer are external candidates.
2. M0: verified customer identity and channel-address proof, WHATSAPP extension in a **new nonconflicting forward migration**, immediate STOP/revoke across queue, suppression, immutable audit, no inferred opt-in.
3. M1: A00-allocated new schema for tenant-scoped offers, coupon IDs/unique usage claims, compensations and FORCE RLS. Plug the already-isolated port into the **same** invoice/payment/stock/return transaction, not a nested checkout; test cross-shop forgery, campaign/customer use-limits and 2-key concurrency with real PG18.
4. M2: server-issued OWNER-only draft save/preview, trusted catalog/media authorization, full RI-03 segment counts beyond the ordinary 50-row page, RI-07 verified per-channel/purpose consent, no customer ID/phone list in response; re-check consent and budget within future dispatcher. **Until verified direct-customer opt-in exists, eligible sending count must fail closed.**
5. M3–M5 remain OFF until official provider contracts and legal approval, staging PG18/webhook QA, paired encrypted DB/media restore, and exact combined source acceptance. A00 alone controls main merge and production deployment.

**Release decision:** HOLD. Ordinary POS invoice, stock, delivery/refund and cashier flows remain unaffected. This branch intentionally creates no public route, database migration, sender, invoice mutation, messaging queue or production rollout.
