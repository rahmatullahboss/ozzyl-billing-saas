# G16 P0 — ACTIVE immediate single-location sale, isolated PostgreSQL 18 & Fastify QA

**State:** REVIEW ONLY, RELEASE HOLD. Parent branch `task/a00-g16-mus-p0-20261118`
follows `b6661f4e2f8df1c8ed829daadd66c7ca03966d3d`.
**Do NOT merge main, number/apply production migrations, activate G16,
activate payments or deploy**. All production flags remain OFF.

## Implemented: one narrow canonical location sale in original checkout Tx

- `src/app.ts` accepts an **optional, authenticated `sourceLocationId`** for
  immediate POS retail checkout and adds it to the idempotency request hash.
  When G16 runtime flag is OFF, legacy pricing/stock behavior is unchanged;
  providing a location while disabled is rejected. An ACTIVE shop requires a
  location and full active session or fails closed. SHADOW/LEGACY preserve their
  old stock writer with no invented branch attribution.
- `src/branch/g16-immediate-sale.ts` routes ACTIVE immediate checkout to the
  narrow SQL definer **inside the original `scopedTx`**, not a second transaction
  or separate stock writer. Invoice, validated immutable unit snapshot, cash,
  stock history, location history, source branch and replay commit together.
- `sql/candidates/g16_active_immediate_sale_UNNUMBERED.sql` creates a NOLOGIN
  `ozzyl_g16_bill_poster` function owner. The generic app user gets EXECUTE
  on only two whitelisted functions; it gets **no UPDATE on location_stock**.
  Owner/cashier session, subscription, live branch grant, verified SALEABLE
  location, ACTIVE authority epoch, same-transaction original invoice/line
  `xmin`, original product identity, integer PCS count and exact stock
  provenance are independently enforced in PostgreSQL. A controlled exception
  to the existing legacy stock fence exists only for the function owner.
  The existing G16 transfer executor cannot edit invoice money.
- The SQL function enforces each sale's original line only once using the
  canonical product row lock, original SALE movement identity and location
  event id. All physical-stock and money changes share original transaction
  rollback semantics. The separate payment-stamp helper writes only
  `invoice_payments.collected_branch_id`, not amount or payment method.
- Direct SQL permission/constraint errors have authenticated, non-leaking
  HTTP 403/409 mapping; there is no 500 on rejected quarantine source.
- Only verified single-source **immediate PCS** retail checkout is eligible.
  No claim of location-aware GRN, tracked reservation/delivery, return/refund,
  physical pack-opening/repacking or cross-source sale. Those writers continue
  to fail closed under G16 ACTIVE.

## Evidence — disposable PG18 at 127.0.0.1:55580/g16qa only

`npx tsx scripts/g16-pg18-runtime-qa.ts`: **31/31 PASS** including:
1. Legacy G16 RLS, role separation, simulated cutover, transfer ownership,
   location stock conservation, quarantine and return-to-origin, overdraft,
   revocation locks, branch reports (previous 26).
2. Actual ACTIVE successful source sale with the original invoice, original
   CASH payment, branch/source attribution, one `SALE` movement and one
   location event; generic `ozzyl_app` direct stock UPDATE still refused.
3. Real concurrent *successful* checkout 20 PCS vs warehouse dispatch 30 PCS
   on 60 PCS: both COMMIT and source 10 + transit 30 = global 40.
4. Real concurrent overdraw (sale 30 vs dispatch 30 on 50): exactly one COMMIT;
   discarded invoice, cash and stock all roll back; no phantom payment.
5. Missing verified location, invalid session hash, quarantine source and
   opening reserved stock without line-level provenance fail closed.
6. Authenticated Fastify HTTP POST /bills with explicit location: 201,
   same idempotency key returns 200 and original invoice, source change with
   same key rejected, wrong/missing locations rejected, original 500 error
   mapping fixed. Invoice/source/payment branch, stock movement and canonical
   25-of-30 physical balance confirmed.

The G16 suite applies 87 canonical migrations followed by UNNUMBERED G16
and new checkout candidates **in throwaway PostgreSQL only**. No installed DB
migration ledger is modified. No cutover is exposed or activated.

Regression executed in the same isolated server worktree:
- TypeScript typecheck PASS.
- Web + API production build PASS.
- Targeted stock/G16/MUS/Serial/pack unit suite **71/71 PASS**.
- Forward-only migration/manifest suite **11/11 PASS**.
- Serial PG18 + real Fastify synthetic **1/1 PASS**, using isolated QA port
  55493 because default 55492 was owned by another process. Existing 55492
  never touched. Port gate remains local-only, synthetic DB name fixed.
- G16 Chromium synthetic UI **6/6 PASS**.
- Serial Playwright **4/4 PASS** and MUS Playwright **2/2 PASS**.
- `git diff --check` PASS.
- NOTE: another agent's **uncommitted Serial UI WIP** was present in this
  shared worktree while those regressions ran. Do not represent browser/build
  evidence as an independent clean exact-SHA certification until copied to
  an isolated clean checkout. Do not stage or overwrite their files.

## Remaining release gates

- G16 successful tracked **reserve**, partial handover, GRN and receipt,
  full/partial return/refund, location adjustment, multi-source fulfillment,
  shift/cash attribution and finance reconciliation still require original
  single-writer implementations and tests.
- Serial-tracked physical sealed pack membership/open/repack and all original
  IMEI custody transfers remain incomplete; the prior guard blocks unsafe use.
- Independent **Security, Stock and Finance** exact-SHA review and full
  authenticated browser acceptance on the combined candidate required.
- Installed database schema/checksum lineage audit and approved forward-only
  numbered migration required. No guessed opening/reservation provenance.
- Keep production flags OFF. No main merge or deploy.
