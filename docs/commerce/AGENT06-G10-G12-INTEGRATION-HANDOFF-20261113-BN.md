# Ozzyl Billing — Agent 06 G10/G12 integration handoff (2026-11-13)

**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Branch:** `task/agent06-g10-g12-20261113`, forked from remote main at `ffe6eeec4b20331bd78aa0438eb31c5c2455e3e7`.  
**Owner:** A00 retains integration, migration-number allocation and production release authority.  
**Status:** **G12 code integration candidate / release gated. G10 preflight only / posting BLOCKED.** No production database mutations, main merge or deployment performed by Agent 06.

## Actual reuse map

- `src/commerce/held-cart-contract.ts`: strict non-financial editor and price/stock/customer restore review.
- `src/commerce/held-cart-repository.ts`: same-shop CRUD, owner/cashier authorization, durable expiry, quota, idempotent create and revision CAS.
- `src/commerce/held-cart-routes.ts`: existing shop-authenticated Fastify route handlers.
- `web/commerce/durable-held-cart-client.ts` and `durable-held-cart-session.ts`: authenticated no-store HTTP, uncertain network retry with same draft UUID, session privacy.
- `src/app.ts` and `web/main.tsx`: existing canonical Fastify and shared React/Capacitor billing UI; **no second checkout/return, stock, finance or auth writer introduced**.
- G10 canonical `src/retail/refund-repository.ts` (`performFullRefundTx`), `src/app.ts` inline invoice posting, and `src/order-delivery-repository.ts` tracked partial return must remain the only financial event writers after extraction and coordinated integration.

## G12 implementation changes on this branch

1. Added **default-OFF** server registration in `src/app.ts`; only `OZZYL_G12_HOLD_ENABLED=true` exposes existing routes. Never switch on before numbered SQL migration, role ACL and security review.
2. `web/main.tsx` reuses the existing Hold/Resume/Discard panel. When route exists, it uses durable server drafts; when route is absent (HTTP 404), **retains the current tab-local Hold** with a visible local-only warning. Other API errors do not silently downgrade previously server-backed drafts.
3. Successful server ack is mandatory before clearing a held editing cart. Uncertain create preserves the same UUID/payload for explicit retry. Account/shop switches clear private draft UI state; late replies are ignored.
4. Resumed Hold edits save using `expectedRevision` CAS. Unknown PUT outcome gets a readback check before claiming success. Server Hold remains a non-financial draft until the normal checkout commits.
5. Visible-tab/window focus and a 20-second interval refresh the server list; owner/cashier identity and shop context fence stale asynchronous responses.
6. New `GET /api/shops/:shopId/held-carts/:draftId/restore-review` looks up **only referenced product IDs**, avoiding the normal cashier catalog page limit of 200. Returns current price/stock, immutable draft version and `postingAllowed:false`. UI rejects conflicts; ordinary checkout recalculates stock/price again with canonical transaction locks.
7. After successful canonical bill commit only, an optional best-effort revision-protected deletion removes the consumed draft. A failed cleanup does **not** reverse or replay the invoice.
8. `sql/candidates/g12_held_carts_forward_only.sql`: proposed append-only table, composite shop/membership FK, scoped FORCE RLS, least-privileged table grants, expiry/index; **unnumbered** and **not** in migration manifest by design. A00 must reserve the next non-colliding number, review DDL and include it in checksum ledger.

## G10 present state and hard dependencies

- `src/commerce/exchange-preflight.ts` is already a verified **read-only** original invoice/line, return credit, replacement price/stock and precise difference preflight.
- Added `quotePartialExchangeSettlement` to `src/commerce/agent06-preflight.ts`. It accepts only already-verified event totals and calculates outstanding collection or recorded refund using integer minor units; blocks over-collection/refund. **It does not post or execute cash/PSP transfers.**
- **BLOCKED:** No shared one-transaction posting hook can currently combine the inline `app.ts` original checkout, `performFullRefundTx`, the tracked partial-return contracts and actual exchange-credit offset. Treating an internal product credit as a new CASH collection would double-count payment flows, and cloning the checkout/refund SQL would create a forbidden second financial writer.
- A00/Finance must expose reusable existing **checkout-in-transaction**, **eligible original partial-return-in-transaction**, and **verified partial collection/refund-in-transaction** hooks, and agree an auditable internal credit/price difference event contract with existing reports. Preserve initial invoice/line/payment/refund/stock snapshots; do not mutate historical money.
- Required G10 atomic sequence in one tenant-scoped DB transaction: recheck actor/subscription → lock original invoice/return evidence → claim request hash/idempotency → sorted product/stock locks → validate returned quantity/current price/stock → existing return writer, replacement checkout writer, appropriate cash collection/refund writer and internal credit offset → immutable audit, completed idempotency response → commit. Retry replay must never reissue funds or duplicate stock movement.
- A00 must reserve any required **forward-only** SQL number; never merge an unreviewed SQL into `sql/` or bypass the G11 coupon/finance grant checks.
- G10 **must remain disabled** until all of above pass PostgreSQL18 transactional rollback, concurrent invoice/exchange/refund, duplicate idempotency, partial quantity, tax/coupon, same-product last-stock and two-tenant E2E.

## Verified local QA — do not promote to candidate-SHA certification

| Evidence | Result | Caveat |
|---|---|---|
| Existing Agent06 isolated checkout `1f763487da20ff4d62e62eaa40c87232dc0c0f35`: `npm run typecheck` | PASS | baseline only |
| Same checkout: eight G10/G12 test suites | **75/75 PASS** | original groundwork |
| PG18 disposable Docker: `node --import tsx scripts/agent06-g12-disposable-pg18.mjs --isolated-only 1f763487da20ff4d62e62eaa40c87232dc0c0f35` | **12/12 PASS** | script creates QA-only equivalent table, not this candidate DDL; 60 existing migrations; PG18 generated no finance rows |
| Shared mobile-width browser previous tab-only Hold script | **1/1 PASS** | old code, not integrated server UX |
| Branch G10 partial-settlement helper + new tests temporarily overlaid onto Agent06 local QA checkout | **5/5 PASS** | relevant branch files, not complete candidate checkout |
| Branch G12 restore-review repository/routes + HTTP tests temporarily overlaid | **5/5 PASS** | relevant branch files, not complete candidate checkout |
| Branch G12 strict client + restored-stock response tests temporarily overlaid | **18/18 PASS** | relevant branch files, not complete candidate checkout |
| Branch `src/app.ts` and `web/main.tsx` overlaid into older checkout; TypeScript | **FAIL / NOT CERTIFIED** | older checkout lacks current `pharmacy/medicine-lookup-routes`, `MedicineMasterLookup`, BillingWorkspace props; not interpreted as a current-source type error |
| Final branch exact SHA build, real DDL PG18, integrated two-device 390px/mobile browser, full financial rollback | **NOT RUN** | mandatory A00 integration gates |

All local feature-file overlays were restored after the focused tests. No real or production tenant checkout was used.

## Security / release HOLD

- Existing **GitHub Issue #23** documents an independent high-risk generic app-role session forgery boundary (live privilege metadata read-only verified). This is not fixed by G12.
- The disposable G12 PG18 test explicitly identified `BACKEND_SQL_ROLE_CAN_READ_OTHER_CASHIER_WITHIN_SAME_SHOP`: table FORCE RLS currently scopes shops, while the API enforces cashier-level ownership. A00/Agent12 must review whether a stronger unforgeable DB-identity boundary and role restrictions are required before exposing Hold PII. Do not rely on caller-writeable `app.user_id` as a cryptographic identity claim.
- G12 remains off until authentication writer grants, policy, retention cleanup scheduling, new migration and final tenant/role HTTP/browser tests PASS.
- Physical printer/scanner, merchant Human UAT, full production rollout and final merge belong to the owner/release workflow. No production activation is claimed.

**A00 acceptance request:** Please reserve the next migration number, coordinate with Agent12 on #23, certify G12 real DDL + branch SHA in isolated PG18 and Web/Android browser, then integrate and enable if approved. For G10 supply the existing single-transaction writer hooks and a reviewed partial-return/credit posting contract; no separate financial writer is acceptable.
