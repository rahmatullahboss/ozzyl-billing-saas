# A00 — Loyalty real authenticated HTTP + PostgreSQL18 integration certification
Date: 2026-11-13, isolated candidate only.

Source: Agent09-L latest `task/agent09-l-loyalty-20261113` continuation merged without conflict into `integration/a00-release-ready-20261113`, after original 066 Storefront, 067 Warranty, 068 G07, 069 G08 and Marketing M3 safe-off.

## Independently repeated on combined 65-schema A00 source
- Created and destroyed **only** ephemeral Docker PG18 database `ozzyl_09l_realhttp_qa` bound to 127.0.0.1:55583. Mailpit pre-existing loopback-only. No production PHI/PII, real payments, provider calls, remote DB, cloud media or application deployment.
- `scripts/a00-prepare-loyalty-real-http-pg18.ts` requires explicit `A00_G11L_REAL_HTTP_QA_PREP=YES NODE_ENV=test`, demands fresh empty PostgreSQL18 database, installs 65 canonical SQL migrations and both *unregistered* Loyalty candidate SQL files and creates **distinct restricted** Auth Control/Session ephemeral LOGINs. Validated ordinary `ozzyl_app` has neither privileged group membership. No production role grant change.
- `G11_AGENT09L_REAL_HTTP_QA=YES NODE_ENV=test node --import tsx scripts/qa-agent09l-real-http-pg18.ts`: **16/16 actual authenticated HTTP + PG18 PASS**. Includes 2-shop verified registration/login, session cookie, paid invoice earn, exact BDT-poisha redemption, two concurrent 80-point attempts (one success one 409), same idempotency key replay, manual/Coupon precedence, owner void with restored points, refund exact-once, accidental schema-flag OFF rollback, legitimate/invalid referral, referral refund reversing bonus, SILVER/GOLD/VIP tier pricing, immutable wholesale snapshot, expired-lot denial and refund-after-expiry non-double debit.
- The time-travel expiry proof temporarily disables the immutable event trigger inside the **disposable QA-only database**, restores it before any HTTP call; no production source permits this.
- Existing 65-migration full six-shard native QA was 866 PASS/0 FAIL/15 SKIP **before** latest Agent09-L additions; do not treat it as a post-merge complete release result. Re-run combined native suite after further agent integrations.
- These two SQL files are **not in canonical migration manifest**, never applied on production, no live Loyalty schema/management/posting flag enabled.

## Release HOLD
Actual security negatives for independent Cashier role, CSRF, browser real API at 390/768/1280 still need separate tests. Agent12 production-equivalent login/session grants and Agent13 independently restored encrypted DB+private R2 media source backup remain external gates. Before any Loyalty activation: continuity migration numbers, production-size lock/replay, full suite, accountant/finance refund and coupon audit, credit/deferred and partial returns policy. No second checkout writer.
