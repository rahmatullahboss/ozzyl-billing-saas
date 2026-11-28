# A00 — G11 Marketing Owner view least-privilege correction and numbered-232 review

**Date:** 2026-11-29 Asia/Dhaka. **Base Main:** `d62e3bc0233f5f05f1f69ce78efd0e31ed9663b7`. **Production: NOT DEPLOYED / 72 installed.** Owner confirms only this VPS has an Ozzyl Billing PostgreSQL production installation; separate stopped `compose.dev.yml` and NexoPOS MariaDB demo excluded.

## Actual defect and reuse

The G11 marketing writer is a NOLOGIN group but candidate 240 granted it **unrestricted SELECT on global `shops` and `memberships` control-plane tables**. Even when the app transaction set `app.shop_id`, those tables lack tenant RLS. A later separately privileged marketing executor would inherit that broad read. The writer requires only a current-shop active, nonrevoked Owner membership check. Existing historical registered migration `100_pos_sms_restricted_roles.sql` has the `pos_sms_owner_membership` security-barrier view that returns exactly `shop_id,user_id` for the current transaction-local shop and an active Owner. No duplicate control-plane view or new authorization system was introduced.

The four original business paths `src/g11-campaign-store.ts`, `src/g11-durable-schedule.ts`, `src/g11-campaign-control.ts`, and `src/g11-shop-dispatch-policy.ts` now query that view instead of raw membership. A **new additive review-only successor** updates the existing `g11_campaign_insert_owner` trigger, grants SELECT on the view, and revokes raw global table SELECT. It fails closed if a security-barrier view is absent or global privileges remain. The original draft-only constraints and tenant scope are preserved. This source lives at `sql/review/a00_g11_marketing_scoped_owner_acl_UNNUMBERED.sql`; it is NOT a registered migration, does not change historical 100 or the previous 144 reviewed SQL, and is not present in `src/migration-manifest.ts`.

## QA evidence

- TDD: 2/2 original contract tests FAIL before code/SQL and 2/2 PASS after fix.
- Disposable **231 + new SQL overlay**, not a live migration:
  ```sh
  env A00_G11_G16_231_SCHEMA_QA=YES A00_231_MARKETING_SCHEMA_QA=YES A00_231_G11_OWNER_ACL_QA=YES NODE_ENV=test node scripts/a00-v1-231-migration-security-qa.mjs
  ```
  PASS: pre-fix global read reproduced; post-fix raw shops/memberships SELECT denied, scoped view allowed, G11 original trigger uses view; the original two-shop PostgreSQL acceptance; real application owner draft save/list, idempotent replay, changed-fingerprint conflict, foreign owner/tenant deny, missing writer fail-closed; and existing M4 actual PG18 synthetic verified opt-in/STOP, schedule, budget, job queue, retry fencing, signed-receipt source and cross-shop denial. No external message/provider call. G11/SMS still OFF, source 87 preserved, 231 ledger replay/restore and cleanup PASS.
- New review-only **232 packet**, `docs/coordination/tasks/A00-G11-OWNER-232-REVIEW-MANIFEST-20261129.json`, 87 original + 145 proposed, provisional `246_a00_g11_marketing_scoped_owner_acl.sql`. Original first 231 entries byte-for-byte and checksum stable. Number reservation, independent signoff and production SQL **NOT authorized**.
- `env AGENT6_MIGRATOR_DISPOSABLE_QA=YES NODE_ENV=test node scripts/agent6-final-migrator-pg18-qa.mjs populated232`: PASS **72→232** on 2 synthetic tenants; 160/160 forwards, forced last-step failure rolls back all 160, original nine historical data fingerprints and 72 raw ledger unchanged; authorized same-shop Owner draft INSERT and different-shop Owner INSERT denied using actual **numbered 232 schema**; replay 232/232 skipped, no changes; pg_dump/pg_restore retains 232 ledger and historical hashes; container removed.
- `npm run release:v1:admission:check`: exit 0 technical reconciliation, canonical installed 72/72 checksums, all known estate attested; **admission remains A00_G11_246_OWNER_AND_INDEPENDENT_REVIEW_HOLD, SQL authorized=false**.
- `npm run release:v1:live-lineage:check`: current live 72 checksum prefix exactly pinned; 145 review-only forwards; source packet intact; all installations inspected; **releaseReady=false**.
- Modified application/package-focused tests: **13/13 PASS**, API+Web `npm run build` PASS with existing Web chunk warnings, `npm run typecheck` PASS and `git diff --check` PASS.
- Existing backup/paired media restore evidence was already verified. No manual production backup or production mutation for this QA-only task.

## Remaining real release gates

This closes the scoped marketing writer privilege gap **as an additive reviewed candidate**, not the full independent admission. Still required: Finance/G11/G16 independent semantic signoffs and any additional corrections; final frozen exact-SHA Agent5 whole-V1 acceptance; physical merchant Android 10 scanner, POS58/POS80 printer and cash/stock handover checks; qualified cutover identity and bounded live smoke, using existing automatic recovery evidence.

Owner has repeatedly instructed a qualified Production deployment; no further generic authorization question is needed. Main merge is NOT a live deployment. The new `246` must not be executed on canonical Production before approval, and NO provider/SMS/WhatsApp activation is permitted.
