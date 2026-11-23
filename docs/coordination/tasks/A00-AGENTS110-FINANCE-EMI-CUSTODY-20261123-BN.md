# A00 — Continued Agent 1/2/3 integration + canonical 110 QA (2026-11-23)

**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Parent source:** first five-agent QA-only integration `000efc4a236286fe248c979c304628c351cc6e`.
**Subsequent merged source before this evidence commit:** `399d5d1558446aa9c2b5cb7c8455b6085d66d3f3`.
**Authoritative document:** `docs/coordination/tasks/OZZYL-BILLING-MASTER-COMPLETION-TRACKER-20261123-BN.md`.

## New remote tips integrated

- **Agent 1 (G16)** `task/agent1-g16-one-sided-custody-20261123@78c01e11`: true source/destination independent role PG/HTTP assertions, stricter one-sided G16 UI. A00 local Chromium origin/one-sided custody 3/3 PASS after merge; agent's separate real PG18 evidence is in its handoff. No production opening certification.
- **Agent 2 (EMI)** `task/final-agent-b-serial-warranty-20261122@579752ee`: original signed payment correction support for EMI read/statement, `REVIEW_REQUIRED` if corrected down payment breaks approved scheduled receivables; owner must explicitly reschedule on original writer. Integrated Chromium 6/6 PASS and focused signed-history tests 12/12 combined with other targeted sources. This does NOT implement ACTIVE G16 warranty/exchange settlement.
- **Agent 3 (Finance)** `task/final-agent-c-g10-finance-20261122@fb7e9cd6`: appends to original `invoice_payments` an atomic **negative old-method / positive new-method** equal-value pair on authorized MANUAL_BANK↔MANUAL_MOBILE correction. Original source, customer-printable receipt, paid/due and cash drawer stay unchanged. Real PostgreSQL 18 HTTPS-style `Fastify.inject` POST, owner/cashier/tenant denial, same-key replay, competing unique requests, aborted transaction rollback and signed branch/method reports PASS. Physical bank/mobile disbursement is **not** claimed. CASH correction, method replacement involving CASH, original actual payouts and G10 ACTIVE settlement remain OPEN.

## Schema, source and QA governance

- Original **87 registered migrations unchanged**. Ordered UNNUMBERED QA-only proposals now **110**, all **NOT_ADMITTED**. Candidates #1–107 retain original hashes; #108 original noncash amount writer was **amended before any admission** to forbid a method-review being used for amount correction (old #108 hash `7fbf53...`, new #108 SHA256 `8053864da0d994d990027932f5b03ba2738b0d837516e75ef075d64e9f05c64f`). #109 original manual recalled-medicine contact evidence is unchanged. #110 `g16_payment_method_reclassification_UNNUMBERED.sql` SHA256 `c3fb05b01f259f7a69183a7275e0589cd62c813a1cf92b494af05513c873c109`.
- Original Agent 3 isolated QA script now accepts only ephemeral `55xxx` loopback PostgreSQL and requires explicit `AGENT_C_CORRECTION_PREINSTALLED_QA=YES` plus correct strict function owners to exercise two already-installed original candidates; can still install both itself on a dedicated fresh unaltered synthetic QA DB. Never run on production.
- Fresh `postgres:18` synthetic 55771: **110/110** SQL composition PASS; original 87 untouched; signed payment amount and method actual HTTP/DB negative/replay/rollback PASS; original Pharmacy location **19/19 PASS**; private original medicine owner manual contact/recall/FEFO/digital invoice PASS. No direct financial or physical mutation from contact.
- `scripts/a00-combined110-catalog-pg18-qa.ts`: **74 exact restricted SECURITY DEFINER function signatures, owners, source bodies and grants**, **49 private triggers**, 19 G16 RLS core tables plus original held-lot and manual-contact RLS. Original same-source correction writer, paired reclassification original trigger body, source cap, pair UNIQUE index, restricted writer no stock DML and no general public EXECUTE PASS.
- Populated rollback/restore/replay/checksum-drift QA rehearsal: **197 synthetic entries PASS**, `unapproved_sql_enrolled=false`, original 87 registered histories unchanged; this does not admit any forward migration.
- Focused EMI source/manual recall tests **12/12 PASS**; 390px Chromium EMI source+review-required **6/6 PASS**, original G16 source/destination custody **3/3 PASS**. Original G16 finance browser **2/2**, Pharmacy bulk hold browser **1/1** from previous exact combined #109 before these latest source changes; do not claim those were rerun for final #110.
- Web/API `npm run build` and TypeScript `npm run typecheck` PASS; preexisting vendor annotation and bundle-size warnings not release approval.

## Release gates remain OPEN — NO MAIN/PRODUCTION MERGE

1. **Agent 1** source branch custody tested; requires production-specific opening cert, true pack/serial/pharmacy combined physical proof and real scanner/device.
2. **Agent 2** original EMI read/reschedule reconciles signed methods; **ACTIVE warranty exchange** with original source+replacement serial and atomic stock, cash/due/internal credit plus EMI remains P0 OPEN.
3. **Agent 3** corrects recorded MANUAL_BANK/MOBILE amounts and methods only; CASH, actual authorized cash/payment settlement and entire original finance report parity P0 OPEN.
4. **Agent 4** manual recalled-lot contact audit added; original Pharmacy reserved FEFO → partial/full batch handover → release/customer partial/full returns and inspected release P0 OPEN; do not assert contact was delivered.
5. **Agent 5** independently reported `NO-GO` on older pinned A00 source. This merged #110 has **not** received clean final-SHA independent security/finance, mobile APK, real printer/camera and operator signoff.
6. Forward-only admission of 110 candidates requires **actual installed migration ledger history read-only verification**, legacy version collision plan, signed approval and backup recovery. No developer synthetic test alone permits live SQL.
7. User explicitly requires **no already-started business workflow deferred to V2**. Thus Version 1 release, bulk advanced `main` merge and Docker/production rollout remain HOLD.

**Source merge to A00 complete, production release not authorized.** The A00 Master Tracker remains canonical, with this note providing exact extra source/QA evidence.
