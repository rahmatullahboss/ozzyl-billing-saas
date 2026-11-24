# Agent 4 — Pharmacy race denial-reason QA hardening (2026-11-24)

**STATUS: TEST-ONLY / FOCUSED POSTGRESQL 18 PASS / V1 RELEASE HOLD.**

- Baseline A00 integration SHA: `0097c37c9756d04fc1d950f85edd27a6becd1c0d` (clean detached copy).
- Test assertion commit: `19edc333c11b4690450a82e8198fa46cffd7c7cc`.
- Exact affected path: `scripts/a00-g16-pharmacy-location-http-qa.ts` ONLY; five existing Pharmacy SQL proposals and original billing, stock, COGS, Finance, permissions, transfer and return business writers remain **untouched**.
- Supersedes the unresolved P2 Codex review feedback on **PR #133**. A00 already adopted the reservation-versus-dispatch test and dispatch-first control without merging that divergent old PR. Do **not** remerge PR #133 wholesale.

## Focused flaw fixed

The existing original same-lot `Promise.allSettled([dispatch(), reserve()])` test accepted **any** `reserve()` rejection as a valid dispatch win. A deadlock, fixture SQL failure, permission denial, missing table or other unexpected error could be misclassified as safe stock/claim rejection.

The new **test-only** `assert.match` checks the actual rejected reservation reason for the existing canonical business-denial patterns `G16_ORDER_SOURCE_INSUFFICIENT` or `PHARMACY_G16_CLAIM_SHORTFALL`. Other errors now fail the test. It retains the existing exact stock, original lot custody, transfer receipt, one-winner, replay, tenant and zero-fake-SALE-COGS assertions; the fourth dispatch-first case is **ordered** (not misreported as a simultaneous dispatch-first race). No production guard was weakened.

## Executed real test evidence (only disposable DB)

- Clean isolated source worktree `/data/pos/ozzyl-agent4-0097-combined-fixture-20261124` at exact A00 `0097c37c...`; test patch content verified byte-for-byte against GitHub A00 file plus **only** the targeted additional assertion. `git diff --check` **PASS**. `npm run typecheck` **PASS**.
- Disposable loopback Docker `postgres:18-alpine`, synthetic `g16qa` at `127.0.0.1:55878`; exact **87 historical numbered migrations**, original **110 pinned A00 QA-only candidates**, the five already existing Agent4 pharmacy successors in strict order, followed by Agent1 custody + Agent3 original/immediate CASH + A00 CASH ACL = cumulative **110+9 unnumbered QA-only candidate overlay**; historical ledger remained 87. Redundant CASH function permission restricted (PUBLIC and app denied).
- Actual authenticated Fastify/PostgreSQL 18 original Pharmacy posting suite using existing Agent4 original reservation, FEFO, handover, return, supplier-race, recall, expiry, multi-unit, tenant and direct reservation-versus-dispatch flags: **31/31 PASS**, including the three genuinely concurrent `reservation`-first races and one distinct ordered `dispatch`-first control after this patch.
- Separate original whole-lot dispatch, reverse origin recovery, quarantine, disposal, transit loss, damaged supplier return and bulk hold with `AGENT_D_ORIGIN_RECOVERY_QA=YES`: **18/18 PASS**. Normal source-side detail 200, both branches revoked 403, restored source-only origin recovery 200 and wrong batch receipt 409 are policy-consistent.
- A diagnostic all-flags *single-shop* combined run passed the first 31 cases then encountered an unrelated **test fixture collision**: the historical whole-lot test assumes an exact two-batch dispatch-option set, while Agent4's earlier test had legitimately introduced additional saleable product batches. Before this, the diagnostic also reproduced duplicated `branch_memberships` insert when both groups share the same synthetic shop. Do not misclassify either as a production transfer or permission bug. It is **not** certified that all opt-in groups can run simultaneously against one seed/shop. The original two separate flag groups use independent randomized shop fixtures and are individually PASS. No broad fixture rewrite or weakened batch selection assertions are included in this narrow P2 fix.

## Release/authority boundaries

1. **A00 is the only integration authority.** Review/admit this single QA test assertion if qualified; do not blindly merge divergent PR #133. No `main` merge, production SQL/ledger writes, flags, migration numbering, release deployment or R2 backup change performed.
2. The test is an **Agent 4 self-report** and not Agent 5's independent final SHA-specific release certificate. Original React checkout UI, signed browser checkout-versus-dispatch, real paid CASH/other refund payout/shift, licensed pharmacist/operator inspection, Android/camera/scanner/BT printer and merchant witnessed acceptance remain separate holds.
3. Original 110+9 SQL is **NOT_ADMITTED**. A00 and Agent6 still own all-installation read-only lineages, forward-only numbering, historical electronics variant and approved recovery/rollback. Keep V1 **NO-GO** pending independent production readiness proof.

**Disposition: narrower test oracle fixed and executable QA passed; no duplicate Pharmacy writer and no new release permission.**

## Further exact-branch original Chromium acceptance (2026-11-24)

- Checked out exact PR #134 previous head `03adbe9c8e6ee69cb979e816c37695eab471d768` as clean detached `/data/pos/ozzyl-agent4-pr134-browser-20261124` without touching the shared A00 tree. Installed the pinned packages with `npm ci --no-audit --no-fund`; `npm run build` **PASS** (Vite/React+Fastify). Build emitted only third-party PURE annotation and bundle size warnings, not TypeScript or API failures.
- Started separate disposable `postgres:18-alpine` loopback `127.0.0.1:55880/g16qa`. Strict historical migrator applied exactly original registered **87/87**, pinned **110/110** QA-only candidates and existing five Pharmacy successors in their approved QA order; historical ledger **87**. Applied existing Agent1 custody, Agent3 original CASH, Agent3 immediate CASH and A00 drawer ACL unnumbered successors in exact QA-only order: **110+9** overlay; verified restricted function owner `ozzyl_g16_shift_handover_writer`, `PUBLIC EXECUTE=false`, `ozzyl_app EXECUTE=false`.
- Original fully flagged Agent4 Pharmacy native/HTTP plus same-source React/Chromium/browser acceptance **32/32 PASS, 0 FAIL** against this combined 110+9 disposable schema. It includes **case 31** three genuinely concurrent original new reservation-vs-whole-lot dispatch races and fourth separately ordered dispatch-first rejection with **specific expected business denial**, original exact stock/claims/COGS, and **case 32** real headless Chromium displaying React order worklist, browser user-click handover, browser user-click inspected partial/full return, original Fastify endpoint responses, database stock/quarantine/COGS equivalence and same-key replay.
- **Evidence boundary:** Case 32's buyer order was created through authenticated same-origin **browser fetch API**, **not** the React Checkout modal/form; no real customer, licensed pharmacist physical inspection or bank payout occurred. The original browser return is `refund_minor=0`, while a separate original authenticated native Fastify case certifies only recorded `MANUAL_BANK` refund/COGS. Do **not** equate this with real cash refund disbursement or regulated physical handling.
- Test-only changes remained exactly the five-line rejection reason assertion. This was an **Agent4 scoped functional PASS**, not the independent full A00 release certificate. Original combined two optional whole-lot and claim suites still require isolated synthetic fixtures due to cross-fixture stock assumptions; run them separately.
- A00 exclusively reviews/merges the narrow QA correction. No production source SQL, migration numbering, real device, customer data, flags, payment, automatic backup, deployment or release authority changed.
