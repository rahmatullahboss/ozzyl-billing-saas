# A00 — Wrong-session approved SQL poster cannot fabricate complete-looking original mixed partial evidence

**Date:** 2026-11-29. **Base GitHub Main:** `9c927cd80e2ce9db05ccccf7746d35812ad8eb1c`. **Branch:** `task/a00-g16-forged-complete-writer-principal-20261129`. **QA-only changes:** original authenticated `scripts/agent-a-sealed-sales-pg18-qa.ts` plus mandatory receipt assertion in `scripts/agent6-v1-230-auth-g16-full-returns-qa.mjs`. No runtime, SQL, migration hash, Android, R2 or Production change.

## Threat and accurate scope

The real original authenticated G16 mixed damaged/returned three-box invoice supplies signed first-tenant owner, genuine paid invoice and handover, two authentic damaged original Serial unit IDs and associated real box membership. Earlier proof showed the approved NOLOGIN `ozzyl_g16_bill_poster` role could INSERT a visually valid mixed-return child while the initially deferred trigger rejected incomplete evidence at COMMIT (23514), with all 20 shop-scoped Finance/Stock/Serial/Custody/COGS/Idempotency/Audit table content hashes unchanged.

The new adversarial fixture starts a synthetic **schema-owner** PostgreSQL transaction (not a signed merchant session), creates the same original-looking partial header, switches to `SET LOCAL ROLE ozzyl_g16_bill_poster`, confirms `current_user=ozzyl_g16_bill_poster` and `session_user=postgres`, creates original-looking damaged-unit header/child for the existing invoice, then tries to INSERT authentic-looking `electronics_serial_partial_return_units` evidence with an actual delivered original unit, original pack and handover ID.

The installed **`g16_serial_partial_return_evidence_guard`** rejects direct SQL with **42501 / SERIAL_PARTIAL_RETURN_ORIGINAL_HEADER_REQUIRED** because its trusted provenance requires a genuine `session_user='ozzyl_app'` in addition to poster `current_user` and same-XID header. The transaction rolls back; original 20-table hash equality rechecked. Existing app `ozzyl_app` cannot `SET ROLE` poster (42501); actual valid original posting traverses only the authenticated source-owned wrapper/SECURITY DEFINER path.

## Executed combined original business fixture

```sh
NODE_ENV=test A00_FORGED_COMPLETE_APPROVED_PRINCIPAL_QA=YES A00_G16_COMMIT_ACK_KILL_QA=YES node scripts/a3-232-g16-business-qa.mjs tracked-mixed
```

**Exit 0**, original authenticated PG18 **3/3** and disposable cleanup PASS. Explicit receipts include:
- `A00_APPROVED_ROLE_DEFERRED_MIXED_COMMIT_DENIED_PASS`
- `A00_APP_CANNOT_ASSUME_APPROVED_WRITER_PASS`
- `A00_APPROVED_ROLE_WRONG_SESSION_COMPLETE_FORGERY_REJECTED_PASS`
- `A00_G16_REAL_PROCESS_SIGKILL_PRECOMMIT_ROLLBACK_PASS`
- `A00_G16_REAL_PROCESS_SIGKILL_AFTER_COMMIT_ACK_PASS`

**Interpretation:** A **migration-owner-session** attempt to make complete-looking signed mixed evidence using `SET ROLE` is blocked at the **first** Serial evidence INSERT. This is a genuine direct SQL principal denial in PG18, not HTTP 403, not a fully assembled malicious data graph, and not evidence that an attacker who compromises the installed SECURITY DEFINER function itself cannot fabricate valid-looking events. A2 must still review the full seven-excluded-SQL source semantics and privileged-function mutation threat. The existing registered 87 and proposed 145 SQL remain byte-identical. A6 whole-V1, R2 byte restore and merchant physical gates remain HOLD.
