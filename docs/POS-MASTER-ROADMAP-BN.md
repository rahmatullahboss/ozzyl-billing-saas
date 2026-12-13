# Ozzyl POS — Canonical Roadmap (বাংলা)

**Owner baseline:** 2026-12-04 | **Coordinator:** A00 | **Scope:** Retail-first POS V1.1 + parallel Trading ERP.

**প্রতিদিনের একমাত্র status source:** [POS Master Tracker](POS-MASTER-TRACKER-BN.md)। এই roadmap হলো scope, priority ও acceptance contract; tracker হলো বর্তমান কাজের state। নতুন সমান্তরাল master tracker তৈরি করা যাবে না। পুরোনো detailed [Feature Inventory & V1.1 Roadmap](POS-V1-FEATURE-GAP-PRIORITY-ROADMAP-20261204-BN.md) ও release receipts historical source evidence হিসেবে অক্ষত থাকবে। Historical V11-09/10/11/12 IDs পরে GL slices-এর জন্য ব্যবহৃত হয়েছে; ambiguity এড়াতে নিচের স্থায়ী semantic IDs ব্যবহার করতে হবে।

## 1. Product strategy

- **Track A — Commercial POS:** Connected retail/grocery pilot আগে; wholesale/electronics/pharmacy/multi-branch merchant capability ও settings অনুযায়ী rollout। পূর্ণ ERP, optional offline sale, marketing বা restaurant শেষ না হওয়া পর্যন্ত ordinary connected POS বিক্রি আটকে থাকবে না। Owner-এর বর্তমান release policy অনুসারে affected QA, merge ও deploy; production merchant testing owner-এর পরবর্তী কাজ, অতিরিক্ত certification blocker নয়।
- **Track B — Trading ERP:** বিদ্যমান G16 Finance ও G17 GL chart/fiscal/opening workflow reuse করে source-linked double-entry। কোনো parallel financial ledger বা অনুমানভিত্তিক opening balance নয়।
- **Track C — Advanced integrations:** Offline, payment providers, applicable VAT, storefront V2, marketing, analytics ও Android publication; dependency অনুযায়ী।
- **Track D — Repository hygiene:** Main-ই canonical source; task branch/worktree isolate; merge-এর পর নিরাপদ cleanup; old PR/Issue disposition বর্তমান evidence অনুযায়ী।

## 2. Prioritized work packages

**2026-12-07 owner commercial update:** [Commercial Growth & Settings-driven Contract](POS-COMMERCIAL-GROWTH-PLAN-20261207-BN.md). Reuse existing Dealer, subscription, payment, G15 and hardware modules. Commercial P0 prioritizes pricing/renewal, partner settings, QR/provider discovery, safe offline and quick onboarding; existing operational P0 and GL work continue in parallel.

| ID | Priority | Scope and completion acceptance |
|---|---|---|
| OPS-01 | P0 | Owner activation, setup/presets, role isolation; reuse settings and signed shop/session checks; connected checkout smoke, correct capability disclosure. |
| OPS-02 | P0 | Storefront visibility, selected/bulk/opt-in auto-publish, active/PCS rules, inventory reservation and tenant isolation; merchant-specific listing diagnosis. |
| OPS-03 | P0 | Non-billing desktop/mobile UI polish: navigation, responsive lists, dialogs, empty/error states, shop-switch reset; no unrequested Billing redesign. |
| BIZ-01 | P0 | Versioned business-focus based dashboard, desktop/mobile menu, billing presentation, Owner/Cashier read-only preference, existing industry modules and shop isolation; Restaurant/Fashion additions; actual domain posting/dispensing/regulated rights require separate acceptance. |
| OPS-04 | P0 | Connected E2E: ordinary sale/hold/due/return/exchange/void; reservation/partial delivery; cash shift/refund, supplier purchase/GRN/return, branch transfer and financial reports; exact money, stock and idempotency. Reuse valid PG18/browser evidence; targeted gaps only. |
| OPS-05 | P0 | Actual device usability: printer, scanner, receipt, reconnect, paper profile and cash drawer where supported; operator self-test already exists; separate physical acceptance from debug/emulator tests. |
| OPS-06 | P0 | Android QA package and signed distribution: existing Capacitor shared bundle, version bump, owner-controlled normal signing, physical installation/update; public release/Play if intended. |
| COM-01 | P0 | Extend existing Subscription Control Center with versioned configurable plans, prices, trial/renewal and entitlements; preserve current merchant access/history. |
| COM-02 | P0 | Extend existing Dealer/CP66–73 with versioned global/per-partner/plan/event commission settings, exact preview, signed legacy contract compatibility, verified receipt accrual and payout; no second ledger. |
| OPS-07 | P0 | Repository/issue hygiene, backup-role reconciliation, recovery evidence custody; do not run new backups/restores for docs-only work. No production checkout or dirty worktree deletion. |
| PRC-01 | P1 | Reuse existing default catalog prices, MUS01 immutable price versions, original supplier GRN cost and Owner permissions for all-product Global Price Center: exact margin suggestions, read-only bulk preview, explicit guarded approval, tenant-scoped replay/history; Pharmacy MRP remains a special protected policy, not a second generic price writer. |
| GL-01 | P1 | G16 canonical source readiness / historical gaps: no invented financial facts. |
| GL-02 | P1 | Shop-level chart of accounts, session-proven permissions and revisions; fiscal calendar configuration; no journal activation yet. |
| GL-03 | P1 | Opening balance evidence + category-compatible mapping / exact debit-credit draft preflight; unknown ≠ zero, no automatic balancing equity. |
| GL-04 | P1 | Persist authorized opening draft with shop isolation, revision CAS, independent evidence references/reconciliation, fiscal cutoff validation and audited review; no posting yet. |
| GL-05 | P1 | Canonical event-to-account mapping, immutable balanced journal with exact integer money, exactly-once PG18 posting/replay, source event uniqueness, reversal and correction, opening posting after verified sources. No second operational financial writer. |
| GL-06 | P1 | Trial Balance, account ledger, P&L, Balance Sheet and reconciliation; distinguish operational vs accounting reports, explicit unknowns and opening/closing boundaries. |
| GL-07 | P1 | Actual period open/close and controlled adjustment/reversal; preserve immutable posted records, permissions, audit and reporting cutoffs. |
| OFF-01 | P0 design / P1 delivery | G15 item-only offline draft safe reuse; full offline sale only after approved permitted class, minimal encrypted queue, fresh quote, authorization/expiry, stock concurrency and exactly-once reconnect. No offline refund/credit/serial or gateway settlement until proven. |
| PAY-01 | P1 | Local merchant bKash/Nagad/Bangla QR etc. only via authorized provider contracts; signature/idempotency/settlement/refund matching; manual recorded payment is not verified external settlement. |
| TAX-01 | P1 / regulated P0 | Applicable Bangladesh VAT/Mushak and fiscal receipt/device evidence; no claim of statutory compliance without verification. |
| WEB-01 | P1 | Storefront V2: variants/units, SEO/theme, fulfillment/return and existing courier/domain/payment adapters; explicit merchant opt-in and provider evidence. |
| CRM-01 | P1 | G11 consent, loyalty/coupon/hold/bundle/unit compatibility, transactional SMS and EMI reminders; canonical pricing/refunds, provider opt-in, no unauthorized sends. |
| INV-01 | P2 | Reorder simulation and reviewed purchase draft reuse; supplier lead-time/performance, cost/quotation evidence, no autonomous purchase by default. |
| HR-01 | P2 | Merchant staff attendance/payroll/targets/commission; demand-driven, separate from dealer commissions. |
| EXT-01 | P2/P3 | Supplier quote comparison, display/gift liability, electronics repair, restaurant/KOT/KDS, iOS; separate optional scope after explicit demand. |

## 3. Execution order

1. **Immediate:** GL-04 next accounting slice; OPS-07 reconcile retained branches/evidence and outstanding security/PR claims; OPS-04 connected merchant acceptance and OPS-05/06 physical/native rollout in parallel. Existing passed features must not be rebuilt.
2. **Then:** GL-05 → GL-06 → GL-07 sequential financial dependencies. OFF-01 design and provider/VAT discovery in parallel with separate file ownership.
3. **Then:** PAY-01, TAX-01, WEB-01, CRM-01 and INV-01 targeted by merchant need; HR-01/EXT-01 explicitly optional.

## 4. Definition of done / maintenance

- Read AGENTS.md, [Risk-based QA](QA-RISK-BASED-NO-DUPLICATE-TESTS-20261114-BN.md), [Web/Android reuse](mobile/WEB-ANDROID-SHARED-CODEBASE-UPDATE-REUSE-RUNBOOK-20261111-BN.md), current tracker and relevant receipt before changes. Discovery/reuse first. A00 coordinates overlapping writers/migrations. Only applicable targeted tests on pcare; reuse valid evidence. Preserve exact migration hashes, tenant/RBAC, integer money, atomicity, stock and immutable audit.
- Each task claims one tracker row/ID before implementation; record owner, branch, base, intended files, dependencies, current state and next action. Parallel contributors update via coordinated non-overlapping changes; A00 reconciles the tracker before non-force Main integration.
- State vocabulary: NEXT / IN_PROGRESS / VERIFIED_LOCAL / MERGED / LIVE_VERIFIED / PARTIAL / BLOCKED / DEFERRED / DISCOVERY / DONE (scope satisfied with appropriate evidence). Record source SHA, test counts and links, deployment SHA/receipt if applicable, explicitly remaining scope and date. Merged is not live. Debug APK is not public release. Do not use unsupported percentages or mark unverified work done.
- Once merged, update tracker, reconcile existing issues/PRs against actual evidence, delete only branches proven reachable from refreshed remote Main with exact head checks. Remove only clean, inactive, non-production worktrees with native Git (no force). Preserve unmerged, dirty, evidence-bearing, locked, active, production and unrelated worktrees. Do not delete production images, volumes, backups, or database data. Record cleanup counts and exceptions.
- Docs-only changes require link/source/diff verification; no deployment, backup/restore, rebuild or restart. Runtime releases follow current owner policy in AGENTS.md; merchant UAT and separate review are not additional mandatory gates unless scope requires a real external proof (e.g. provider activation).

## 5. Owner expansion — Full Trading ERP and verticals (2026-12-11)

Read [parallel agent execution contract](POS-ERP-PARALLEL-AGENT-PLAN-BN.md), [Pharmacy](POS-ERP-PHARMACY-PLAN-BN.md) and [Restaurant](POS-ERP-RESTAURANT-PLAN-BN.md). These extend the roadmap, not a competing status tracker. A00 continues to own integration. All current workstreams remain intact; new scopes use these stable IDs:

| ID | Priority | Accountable | Scope |
|---|---|---|---|
| ERP-PROC-01 | P1 | A02 | Requisition, RFQ, quotation, PO/GRN/invoice matching |
| ERP-ARAP-01 | P1 | A02 | Operational AR/AP ageing, terms, collections, statements |
| ERP-DIST-01 | P2 | A02 | Wholesale/distribution and delivery |
| ERP-ASSET-01 | P1 | A04 | Fixed asset lifecycle and depreciation |
| ERP-BUDGET-01 | P1 | A04 | Budget, commitment, approval and variance |
| ERP-TREAS-01 | P1 | A08 | Treasury, bank statement reconciliation and transfer |
| ERP-BI-01 | P1 | A09 | Management BI and canonical metric definitions |
| PHARM-01 | P0 for pharmacy | A10 | Existing pharmacy technical gap closure; verified regulatory authority separately |
| REST-01 | P1 vertical | A11 | Optional restaurant, KOT/KDS, recipes and food inventory; replaces restaurant portion of EXT-01 |

HR-01 is now planned for execution (A03); other EXT-01 features and manufacturing remain deferred. No duplicate writers, no new approval requirement for ordinary software deployment, no bypass of external proof or financial gates. See execution contract for agent boundaries, phases, tracker claim procedure and acceptance.
