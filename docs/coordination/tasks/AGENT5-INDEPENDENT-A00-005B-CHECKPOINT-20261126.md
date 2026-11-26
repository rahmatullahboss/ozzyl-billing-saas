# Agent 5 — Independent A00 005b combined-source checkpoint
**Date:** 2026-11-26 (Asia/Dhaka)
**Application baseline:** `005b9e16ab17ae34946c086d095d519479102acb`
**GitHub PR:** #146 / `integration/a00-final-complete-20261122`
**QA-only branch:** `task/agent5-independent-a00-005b-qa-20261126`
**Release determination:** **NO-GO / HOLD**, not a final frozen-SHA V1 certification.

## Application/runtime integrity
Before the tests, this task checkout had exactly the A00 integration SHA `005b9e16`. The six changed files in this task are strictly QA harness/scripts and existing QA tests; no `src/`, `web/`, `shared/`, `sql/`, numbered migration, registered manifest, production configuration or Android-native files were changed. Three old fixed loopback port assumptions in G11 QA were generalized to dynamically allocated, explicitly opted-in **localhost** ports. QA containers have strict random names and verified `ozzyl.qa` labels; only their own Docker containers are removed. Original test names, transaction/RLS/identity assertions, SQL role boundaries and financial/stock invariants remain unchanged.

## Independently executed on A00 005b combined application source

| Evidence | Command and observed scope | PASS | FAIL | SKIP | Classification |
| --- | --- | ---: | ---: | ---: | --- |
| G11 original first pending test | `AGENT5_G11_DISPOSABLE_QA=YES node scripts/agent5-g11-original-skips-independent-pg18.mjs` — `tests/g11-loyalty-pg18.test.ts` | 14 | 0 | 0 | PASS |
| G11 original second pending test | Same run — `tests/g11-loyalty-pg18-finance.test.ts` | 6 | 0 | 0 | PASS |
| G11 original third pending test | Same run — `tests/g11-coupon-eligibility-pg18.test.ts` | 9 | 0 | 0 | PASS |
| G11 original fourth pending test | Same run — `tests/g11-loyalty-owner-dashboard-pg18.test.ts` | 3 | 0 | 0 | PASS |
| Actual authenticated Fastify/PG18 G11 | `AGENT5_G11_AUTH_LOCAL_QA=YES node scripts/agent5-g11-authenticated-independent-pg18.mjs` | 27 | 0 | 0 | PASS |
| G16 whole-lot Chrome fixture | `npx --no-install playwright test --config browser-tests/g16-pharmacy-whole-lot.config.ts` | 2 | 0 | 0 | PASS — mock API/Chromium only |
| R10 real authenticated Chromium | `OZZYL_ELECTRONICS_DISPOSABLE_QA=YES node scripts/verify-electronics-disposable-pg18.mjs r10-browser` | 2 | 0 | 1 | PASS — other independent specialized opt-in intentionally skipped in this invocation |
| TypeScript | `npm run typecheck` | PASS | 0 | — | PASS |

The first four original G11 skipped tests represent **32/32 executed named/subtest assertions, zero skips, zero fails** on one exact A00 005b application source. The authenticated G11 original Fastify request path executed **27/27** with actual synthetic verified Owner login, two-shop RLS, concurrent point redemption, refund reversals, immutable coupon scope, server-repriced MUS bundle, exact invoice/stock/points event and idempotent replay. No mocked HTTP business endpoint or external provider.

All G11 schemas ran original 87 registered migrations + three **NOT_ADMITTED** G11 QA-only sidecars with verified least-privilege role boundaries. The four skip tests used two separate ephemeral PG18 databases, one cloned from the same fresh synthetic setup; the HTTP test used a fresh separate PostgreSQL18 container and an independent Mailpit container. Both successful runs print explicit task-owned container cleanup evidence.

### Reproduced QA setup error (not hidden)
- First four-test attempt: loyalty 14/14 and finance 6/6 passed; coupon's deferred SQL test attempted invoice number 1 from a default empty `invoice_sequences` row while the combined synthetic loyalty fixture already had invoices numbered 1–6. PostgreSQL **23505 correctly enforced the immutable (shop_id, invoice_no) uniqueness**, making two coupon subtests fail because of fixture composition.
- Repaired only the **ephemeral fixture sequence** by setting each shop's `invoice_sequences.last_number` to the genuine maximum existing fixture invoice number, leaving all original database constraints, coupon parity and application source unchanged. Fresh retry: 14/14, 6/6, 9/9 and 3/3 PASS.
- Initial preflight refused a managed local terminal's `CI=1`; adjusted this local-only runner to accept explicit opt-in while still forbidding `GITHUB_ACTIONS`, production mode, unlabeled Docker instances and non-loopback connection. No GitHub CI or remote runner was used.

### Evidence reused, not misrepresented
- PR #146 baseline six native shards: **1,636 PASS / 0 FAIL / 35 SKIP**.
- Agent 5's prior exact original-file disposition: 30 PASS (scoped earlier baseline) / 0 FAIL / 4 G11 pending / 1 owner-deferred SMS, with exact names and source in `AGENT5-V1-REMAINING-SKIPS-20261126.md`.
- Four G11 pending original tests now independently closed **on 005b**. Overall **34/35 original skip cases have positive evidence**, 0 unresolved original skip FAIL, and SMS remains **owner-deferred**; this does **not** mean 1,636 + 34 have all been rerun on 005b.
- A00 integration previously ran 74/74 G11/MUS focused, 9/9 migration contract and exact-current Web/API build PASS. Reuse valid evidence; do not rerun six unchanged native shards or recreate backup/restore drills for QA-only changes.
- R10 specialized R02/R06/R09 previously independently passed on task baseline and is intentionally not re-executed in the current R10 Chromium-only invocation. Its SKIP in the latter is an **opt-in selection**, not a missed original V1 skip.
- G16 Chromium 2/2 uses mocked backend transfer options; it is not live physical-stock authorization.

## PASS / FAIL / BLOCKED matrix — checkpoint, not frozen release

| Acceptance domain | Status | Accurate boundary |
| --- | --- | --- |
| G11 original four skips and all 32 checks | **PASS** | Actual isolated PG18 with least-privilege roles and original source assertions |
| G11 actual authenticated HTTP positive/hostile flow | **PASS** | 27/27 on A00 005b; synthetic two-shop checkout/refund/stock, real original Fastify/PG18 |
| R10 authenticated Chromium checkout/receipt state | **PASS** | Actual isolated synthetic PG18; hardware print not tested |
| Pharmacy whole-lot browser fixtures | **PASS (mock)** | 2/2; actual physical line posting cannot be inferred |
| TypeScript and reviewed application source integrity | **PASS** | Current QA changes do not modify business source |
| Original native skipped-test register, excluding SMS | **PASS (evidence-composed)** | 34 positive named cases including 4 exact-005b G11 independent, others reused with stated provenance |
| SMS opt-in suite | **BLOCKED / OWNER-DEFERRED** | Keep transactional SMS OFF, no provider activation |
| G16 paid mixed partial-return original 221 package | **FAIL / HOLD (A00-reproduced)** | Actual HTTP 409 before approved positive salvage; Agent 3/A00 owns correction, Agent 5 did not claim independent reproduction |
| Android USB host ESC/POS printing | **BLOCKED** | Missing direct USB host transport per A00 checkpoint; do not claim physical printer PASS |
| Full 221 proposed forward SQL admission | **BLOCKED** | 87 registered original + 134 forward candidate QA-only; every installed lineage, semantics and authorized numbering require Agent 6/A00 signoff |
| Physical scanner, serial/IMEI and merchant/provider real operations | **BLOCKED** | No real hardware, provider cash settlement or merchant operator witness |
| Signed Android release, applicable paired recovery and cutover scope | **BLOCKED** | Debug/emulator and read-only backup markers are not a signed release or complete installation-specific acceptance |
| Exact **final frozen SHA** after pending Agent 3/Mobile/Agent 6 integrations | **BLOCKED** | A00 `005b` remains a **checkpoint**, not the approved frozen candidate |
| Production release | **NO-GO** | No production SQL, feature activation, Main merge or deployment |

## Next ownership handoffs
1. **Agent 3 + A00:** reproduce/repair the paid mixed partial-return 409 under the proposed 221 numbered QA schema; require successful positive salvage with immutable original SALE/REFUND/COGS/receivable parity, tenant negative, rollback, race/idempotency and no invented money. No guard relaxation.
2. **Mobile Agent + A00:** complete actual Android USB host ESC/POS transport and instrumented hardware acceptance, preserving Bluetooth/network and default OFF policy until approved.
3. **Agent 6:** finish all-installation historical installed-ledger roster and independent 134-forward admission/role/rollback review, maintaining 87 historical checksums and candidate governance.
4. **A00:** integrate reviewed deliveries, record qualified test evidence, freeze one new immutable exact SHA and request **Agent 5 final independent certification against that SHA**. Existing 005b evidence may be reused only where unchanged contracts match.
5. **Agent 5:** independently rerun affected original paid-return/Finance/stock/security/browser/mobile + schema interfaces on the actual final frozen SHA. Keep SMS deferred and production HOLD pending external acceptance.

**No production deployment. No production SQL. No real merchant/provider effects.**
