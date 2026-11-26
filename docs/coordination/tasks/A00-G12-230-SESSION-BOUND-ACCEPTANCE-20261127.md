# A00 — G12 session-bound acceptance on the complete proposed 230 schema

**QA date:** 2026-11-27 Asia/Dhaka  
**Application/source base:** `3ee3229745bed0bda4d57e727c7d22c9a7755afa`  
**Source change:** isolated harness only, `scripts/a00-v1-230-g12-acceptance.mjs`  
**Decision:** `G12_230_ISOLATED_BUSINESS_QA_PASS / V1_ADMISSION_HOLD`

## Exact reproducible check

```sh
A00_G12_NUMBERED_230_QA=YES NODE_ENV=test node scripts/a00-v1-230-g12-acceptance.mjs
```

This command refuses all preexisting PostgreSQL target environment variables and production/hosted execution. It creates a uniquely named temporary /tmp/ozzyl-agent6-* staging root, stages exactly 87 historical immutable SQL + 143 proposal-only forward files through the existing Agent6 source-pinned generator and the unmodified `src/migrate.ts`, and uses Agent06's existing original G12 assertions on one disposable PostgreSQL18 container. The temporary variation replaces **only** the old 87 + unregistered provisional 070 migration setup with canonical 230, and omits the unrelated stale G10 synthetic exchange stand-in. No historical SQL/source tests are edited. A temporary copy of the original test is deleted after execution; the original Docker fixture performs its own cleanup.

**Observed exit 0:** `A00_G12_FULL_NUMBERED_230_SESSION_BOUND_PG18_PASS`; actual `schema_migrations` ledger = **230**, and all **18/18** original G12 checks passed. These include original authenticated-cookie-bearer proof verified by PostgreSQL, FORCE RLS and owner/cashier/two-shop isolation, SQL forged actor denial, product repricing/shortage/disabled revalidation on restore, no auto-checkout, exact-ID replay, concurrency/CAS, permanent discard fence, cashier revocation, G15 same-shop product reconnect, native Fastify.inject routes, bounded expiry/retention and no financial invoice/payment/refund/stock writes. Original G10 synthetic stand-in is excluded, not counted as a G10 acceptance case.

**Important scope:** `Fastify.inject` uses a **synthetic authentication adapter** rather than the complete real HTTP session middleware. PostgreSQL session bearer and owner/cashier proof are real. Therefore this is **session-bound database and route-contract acceptance**, not independently certified end-to-end production HTTP login, actual hardware or release readiness. Agent6's 230-schema G11 authenticated Fastify and G13 authenticated integration proofs remain separate, valid task-source evidence. No provider, SMS, live database or merchant action was executed.

Two earlier unsuccessful **harness composition** attempts were visible and corrected: the generated runner initially used the original 87-schema working directory and was then missing the old final `output` local variable after substituting the schema setup. No G12 assertion failed in the actual 230 test run; the final corrected execution passes all 18 original checks. The final wrapper preserves the explicit ledger=230 assertion rather than relying on a synthetic count.

## Remaining release gates

- Finance/Agent3 semantic comparison of proposed 236 vs alternate ordinary refund claim/method selection and hostile pairing tests
- Seven serial/custody/COGS alternative overlay disposition on the final effective numbered PostgreSQL function/trigger set
- Complete authorized installation census and raw checksum/identity reconciliation, final A00 numbered migration admission, exact frozen SHA independent certification
- Real Android10 USB/BT/POS58/POS80/scanner merchant testing and owner-signed APK/release approvals
- No Main merge, live migration, SMS/provider activation or production deployment
