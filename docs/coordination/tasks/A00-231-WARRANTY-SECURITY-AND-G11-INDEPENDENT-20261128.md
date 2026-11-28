# A00 — 231 proposed migration Warranty/Finance security and G11 independent QA evidence

Date: 2026-11-28 (Bangladesh). **Exact tested source HEAD**: `a1898ffb75558569fa6545298c119de0c28334e7` (`origin/main` matched before and after tests). No application source, historical migration, or production data altered in this run.

## What was actually executed

All tests ran against local isolated **PostgreSQL 18** disposable databases and the original authenticated React/Chromium/Fastify/finance test harness. The **87 historical registered migrations** and **144 proposed review-only forwards** formed a synthetic 231-entry migration ledger; this did not admit or run the 144 proposals in Production.

| Direct executable command (each with `NODE_ENV=test`) | Exit | Specific authoritative receipts |
| --- | --- | --- |
| `A00_G16_231_CASH_ROLE_TENANT_QA=YES node scripts/a00-v1-231-warranty-cash-role-tenant-qa.mjs` | 0 | `A00_231_FUNDED_WARRANTY_CASH_ROLE_TENANT_BOUNDARY_PASS`, `A00_NUMBERED_231_FULL_WARRANTY_6_OF_6_AND_LEDGER_PASS`, `A00_V1_231_FULL_AUTHENTICATED_FINANCE_SALVAGE_PASS`, `AGENT6_CANONICAL_DISPOSABLE_DESTROYED` |
| `A00_G11_G16_231_SCHEMA_QA=YES A00_FINANCE_236_SOURCE_CHAIN_QA=YES node scripts/a00-v1-231-migration-security-qa.mjs` | 0 | `A00_231_G11_G16_COLUMN_ONLY_NOESCALATION_AND_FORCE_RLS_PASS`, `A00_231_G16_GENERIC_APP_CANNOT_DISABLE_SERIAL_GUARDS_PASS`, `A00_FINANCE_236_EFFECTIVE_SELECTOR_AND_DEFERRED_WARRANTY_G10_FENCE_PASS`, `A00_G11_G16_231_CANONICAL_PG18_PASS`, `A00_231_G11_G16_MIGRATION_SECURITY_QA_PASS` |
| `A00_G16_DEFERRED_ORIGINAL_231_QA=YES node scripts/a00-v1-231-warranty-deferred-adversarial-qa.mjs` | 0 | `A00_231_G16_PROTECTED_REFUND_COMMIT_FENCE_ACTUAL_PASS`, `A00_231_ORIGINAL_REFUND_DEFERRED_TX_DENIAL_PASS`, `AGENT6_CANONICAL_DISPOSABLE_DESTROYED` |
| `A00_G16_231_CASH_ONLY_TAMPER_QA=YES node scripts/a00-v1-231-cash-only-privileged-tamper-qa.mjs` | 0 | `A00_231_CLAIM_BOUND_CASH_ONLY_PRIVILEGED_TAMPER_FENCE_PASS`, `A00_NUMBERED_231_FULL_WARRANTY_6_OF_6_AND_LEDGER_PASS`, `AGENT6_CANONICAL_DISPOSABLE_DESTROYED` |
| `A00_FROZEN_231_QA=YES node scripts/a00-v1-231-frozen-source-acceptance.mjs --sha=a1898ffb75558569fa6545298c119de0c28334e7 --phase=independent` | 0 | `A00_FROZEN_231_CASE_PASS` (G11 Agent5 original 32 full), `A00_FROZEN_231_PHASE_PASS`, `phaseComplete:true`, original disposable cleanup PASS; `finalIndependentAgent5Certified:false` |

Each command explicitly set `NODE_ENV=test`, used built-in temp DB safety assertions, and completed successfully. The original four `security` cases were each run **directly** in their source wrappers, not relabeled as a combined frozen `--phase=security` acceptance; do not claim that the latter orchestrator ran.

### Failure history resolved, scope of the fix

The previously failed 231 Warranty security acceptance used the authenticated Chromium fixture with **owner approval before confirming actual physical CASH payout**. The UI correctly invalidated stale owner confirmation after changing material cash terms, leaving the test's POST button disabled. A prior source-only QA fixture fix at Main `a1898ffb` preserved the safe UI behavior, asserted owner approval reset, and reconfirmed the owner before authenticated POST. The 231 original test subsequently passed without any product backend rule weakening.

### Additional security observations

- The direct schema/ACL run verified a **72-entry original prefix** in the business wrapper, **87 registered originals** in the specific schema/ACL wrapper, failure rollback around proposed numbered step 245 (state 230), final 231 replay, unchanged historical hashes and exact restored 231 ledger. These are **different local test scenarios**, not conflicting production-ledger claims.
- Tenant role/epoch, original exact source authority, signed EMI, paid-backed Finance, original physical/serial state, G10 original refund and malformed manual-cash linkage negative cases passed against isolated schemas.
- A disposable PG18 container left by an **older incomplete test** was separately checked to have no active runner and stopped before these executions. The five current tests returned success and their own cleanup markers; no live or shared database objects were removed.
- GitHub origin/main was fetched and remained equal to tested HEAD after the runs. Live read-only `npm run release:v1:live-lineage:check` observed **72 installed canonical Billing entries**, SHA256 `926eb3ad6275f77aeb298df2f3e6bdd543aef68ad46eb55361f9860096515ca7`, unchanged. This is **one installation**, not an owner-attested complete estate.

## Release policy — unchanged HOLD

The exact `npm run release:v1:admission:check` still **exits 2**, with `INSTALLATION_CENSUS_NOT_ATTESTED` and `NOT_ALL_INSTALLATIONS_INSPECTED`. There are **144 review-only forward SQL proposals**, no Production admission or SQL authorization. Entire V1 independent Agent5 certification is **not** established by the G11-only independent phase. Real Android10 scanner/POS58/POS80 merchant hardware acceptance, production key/signing, owner cutover acceptance and Production deploy remain pending. No actual money, external provider action, payment, customer record, or live PostgreSQL schema was modified. No deployment was performed.

**Result:** current Main's 231 scoped security evidence is substantially improved; V1 Production remains **NO-GO** until its distinct required gates are satisfied.
