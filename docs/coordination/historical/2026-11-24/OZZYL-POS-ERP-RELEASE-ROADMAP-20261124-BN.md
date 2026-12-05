# Ozzyl Billing → Ozzyl ERP — দুই পৃথক বাণিজ্যিক রিলিজ
**Owner direction: 24 November 2026. POS and ERP both HOLD until respective acceptance.**
প্রথমে ordinary single-outlet retail POS বাজারে আনতে হবে; একই codebase-এ Trading/Wholesale/Distribution ERP parallel চলবে। এই সিদ্ধান্ত ২৩ নভেম্বরের blanket all-started-V1 release rule-এর scope supersede করে। চলমান কাজ বাতিল, সম্পন্ন ঘোষণা বা পুরোনো প্রমাণ মুছে ফেলা নয়। POS-এর shared stock/money/security/migration dependency P0 থাকবে। অসম্পূর্ণ advanced features default OFF, UI/API entitlement fail-closed; existing live entitlements read-only census ও safe transition ছাড়া সরানো যাবে না।
- [POS commercial checklist](OZZYL-POS-COMMERCIAL-RELEASE-CHECKLIST-20261124-BN.md)
- [ERP gap tracker](OZZYL-TRADING-ERP-GAP-TRACKER-20261124-BN.md)
- [Historical work and evidence register](OZZYL-BILLING-MASTER-COMPLETION-TRACKER-20261123-BN.md): V1/ADV labels historical, latest release scope here.

## Research — 24 Nov 2026
Vendor-published feature claims; not verified market share or usage.
| Reference | Relevant market features |
|---|---|
| [RSoft](https://rsoftsolutionbd.com/) | Barcode, thermal, purchase/GRN/returns, customer/supplier due, cash |
| [ePOS Light](https://exploreit.com.bd/en/products/epos-online-pos-software) | Retail/wholesale price, stock, sales/purchase/due, BN/EN, phone/computer |
| [SOFT TASK](https://softtask.com.bd/software/pos-software) | Split payment, barcode labels, purchase and stock |
| [Posware](https://posware.com.bd/) | Due ledger, scanner/printer, inventory; purchase approvals at higher scope |
| [TerraPOS](https://www.terrafusionz.com/products/terra-pos-enterprise-edition/) | Branch stock, supplier due, WAC |
| [PosKeeper](https://poskeeper.com/poskeeper/) | Distinct retail, pharmacy and multi-branch ERP packages |
| [Odoo POS](https://www.odoo.com/documentation/19.0/applications/sales/point_of_sale.html), [Accounting](https://www.odoo.com/documentation/18.0/applications/finance/accounting.html) | POS integrates inventory/accounting |
| [ERPNext selling](https://docs.frappe.io/erpnext/selling), [buying](https://docs.frappe.io/erpnext/buying), [accounting](https://docs.frappe.io/erpnext/accounting-entries), [setup](https://docs.frappe.io/erpnext/setting-up) | Order-to-cash, procure-to-pay, opening masters, balanced journals |
Market implication: basic POS must manage stock, purchases, due, daily cash and returns, not just print invoices. ERP adds enterprise process control and audited accounts. Offline, regulatory and provider features separately gated; no unsupported promises.

## Source reconciliation
GitHub main 24c48d494febcead61702c797c086e1fa6accb2c; A00 ce23d5ac8e71bb4dd02ced0e4c7d33fc68f165be at review; comparison reported 972 ahead/0 behind, 300 paths returned (not exhaustive). Main app.ts, db.ts and package.json, A00 routes/manifest and master tracker reviewed. Ordinary checkout, customer, purchase/AP/GRN/return, stock/cycle count, expense, shift and reports present in source; runtime not independently certified. Tracker records 87 registered source migrations, 110 pinned QA-only proposals and 7 staged unnumbered successors, NOT live installed ledger. No test or deployment performed here. A00 must refresh refs, compare actual source including differently named branches, classify INTEGRATED/EQUIVALENT/QA_PENDING/PARTIAL/MISSING/EXTERNAL_HOLD; preserve candidate checksums and source evidence. Extract minimal safe POS dependency closure, never merge whole advanced stack blindly. No new parallel ledger or duplicate implementation.

## Commercial packages
- Ozzyl Billing Retail: connected single outlet, BDT, BN/EN, responsive web; Android only on verified hardware. Target groceries, general stores, fashion and accessories. No regulated pharmacy/serial/EMI/multi-branch/restaurant/offline financial sale promises.
- Specialist POS (pharmacy/electronics/pack/scale): separate opt-in, independent acceptance before sale; may precede ERP if ready. Preserve ongoing work.
- Ozzyl ERP: same POS + Trading/Wholesale/Distribution, multi-warehouse, full accounting, management reporting; specialist/HR/CRM extensions as certified.
- Interview 10–15 shops, shortlist 3–5 pilot merchants. Onboarding/import, opening stock/due, training, supported devices, real day-close and issue triage. Lead collection/demo can begin now; paid rollout after POS GO. Pricing hypothesis ৳799–1499/month plus optional setup/training; test willingness to pay; no automatic subscription billing claim.
- Metrics: leads, demo-to-paid conversion, onboarding time, time to first sale, daily active shops, checkout failures, support load, retention and collected recurring revenue. Maintain POS hotfix lane during ERP work.

## Architecture
One repository, Fastify 5/Node22/TypeScript, PostgreSQL18, React/Vite, Capacitor. Modular monolith, shared canonical transaction writers, exact integer money/normalized quantity, immutable snapshots, scoped tenant/branch RBAC/RLS, idempotency, reversal, audit. Server-authoritative capabilities; separate menus/packages not second databases or ledgers. Forward-compatible migrations and regression on POS. No Rust rewrite or microservices without measured bottleneck. [Fastify production guidance](https://fastify.dev/docs/latest/Guides/Recommendations/), [PG monitoring](https://www.postgresql.org/docs/18/pgstatstatements.html). Measure checkout/search/report p95, CPU/event-loop, pool/lock wait, DB IO; tune queries/pools/workers first, scale app instances/shared state/media only as needed. Single VPS not HA; define RPO/RTO/PITR plan for enterprise SLA.

## Coordination
A00 sole integration/release owner. Isolated POS qualification and ERP work streams; source-first, no duplicate, no unadmitted SQL. Preserve existing installed migration hashes, read-only lineage, scoped PG18 upgrade/replay/rollback, real hardware and independent exact SHA review. Existing scheduled DB+private media backup and recovery evidence required before live cutover; no routine manual dev backup. Docs-only merge no build/deploy. Separate release certificates, signed merchant evidence, rollback and post-deploy smoke. This plan is not release authorization.
