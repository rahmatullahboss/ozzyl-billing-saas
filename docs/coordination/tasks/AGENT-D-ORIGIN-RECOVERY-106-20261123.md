# Agent D — A00 105 plus source-only origin custody: 106-candidate QA handoff (2026-11-23)

**Parent:** A00 `622999a23d943885172bff1ccf36d17c2ffe4fce`. **Owner:** A00 final integration and release. Branch contains 11eb3ad9 original remote return history recovery and the original source-only recovery reconciled against the **later** pharmacy whole-lot loss implementation (not the obsolete quarantine-only function), plus sequential procurement/remote-history tests. No main merge, numbered migration, eligibility activation or production deployment.

## Exact source and order

- A00 candidates **#1–105** retained in the same order and with the same expected SHA-256. All remain `NOT_ADMITTED`; original **87** registered migration ledger unchanged.
- New **#106**: `sql/candidates/agent_d_g16_reverse_origin_custody_UNNUMBERED.sql`, SHA-256 `b37721fcc111c3614b5137cb24d15056853c5c90f0323c57ba31f1e3b479ca66`.
- Source-only reverse receiving narrows the branch location-lock predicate on `RETURN_RECEIVE` **only**, leaving all forward/dispatch authorization, original transfer, serial/pack membership, Pharmacy LOSS/QUARANTINE, COGS/stock, tenant, actor, epoch and full event verification paths intact. The native tests require source grant, reject destination-only and foreign tenant access, redact destination and events and preserve idempotent single physical receipt.
- Unlike the older #93 SQL, the Pharmacy transfer function body at #106 incorporates exact #97 whole-lot transit loss handling. The source code, function owner, ACL and search_path are covered by strict read-only catalog verification.
- Independently runnable strict catalog: `env G16_QA_PORT=55975 node --import tsx scripts/agent-d-combined106-catalog-pg18-qa.ts`. Original A00 #105 catalog is **not modified**; the 106 successor changes the expected candidate count and verifies exact installed SQL source, 70 private definitions, 45 private triggers, pharmacy verifier scope and forced RLS.

## Disposable QA results (port 55975, native PG18)

| Test | Result |
| --- | --- |
| Fresh ordered candidate installation, registered migrations | **106/106 PASS; 87 unchanged** |
| Opening/history/authorized origin recovery | **11/11 PASS** |
| Exact serial custody | **9/9 PASS** |
| Pharmacy whole-lot receipt, transit loss, disposal, supplier return | **15/15 PASS** |
| Cross-branch ordinary delayed order and remote cashier | **10/10 PASS** |
| Original Finance, payment allocation and payout | **10/10 PASS** |
| Strict catalog security/source parity | **PASS** |
| Original pharmacy digital invoice + relocated held supplier return | **PASS** |
| Dedicated Chromium source-only origin UI | **1/1 PASS** |
| Relocated held Pharmacy Chromium | **1/1 PASS** |
| Pharmacy whole lot Chromium | **2/2 PASS** |
| Sealed pack selector Chromium | **2/2 PASS** |
| `npm run typecheck`, `npm run build`, `git diff --check` | **PASS** |

Browser mock verifies mobile 390px source-only transfer detail without destination history, no Dispatch/forward Receive buttons, exact revision and original receipt payload, no full transfer GET, POST confirmation, and list disappearance after completion. The original shell may show a transfer *creation* form for all cashier users; server branch authorization remains the authoritative guard.

**QA-only HOLD:** Direct specialty cross-branch delayed sale (mixed pack, serial and pharmacy lot), proposed pharmacy reservation/handover/return/expiry composition, real device and payment authority, independent real browser/user/hardware end-to-end, and final A00 release admission remain outstanding. Do not copy older writers over newer E/A/B/C bodies. Do not deploy until A00 has source-specific grants, settled business P0s, independent review and separate approval.
