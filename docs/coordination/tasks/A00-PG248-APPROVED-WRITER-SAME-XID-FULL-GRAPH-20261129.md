# A00 — PG248 approved-writer same-XID full mixed-return graph

**Date:** 2026-11-29
**Base remote Main:** 5e42f9ee353a39eb68c119e91d8b1381dfb44c38
**Local A00 task commit before this delta:** 16492e6f0d930966ed333bf27091d24a1e089426
**Disposition:** REVIEW ONLY / NOT ADMITTED / NOT IN CANONICAL MIGRATION MANIFEST

## 1. Finding

The earlier approved-writer regression only forged the six partial-return Q rows and eight Serial events. It did not forge the paired stock movement and location-stock events. That narrower test was not sufficient to prove complete same-XID finality.

A stronger original Fastify/PostgreSQL 18 test-only SECURITY DEFINER was created with owner ozzyl_g16_bill_poster and invoked from the genuine ozzyl_app session. It staged, in one XID:

- a valid partial-return header and mixed damaged/received/released line;
- all six Serial partial-return unit rows and eight RETURNED/RESTOCKED/RELEASED events;
- a RETURN stock movement and its COGS sidecar;
- RELEASE and RETURN location-stock events;
- matching catalog/location stock and reservation changes;
- the complete Serial custody state transitions.

The test explicitly executed SET CONSTRAINTS ALL IMMEDIATE. Before the correction, every deferred constraint accepted the fabricated graph and the test reached its A00_QA_FULL_FORGED_GRAPH_UNEXPECTEDLY_PASSED sentinel. The transaction was rolled back by the test harness; no persistent data was changed. This reproduced the outstanding approved-writer same-XID gap in the earlier seven-SQL delta.

## 2. Forward-only review proposal

New file:

sql/review/a00_pg248_serial_partial_return_trusted_writer_UNNUMBERED.sql

The proposal performs an exact pg_get_functiondef replacement in public.g16_serial_unit_custody_guard(). When a current-XID partial-return unit row is present, the state transition is accepted only when the top-level query is one of the exact original application writer shapes:

~~~sql
SELECT public.g16_apply_original_partial_return($1,$2,$3,$4,$5,$6::bigint,$7,$8::jsonb) AS result
SELECT public.g16_apply_approved_warranty_nonstock_return( $1,$2,$3,$4,$5,$6,$7,$8,$9::bigint,$10::bigint,$11) AS receipt
SELECT public.g16_apply_approved_warranty_nonstock_return( $1,$2,$3,$4,$5,$6,$7,$8,$9::bigint,$10::bigint,$11) AS result
~~~

The direct call is the exact SQL in src/order-partial-return-repository.ts. The Warranty wrapper is the exact approved nested writer used by src/commerce/exchange-g16-warranty-original-return.ts; its production source uses the receipt alias, while the original source-owned test adapter invokes the same SECURITY DEFINER using the result alias. The check normalizes whitespace and then compares the complete statement; it does not accept a prefix, arbitrary wrapper, extra statement or generic query shape. The Warranty function independently validates the signed owner session, claim, original invoice/unit/location, and original protected evidence before it calls the original partial-return writer.

The first exact-direct-only version correctly rejected the forged full graph but also rejected this legitimate nested Warranty workflow. That was a genuine original-business regression, not an acceptable security tradeoff. The exact Warranty wrapper query shapes were added, and the original Warranty/Cash tests were rerun to verify the correction.

Preflight/postflight preserve and compare the existing function owner, ACL, proconfig/search_path and SECURITY INVOKER attribute. Runtime PG18 assertions also compare owner, ACL, proconfig, SECURITY INVOKER and enabled trigger binding before/after. The patch does not change the function owner, grants, historical numbered SQL, checksums, canonical migration manifest, or live data.

The correction is staged only after the review-only PG247 Pharmacy patch in disposable PostgreSQL 18. It does not alter the migration ledger.

## 3. Regression and original business evidence

Commands were run with NODE_ENV=test, disposable PostgreSQL 18, and the original A3/Fastify business runners. CI and external database connections are refused by the runners.

### Complete forged graph denial

~~~bash
NODE_ENV=test A00_COMBINED_DISPOSABLE_QA=YES \
A00_PG247_SERIAL_COMPAT_QA=YES \
A00_PG248_SERIAL_TRUSTED_WRITER_QA=YES \
A00_FORGED_COMPLETE_APPROVED_PRINCIPAL_QA=YES \
A00_FORGED_COMPLETE_APP_POSTER_QA=YES \
node scripts/a3-232-g16-business-qa.mjs tracked-mixed
~~~

Observed PASS markers include:

- A00_PG248_SERIAL_TRUSTED_WRITER_QA_PATCH_APPLIED_PASS
- A00_REAL_APP_POSTER_FULL_SAME_XID_FORGED_GRAPH_REJECTED_PASS
- SQLSTATE 23514, SERIAL_PACK_RETURN_ORIGINAL_SOURCE_REQUIRED
- unchanged 20-table Finance/Stock/COGS/Serial/refund/idempotency/audit fingerprint
- original tracked mixed/Nonstock authenticated workflow PASS.

### Original positive/negative return behavior

~~~bash
NODE_ENV=test A00_COMBINED_DISPOSABLE_QA=YES \
A00_PG247_SERIAL_COMPAT_QA=YES \
A00_PG248_SERIAL_TRUSTED_WRITER_QA=YES \
node scripts/a3-232-g16-business-qa.mjs serial-partial
~~~

Original Serial partial-return suite: **14/14 PASS**, including signed original loose/sealed evidence checks and rollback parity.

~~~bash
NODE_ENV=test A00_COMBINED_DISPOSABLE_QA=YES \
A00_PG247_SERIAL_COMPAT_QA=YES \
A00_PG248_SERIAL_TRUSTED_WRITER_QA=YES \
node scripts/a3-232-g16-business-qa.mjs paid-partial
~~~

Original paid mixed partial suite: **3/3 PASS**.

The existing PG247 real React/Chromium Pharmacy suite remains **16/16 PASS** on the clean exact-SHA 16492 checkout; that earlier exact-SHA evidence is reused because the new PG248 change is confined to the Serial custody trigger and does not alter the Pharmacy React test source.

### Final original Warranty/Cash compatibility after PG248

Both original authenticated Finance/Warranty modes were rerun after the final PG248 allowlist correction, with PG247 and PG248 staged only in the disposable 232 PostgreSQL 18 schema:

~~~bash
NODE_ENV=test A00_232_WARRANTY_BOUNDARY_QA=YES A00_PG247_FINANCE_COMPAT_QA=YES A00_PG248_FINANCE_COMPAT_QA=YES A00_COMBINED_DISPOSABLE_QA=YES node scripts/a00-232-warranty-boundary-qa.mjs cash-role
NODE_ENV=test A00_232_WARRANTY_BOUNDARY_QA=YES A00_PG247_FINANCE_COMPAT_QA=YES A00_PG248_FINANCE_COMPAT_QA=YES A00_COMBINED_DISPOSABLE_QA=YES node scripts/a00-232-warranty-boundary-qa.mjs cash-only
~~~

Both **exit 0**. The original cash-role run reports A00_NUMBERED_232_FULL_WARRANTY_6_OF_6_AND_LEDGER_PASS and A00_232_FUNDED_WARRANTY_CASH_ROLE_TENANT_BOUNDARY_PASS. The original cash-only run reports the same 6/6 Warranty suite plus A00_232_CLAIM_BOUND_CASH_ONLY_PRIVILEGED_TAMPER_FENCE_PASS. Both also report the original persisted-salvage and Finance boundary receipts.

The disposable runtime metadata comparison returned exactly:
- owner: postgres (QA cluster only);
- ACL: {postgres=X/postgres};
- proconfig: {"search_path=pg_catalog, public"};
- prosecdef: false;
- trigger binding: g16_serial_unit_custody_guard:electronics_serial_units:O (enabled).
The test deep-compares these values before/after the proposal, and verifies the migration ledger remains 232.

The proposal also refuses to stage unless both exact allowlisted functions exist with the original owner and security contract. It additionally checks the approved Warranty wrapper's effective pg_get_functiondef contains the exact original source-lock function, nested original partial-return writer, and final original-return proof marker; an owner/ACL-preserving but replaced or bypassed wrapper is not admitted by the preflight:
- g16_apply_original_partial_return: owner ozzyl_g16_bill_poster, SECURITY DEFINER, app EXECUTE, search_path pg_catalog/public.
- g16_apply_approved_warranty_nonstock_return: owner ozzyl_g16_bill_poster, SECURITY DEFINER, app EXECUTE, search_path pg_catalog/public.
- ozzyl_app is not a member of ozzyl_g16_bill_poster.
The runtime test compared both writer functions' owner, ACL, search_path, SECURITY DEFINER and app EXECUTE values before/after PG248. Both rows remained byte-identical. Actual disposable PG18 ACLs were {ozzyl_g16_bill_poster=X/ozzyl_g16_bill_poster,ozzyl_app=X/ozzyl_g16_bill_poster} for each writer.

Final current-source receipts:
- tracked-mixed: exit 0, original authenticated 3/3; complete forged graph rejected and 20-table Finance/Stock/COGS/Serial/refund/idempotency/audit fingerprint unchanged.
- serial-partial: exit 0, original authenticated 14/14.
- paid-partial: exit 0, original authenticated 3/3.
- cash-role: exit 0, original authenticated Finance/Warranty 6/6.
- cash-only: exit 0, original authenticated privileged tamper/deferred rollback.
All disposable PG18 cleanup receipts PASS. No Production database was touched.

## 4. Migration and release implications

- PG247 remains review-only and would be the 233rd registered migration if independently admitted.
- PG248 is a separate review-only forward correction and would be the 234th registered migration if independently admitted.
- Therefore, if both corrections are accepted, the candidate must be explicitly requalified as **72→234**. Do not silently change the existing 72→232 package or append either proposal without independent A2 approval.
- The A2 runner's 87 historical + 145 proposed 232 rehearsal, deliberate failure/rollback to 231, replay and checksum-tamper denial passed. It does not include PG247/PG248 and does not certify semantic equivalence.
- The existing A2 report still says semanticEquivalenceCertified:false / REVIEW_REQUIRED_NOT_ADMITTED; it is not an approval of this new patch.
- The existing A6 whole-V1 report remains NO-GO. No current independent A2 seven-SQL PASS or A6 12-area GO was obtained.
- No Production SQL, database, container, image, configuration or financial/stock data was changed.

## 5. Required independent review

A2 must independently review:

1. The reproduced pre-patch full graph and the exact negative assertion.
2. The current_query exact-statement boundary and all legitimate application callers.
3. Function owner/ACL/proconfig preservation and deferred trigger ordering.
4. The original Serial 14/14 and paid partial 3/3 results.
5. Whether PG247 + PG248 require a 72→234 manifest admission and complete rollback/replay qualification.
6. Remaining excluded SQL semantics: imported historical pack/GRN anomalies, full-return approved-writer forgery, supplier-return/refund provenance, postcommit recovery and crash/failback boundaries.

This A00 report and its tests are engineering evidence only, not independent A2/A6 certification.
