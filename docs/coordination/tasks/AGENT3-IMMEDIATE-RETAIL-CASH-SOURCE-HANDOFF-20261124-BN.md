# Agent 3 — Immediate Retail CASH Method Correction Handoff
Date: 2026-11-24 (Asia/Dhaka)
Repository: rahmatullahboss/ozzyl-billing-saas
Task branch: task/agent3-immediate-cash-correction-20261124
Base A00 SHA: ce23d5ac8e71bb4dd02ced0e4c7d33fc68f165be

## Source-first reconciliation

A00 already contains the 23 exact Agent3 CASH source/UI/test/SQL paths from PR #127/#128. They were not reintroduced. Only immediate retail extension is proposed, using the SAME original invoice_payments, cash_drawer_events, owner review/digest, Fastify and React. No second journal, bank transaction, provider operation or payout.

## Implementation

- One UNNUMBERED QA_ONLY NOT_ADMITTED successor: sql/candidates/agent3_immediate_cash_method_successor_UNNUMBERED.sql. It follows the original Agent3 CASH candidate, preserves all original 87 historical registered migrations and pinned 110-candidate manifest. A00/Agent6 must independently certify ordering, role grants, deferred trigger replacement, historical checksum and installation-specific forward numbering.
- Extend original restricted CASH writer to accept fully paid POSTED immediate retail for equal-value CASH-to-MANUAL_BANK/MANUAL_MOBILE and reverse method correction only. Same branch/cashier, valid original receipt, OPEN shift, witnessed counted cash and authenticated OWNER are mandatory. CASH_SALE and CASH_COLLECTION are distinguished from original invoice provenance. Signed original journal and drawer pairing remains deferred and atomic.
- Standalone immediate amount reduction remains explicitly denied. Ordinary immediate retail has no supported collectible later-payment/receivable workflow; reducing paid would create an unserviceable debt. No fabricated refund or provider transfer is allowed.
- Existing immediate full-refund allocation uses each surviving original positive payment's amount after signed compensations, never allocates the negative correction itself. Readback validates exact surviving payment source. Original restricted refund, physical stock and COGS writers are preserved.
- Owner-only original retail source read and original receipt modal reuse the existing PaymentCorrectionReview UI (method-only for immediate retail), gated by the unadmitted successor read-only schema marker. No separate Android money workflow.
- All post-correction account/report attribution is from original signed source; unknown historical COGS stays unverified, not zero.

## Local/disposable test evidence

Isolated PG18 Docker loopback 127.0.0.1:55875 database g16qa, synthetic identities, exact A00 base ce23d5ac:
- Original 87/87 schema migration ledger unchanged; pinned 110/110 QA candidates, original Agent3 CASH successor, and new immediate successor applied in correct order, only in disposable PostgreSQL.
- New authenticated Fastify PG18: immediate CASH_SALE to MANUAL_MOBILE, MANUAL_BANK to CASH_SALE; original drawer, strict counted shift, cashier/foreign tenant denial, replay, wrong count, amount-only rejection and no physical payout/provider operation — PASS, clean exit.
- Same test: real POS checkout with CASH 40 + MANUAL_BANK 60, original physical stock and opening evidence, owner CASH reclassification to MANUAL_MOBILE, inspected full refund, allocated remaining MANUAL_BANK 60 + MANUAL_MOBILE 40, reversed CASH source unused; original refund readback COMPLETE — PASS, clean exit.
- Existing original tracked CASH Postgres suite — PASS, clean exit.
- Existing original tracked refund source/physical payout suite — 10/10 PASS, clean exit.
- Focused cash/finance unit — 19/19 PASS.
- Chromium original correction UI — 3/3 PASS; signed drawer UI — 2/2 PASS; new immediate retail method-only panel 390x844 — 2/2 PASS.
- TypeScript typecheck PASS; Web/API build PASS. Browser suites use mock read API, whereas payment/return proof uses authenticated real Fastify/PostgreSQL. Build has existing Rollup size/annotation warnings only.

## Dependencies / V1 HOLD

Original immediate amount-only correction requires a separately supported and independently accepted receivable/later-collection path, not an ad-hoc invoice mutation. ACTIVE G16 warranty/serial replacement with Agent2 and Agent1's custody, exact WAC/COGS, audited net P&L, installation-aware migration admission, final Agent5 acceptance, physical merchant count/hardware evidence and production backup/recovery checks remain OPEN. No production SQL, app activation, A00 merge or deployment is authorized by this branch. A00 alone controls admission and release.
