# Agent F independent combined review — RELEASE HOLD

Tested A00 source `1a2ee720753e27a2ef364765137f3af497cf0674`, then incremental A00 `dc110a53ace35717f661c2479057fe70b784dc77` on the same isolated synthetic PostgreSQL 18 database `127.0.0.1:55946/g16qa` (owned Docker container `agent-f-combined-20261121-55946`). No production access, migration admission, flags or deployment. Prior Agent F SHA `82823123ec38e77ba92400d39d6ef47996eff79d`. All 16 manifest candidate hashes matched source; canonical ledger remained 87. G10 102/103 not staged or approved. Tests staged in dependency order, not full post-final-schema rerun; new #16 tested after all preceding candidates. Latest remote A00 moved during review; do not represent previous test results as final exact-SHA certification. New A/B/E task refs were already published and not integrated into dc110a53. A–E delivery remains open.

## Actual independent runs

| Suite | PASS |
|---|---:|
| g16-pg18-runtime-qa | 36/36 |
| g16-tracked-order-pg18-qa | 13/13 |
| a00-final-combined-candidates-pg18-qa | DDL/ACL PASS; four candidates |
| g16-original-grn-pg18-qa | 11/11 |
| serial-loose-grn-pg18-qa | 8/8 |
| serial-sealed-grn-pg18-qa | 9/9 |
| agent-b-g16-serial-loose-sale-pg18-qa | 10/10 |
| agent-d-opening-http-pg18-qa | 10/10 |
| a00-g16-cash-http-qa | 6/6 (seeded refund source, not origination) |
| a00-g16-order-evidence-http-qa | 5/5 |
| a00-g16-supplier-return-http-qa | 6/6 |
| a00-g16-cycle-count-http-qa | 5/5 |
| sec-p0-pack-dml-pg18-qa | 3/3 attack denials plus ACL PASS |
| a00-g16-paid-unhanded-return-http-qa on dc110a53 | 6/6 (original refund plus confirmed cash payout, no handed-over return) |
| agent-f-expanded-provenance-pg18-qa | 2/2 groups: 8 GRN events and 4 open/repack events |
| agent-f-independent-pg18-qa | FAIL line 67 on both revisions; preceding 3 catalog groups PASS |

128 scoped counted assertions across original staged suites; 2 additional expanded provenance groups and 3 preliminary strict catalog groups. No final combined acceptance or final signoff.

## Privileged-function inventory — exact catalog signatures

All six new SECURITY DEFINER functions below have owner `ozzyl_g16_bill_poster`, fixed `search_path=pg_catalog, public`, explicit ACL with no PUBLIC EXECUTE. App EXECUTE true except trigger-only verifier. Original 16 table RLS/FORCE RLS, app column DML and protected-role checks passed. This is a catalog observation, not unrestricted function approval. No allowlist changes.

| Exact signature | Source guard reviewed / remaining |
|---|---|
| electronics_pack_apply_operation(uuid,uuid,uuid,uuid,text,bigint,text,uuid,uuid[],text,text) | app session + OWNER, epoch, branch, persisted receipt membership and location quantities, derived before/after snapshots; open/repack scoped only; sealed sale and moved custody not supported |
| electronics_pack_post_original_sealed_grn(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,jsonb) | tenant, owner/session, original same-transaction GRN and linked stock evidence; sealed receipt tests passed; wider forgery/capability review remains |
| g16_serial_verify_location_event() | deferred trigger, no app EXECUTE; GRN/SALE/RESERVE/RELEASE/HANDOVER evidence and location/global parity; unsupported transfer/return/quarantine intentionally blocked |
| g16_post_canonical_supplier_return(uuid,uuid,uuid,text,text,bigint) | principal/session/epoch, same-transaction original return/AP allocation, exact GRN and receipt valuation, branch and conservation; ordinary PCS only; special custody and refund settlement pending |
| g16_approve_original_location_count(uuid,uuid,uuid,text) | owner session, epoch, global/local revisions, conservation, reservations and original count evidence; further direct pending evidence forgery/capability review needed |
| g16_release_original_paid_unhanded_return(uuid,uuid,uuid,uuid,text,bigint,uuid) | owner session/epoch, original return/refund rows and payments, source/refund branches, cash shift, no handover, exact reserve release, no physical restock; paid unhanded PCS only; full refund/return/coupon/special custody review pending |

Additional trigger functions in source diff reviewed for inventory: g16_serial_location_event_guard(), g16_serial_unit_custody_guard(), g16_lock_original_stock_mutation(), g16_guard_location_count_resolution(), and invoker helper electronics_pack_location_snapshot(uuid,uuid,uuid). `g16_guard_location_count_resolution()` has NULL proacl (default PUBLIC EXECUTE; actual app privilege true), unlike serial custody guards. It is invoker trigger, not SECURITY DEFINER, and no privilege escalation demonstrated. Request owner D/A00 explicitly revoke unnecessary direct PUBLIC/app execute and test trigger behavior; review trigger attachment and schema CREATE privileges. Do not report this as demonstrated bypass. Original strict inventory reported five new functions on 1a2ee720 and six on dc110a53. Preserve gate until all exact signatures, caller provenance, shop capability and adverse tests are independently accepted. Four prior helper owners are postgres; require final least-privilege review.

## SKIP / release blockers

- All newer A/B/C/D/E deliveries, final A00 exact SHA, candidate migration admission, G10 102/103 transaction boundary/approval, divergent installation histories, approved combined fresh/upgrade/rollback. No production migrations.
- Exact sealed sale/partial handover and reclassification; serial transfer, inspected returns, quarantine, warranty replacement; historical reservation opening, special-custody supplier/customer returns, expiry, allocation, full COGS and actual AP/refund settlement. Negative fail-closed tests do not certify missing features.
- Full shop capability/revoked-session matrix and adversarial direct definer/write/replay suite with all admitted schema installed together. Strict function inventory still fails; no weakening or broad direct app grants.
- Full operational desktop/mobile Chromium Bengali/English, Capacitor Android acceptance, physical scanner/thermal printer; no verified operator/hardware evidence. Prior A00 synthetic browser results not independent real UI acceptance. Full legacy compatibility remains untested; staged legacy OFF GRN passed.

Repro: run the listed scripts in sequence using `G16_QA_PORT=55946 A00_COMBINED_DISPOSABLE_QA=YES node --import tsx scripts/<file>.ts` on fresh task-owned disposable PG18; SEC script via node. Raw logs at `/tmp/agent-f-20261121-*.log` on server. New independent provenance script executes READ ONLY as complement to the unchanged strict audit. Final verdict HOLD for all above; no production or main merge requested.
