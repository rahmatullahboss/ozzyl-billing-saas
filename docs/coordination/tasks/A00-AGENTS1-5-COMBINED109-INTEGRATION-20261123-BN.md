# A00 — Agent 1–5 source integration and combined 109 review (23 November 2026)

## Exact tested and merge state

- Repository: `rahmatullahboss/ozzyl-billing-saas`.
- Starting GitHub integration SHA: `6dbca238ae4efa32085e3ce0df0fc5d9da275795`.
- Agent 1: `task/agent1-g16-one-sided-custody-20261123@3ebe3a92` (G16 source/destination cashier permission and read-only transfer destination directory). **Source MERGED into A00**. Actual core 38/38 and GRN 11/11 were reported by Agent 1 on their exact branch; combined A00 rechecked 390px Chromium 3/3. Hardware not accepted.
- Agent 2: `task/final-agent-b-serial-warranty-20261122@84b16b7c` (EMI canonical historical return/refund/source classification, owner cancellation and fresh statement). **Source MERGED into A00**. Agent reports synthetic EMI PG 9/9, legacy G10 58/58 (not ACTIVE G16). Combined A00 rechecked Chrome 5/5, source money unit tests. Actual ACTIVE Warranty/Exchange remains OPEN.
- Agent 3: `task/final-agent-c-g10-finance-20261122@d029026a` (new exact original *manual BANK/MOBILE recorded noncash* compensating correction posting and signed reporting; original payment unchanged). **Source MERGED into A00**. Combined A00 ran real PostgreSQL 18 original correction: owner POST, immutable negative journal, due/branch report, rollback, replay, source refund ceiling and concurrent distinct keys PASS. CASH/method replacement/external physical refund and G10 ACTIVE settlement remain OPEN.
- Agent 4: `task/agent4-pharmacy-canonical-posting-20261123@8d93c8f6` (original immutable manual recalled-lot owner contact log; **not a customer notification**). **Source MERGED into A00**. Combined A00 ran actual authenticated POST against verified original recalled batch and sold invoice: role/unsold/wrong-invoice denial, same-key replay, append-only write, immutable DB trigger, pagination, no stock/money effects PASS. Reservation/handover/partial customer return remain OPEN.
- Agent 5: `qa/agent5-independent-v1-cert-20261123@207c4fab` (independent **NO-GO** certificate pinned to earlier `6dbca238`, source and synthetic subset tested). **QA document MERGED into A00**. It explicitly did not certify current combined 109, actual Android hardware or live migration. Maintain NO-GO until Agent 5 reruns against final SHA.

## QA-only SQL reconciliation

- Original registered migration ledger: **87 unchanged**, hashes preserved.
- Original QA candidate prefix #1–107 unchanged, append:
  - #108 `g16_payment_correction_non_cash_posting_UNNUMBERED.sql`, SHA256 `7fbf53fa3c4357651a88fc216c5a257c2c9fbf435384bb35af74fb47ce236ccc`.
  - #109 `agent4_pharmacy_recall_manual_contact_UNNUMBERED.sql`, SHA256 `08059aedc222b05aa15d5daff2ee4a44442f3901d2fea0fbb57bf0f887824437`.
- Both are **NOT_ADMITTED**. No numbered migration, production installation, promotion or LIVE activation was run.
- Fresh, separate PostgreSQL 18 disposable `g16qa`: **109/109 installed**. Same synthetic original Pharmacy source/FEFO/hold **19/19 PASS**. Exact combined catalog `scripts/a00-combined109-catalog-pg18-qa.ts`: **73 pinned original SECURITY DEFINER signatures/owners/ACL/source bodies, 49 private trigger checks**, isolated correction role (no stock DML) and original pharmacy manual-contact RLS/immutability PASS. The 107 prefix's source code is preserved.
- Populated migration + replay/rollback/backup restoration + mutation checksum proof: **196 QA entries PASS** with original 87 unchanged and `unapproved_sql_enrolled=false`.
- Focused `showroom-emi-money-history`, `g16-finance-period`, `agent4-pharmacy-recall-manual-contact` source tests: **14/14 PASS**.
- Chromium: EMI **5/5**, G16 one-sided/origin recovery **3/3**, payment correction review/withdrawal **2/2**, Pharmacy bulk hold **1/1**. These are mock UI / transport tests, not actual device or full merchant UAT.
- TypeScript and Web + bundled API build: **PASS**, non-blocking existing Vite/Rollup large-bundle and vendor annotation warnings.
- Exact PostgreSQL correction QA script updated to accept controlled ephemeral `55xxx` loopback ports and **explicit** opt-in for a previously installed combined candidate, with original restricted definer-owner proof; never touches production DB.
- Current new source contains no broad new bank integration, no extra stock ledger, no fake customer notification and no audited production approval.

## In-progress and open hard release gates (owner says NO V2 DEFER)

| ID | Owner | Actual current state | Remaining executable acceptance |
|---|---|---|---|
| G16-P0 | Agent 1 | One-sided custody merged; delegated source/destination 390px browser and agent PG proof | Original opening of each installation, full real cross-shop/branch stock + unit/pack/serial/medicine transaction matrix, merchant physical count and device |
| EMI-P0 | Agent 2 | Original EMI cancellation/history/reconciliation merged, browser PASS | ACTIVE G16 warranty replacement, original equal/upgrade/downgrade exchange, original invoice EMI adjustment + financial/stock COMMIT |
| FIN-P0 | Agent 3 | Original manual noncash amount correction actual posting PASS | CASH method correction, incorrect method replacement, authorized original payout/refund/drawer reconciliation, ACTIVE G10 settlement and full audited P&L |
| PHARMACY-P0 | Agent 4 | Manual operator-reported recall-contact POST PASS, no actual call; FEFO/hold/supplier return tested | Canonical original batch-specific reservation → partial/full handover → cancellation → expiry, customer partial/full return with original refund/COGS, inspected release; real licensed operator |
| QA-P0 | Agent 5 | Older independent NO-GO evidence merged | Independent clean final SHA PostgreSQL 18/RLS/money/stock, actual logged-in browser, Android emulator & real Bluetooth/USB/camera/scanner, backup restore/migration approval |
| MIG-P0 | Migration owner + A00 | 109 *unadmitted* forward proposals, 87 source history preserved | Inspect **actual installed** histories read-only, resolve version collisions, authorize additive forward numbers with independent restore and dry-run |
| RELEASE-P0 | A00 | Five source branches merged into QA integration; no advanced features activated | Only after all ongoing P0 functionality complete and QA + hardware approved: safe `main` merge, schema migration, Docker production deploy, exact SHA smoke, rollback report |

**Explicit release policy supersedes old core-vs-advanced language:** all previously initiated V1 business workflows must finish **before V1 release**. Do not classify an unfinished ongoing module as V2 to circumvent this owner's instruction. Code merge into A00 is not permission to merge unadmitted runtime schema callers into `main` or to deploy them.

A00 owns the next merge, source SHA tracking, reopened blockers and handoffs. Agent 5's NO-GO remains valid until a new independent signoff on the exact final SHA. Keep all unadmitted advanced feature flags OFF.
