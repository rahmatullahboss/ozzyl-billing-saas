# G11 — Customer Marketing, Promotions, Coupon & Loyalty Implementation Gap

**Last checked:** 2026-11-10 (Asia/Dhaka) · **Repository source:** main@67e2c54fdd220a6ae2db4358da57bc76821010f0

**Product policy:** এটি Main Billing-এর বাইরে স্বতন্ত্র, per-shop, OWNER-controlled optional module। Marketing OFF/বিভ্রাট হলে Invoice, Stock, Cash, Return, Supplier Payable, Customer Management ও ordinary Billing চলবে। অন্য দোকানের customer list বা consent কোনোভাবে reuse করা যাবে না।

## 1. Actual feature availability / proof

- **Live today:** customer name/phone/address, search/archive, individual purchase and financial history, ordinary manually-entered billing discount. These are *prerequisites*, not marketing campaigns or loyalty.
- **RI-03 Customer Intelligence:** Owner-only read-only Repeat/One-time/Top/Zero-purchase analysis **LIVE in production** from main@e965e93 / Docker `ri02-ri03-e965e93` on 2026-11-10; this does NOT grant messaging eligibility or make a marketing campaign audience.
- **RI-07 Marketing Consent:** code-only task/ri07-marketing-consent-core-20261110. SMS/EMAIL per-purpose affirmative opt-in/revoke logic and unregistered API/UI only. No PostgreSQL event schema, no real provider, no WhatsApp scope, no send function, no production release.
- **Not live:** WhatsApp/SMS mass campaign, promotional broadcast, coupon issuance/redemption, loyalty points, membership rewards, referral bonuses, marketing schedule/automation, campaign delivery analytics or wholesale pricing tiers.

**Do not misinterpret a customer mobile number as channel consent.** Even a merchant's “send to all” must resolve to **all eligible, consented, non-archived, non-suppressed customers for that channel and purpose**, not all contacts imported from past invoices.

## 2. Gap register G11 expansion (15 measurable slices)

| ID | Priority | Feature & acceptance contract | Evidence status 2026-11-10 |
|---|---|---|---|
| G11-01 | P0 | Owner-only repeat, one-time, top spend, zero-purchase and optional 30/60/90-day customer groups; exclude archived/invalid financial events | **LIVE: RI-03 read-only Owner Intelligence**, 2026-11-10; archived buyers flagged; outbound audience gating NOT DONE |
| G11-02 | P0 | Per-shop, customer + channel + purpose immutable positive consent, revocation/UNSUBSCRIBE; safe outbound eligibility, audit, WhatsApp scope | **NOT LIVE:** RI-07 SMS/EMAIL core + unnumbered PG18 schema candidate in integration/g11-ri07-consent-storage-20261110, 15/15 core+schema tests and 1 Chrome PASS; real repository, verified customer, numbered migration, WhatsApp policy NOT DONE |
| G11-03 | P0 | Promotion rules: product/category/season, expiry, min basket, single/stacking policy, margin-safe bounds, Owner permissions | NOT STARTED |
| G11-04 | P0 | Coupon/offer code lifecycle: unique scope, one-time/usage limits, exact poisha discount, transactional checkout redemption, void/return reversal, concurrency, audit | Quote-only pricing helper coded/tested 16/16 on task/g11-coupon-quote-contract-20261110 (2ffb434); **redemption/schema/checkout NOT STARTED; NOT LIVE** |
| G11-05 | P0 | Campaign composer: new product/image/detail/link, seasonal/birthday template, offer dates, language, test preview, draft/approval | NOT STARTED |
| G11-06 | P0 | Frozen eligible audience snapshot and recipient preview; per-shop dedupe, consent re-check before sending; no raw customer export | NOT STARTED |
| G11-07 | P0 | Official WhatsApp Business integration: authenticated shop/provider credentials, approved marketing templates, delivery status and suppression; no unofficial personal-account blast | NOT STARTED |
| G11-08 | P0 | Bangladesh-compatible SMS gateway: registered sender/verified route, encoding-length/cost preview, recipient normalization, unsubscribe | NOT STARTED |
| G11-09 | P0 | Durable campaign outbox/queue, sending schedule, idempotency, throttling, budget cap, retry, terminal delivery/failure events, webhook verification | NOT STARTED |
| G11-10 | P1 | Loyalty points: earn/redeem/expiry, immutable per-shop/customer ledger; refunds/voids adjust original points, no fake cash | NOT STARTED |
| G11-11 | P1 | Customer membership tiers (Silver/Gold/VIP) and per-tier prices/benefits; not Ozzyl Billing SaaS subscription | NOT STARTED |
| G11-12 | P2 | Referral tracking and rewards: one claim per qualifying new buyer, fraud/duplicate self-referral controls | NOT STARTED |
| G11-13 | P1 | Automations: new arrivals, season start, birthday, inactive buyer, back in stock; frequency cap, quiet hours, pause/kill switch | NOT STARTED |
| G11-14 | P1 | Campaign reporting: eligible/suppressed/delivered/failed, actual provider charge, coupon redemption and attributed invoices; no fabricated conversion | NOT STARTED |
| G11-15 | P1 | Wholesale/customer-group price tiers, explicit precedence against coupons, cash price and existing bargaining discount | NOT STARTED |

**G11 current status (2026-11-10 after RI-03 release): 1/15 core feature LIVE** (G11-01 read-only segmentation); **2/15 partially in code/QA, NOT LIVE** (G11-02 RI-07 consent and G11-04 coupon quote), **12/15 not started**. Coupon redemption, campaign sending, loyalty and membership remain unimplemented. Earlier audit before coupon coding recorded 2/15. This is an *item count*, not a percentage of effort or completion time.

## 3. Implementation sequence (independent release gates)

**Wave M0 — prerequisite:** A00 reconciles latest main and RI-03/RI-07 branches. First ship only owner read-only Customer Intelligence; then audited consent PostgreSQL schema + real verified direct customer permission path + revoke/unsubscribe. Add WhatsApp to channel scope with provider-specific proof. If verified consent is unavailable, no outbound sends. Do not allocate SQL numbers until latest main and Dealer 040–053 candidate namespace are resolved.

**Wave M1 — coupons without messaging:** Immutable Offer and Coupon rules, checkout atomic usage; promotional codes in bill, expiration/max-use/one-per-customer enforcement, refund rollback, discount precedence. No invoice-post or stock/money effect except authorized discount already validated during checkout. Owner can configure offers independently of gateway connectivity.

**Wave M2 — campaign draft/preview:** New product/seasonal template, product image/details, customer segment counts, estimate recipient counts, send-cost projection, budget and message body; UI cannot actually send while sender is OFF. Never attach other-shop PII.

**Wave M3 — outbound channels:** Integrate approved WhatsApp Business provider and SMS provider behind independent per-shop opt-in toggles. Provider credentials server-only. Signed webhook authentication, safe retry/backoff, per-message and monthly spend ceilings, duplicate command protection, STOP and suppression, delivery evidence. Template/marketing message restrictions must be reviewed against current provider policies before activation.

**Wave M4 — loyalty, memberships, referrals and wholesale:** Add separate points ledger and membership/referral data, exact-poisha and reversal tests. Wholesale negotiated pricing never silently stacks with coupon/bargaining price; tier membership stays separate from shop SaaS subscription.

**Wave M5 — automation & reporting:** New item/season triggers, back-in-stock, birthday/last-purchase segments, notification fatigue controls, response/coupon conversion attribution and accurate revenue/campaign cost. OFF by default until merchant opts in.

## 4. Security & operating invariants

1. **No effect on normal billing:** all campaign/sender failures are async/non-blocking. Price calculation and coupon redemption are within the existing bill transaction and must fail safely *without* a half-posted invoice.
2. **Tenancy:** shop_id-scoped composite foreign keys, enforced PostgreSQL FORCE RLS, non-superuser runtime grants, transactional OWNER revalidation, immutable financial and consent events. No client-declared shop/consent authority.
3. **Permission:** owner-controlled provider, sender and campaign budgets; cashier cannot send, export recipient list, or alter reward balance by default.
4. **Consent:** separate WhatsApp/SMS/email permissions and promotional purpose; verified affirmative opt-in, reversible revocation/STOP, archive = OFF, DND/suppression review, retention and privacy notices. Historical phone alone is NOT consent.
5. **Outbox and cost:** no blasting entire database from HTTP request; preview -> confirm -> controlled queue -> delivery evidence, small batches, idempotency at recipient/template level, quota, anti-abuse and kill switch. Provider acceptance ≠ delivered ≠ sale.
6. **Coupons:** validate server-side under invoice transaction and row locks, exact integer-poisha amounts, expiry in Asia/Dhaka, max uses per campaign/customer, fraud and concurrent redemption, returned items and refund/void compensation, explicit stacking with bargaining and membership benefits.
7. **SaaS vs customer membership:** customer Silver/Gold/VIP and shop's paid SaaS entitlement are independent ledger/authorization domains. No automatic dealer commission/payout.
8. **Provider activation:** approved official WhatsApp business account/templates and verified SMS gateway/sender with owner provider-billing authorization. Do not invent legal approval, fees, sender identity, delivery success, or phone opt-in.

## 5. Test/acceptance checklist

- Real disposable PostgreSQL 18 with 2 shops, archived users, cross-shop RLS/foreign keys, concurrent coupon double redemption, one-coupon one-use, immutable audit, refund/void reversal; migration/replay and restored-production-copy test for any schema changes.
- Fake provider in tests only: send succeeds, rate limited, timeout, 429, rejected template, replay webhook, wrong tenant, unknown consent, revoke between queue and sending; no message must escape when disabled.
- Browser 390/1024/1440, role 401/403, disabled send previews, customer segment accuracy and no page/checkout performance regression.
- Real provider testing in separately authorized sandbox with **only explicitly opted-in test recipients**; verify signed delivery callbacks, billing charges, owner account permissions and STOP compliance before rollout.
- Full native/browser regression, financial migration/checksum freeze, backup + encrypted PostgreSQL and private-media restored-copy rehearsal, staging/safe release, live 401/403 and health.
- Record PASS/FAIL/SKIP separately, and preserve the current POS 039 / 035 migration ledger on production until reviewed new SQL is ready.

## 6. Next coding work (M0)

**Next A00 task:** RI-03 is deployed; finish RI-07 PostgreSQL repository, verified direct-customer authority/opt-out and tenant safety; reconcile migration numbering with Dealer before registering the unnumbered PG18 schema.  Separately review [G11 coupon quote code handoff](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/task/g11-coupon-quote-contract-20261110/docs/retail-intelligence-20261109/g11-coupon-quote-handoff-20261110.md); quoteOnly=true is not coupon redemption. **No campaign sender, coupon posting or migration number may be activated just because these planning documents are merged.** Keep G11 default OFF and all existing Billing/Stock/Refund flows independent.

Reference: docs/73-UNIVERSAL-RETAIL-GAP-MASTER-20261109-BN.md (G11), docs/78-UNIVERSAL-RETAIL-GAP-CHECKPOINT-20261109-BN.md, RI-03 / RI-07 handoff branches.

**2026-11-10 software checkpoint:** RI-02 and RI-03 were deployed in image `ozzyl-billing:ri02-ri03-e965e93` after exact-SHA QA (366 Native PASS, 7 SKIP; 83 Browser PASS, 1 SKIP; 35/35 migration/replay). Live health, authorization 401, unchanged SQL ledger and postdeploy R2 DB+media restore PASS. [RI-07 schema candidate and isolated QA report](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/integration/g11-ri07-consent-storage-20261110/docs/retail-intelligence-20261109/32-A00-G11-RI07-CONSENT-CORE-PG18-SCHEMA-QA-20261110-BN.md) is **not registered or live**. No customer marketing message has been sent.
