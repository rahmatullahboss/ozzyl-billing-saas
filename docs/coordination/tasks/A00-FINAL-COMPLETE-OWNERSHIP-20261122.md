# A00 final completion — ownership and exact integration ledger

Date: 2026-11-22. This document records a source checkpoint, not release approval.

## Baseline
- Recovered integrated source: 5970571ef3ced723b8ea40a1689a679e45755021
- Main: bf792fff7ca4bcc079bc652b1770ef7f2d347340 (ancestor of baseline).
- PR #123 head f30a212034ede3e4809223fd1bc5c44e2527de41 is an ancestor; do not reapply.
- F efd036e037d243c5dfe08486131af7931831aa88 is an ancestor. Its 70-candidate PG18 evidence tests 7746f85582993d04d4605656448f715b4743d29c, NOT the final integration head.
- Local checkout /data/pos/ozzyl-a00-order-evidence-20261121 reported clean at 5970571e. npm run typecheck exit 0, 33036 ms. No fresh final SHA PG18/hardware certification from this run.

## Incremental owner matrix pinned to recovered baseline
| Owner | Head | Commits not in baseline | Scope and collision boundary |
|---|---|---:|---|
| A | 305e7a69bf2d37e0daac5d6e6ad190ab1f93b474 | 1 | Mixed-condition pack refund; refund-repository, g16-serial-nonstock, RefundDialog; unnumbered agent_a_immediate_mixed_condition_refund candidate; shared manifest A00-owned |
| B | 36ab581a84daf8e82c2e188c7173cfcdf917a88b | 8 | Exact serial exchange/warranty/opening; original serial custody, warranty routes, exchange workflow, writer ports, quote and evidence; cross-review with C for G10 allocations and A for pack custody |
| C | 2de02aca43b657b88f0f1ea86340d5a96ade98fa | 2 | Lifetime return credit and exact branch payment channels; finance-period and finance-report; G16BranchWorkspace shared with D |
| D | 14a4e2c3c43af057ea5dc49f7f5d9bb302cee5b8 | 1 | Location rename, transfer-list grants; g16-authority, g16-routes, g16-transfers; G16BranchWorkspace shared with C |
| E | 10e673e74240aa165b374589add2e33ec6d1d609 | 1 | Original GRN/FEFO location binding; batch-routes, PharmacyCustodyPanel, pharmacy UNNUMBERED_PHARMACY_G16_GRN_FEFO proposal; compare against baseline's newer whole-lot custody before overlay |
| F | efd036e037d243c5dfe08486131af7931831aa88 | 0 | Independent scoped verification; no parallel production mutation |
| A00 | 5970571ef3ced723b8ea40a1689a679e45755021 | — | Shared manifest, migration admission, shared UI conflict resolution, final combined SHA |

## Execution constraints
- No blind overlay of SQL function definitions; compare signature, body, ACL, owner, search_path and prior callers before selecting final combined function. Retain immutable registered migration history and do not assign production numbers to unadmitted proposals.
- No second stock/finance/serial ledger. Preserve original stock, serial custody, pharmacy provenance, and G10 posting authority.
- Reconcile C/D UI jointly; A/B refund and exchange atomically; E against later A00 pharmacy transfer. A00 updates manifest SHA256 only after source integration and verifies historical migrations.
- Thirteen divergent commits remain unmerged at this checkpoint. None is silently dropped. Worktree creation and source merge require local Git access; connected verification runner caps each call at 120 seconds, so 600-second timeout not supported there. Local exact release QA is mandatory; no hosted CI.
- Independent security/finance/stock approvals and migration admission remain distinct from automated test evidence. No production migration, feature flag, deployment, or real financial transaction authorized by this document.

## Gates
Software implementation: incomplete/unverified across newer deltas. Integration: incomplete. Independent verification: scoped older evidence only. Production migration: not admitted by this checkpoint. Deployment: unchanged. Physical hardware: not certified by this checkpoint.
