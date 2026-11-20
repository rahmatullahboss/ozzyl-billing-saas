# SERIAL-P0-S1 — authenticated HTTP acceptance, 2026-11-20

Source baseline: PR #123, f30a212034ede3e4809223fd1bc5c44e2527de41.
Task branch: task/a00-serial-loose-http-acceptance-20261120.
Only the existing disposable Serial loose-GRN QA script changed; no production implementation, schema, flags or migration manifest changed.

## Tested
Fresh task-owned disposable PG18 container ozzyl-serial-httpqa-20261120, loopback 127.0.0.1:55893/g16qa; synthetic data only.
- G16_QA_PORT=55893 node --import tsx scripts/g16-pg18-runtime-qa.ts: 36/36 PASS.
- G16_QA_PORT=55893 node --import tsx scripts/g16-tracked-order-pg18-qa.ts: 13/13 PASS.
- G16_QA_PORT=55893 node --import tsx scripts/a00-final-combined-candidates-pg18-qa.ts: PASS, 87-entry ledger unchanged, four candidate SQLs installed, app DML fence preserved.
- G16_QA_PORT=55893 node --import tsx scripts/serial-loose-grn-pg18-qa.ts: 8/8 PASS, including new real Fastify inject against original authenticated purchase receipt HTTP route. Synthetic owner/session and explicit synthetic shop capability. Original HTTP 201, idem replay 200 with same receipt ID, mismatch 409, anonymous 401, revoked session 401, sealed-pack rejection 409, mismatched pack source 409. Exact final state: physical/global 2, location 2, serial units 2, memberships 2, metadata event 1, stock movement 1, payable 1 (200 minor units), receipt 1. No phantom payable/stock/serial on errors.
- Disposable container stopped and removed, git diff --check PASS.

Prior unchanged functional source evidence reused; no redundant full build or deployment. These are synthetic production-free local tests, not real hardware UAT. The HTTP test uses Fastify inject, not a deployed URL.

## Remaining gates
Sealed Carton/Box GRN, OPEN/REPACK, original serial location transfer and return/warranty, paid tracked order and actual cash settlement, certified opening and adjustments, installed migration lineage and independent exact-final-SHA security/stock/finance assessments plus physical Android testing remain HOLD. The new test specifically closes the previously missing authenticated loose-GRN HTTP acceptance gap, not those implementation gates.

Remote HEAD verified via GitHub connector before work. Server git fetch timed out; no shared worktree overwritten; proceeded from the exact local f30a2120 already matching the verified PR #123. No release authorization inferred.
