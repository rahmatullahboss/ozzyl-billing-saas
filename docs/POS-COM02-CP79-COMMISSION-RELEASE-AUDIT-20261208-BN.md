# COM-02 CP79 — Commission release blocker audit

**8 December 2026 · Read-only source diagnostics; no payable, settlement or payout.**

## Existing source reused
- CP68 owner-reviewed internal `saas_manual_collection_receipts`, CP69 original receipt refunds, CP70 subscription entitlement activation and CP66 signed Dealership contract/territory attribution at real owner-reviewed settlement time.
- Existing CP73 `listNetCommissionReadiness` SQL. The new audit delegates to it, adding no new finance table, receipt writer, currency balance or policy version.
- Existing `controlTx` requires the restricted Dealer DB role and independently locked authenticated Platform Admin. The audit also requires `manual_saas_lock_finance_actor`, so an ordinary Admin has no Finance read authority by default.

## Implementation
- `GET /api/platform/dealer-commission-release-audit?limit=20&cursor=<uuid>` is a bounded, no-cache read. This endpoint runs **only** when `DEALER_PLATFORM_ENABLED=true`, an independent Dealer DB credential exists, and `DEALER_COMMISSION_AUDIT_ENABLED=true` was explicitly configured by the operator. It does not turn on earlier CP63–CP78 writer workflows.
- For each internally owner-certified SaaS receipt the service reports exact gross/refund/net amounts, nominal contractual commission floor, current-match attribution and exact reason codes:
  - Provider-authenticated settlement still absent (**mandatory**).
  - Independently approved signed policy+rounding snapshot still absent (**mandatory**).
  - Missing subscription activation evidence.
  - Missing signed attribution/legacy eligibility preview.
  - Attribution invalid at true reviewed settlement time.
  - Refund still needs policy/reversal review.
  - Full refund makes net money zero.
- Every row must return `BLOCKED_NOT_EARNED`, `providerAuthenticated:false`, `earningPosted:false`, `payoutAuthorized:false`. The API contains no PSP credentials, receipt images or PII bank details.
- A new responsive 360px Finance-only review section reuses the existing Dealer Admin Operations page and **has no Verify, Paid, Pay or Payout action**. A fabricated "provider verified" server response or Finance 403 fails closed and removes the private content.
- The existing signed contracts are not rewritten. Percent/fixed/combined Policy Settings already exist but are **preview-only until contract/snapshot authority is approved**. No historical policy recomputation can create debt.

## Verification
- TypeScript PASS.
- Node regression **11 PASS** (5 new CP79, 6 existing CP73): exact 50%, fractional rounding, net-after-refund, full refund, missing attribution, no activation, invalid money, over-refund, pagination, zero earned, no writer.
- Chromium mobile 360px **3/3 PASS**: correct taka, blockers, no financial action, forged verified response denied, Finance 403 denied.
- Real disposable PostgreSQL 18 **271/271 canonical migration apply + replay PASS**. Restricted Dealer SQL role can SELECT relevant receipts and returns an empty read-only audit in a fresh DB; zero Dealer, receipt or refund rows created.

## Publication boundary
- This diagnostic can be released on the current healthy POS image without a numbered migration or money writers. Default OFF until reviewed.
- **Not complete:** verified PSP/bank settlement certification, immutable signed commission order/receipt snapshot, rounding/reversal authorization, real earned-liability posting, manual payout with actual payment evidence, chargebacks, statutory tax proof and bank reconciliation.
- Enabling diagnostics is not permission to accrue funds, backdate contracts or import unverified receipts into a paid ledger.

## Verified Production Release — 8 December 2026
- Feature commit in Main `73e2e3d53d237a50436e3570e40dccdf08161c98`; operator release commit in Main `22d8b70e04b2ecf7c3ab35b51fd74821d23add37`.
- Current running image `ozzyl-billing:com02-cp79-commission-audit-20261208` **Healthy**, based on previous live `ozzyl-billing:gl05au-owner-grn-ap-readonly-20261208` and source commit labels. Existing **76 Compose overlays preserved**: only image and `DEALER_COMMISSION_AUDIT_ENABLED=true` added. G07/G08 `ALL_SHOPS`, existing GL05AU read-only reporting, G12/G15 Owner opt-in, Dealer Portal and public pricing unchanged.
- **NO SQL migration, PostgreSQL container replacement, financial writer or new data**; canonical production ledger remains **271**. Live anonymous commission audit HTTP401, other private Dealer/COM01/G15 endpoints HTTP401, `/api/ready` HTTP200. Public Dealer application remains OFF and subscription price catalog UNCONFIGURED.
- Production read-only database checks after deployment: **0 Dealer**, **0 internal owner-certified SaaS receipts**, **0 commission eligibility previews**, **0 SaaS refunds**, **0 G15 opt-ins/Held Carts**, **0 published plan policies**. Therefore the new Finance queue is empty, and **no monetary event or contract has been inferred**.
- Actual read-only Storefront published products **2/2 PASS**.
- Focused validation under latest GL05AU Main: isolated PG18 **271 migrations apply/replay and restricted Dealer SQL read**, 11 CP79+CP73 Node regression PASS, 360px Chromium **3/3**, TypeScript, G07/G08-and-G15-preserving Web/API build PASS. External provider/Finance-authorized live user acceptance has **not** been performed and remains a release condition for future financial writers.
