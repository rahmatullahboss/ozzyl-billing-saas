# A00 — Original Warranty cross-tenant authorization order + paired restore release gate

**Date:** 2026-11-27, Bangladesh. **Base integration SHA:** `7d0bf946a8c2d4aaf23ee02a663a180fc3015f0e`.

## 1. Reproduced real authorization-order defect — fixed

On a real authenticated PostgreSQL18 231 proposal, a legitimate owner of **Shop B** requested `POST /api/shops/{B}/warranty/claims/{claim-from-A}/exchange`, supplying claim A's original replacement location and signed finance body. Earlier behavior returned **422 `G16_LOCATION_STOCK_NOT_ACTIVE`**, rather than refusing the foreign claim at its original tenant boundary. No funds or physical stock were committed; this was a **privacy / validation-order** defect, not evidence of a successful cross-shop financial posting.

Two narrowly scoped route changes fix this without modifying source money/stock writers:

- `src/warranty-exchange-routes.ts`: after owner authentication and current-role recheck, in the **same shop-scoped transaction**, verify `warranty_claims(shop_id,id)` matches the request **before writing any idempotency key or validating replacement location/stock/finance**. Missing/foreign claim → **404 `G16_WARRANTY_CLAIM_NOT_FOUND`**.
- `src/warranty-routes.ts`: the owner GET `replacement-preflight` enforces the identical source-claim check **before any location preview**; the GET performs no inserts/updates.

The source-owned Agent2 genuine PG18 authenticated original warranty suite was reused in disposable PostgreSQL18 (initial 72 → full 231 forward/replay). The temporary QA-only `scripts/a00-v1-231-warranty-cash-role-tenant-qa.mjs` adds and requires: **CASHIER 403** on approved funded downgrade, **foreign-shop owner POST 404**, **foreign-shop owner GET preflight 404**, and unchanged original claim/refund, stock, cash/drawer and serial facts after both. A further authentic original restricted SQL command call with **epoch 0 (actual active epoch 1)** was rejected with **SQLSTATE 42501 `G16_PARTIAL_RETURN_EPOCH_CHANGED`**; a second call with the **CASHIER actor and OWNER session** was separately rejected with **42501**, while original Finance/Stock/Serial fact readbacks were identical before and after. Two additional original protected SQL calls under the actual shop-scoped app principal also passed negative acceptance: passing the *foreign shop ID* while the connection is scoped to the real shop failed **42501 `G16_PARTIAL_RETURN_PRINCIPAL_DENIED`**; passing a forged bearer/session SHA under the correct shop and real OWNER failed **42501**. Both left original Finance/Stock/Serial state exactly unchanged. The complete genuine original POS warranty suite, including the legitimate 500 physical + 1500 internal payout and replay, passed afterward. In a separate approved funded-downgrade source transaction, the original authenticated **cash payout executor 038** was called with a syntactically valid but nonexistent random cash-shift UUID. Its real PostgreSQL18 function rejected **23514 `G16_FUNDED_CASH_SHIFT_OWNER_INVALID`** after staging the same original warranty source; original cash, drawer, refund, COGS, serial and stock facts all rolled back. A second **cross-branch** case seeded an alternative branch plus a valid active cashier assignment in the isolated fixture, then opened that cashier's real **OPEN drawer through the authenticated `/cash-shifts/open` API** (HTTP 201). The protected original 038 payout using this authentic but **wrong-branch** shift also failed **23514 `G16_FUNDED_CASH_SHIFT_OWNER_INVALID`**; its account/branch membership and OPEN status were confirmed before the attempt. Actual Finance, Serial, Stock and drawer facts stayed identical after rollback. The subsequent genuine original-branch cash shift/payout succeeded, confirming both negatives did not disable normal checkout. These test-only malformed arguments were sent to the original protected Finance commands, without changing the original writer or an SQL migration. Original authorized 500 physical +1500 G10 cash settlement, browser receipt/replay, original funded/zero-backed six-case warranty and positive COGS salvage all **PASS** in the same run. Exit 0. Original production SQL/money writer unchanged.

Reproduction:
```sh
A00_G16_231_CASH_ROLE_TENANT_QA=YES NODE_ENV=test node scripts/a00-v1-231-warranty-cash-role-tenant-qa.mjs
```

Source contract `tests/a00-g16-warranty-foreign-claim-precedence.test.mjs` requires the claim check occur **after authentication** but **before idempotency and replacement preview** in POST, and before preview in GET; nonmutation and original test receipts required. Focused source + backup tests **8/8 PASS**, warranty/financial witness/exact unit tests **24/24 PASS**, `npm run typecheck` **PASS**, `npm run build` **PASS**.

## 2. Existing automatic production paired restore proof — verified read only

No new backup, restore, R2 write, production SQL or cron change was initiated. A00's existing read-only log inspector read only the protected production backup **status markers**, never archive bytes, tokens, keys or customer data.

The current automatic 03:25 UTC log contains a **fresh `OFFSITE BACKUP PASS`**, `R2 download checksum MATCH`, `PostgreSQL RESTORE PASS` and `MEDIA RESTORE PASS` marker for **2026-11-27T03:25:01.612Z**, with **1 media object / 1 matching active metadata reference**. This is a strong genuine current **backup-log restore receipt**, not an independently repeated restore or blanket authorization for a different source/installation.

Added a fail-closed strict technical check:

```sh
npm run release:v1:backup:check
```

The command uses existing read-only inspector with `--require-paired-media`, requiring a fresh paired DB+media restored marker, both source restore flags, matching nonnegative integer media/reference counts and no production mutation. Actual **PASS / exit 0**. Pure policy tests **3/3 PASS**, including DB-only, stale, future, inconsistent media, unavailable or failed restore markers all reject. The previous default backup inspector remains backward compatible.

## 3. Remaining release boundaries

Full 231 installed-lineage admission **still exits 2**: known canonical 72 installed historic rows verified, but complete independent/historical POSNEXT/Dealer/Electronics census and inspected owner-attested histories missing. Finance 236 remaining real original-writer branch/epoch/claim semantics, seven Serial/COGS excluded edge-path equivalence, frozen exact-SHA independent Agent5 and real Android10 USB/BT printer/scanner + signing/merchant signoff remain. A fresh backup-log receipt does not waive these. Proposed SQL 102–245 remains unadmitted, `productionSqlAuthorized=false`.

**No Main merge, live SQL, production deploy, SMS/provider activation or signing-key operation.**
