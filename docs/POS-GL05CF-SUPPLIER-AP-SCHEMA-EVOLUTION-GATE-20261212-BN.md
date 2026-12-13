# GL-05CF — Supplier AP Acceptance Gate schema-evolution regression repair

**Date:** 2026-12-12

**Classification:** Source version drift fix, local PostgreSQL financial engine regression QA and read-only Production verification. **Financial Posting remains NO-GO**.

## Discovered issue

Production was legitimately updated to **300 canonical migration receipts** (latest `314_shop_medicine_primary_evidence.sql`, exact source SHA verified) while the GL05BS/GL05CE test-only gate still expected **299**, causing two source-proof unit failures and making the GL05CE integrated acceptance runner reject legitimate upgrade output. This was **not** an AP accounting authorization or a database mismatch; source code test assertions were stale.

## Fix

- `tests/gl05bs-canonical-migration-proof.test.mjs`: use the actual canonical manifest and raw SHA-256 of each checked-in SQL file, test valid AP-required prefix, current tip and future append, wrong/missing/rogue/duplicate receipts, altered SQL, missing SQL, invalid counts and manifest corruption. No arbitrary ceiling relaxation: the underlying AP prerequisite, prefix exactness, 500 maximum and SHA-256 checks remain unchanged.
- `scripts/gl05ce-supplier-ap-isolated-acceptance.mjs`: derive the migration marker and expected isolated QA version from the checked-in canonical manifest, rather than 299. Strictly validate that isolated stage definitions equal the four source-controlled expected stages (cannot substitute a shortened proof list). The read-only live financial handoff must still have an independently verified checksum, a valid installed migration prefix between the AP-requisite and current canonical version, explicit NO-GO and zero writes.
- `tests/gl05ce-supplier-ap-isolated-acceptance.test.mjs`: use exact source-controlled isolated stage definition, reject substituted proof requirements, fake approval, stale AP prerequisite, future unsupported migration and invalid counts.

## Results from exact current Main base

| Test | Result |
|---|---|
| GL05AW/BS/CD/CE focused node:test | **27 / 27 PASS** |
| Four fresh disposable PG18 integration scenarios: Cash, Return, Refund Loss, Refund Gain | **4 / 4 PASS** |
| Canonical PG18 migrations in each independent test database | **301 apply + 301 replay PASS** |
| Production installed source ledger and SHA256 source prefix | **301 / 301 verified** |
| Live Production application image | `ozzyl-billing:ops04-medicine-revisions-20261212`, source `fdb9169ade08709368ca0ed3c0f7fb24440ff902`, Healthy |
| Production PostgreSQL | Healthy |
| Live receipts / payables / supplier payments / AP journals | **0 / 0 / 0 / 0** |
| Current valid AP Liability mappings | **0** |
| GL journal INSERT by generic app | **DENIED** |
| Running Production container IDs & image before/after isolated QA | **UNCHANGED** |
| Production financial admission | **NO-GO (expected exit 2)** |
| Production writes from this change | **ZERO** |

A concurrent independent OPS04 app release changed the running image during the first 301-migration verification, and the runtime drift guard correctly **aborted that attempt**. After that release completed, the full 301-migration isolated acceptance was rerun with unchanged app+PG container IDs/images throughout the successful execution.\n\nThe integrated acceptance runner returns `ISOLATED_FINANCE_ACCEPTANCE_PASS` and `NO_GO_EXTERNAL_EVIDENCE` in one JSON object; exit code 2 is intentional financial denial, not a technical test failure. A user cannot claim accounting GO based on these results.

## What remains

Real merchant purchase/physical receipt and matching payable, an appropriate Owner-configured liability account independently approved by an accountant, source-locked final journal authorization, and independently reconciled bank/cash settlement evidence. No merchant data, signatures, approvals, posting permissions or Production balances were fabricated or changed.

**Release policy:** script/tests/docs change only. No application deployment or migration was needed to fix this mismatch. Financial posting remains disabled until an independently authorized accounting release.
