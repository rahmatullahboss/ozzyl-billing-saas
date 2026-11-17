# POS-QA — Additional focused verification, 2026-11-17

**Source and isolation.** Checked the clean local `/data/pos/ozzyl-a00-non-electronics-final-20261116` worktree tracking `integration/a00-non-electronics-final-20261116`; authoritative GitHub A00 HEAD at review `bf1e44c5b8be75a738c77981d5665604df180fbd`; canonical main `58977612f274a9f42e10a4d84e90714545a99ad2`. Source files were not edited. This is an additional **focused QA check, NOT independent production release certification**. No disposable DB was provisioned for this check; previous A00 real PG18 evidence remains separately scoped and must not be misrepresented as rerun.

## New verification actually executed in this review

| Scope | Command | Verified |
|---|---|---|
| Combined TypeScript | `npm run typecheck` | **PASS** |
| MUS/G10 canonical source contracts | `node --import tsx --test tests/mus02a-selling-canonical.test.ts tests/mus03-transaction-adapters.test.ts tests/g10-immutable-mus-snapshot.test.ts tests/g10-pending-receipt-store.test.ts` | **23 PASS, 0 FAIL/SKIP** |
| G11/G12/G13/G15/G16 source contracts | `node --import tsx --test tests/g11-coupon-eligibility.test.ts tests/g12-retention-selling-unit.test.ts tests/g15-recovery-finish.test.ts tests/g13-reconciliation.test.ts tests/g16-branch-warehouse-contract.test.ts` | **55 PASS, 0 FAIL/SKIP** |
| G11/G13/G10/guest API-contract and privacy cases | `node --import tsx --test tests/g11-campaign-completion-routes.test.ts tests/g13-reconciliation-api.test.ts tests/g11-loyalty-owner-dashboard-pg18.test.ts tests/agent06-exchange-preflight.test.ts tests/guest-invoice-contract.test.ts` | **23 PASS, 0 FAIL, 2 SKIP** |
| Actual Chrome Guest Invoice | `npx playwright test --config browser-tests/guest-invoice-only.config.ts` | **9 PASS, 0 FAIL** |
| Full compiled React/Vite/Fastify | `npm run build` | **PASS** (existing Rollup warnings) |
| Android shared asset sync | `npx cap sync android` after Web build | **PASS** |
| Android environment and package | `npm run mobile:android:doctor`, `npm run mobile:android:release:preflight` | **PASS** after sync |
| Android actual instrumentation | `ANDROID_HOME=/opt/android-sdk npm run mobile:android:qa` | **BLOCKED:** `emulator-5560` not connected; no Android test completed |

**Totals in this additional check:** 101 PASS / 0 FAIL / 2 SKIP (focused Node tests), 9 PASS / 0 FAIL (real Guest Invoice Chrome), full TypeScript/build PASS. G13 PG18 API and G11 dashboard PG18 stand-alone tests were SKIP because explicit isolated QA environment opt-ins were not supplied; these skips are **not** hidden or converted into a PASS. A00 previously ran G13 real PostgreSQL separately, which is *not* the same as this independent run. Isolated Guest Chrome Vite printed `ECONNREFUSED` for unrelated backend proxies `/api/me` and `/api/public-config`; the guest tests do not exercise authenticated POS and all nine passed.

## Exact release blockers remain

1. **Migrations:** MUS 087–092 conflict with Electronics 087–092; zero renumber/registration decisions were taken. Auditing live, QA and pilot filename+SHA256 histories with Electronics owner is still mandatory. Provisional G10/G11/G12/G13 and post094 pharmacy schema not A00-certified.
2. **Financial completeness:** G10 downgrade requires real physical refund and internal credit split through one canonical writer and restricted executor. G11 coupon+MUS+bundle discount/loyalty parity and full RI REFUND/supplier-return physical-cost reconciliation are incomplete or fail-closed.
3. **G16 runtime:** branch/warehouse writer, grants, cutover, transfers, stock attribution and UI not implemented. Current G16 guards are only pure source-contracts.
4. **Pharmacy:** external licensed operator/legal product approval, post094 numbered schema, exact combined PG18 custody and physical merchant/hardware tests missing. Real dispensing stays OFF.
5. **G11/G13 providers:** no verified real marketing provider or bank/MFS remittance settlement; OUTBOUND and provider-paid claims must remain OFF.
6. **QA:** independent exact combined-SHA PG18 restricted-role/snapshot-upgrade and cross-finance/stock/browser/Android matrix remains incomplete. No connected Android emulator, no physical printer/scanner/scale/merchant UAT. Read-only current production backup+media and restoration/cutover evidence not checked.
7. **Deployment:** Main untouched; no production schema, providers, customer data, runtime flags or live service changed.

## Disposition and next actions

**SOURCE QA SUPPLEMENT ACCEPTABLE, PRODUCTION NO-GO.** Continue feature-specific independent high-risk PG18 QA once namespace and restricted roles are resolved. Assign genuine G16 runtime and G10 downgrade writer to implementation owners rather than describing them as finishing. Once an emulator is connected, run Android instrumentation; never call doctor/preflight an Android UAT pass. Keep Electronics changes in the separate owner branch.

This file is evidence of narrow tests only and must not be represented as the missing independent POS-QA final certification.
