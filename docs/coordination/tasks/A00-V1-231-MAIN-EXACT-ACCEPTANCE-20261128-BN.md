# A00 — Full numbered 231 technical acceptance, exact main source

Date: 2026-11-28 (Asia/Dhaka). Source tested: `7ff835ce1d6f38f55b50410ec354aff69b0b75d3`. The exact clean SHA was verified by the original frozen runner before and after each case. The following are actual successful command receipts across the two 28 Nov verification sessions, not a new single combined invocation. Each run used disposable PostgreSQL18 and the existing reviewed 87 registered + 144 proposed migration manifest; no production SQL was applied.

## Technical runner coverage

Command form: `A00_FROZEN_231_QA=YES NODE_ENV=test node scripts/a00-v1-231-frozen-source-acceptance.mjs --sha=7ff835ce1d6f38f55b50410ec354aff69b0b75d3 --phase=<phase> --case=<id>`. Independent phase ran without --case.

| Phase | Case | Result | Duration ms |
|---|---|---|---:|
| core | G11_AUTH_27 | PASS | 17960 |
| core | G12_SESSION_18 | PASS | 9542 |
| core | G13_ORIGINAL_RECONCILIATION | PASS | 27313 |
| core | G16_ORIGINAL_FULL_11 | PASS | 33291 |
| core | G16_ORIGINAL_PAID_PARTIAL_3 | PASS | 31074 |
| core | G16_HISTORICAL_UNKNOWN_COST | PASS | 35875 |
| core | G16_SEALED_CARTON_TRANSFER | PASS | 27406 |
| core | G16_IMMEDIATE_MIXED_SALVAGE | PASS | 28946 |
| core | G16_EXACT_SERIAL_REPEATED_PARTIAL | PASS | 35125 |
| core | G16_TRACKED_NONSTOCK_DISPOSAL | PASS | 33606 |
| core | G16_IMMEDIATE_NONSTOCK_DISPOSAL | PASS | 30022 |
| core | G16_PHARMACY_ORIGINAL_COST_FEFO | PASS | 27519 |
| core | G16_TRACKED_PAID_MIXED_NONSTOCK_OPEN_RESTORE | PASS | 30227 |
| security | G16_WARRANTY_SESSION_EPOCH_SHIFT | PASS | 97312 |
| security | G16_ORIGINAL_DEFERRED_REFUND | PASS | 90324 |
| security | G16_CASH_ONLY_PRIVILEGED_TAMPER | PASS | 94263 |
| security | MIGRATION_231_NATIVE_ACL | PASS | 16294 |
| independent | G11_AGENT5_ORIGINAL_32_FULL_231 | PASS | 14718 |

Core 13/13, security 4/4, independent runner 1/1: **18/18 distinct runner cases**. These are not 18 unique underlying business assertions; some original authenticated groups overlap. All individual runs returned exit 0 and `A00_FROZEN_231_CASE_PASS` with required original receipts; core/security case mode reports phaseComplete:false by design. Independent phase reported phaseComplete:true, but finalIndependentAgent5Certified:false; it is only the original four G11 suites, not independent whole-product signoff. Build (TypeScript, Vite, API bundle) PASS; source contract 12/12 PASS. No claim of full production V1 certification.

## Live readiness evidence

- Current canonical live migration checksum ledger 72/72 matches pinned historical snapshot. Production still 72 applied, 87 registered, 144 additional review-only. No production migration occurred.
- Storage preflight PASS, 212.7 GiB free, 15.01% on /data.
- 28 Nov scheduled backup had failed at DATABASE_R2_PUT (child exit 1; underlying reason unproven). Existing canonical runner was retried as incident recovery, genuine paired DB+media upload/download checksum and isolated restore PASS. Fresh UTC marker 2026-11-28T12:48:41.352Z; actual two output receipts validated by existing parseG20PairedBackup and appended to restricted shared backup log. Both backup freshness and paired metadata checks exit 0. Cron unchanged. Independent full production-copy upgrade/restore is not implied.
- Production container was observed healthy on older image candidate-31d8e757; no replacement.
- Android SDK adb inventory empty; physical merchant device, scanner and printer acceptance not performed.

## Outstanding gates (HOLD)

The read-only admission check still exits 2: INSTALLATION_CENSUS_NOT_ATTESTED and NOT_ALL_INSTALLATIONS_INSPECTED. The sole observed production Billing PG18 installation is canonical; offline/other-host instances cannot be inferred from the local census. Owner confirmation of actual estate scope is factual evidence, not equivalent to general approval to continue. All 144 proposals remain unadmitted and productionSqlAuthorized:false. Seven excluded overlapping candidate SQL alternatives still require semantic reconciliation; successful scoped current-schema behavior is not proof of old-vs-current equivalence, and genuine historical unknown-cost tracked salvage remains distinct from passed partial-return unknown-cost case. Preserve original 87 hashes and do not blindly apply excluded sidecars. Full independent final V1 acceptance, applicable owner Finance/Serial signoff, physical signed Android merchant acceptance and controlled production rollout remain outstanding.

This is a docs-only evidence consolidation; no new runtime or SQL change, no live cutover, no claim of release GO.
