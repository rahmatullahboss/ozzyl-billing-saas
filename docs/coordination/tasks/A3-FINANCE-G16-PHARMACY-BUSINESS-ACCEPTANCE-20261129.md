# A3 — Finance, G16, Pharmacy business acceptance (2026-11-29)

**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Task branch:** `task/a3-finance-g16-pharmacy-20261129`
**Latest verified remote Main at task start:** `41c318ade4f84894dd54f41f8f8e325c68b3e2ba`
**Exact A1 reviewed candidate parent and last full QA re-run HEAD:** `f32859225c82836322a7d5e5c4135e95ad88630e`
**A1 migration manifest:** `docs/coordination/tasks/A00-G11-OWNER-232-REVIEW-MANIFEST-20261129.json`; SHA-256 `750411e0bb80665cb8487f9f6260046ff8db6472f0eb1e748f9a021888ceabc6`
**Migration provenance:** 87 historical registered + 145 review-only proposed SQL files (102–246), 232 entries; provisional 246 included; `ADMISSION_HOLD`, `productionSqlAuthorized=false`.

## Scope, source equivalence and decision

A3 **BUSINESS-TEST PASS on the A1-reviewed 232-file proposed schema** for the named cases, **NOT a production release admission**. All tests use original authenticated Fastify route handlers with isolated PostgreSQL 18 fixture unless marked mocked Chromium. They do not test-write Production, activate external payment/SMS providers, alter historical/registered SQL or bypass real G16 location-ledger and physical-count gates.

A1's `f3285922` adds only `scripts/a00-production-copy-offline-232.sh` and `docs/coordination/tasks/A1-FINAL-PG232-ADMISSION-HANDOFF-20261129.md` relative to Main `41c318ad`. A3 independently ran `git diff --quiet 41c318ad f3285922 -- src sql web shared android docs/coordination/tasks/A00-G11-OWNER-232-REVIEW-MANIFEST-20261129.json` → exit **0**, proving byte-identical application/SQL/manifest. Original source-backed 232 tests run before moving the A3 task checkout to A1's precise `f3285922` may be reused **for those unchanged inputs only**, not misrepresented as separately re-executed at `f3285922`. At that precise A1 HEAD, two Chromium tests and original authenticated order/cash suites were re-executed successfully.

All added code is QA adapter-only: `scripts/a3-232-g16-business-qa.mjs`, `scripts/a3-232-cash-order-qa.mjs`. The adapters assert that there is no preexisting database target, start a temporary `postgres:18-alpine` with a uniquely chosen localhost port, use original source-owned Fastify/PostgreSQL fixtures and their expected result markers, and teardown owned containers and disposable databases. They replace only QA manifest path, ledger count, and original test receipt labels for 232; **no source writer, SQL, RLS, transaction guard, feature flag or production runtime was changed**. No separate deployment.

## Actual commands and results

All commands ran in the isolated A3 checkout `/data/pos/a3-finance-g16-pharmacy-qa-20261129`, `NODE_ENV=test` where required. Except where noted, baseline business-source SHA is `41c318ad`, byte-identical with A1 `f3285922` in `src/sql/web/shared/android` and exact review packet.

| Test source/command | Original authenticated / PG18 result | Status |
| --- | --- | --- |
| `npx --no-install playwright test --config browser-tests/g16-pharmacy-whole-lot.config.ts` | 2/2 mobile Chromium scripted API-mock cases, **re-run at f3285922** | PASS, browser/mock only |
| `NODE_ENV=test A00_G16_232_FULL_RETURN_QA=YES node scripts/a00-v1-231-g16-full-returns-qa.mjs` | 11/11 sealed/loose G16 full returns, original serial, stock and money event provenance | PASS |
| `NODE_ENV=test A00_G16_232_PHARMACY_ORIGINAL_COST_QA=YES node scripts/a00-v1-231-pharmacy-original-cost-qa.mjs` | 8/8 original GRN, location FEFO, COGS, owner/cashier/tenant/replay; original lot cost **500** vs posted WAC **543** minor units | PASS |
| `NODE_ENV=test A00_V1_232_FINANCE_BUSINESS_QA=YES node scripts/a00-v1-230-finance-original-qa.mjs` | Original cash, zero-backed, funded Warranty **6/6**, persisted positive COGS salvage, restricted app role and migration-denial; 72→232 canonical upgrade and 232→232 zero-apply replay | PASS |
| `NODE_ENV=test A00_G16_DEFERRED_ORIGINAL_232_QA=YES node scripts/a00-v1-231-warranty-deferred-adversarial-qa.mjs` | Original refund without G10 allocation or physical cash payout **cannot commit**; forged app G10/refund and four unauthorized direct refund methods denied; rollback original evidence unchanged | PASS |
| `NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs serial-partial` | 14/14 exact Serial/IMEI repeated partial return, historical reserved pack, original serial/refund event provenance | PASS |
| `NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs paid-partial` | 3/3 paid same-line mixed partial return, manual bank refund, nonstock/damaged and exact COGS | PASS |
| `NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs sealed-transfer` | 3/3 original sealed carton between locations, reverse transit, receipt identity and stock conservation | PASS |
| `NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs nonstock-disposal` | 14/14 nonstock hold/inspection/disposal and damaged customer pack | PASS |
| `NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs immediate-mixed` | 3/3 immediate mixed stock/nonstock, original refund/COGS recovery | PASS |
| `NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs tracked-mixed` | 3/3 tracked mixed packed partial refund, stock/nonstock provenance and salvage WAC | PASS |
| `NODE_ENV=test node scripts/a3-232-cash-order-qa.mjs` | **5/5** order, partial payment, subsequent collections, handover, idempotent replay, cancellation; **6/6** Cash Shift open, drawer adjustment, existing seeded refund physical payout, close, role/tenant denials | PASS; **re-run at f3285922** |

**Case-count caution:** distinct suite totals overlap; don't sum these into an independent unique-case certification. `a00-g16-cash-http-qa.ts` seeds an original historic refund obligation (for physical Cash Shift payout), and does **not** independently originate a refund over HTTP; original refund creation and allocations are separately exercised in the paid G16/warranty/finance suites.

**Environment/provenance:** local Node v22.23.2, Docker `postgres:18-alpine`, disposable `g16qa`, non-production Fastify authenticated `inject` and Playwright Chrome. Original migration ledger checksum and source readback handled by original QA runners; A1 separately documents complete production-copy checksum/readback at exact `f3285922`. No production write, refund, order, physical stock movement, provider call or live migration occurred.

## Historical Pharmacy whole-lot Chromium failures

Prior independent Agent5 report at `67a8c3e...` had 2/2 **FAIL**, interpreted as absent batch controls. Current Main's tracker at `docs/coordination/tasks/OZZYL-BILLING-MASTER-COMPLETION-TRACKER-20261123-BN.md:428–433` documents **A5-001**: test fixtures omitted current detail-response authority fields `canDispatch`, `canReceive`, `canRecoverOrigin` and had an uncertified branch-summary mock. Current fixtures `browser-tests/g16-pharmacy-whole-lot.spec.ts:13,50` include those authority fields, and branch-summary mock is `ACTIVE/certified`. **2/2 PASS** re-run on both `41c318ad` and exact A1 `f3285922`. Classification: **obsolete mock fixtures, corrected in Main before A3**. No new application defect reproduced; no runtime/guard change was justified. Mocked UI **does not** prove a real location-ledger or physical-count activation.

## Independent review and non-merchant holds

1. Independent A2/Agent5 must review the exact A1 232 manifest, restricted executor roles and source functions; the seven omitted Serial/Custody/COGS alternative SQL proposals in A1 handoff lines 39–53 remain **individual semantic-admission HOLD**. A3 positives cover repeated serial partial, sealed transfer, mixed salvage and nonstock disposal, **but do not prove** all wrong-original, ambiguous historical cost, double-disposition, malformed old pack membership and joint negative cases across all seven.
2. Production installation lineage and 72→232 upgrade admission, owner/installation-specific data and ACL/RLS posture, backup/restore, A00 final release approval, independently confirmed candidate SHA and merchant-specific activation remain outside A3. The SQL package, including proposed migration **246**, remains **NOT ADMITTED**. Do not enable the frozen G16 ACTIVE location-ledger or physical stock adjustment without qualified physical counts and source gate.
3. Merchant-only prerequisites after separate software/SQL admission: genuine merchant inventory physical count (location, carton/box/piece and Serial/IMEI evidence), real Pharmacy batch/expiry and GRN operator verification, original sales/returns and cash reconciliation sign-off, actual scanner/printer/device acceptance where applicable, merchant/provider credentials and settlement acceptance, Android signed release/package acceptance where required. None was fabricated or executed against customers.
4. Exact software gaps not covered by these focused runs: all remaining A1 omitted-source adversarial cases, exceptional historical unknown-COGS transitions, cross-branch mixed pharmacy/serial delayed handover composition, and physical-count cutover. Classify these as **software/review HOLD**, not merchant-only completion.

## Handoff and release disposition

- **A3 source-code fixes:** none; no real application defect reproduced. Two new test-only 232 adapters; original app and SQL unchanged.
- **A3 business evidence:** **PASS** for the detailed authenticated synthetic/PG18 scenarios; the old two Chromium failures are now **PASS** after pre-existing fixture correction.
- **Final software admission/deployment:** **HOLD** pending A1/A2/Agent5 semantic approval, other remaining original negative-case gaps and A00 admission.
- **Production SQL / finance / inventory writes:** NONE.
- **Request to A00:** independently review A3 test adapters and original fixture outputs; pin exact combined integration SHA after parallel work converges, resolve the A1 seven omitted SQL alternatives, and only then decide the separate installation-specific release gate. Do not promote this task branch or 232 SQL solely on its synthetic PASS.
