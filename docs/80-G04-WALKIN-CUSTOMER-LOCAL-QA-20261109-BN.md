# Ozzyl POS — G04 Optional Walk-in Customer (Owner Opt-In)
Date: 2026-11-09 Asia/Dhaka
Source branch: `task/pos-g04-owner-walkin-20261109`
Parent/dependency: `task/pos-g01-receiving-phase2-20261109@3b25b08`; forward migration `033_walkin_full_paid_policy.sql` assumes G01 migrations 031/032. Do not merge this independently into an older main without sequence reconciliation.
Exact tested UI source: `f620928fd08064891b60a7a6ad9684a8813098df`.

## Implemented (task branch, not released)
- `shops.walk_in_full_paid_enabled` defaults FALSE per shop; OWNER-only `PUT /api/shops/:shopId/walk-in-policy` audited, active membership rechecked within scoped DB transaction.
- Authenticated Cashier/Owner can read setting. When enabled, fast /bills API accepts `customer: null` ONLY under current policy, after verifying full payment equals total; creates no customer directory record, no anonymous fake phone and nullable invoice identity. Full-sale stock and idempotency still apply.
- Credit/due or deferred delivery continue using separate tracked-order checkout schema which REQUIRES a real customer identity; advanced checkout and Hold are explicitly prevented from walk-in frontend mode.
- UI shows owner enable toggle, optional walk-in selection, and clearly warns this is fully paid/take-now only. Default remains named customer for all shops. Receipt uses existing nullable historical customer fields.

## Local evidence
1. `npm run build`: PASS at `5fc0951`, includes TypeScript and Vite+API; no production deploy.
2. Dedicated isolated DB `node --import tsx scripts/verify-purchase-receiving-qa.mjs`: **13 PASS / 0 FAIL / 0 SKIP** at `5fc0951`; 29 canonical migrations applied and clean replay skipped all 29. Dedicated integration case tested shop-by-shop default OFF, cashier may not edit policy, owner enable/disable, anonymous invoice customer_id/name/phone/address NULL, paid==total, idempotent 200/201 replay, no customer directory rows added, malformed fake customer 422, tenant isolation. Disposable QA database DROPPED.
3. Browser `POS_RELEASE_STAGE=browser OZZYL_E2E_START_BATCH=20 OZZYL_E2E_END_BATCH=20 npx tsx scripts/verify-pos-isolated-release.ts`: **2 spec files PASS** at `f620928f` (includes new owner walk-in workflow and existing weighted CSV spec), isolated QA DB DROPPED. Initial UI test used .check() despite async policy response and failed its immediate checkbox-state assertion; changed to click then wait for checked; the rerun PASSED.

## Release truth and remaining
- NOT merged into GitHub main; NOT migrated or deployed to billing.ozzyl.com; no production customer invoice modified.
- This branch inherits G01 supplier receiving/payable changes and cannot be independently released before the G01 migration sequence is reconciled, full multi-domain QA and R2 backup/restore.
- Verify real merchant Owner/Cashier UAT and receipt print after safe release.
- Separate gaps G03 Cash Shift, G06–G20 major capabilities and G01 supplier returns/credits remain open.
- An earlier **full serial regression timed out** under 110s subprocess cap; not counted as PASS.
