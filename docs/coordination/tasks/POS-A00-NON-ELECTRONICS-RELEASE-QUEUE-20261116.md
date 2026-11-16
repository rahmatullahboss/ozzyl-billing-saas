# A00 — Ozzyl Billing Non-Electronics Integration Queue (2026-11-16)

Scope: Ozzyl Billing repository `rahmatullahboss/ozzyl-billing-saas`.
**Explicit exclusion:** Electronics Showroom / EMI / SMS / Digital Invoice / Serial work belongs to another agent. Do not change that integration branch or its numbered SQL in this queue.

## Current verified state

- GitHub main after safe source-only integration: `7f7ab69a45cb9299766fc6e010d468c9b5a9cd5d`.
- Independently merged pure, inactive foundations:
  - PR #53 G16 transfer guards, 18/18 isolated tests PASS, strict TypeScript PASS; merge `c487e679`.
  - PR #54 G16 branch authority/schema design only; merge `721bf508`.
  - PR #55 MUS selling-unit arithmetic, 6/6 isolated tests PASS, strict TypeScript PASS; merge `0183ed7c`.
  - PR #56 MUS sealed/loose pack operations, 7/7 isolated tests PASS, strict TypeScript PASS; merge `898c9f43`.
  - PR #57 EAN13/PLU scale parser, 5/5 isolated tests PASS, strict TypeScript PASS; merge `7f7ab69a`.
- **These were source/test or docs-only changes.** They introduced no registered SQL, live routes, stock/payment mutations, feature activation, Android APK or production deploy.
- PR #45 (MUS 087–094, supply GRN, scale, pharmacy) is open DRAFT/HOLD. Existing reviewed branch: `integration/a00-mus-release-review-20261115`.
- PR #50 (RI product/verified margin, G11 coupon/loyalty, G12 held carts, G13 owner reconciliation) is open DRAFT/HOLD. Branch `integration/a00-pos-wave2-reviewed-20261116`.
- PR #52 (RI exact cost-source proof, G11 campaign, G15 nonfinancial offline recovery) is open DRAFT/HOLD, stacked after PR #50. Branch `integration/a00-pos-wave3-review-20261116`.
- G10 atomic exchange continuation `task/g10-finish-atomic-gaps-20261116` remains unmerged. Full downgrade physical refund and verified MUS transaction POST are not complete.
- Pharmacy post-094 hardening `task/pharmacy-hardening-20261116` has unnumbered forward safety SQL, not real PG18-certified against complete current source.
- G16 `task/g16-implementation-foundation-20261116` only provided pure B4 quantity guards; **branch/warehouse runtime is not implemented or active**.

## Required work by owner and dependency

### A00-CORE — canonical integration and migration authority
1. Fetch latest main and list ALL branch-specific numbered/unnumbered migrations, including current production history and exact applied SHA256. Reserve new unique forward-only versions for G12, G13, G11 campaign and Pharmacy post-094; never renumber or change already applied SQL.
2. Review PR #45 independently and reconcile already-merged identical MUS pure helpers (#55/#56/#57). Finish canonical POS checkout, multi-unit immutable sale snapshot, stock reservation/delivery/return conservation, bundle and scale integration.
3. Run real disposable PostgreSQL 18 restricted-role, tenant RLS, invoice/payment/stock locking, refund/void, discount/commission, supplier GRN, receipt/source replay and migration checksum tests on the exact combined source SHA.
4. If checks pass, integrate MUS into current main using a reviewed non-force merge; keep unapproved pharmacy and scale hardware capability OFF until their specific gates pass.
5. Layer PR #50 onto the reviewed source: G11 coupon quote-to-POST canonical acceptance, G12 scoped multi-device hold & expiry/replay, G13 manual reconciliation writer authority, RI gross margin. Tests must use combined schema/issuer roles and real invoice evidence. No duplicate finance or stock writers.
6. Layer PR #52 only on its approved Wave 2 SHA. Preserve unknown COGS and provider acceptance, G15 same-UUID CAS and all nonfinancial safety. Keep outbound campaigns disabled until consent, template, actual provider agreement and verified callback are proved.
7. Run scoped combined PG18/Chromium/Android tests based on changed modules, preserving standing risk-based QA rules. Before actual live migrations/runtime changes verify current encrypted DB+private-media backup and independently valid restore for the actual live state. Do not claim a deployed version without live evidence.

### G10 — remaining HIGH-RISK implementation, not a finishing merge
- Use `task/g10-finish-atomic-gaps-20261116`; do not rebuild existing quote/Owner inbox/replay.
- Complete real canonical unit-aware exchange POST, original immutable MUS unit evidence, same/upgrade/downgrade flows, cash refund vs internal exchange credit split using genuine existing refund/settlement writers. Until payment evidence exists, downgrade remains blocked. Test real two-shop PG18 concurrent finance/stock/returns and Browser/Capacitor Android.

### RI — remaining HIGH-RISK historical cost and performance
- Read `docs/retail-intelligence-20261109/RI-EXACT-HISTORICAL-COGS-A00-HANDOFF-20261116.md` from PR #52.
- Full ordinary REFUND physical COGS reversal and supplier-return cost delta require separately approved canonical finance/stock sidecar and forward SQL. The existing read model correctly declares UNKNOWN rather than substituting a fake cost.
- Preserve negative margins and source completeness; do not silently turn the first 1,000 invoices into a shop-wide gross-margin total. Decide proven bounded performance and indexed full-range aggregation before release.

### G13 / G11 Provider Onboarding — EXTERNAL DEPENDENCIES
- G13's manual reconciliation is not verified payment gateway settlement. Do not claim provider-paid without a genuine signed/gateway/bank source, matched ledger and role-scoped reconciliation.
- G11 Marketing is not transactional SMS and provider contracts are separate. No live outbound campaign until approved account, recipient consent, STOP, templates, callbacks and cost authority exist.

### Pharmacy — REGULATED HOLD
- Build on MUS 092–094 without editing prior SQL. Review independent Pharmacy post-094 unnumbered safety candidate, isolated actual PG18 operator restrictions, custody/expiry/recall/disposal/return provenance and simultaneous stock updates.
- No merchant self-authorization. Actual regulated sales remain OFF until independently verified licensing/operator classifications and merchant device/receiving UAT.

### G16 — MAJOR UNIMPLEMENTED RUNTIME
- G16 pure planner and schema decisions are main source only. A00 must explicitly approve D01–D10 in `docs/G16-A00-SCHEMA-AUTHORITY-SUBMISSION-20261115.md` before branch grants, location balance ledger, transfer events or physical stock cutover.
- Implement using one canonical stock writer, shop_id composite FK/FORCE RLS, append-only idempotent REQUEST->APPROVE->DISPATCH->RECEIVE with damage/quarantine evidence, branch-scoped cash/shift attribution and no double-posting of aggregate stock.
- Require real multi-branch PG18 adversarial, cutover conservation and Android/Web tests. No production activation until independently accepted.

## Release disposition
This file is a coordination handoff, not certification or authorization to bypass a gate. Finish each P0 feature in its isolated branch, hand over the exact SHA and risk-scoped PASS/FAIL/SKIP evidence, integrate non-force, and activate only features whose own live release requirements pass. Preserve current electronic-showroom ownership separation.
