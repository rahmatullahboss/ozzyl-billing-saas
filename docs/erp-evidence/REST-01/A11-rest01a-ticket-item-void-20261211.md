# REST-01 / A11 — ticket item void-safe endpoint (non-posting)

- Agent: A11 (Restaurant) subagent
- Date: 2026-12-11
- Branch: `a11/rest01a-ticket-lookup-20261211` (isolated worktree: `/tmp/opencode/a11-rest-ticket`)
- Base: `origin/main` @ `3c10b7935281577dba14c870a50a65c1ea3f588f` (feat(ap): add by-supplier AP aging grouping)
- Scope: small REST-01a non-posting improvement only. No billing/stock/payment posting, no second ledger, no app.ts wiring change.

## What changed
- Added `voidRestaurantTicketItem` in `src/restaurant-ticket-repository.ts`:
  - shop-scoped write auth (`authorizeWrite`) + tenant-scoped tx (`scopedTx`).
  - locks ticket row; rejects missing ticket (`TICKET_NOT_FOUND`) and closed ticket (`TICKET_CLOSED`).
  - locks item row; rejects missing item (`TICKET_ITEM_NOT_FOUND`).
  - **void-safe/idempotent**: if item is already `VOIDED`, returns existing row (no mutation/error).
  - otherwise soft-voids item (`status='VOIDED'`, `updated_at`) and bumps ticket version.
  - no hard delete, no DELETE SQL privilege added, no financial tables touched.
- Added routes in `src/restaurant-ticket-routes.ts` (existing registered module, no `src/app.ts` change):
  - `POST /api/shops/:shopId/restaurant/tickets/:ticketId/items/:itemId/void`
  - `DELETE /api/shops/:shopId/restaurant/tickets/:ticketId/items/:itemId` (alias, same soft-void handler)
  - both require authenticated shop member + existing mutation rate limit.
- Extended `scripts/rest01a-ticket-pg18-qa.mjs` with void-safe coverage.

## Files changed
- `src/restaurant-ticket-repository.ts`
- `src/restaurant-ticket-routes.ts`
- `scripts/rest01a-ticket-pg18-qa.mjs`
- `docs/erp-evidence/REST-01/A11-rest01a-ticket-item-void-20261211.md`

## Targeted local QA (real commands)
Worktree used node_modules symlink: `/data/pos/pos-gl05be-qa-20261209/node_modules -> node_modules`.

1. Existing restaurant tsx tests:
   - Command: `npx tsx --test tests/restaurant-floor-schema.test.ts tests/restaurant-setting-routes.test.ts tests/restaurant-setting-schema.test.ts tests/restaurant-ticket-schema.test.ts`
   - Result: PASS (`tests 9, pass 9, fail 0`)

2. Updated REST-01a ticket PG18 QA (docker/local-only; external DB env vars unset):
   - Command: `unset DATABASE_URL DATABASE_OWNER_URL AUTH_CONTROL_DATABASE_URL PGHOST PGPORT PGDATABASE && node --import tsx scripts/rest01a-ticket-pg18-qa.mjs`
   - Result: PASS
   - Markers: `REST01A_303_MIGRATE_REPLAY_PASS`, `REST01A_TICKET_AUTH_CRUD_TENANT_PASS`, `REST01A_TICKET_SUMMARY_PASS`, `REST01A_TICKET_OPEN_BY_TABLE_PASS`, `REST01A_TICKET_ITEM_UPDATE_PASS`, `REST01A_TICKET_ITEM_VOID_SAFE_PASS`, `REST01A_TICKET_KOT_READ_PASS`, `REST01A_TICKET_BILL_HANDOFF_PASS`, `REST01A_TICKET_NO_FINANCIAL_SIDE_EFFECTS_PASS`, `REST01A_TICKET_PG18_QA_PASS`

## QA assertions added (void-safe)
- No-auth POST void => 401.
- Outsider (non-member) POST void => 403.
- Other-shop owner on wrong shop path cannot mutate target ticket => 404 (tenant-scoped lookup).
- Void success => 200 + item status `VOIDED`.
- Idempotent repeat void => 200 + still `VOIDED` (no error).
- DELETE alias => 200 soft-void (no hard delete).
- Voided items remain visible in ticket detail/KOT as `VOIDED`; non-voided item unchanged.
- Handoff remains non-voided items only (existing assertion preserved).
- Missing item => 404.
- Void on closed/cancelled ticket => 409.
- Financial side-effect guard still passes (invoices/payments/stock_movements count remains zero).

## Risks / blockers / notes
- This slice is API/repo/QA only; no UI button was added (kept isolated per instruction).
- `DELETE` is implemented as soft-void (safe) because hard delete would be unsafe for operational history and DB grants do not allow DELETE.
- No `src/app.ts` change required; route module already registered on `origin/main`.
- No production deploy, no merge, no push to main, no destructive commands, no /data/pos/ozzyl-billing-stock-main-final touched.
