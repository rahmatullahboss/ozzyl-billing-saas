# Agent 5 — Independent QA continuation v0.4: G10 same-transaction EMI receipt hardening

**Date:** 2026-11-24 (Asia/Dhaka)  
**Canonical reviewed integration:** `integration/a00-final-complete-20261122`  
**Exact tracked HEAD for independent focused testing:** `de25b91ebfdd02357c603ba5783a6d177354a2db`  
**QA status:** **INTERIM NO-GO — NOT FINAL RELEASE CERTIFICATION**. A00 has not frozen the exact final combined SHA.

## Source-first delta

Relative to previous independent v0.3 on A00 `5a66c2a1dd39b343bba4f447032d5cbe389fbea8`, the material code delta is A00 `17b3ae70b2fd402b897b8409fcbbc46aed614ecc` touching:

- `src/commerce/exchange-emi-settlement.ts`: original G10 signed cancellation/reschedule/replacement receipt checks, plus a new `showroom_emi_events` **same-transaction** proof (`xmin=pg_current_xact_id()::xid`) for the expected actor, plan, invoice and event action.
- `tests/showroom-emi-exchange.test.ts`: three new negative tests for falsified cancellation receipt, missing same-transaction immutable event, mismatched replacement invoice.

The remaining A00 commits `dc1dcdce...` and `de25b91e...` are tracker/migration-review documentation only. Existing `src/commerce/exchange-g16-warranty-preflight.ts` still returns `advisoryOnly:true,postingAllowed:false` and `reason:'G10_ACTIVE_LOCATION_WRITER_PENDING'`, **so this G10 improvement must never be represented as real positive ACTIVE G16 warranty-exchange settlement**.

New pharmacy reservation-vs-dispatch race [PR #133](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/133) is test-only, draft and not yet admitted to A00. Agent4 independently reports three race rounds, all **reservation-first**, not dispatch-first; Agent5 has not counted that Agent4 self-report as independent PASS.

## Executed independently by Agent 5 on 2026-11-24

All tests ran locally against tracked `de25b91e...` checkout `/data/pos/ozzyl-a00-qualified-integration-20261124-gpt6` (verified `git rev-parse HEAD`). No live DB or deployment.

| Actual command / check | Independent result | Evidence boundary |
| --- | --- | --- |
| `node --import tsx --test tests/showroom-emi-exchange.test.ts tests/exchange-emi-receipt-proof.test.ts tests/agent06-exchange-atomic-workflow.test.ts tests/agent06-exchange-financial-classification.test.ts tests/agent06-exchange-partial-settlement.test.ts tests/agent06-exchange-preflight.test.ts tests/g16-warranty-exact-unit-preflight.test.ts` | **53/53 PASS, exit 0; 0 FAIL, 0 SKIP** | Unit/mocked original G10 exchange, EMI and G16 advisory/preflight only. |
| `npm run typecheck` | **PASS, exit 0** | TypeScript sources. |
| `npm run build:api` | **PASS, exit 0** | Bundle generated for Fastify/migrator/expiry worker; no deployment. |
| Agent5 ephemeral `node --input-type=module -e` test with `pg` against fresh dedicated `postgres:18-alpine`, `127.0.0.1:55863/g16qa` | **6 assertions PASS, exit 0**: same-current-tx new event accepted; wrong actor rejected; wrong invoice rejected; old committed event rejected; same-tx new cancellation event accepted; rollback leaves no cancellation record. | Minimal synthetic `showroom_emi_events` schema; validates PG18 `xmin` expression semantics, **not** full original Fastify/finance/exchange POST. |
| Dedicated QA Docker `ozzyl-agent5-emi-tx-55863` | Stopped/removed with `--rm` | No other Agent container touched. |

The first attempt to allocate port **55897** was rejected by Docker (`port is already allocated`). No existing container was stopped. Retried on free port **55863**, where all 6 PG18 checks passed.

### Concurrent source isolation caveat

The A00 checkout was clean when opened and `git rev-parse HEAD` verified `de25b91e...`. Later, a different Agent staged new paths: `scripts/a00-g16-pharmacy-location-http-qa.ts` and `docs/coordination/tasks/AGENT4-5A66-RESERVATION-DISPATCH-RACE-PG18-20261124.md`. Agent5 did not write or undo these changes. This is therefore **scoped verified tracked-HEAD G10/EMI evidence**, not a claim that every current checkout file was immutable or that PR133 ran as part of a final frozen SHA. Do not overwrite that Agent's staged work.

## Unchanged or unresolved final gates

- **P0 ACTIVE warranty exchange**: no independently proven original old-serial return + replacement serial issue + restricted original money/credit/refund/COGS + signed EMI all committed atomically across different PostgreSQL writer roles. Existing original preflight explicitly does not allow posting.
- **Schema admission:** original 87 registered migrations and pinned 110 candidates; additional Agent1/3/4/A00 ACL unnumbered overlays remain **QA_ONLY / NOT_ADMITTED**. Agent6 R4 reports one live installation at 72/87 with no mismatch, but all-installation lineage, forward-only numbering, effective grants and rollback have not been approved. Earlier independent v0.3 *synthetic* 110+9 and permission tests remain evidence only; they were not repeated unnecessarily for a G10 code-only delta.
- **Pharmacy:** independent v0.3 31/31 + 19/19 focused PG18 remain scoped. Origin-recovery 403-vs-200 test/source-policy discrepancy, optional fixture collision and independent dispatch-first reservation race require test/permission reconciliation; user-facing real checkout, provider/operator and licensed physical evidence unverified.
- **Finance:** original CASH/Bank/Mobile method and audited refund coverage partial; no claim of real bank disbursement or complete signed physical refund.
- **UI/mobile:** prior Chromium EMI 6/6 was on earlier SHA (mocked browser); no new full original V1 POS/Android device regression on this changing tree. Previous Android release preflight failed due missing generated `android/app/src/main/assets/capacitor.config.json`; not retested or marked fixed. Signed APK, camera and Bluetooth auto-cut require genuine device evidence.
- **Operations:** current automatic encrypted DB+private-media R2 joined receipt and independent applicable restore, merchant/operator/hardware approvals not independently established here.

**Final Agent 5 release disposition: NO-GO.** No main merge, production SQL, flag activation or deployment. When A00 declares one immutable final SHA and corresponding authorized migration plan, execute the full independently scoped integration suite and issue a *new* SHA-specific final GO/NO-GO certificate. Historical self-reports and interim documents must not be used as that certificate.
