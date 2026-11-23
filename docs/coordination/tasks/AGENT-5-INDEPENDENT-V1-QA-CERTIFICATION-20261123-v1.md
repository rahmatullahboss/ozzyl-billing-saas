# Ozzyl Billing — Agent 5 Independent Version 1 QA Certificate (v1.0 / NO-GO)

**Audit date:** 2026-11-23 (Asia/Dhaka)
**Disposition:** **BLOCKED / NO RELEASE AUTHORIZATION**
**Repository:** rahmatullahboss/ozzyl-billing-saas
**Pinned GitHub integration source SHA:** 6dbca238ae4efa32085e3ce0df0fc5d9da275795
**Pinned main SHA:** 730f40052bd28aa1c6611d877d3eabe00422b5b5
**Master tracker:** docs/coordination/tasks/OZZYL-BILLING-MASTER-COMPLETION-TRACKER-20261123-BN.md
**Integration coordinator:** A00. Agent 5 performs independent QA only and will NOT deploy or authorize production release.

## 1. Scope and test-source caveat

- Audited GitHub branch heads and ancestry at the above pinned source SHA. The integration branch is 902 commits ahead of main and zero behind in the GitHub comparison at audit time (comparison per-file view is capped at 300 files; NOT a proof of total changed-file review).
- The local worktree at /data/pos/ozzyl-a00-final-complete-20261122 was found with a pre-existing uncommitted change to src/retail/purchase-routes.ts. It was not modified by QA to normalize or discard another agent's work.
- Local executable tests below therefore certify the **tested worktree**, not the immutable GitHub SHA. **Final clean exact-SHA acceptance is NOT_TESTED**, even where local tests PASS.
- User release policy for this assignment: all already-started business workflows are mandatory V1 completion gates. Master tracker wording that classifies advanced modules as conditional must NOT silently waive the owner's stricter acceptance requirement. A00 must resolve this governance discrepancy in the master tracker before release.

## 2. Agent handoffs and source inclusion

GitHub compare of integration SHA 6dbca238 versus the following heads returned **behind, ahead 0** (each head is an ancestor of the integration branch; this proves ancestry, NOT functional correctness):

| Agent | Handoff branch | Verified head SHA | GitHub ancestry |
|---|---|---|---|
| A | task/final-agent-a-pack-lifecycle-20261122 | a49dad1f33eb7eb1426128a289a76bd38524c7d0 | INCLUDED |
| B | task/final-agent-b-serial-warranty-20261122 | 613de4ad6b4243c05f83c964ffc2763e780aea05 | INCLUDED |
| C | task/final-agent-c-g10-finance-20261122 | 1bc5e787d28a4e40699d2388f58441eaa99651de | INCLUDED |
| D | task/final-agent-d-g16-fulfillment-20261122 | 827a2abcc17b78388662d6907e7e942fc372b880 | INCLUDED |
| E | task/final-agent-e-pharmacy-batch-20261122 | bdb1a5c95a8adaf389cfb9a8dbcaf9c8ead3d5ff | INCLUDED |
| F | task/final-agent-f-independent-release-qa-20261122 | f50961829e28ec9816fd75cb6ff16c3ebc54af59 | INCLUDED |
| D #106 successor | integration/agent-d-106-origin-recovery-20261123 | 4c503383290597a00157e3cdfe79bc7d39b287bb | INCLUDED |

**Unresolved unique-patch review:** GitHub compare against current integration still returns a nonzero AHEAD count for six historically divergent source branches (not safe for blind merge): integration/agent-d-89-combined-qa-20261122 (3), integration/agent-d-93-origin-recovery-qa-20261122 (3), integration/agent-d-97-reconcile-qa-20261122 (3), integration/agent-d-101-reconcile-qa-20261122 (4), task/agent-a-damaged-pack-custody-20261121 (1), task/agent-a-sealed-pack-sales-20261121 (1). These compare counts are commits, not proof of unique functional patches. A00 must inspect each exclusive diff against successors and explicitly close, supersede or integrate meaningful changes. Historical census reports 538 remote refs; the entire historical corpus was **NOT** individually source-audited by Agent 5 in this pass.

## 3. Independently executed test ledger

| Test ID | Command/environment | Result | Limitations |
|---|---|---|---|
| QA-01 | npm run typecheck in A00 local worktree | PASS (exit 0) | Local dirty worktree, not clean pinned SHA |
| QA-02 | npm run build (TypeScript + Vite + Fastify/esbuild + expiry worker) | PASS (exit 0) | Nonfatal Zod/Rollup annotation and bundle-size warnings; no production boot/smoke |
| QA-03 | node --import tsx --test, six targeted finance/G16/pharmacy/serial-security files | 24 PASS / 1 SKIPPED / 0 FAIL | The skipped test requires a disposable localhost PG; source and simulated domains do not prove actual exchange posting |
| QA-04 | postgres:18 isolated localhost 127.0.0.1:55976/g16qa; G16_QA_PORT=55976 node --import tsx scripts/g16-pg18-runtime-qa.ts | 36/36 PASS | Real SQL/Fastify synthetic transaction test, subset of candidate schema only |
| QA-05 | Same isolated PG18; G16_QA_PORT=55976 node --import tsx scripts/g16-tracked-order-pg18-qa.ts | 13/13 PASS | Real tracked order, partial handover, cancellation, concurrency and authenticated HTTP, not full pharmacy/serial/EMI |
| QA-06 | node --import tsx --test tests/migration-manifest.test.ts tests/pharmacy-migration-namespace.test.mjs tests/pos-next-migration-collision.test.ts | 12/12 PASS | Static/lineage source tests, not installation-specific migration admission |
| QA-07 | npm run mobile:android:release:preflight | BLOCKED (exit 1) | Missing generated Android asset android/app/src/main/assets/capacitor.config.json; this does not demonstrate a product logic defect |
| QA-08 | adb devices -l | ENVIRONMENT UNAVAILABLE (exit 127) | adb absent from test shell PATH; emulator test NOT_EXECUTED |
| QA-09 | Full Chromium desktop/mobile authenticated original business transactions | NOT_TESTED | Partial historical browser assertions cannot replace final end-to-end tests |
| QA-10 | Real Android handset, barcode camera, Bluetooth SPP auto-cut, USB/POS58/POS80/A4/A5 receipt acceptance | EXTERNAL_HOLD | No physical device/merchant sign-off |
| QA-11 | Final 107-candidate PostgreSQL 18 replay, all-installation ledger histories and hash attestation | NOT_TESTED / BLOCKED | A00 reported 107/107 and 194-entry populated rehearsal; independent agent did NOT execute that exact catalog |
| QA-12 | Production source and migration release smoke, automatic R2 joined DB+media backup receipt, independent recovery and rollback | NOT_TESTED / BLOCKED | No production access/write, no new backup or restore attempted |

**Independent executable test totals:** focused tests 24 PASS + 1 SKIP; native PostgreSQL 18 tests 49 PASS; static migration tests 12 PASS = **85 PASS, 1 SKIP, 0 FAIL** across these selected tests. This numerical result is emphatically NOT V1 acceptance. The separate Android preflight failed (precondition) and adb was unavailable; they are listed separately, not hidden by the count.

**Disposable database safety:** isolated name ozzyl-agent5-independent-pg18-55976; image postgres:18; localhost-only test DB g16qa; synthetic records and host-auth trust inside disposable local port only. Initial migration printed MIGRATION_PASS, applied=87, ledgerEntries=87. Own container stopped and auto-removed after testing. No production database touched.

## 4. Mandatory V1 functionality matrix

| Workflow | Evidence found / exercised | Certification |
|---|---|---|
| Identity, signup, owner/cashier roles, subscription, session revocation | Existing main source; G16 subset authenticated HTTP and role-denial tests; no final integrated full role matrix | NOT_TESTED fully |
| Core POS checkout, discounts, customers, credit, expenses, purchase/receipts | Main baseline; G16 original immediate sale / tracked order subset executed in PG18; full cross-feature browser UAT missing | PARTIAL / BLOCKED |
| Manual supplier paid/unpaid settlement (no bank integration as mandatory V1 dependency) | Existing AP and purchase pathways; final real source/return/reconciliation not independently combined | BLOCKED pending integrated acceptance |
| G16 branches, physical stock, warehouse transfer and order fulfillment | Original actual PG18 transfer, receipt, 13 original tracked-order tests and stock conservation PASS | QA_ONLY / BLOCKED final integration and migrations |
| Multi-unit sealed/loose/pack opening/repack, mixed bundles, scale and serial physical custody | Separate earlier handoff evidence and unadmitted SQL; divergent sealed/damaged patch review remains | BLOCKED |
| Pharmacy medicine original GRN, FEFO, hold/recall, reserve/handover, customer partial/full return, expiry | A00 earlier 19/19 for scoped hold/location; reserve to handover to return not proven end-to-end on final source, regulation/operator hold | BLOCKED; EXTERNAL_HOLD on operator approval |
| ACTIVE warranty replacement, repair, exchange equal/upgrade/downgrade, serial return | Agent B owner GET preflight reports postingAllowed=false, actual ACTIVE double-leg posting missing | BLOCKED |
| Electronics EMI schedule, actual collection, return/replacement adjustment | Previous source/tests but no final original invoice + serial + EMI authenticated combined transaction | BLOCKED |
| Payment correction, payout, original refund, exchange internal credit, drawer accounting | Focused G10 test shows equal-value settlement remains preview and refund liability is NOT executed payout; no canonical actual correction posting proof | BLOCKED |
| Revenue, physical COGS, cash, unpaid, supplier, stock and historical invoices | Earlier scoped conservation plus this PG18 proof; cross-module final historical accounting and exact integer reconciliation not complete | BLOCKED |
| Web/Capacitor barcode, receipts, customer invoice, real scanning and printing | Web/API build PASS, Android release assets missing, no adb/test hardware | NOT_TESTED / EXTERNAL_HOLD |
| Backup, forward-only SQL migrations, release, recovery | Fresh disposable initial 87 registration PASS; 107 candidates NOT_ADMITTED; no installed-ledger, production backup or restore evidence verified | BLOCKED |

## 5. Security, migrations, finances and conservation

- **Actual PG18 proof:** 36 G16 tests cover owner/tenant/revocation, FORCE-RLS, canonical invoice+payment+location-stock atomicity, concurrent sale vs transfer, restricted refund payout principal and original money guard; 13 tracked-order tests cover reserve/handover/release, cross-branch/cross-shop refusal and concurrency. These are legitimate PASS for that narrow worktree/schema; not an all-candidate final independent security signoff.
- **Financial safety remains NO-GO:** focused G10 tests explicitly assert preview-only zero-difference settlement, partial manual liability without actual transfer, bounds/overcollection/overrefund guards; no ACTIVE original refund/exchange/payment correction financial posting acceptance was performed. Do NOT label read-only or guard-only tests as business completion.
- **Physical safety remains NO-GO:** G16 subset stock conserved, but original pharmacy batch customer return and serial+pack multi-location handback are not independently source-to-transaction-to-report certified.
- **Migration:** 87 original historical migrations applied on an empty disposable PG18; 107 SQL proposals still UNNUMBERED / QA_ONLY / NOT_ADMITTED, original source ledger preserved according to tracker. An empty QA database cannot establish whether a customer installation has historical 087–092 version collisions. Need read-only installed ledgers/checksums for each installation, additive forward-only numbering, full replay and restore parity, independent source/proc-owner/privilege review.
- **Protection:** all G16/serial/pharmacy advanced activation flags must stay OFF until authorization. Do not create second money/stock ledger, do not mutate original payments, do not use bank/PSP as a substitute for owner-marked paid transactions in the basic V1 model.

## 6. Highest-priority outstanding release gates (owners)

1. **P0 FINANCE — Agent C + B:** actual source-tied payment correction posting, ACTIVE exchange original physical+money legs, upgrade additional payment, downgrade authorized refund, internal credit separated from actual collection; test rollback, idempotency, double-claim, tenant denial and reports.
2. **P0 PHARMACY — Agent E + A/D:** original lot/source location FEFO reserve → partial/full handover → release/expiry → original sold-batch customer return, inspected quarantine and canonical COGS/payment reversal.
3. **P0 PACK/G16 — Agent A/D:** exact original sealed/loose physical custody, opening/repack/mixed bundle, damaged receipt and crossbranch reverse/return; review six divergent legacy branch exclusive patches.
4. **P0 ELECTRONICS — Agent B + C/D:** ACTIVE warranty replacement, exact old/new serial custody, equal/upgrade/downgrade exchange and EMI adjustment via same authoritative writers.
5. **P0 MIGRATION — A00/migration owner:** reconcile actual all-installation historical schema ledger/checksums, create approved collision-free forward SQL manifest, 107 source candidate replay + negative roles and migration rollback on clean pinned SHA.
6. **P0 INDEPENDENT QA — Agent 5:** rerun changed-risk Fastify/PG18/tenant/financial conservation and authenticated Chromium exact final SHA after modules are complete, then Android emulator, signed APK, real camera/printer merchant acceptance. Do not reuse current dirty-worktree PASS as final SHA proof.
7. **P0 RELEASE OPS — A00 only:** verify actual existing scheduled DB+private R2 media backup receipts and independent applicable recovery evidence read-only; stage approved migration, source, auth smoke and rollback plan. No QA-agent production deploy.

## 7. Recommendation / handoff

**RECOMMENDATION: NO-GO / RELEASE NOT AUTHORIZED.** The integrated source contains useful, independently exercised real PostgreSQL 18 G16 workflows, but incomplete original ACTIVE money and stock business transactions, unadmitted candidate SQL, unresolved unique patches, exact-SHA gap and Android/recovery evidence prevent V1 certification under the owner's mandatory complete-ongoing-functionality rule.

This is a **versioned independent evidence report**, not an assertion that all checks were performed and not a source implementation patch. A00 may review/merge this report as documentation; no production merge, migration, activation or deployment is implied.
