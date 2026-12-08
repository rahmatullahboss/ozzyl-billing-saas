# COM-01 — Original Owner-reviewed Receipt ↔ Plan Request Identity Binding

**8 December 2026. Status:** Security-tested immutable association. **NOT PSP-verified payment, renewal, earned commission or payout.**

## Scope
- Reuses original versioned, immutable Merchant Plan Request and owner-approved original SaaS receipt/charge certificate. No duplicate SaaS collection, bank, subscription or accounting ledger.
- Canonical forward-only SQL293 adds an immutable one-to-one association. One request, one receipt and one charge certificate can each be used at most once. Signed session of an enabled Platform Admin **and independently appointed Finance authority** are required. A different shop Owner, receipt poster, certified source owner or charge approver cannot self-bind those records.
- The trusted SQL function locks the immutable original receipt in refund-compatible order and checks exact shop, quote amount, original charge amount, date term in calendar months, source mode, certificate identity, refund absence, and settlement timestamp after the quote. Rejects invalid/missing evidence. Stable request key returns exact idempotent response; changed key, another receipt or second Plan Request using the same receipt is rejected. No direct POS/Dealer/Auth Control table DML.
- Separate SQL list shows later refund/activation flags without altering or misclassifying historical link. Refund requires independent Finance follow-up; binding never auto-reverses access.
- New Platform Subscription Dashboard Finance section has explicit plan request UUID, original receipt UUID, owner charge certificate UUID and recorded source-review reason. An operator flag COM01_MANUAL_SOURCE_BINDING_ENABLED (OFF by default) separately enables the irreversible POST; GET list is still independently Finance-gated. Loss of HTTP response permits retry of the **same** key, not new key. 360px responsive and no Paid/Approve/Payout action.
- All responses expose sourceMode OWNER_REVIEWED_PROVIDER_STATEMENT, providerAuthenticated=false, linkChangesSubscription=false, commissionPosted=false, payoutAuthorized=false. Source association does not change the old REQUESTED_UNPAID row, entitlement period, fee or ledger. It is an evidence trace only.

## QA evidence
- Real, disposable PostgreSQL18 fresh **279/279 canonical migrations apply + exact checksum replay PASS** (includes parallel GL SQL291 and SQL292). Original untrusted app and Dealer function execute denied; restricted Auth Control group permitted. No direct source-link INSERT.
- Full synthetic fixture tests compare exact source amount, shop, plan-month term and distinct actors in SQL. Upstream original receipt artifacts are created **only in isolated QA** using a synthetic superuser fixture with upstream evidence triggers bypassed; these are explicitly **not claimed to prove provider settlement or full upstream PSP acceptance**.
- Anonymous API 401, Admin without Finance rejected, Finance+Admin POST success, same request-key exact replay, different key or receipt conflict, second Plan Request attempting receipt reuse rejected, revoked Finance 403, revoked session 401, immutable UPDATE and DELETE denied. Later synthetic refund is visible in list without mutation or false automatic reversal. No activation, earned commission or payout.
- Chromium mobile 360px **3/3 PASS** including uncertain network POST with exact request key, feature OFF, invalid forged PSP verification, Finance 403, and no horizontal overflow.
- TypeScript PASS; G07/G08/G15-preserving Web/API production build PASS.

## Production boundary
- SQL + read-only Finance review can be admitted after fresh backup, migration receipts, exact base image and Compose preflight.
- **Binding POST must remain default OFF until live Finance roles, independently certified source verification, documented retention/correction process and Owner authorization are explicitly accepted.** This release does not create real test payments, publish unapproved sample package prices, extend trials or activate auto-renewal.
- Still OPEN for the full commercial program: real PSP/bank source authenticity and merchant consent; policy-approved priced entitlement activation with atomic original ledger, upgrade/downgrade/grace/reversal; Dealer earned commission and actual manual payout, QR provider, full offline cash sale exactly-once synchronization, fiscal and physical Android/printer acceptance.
