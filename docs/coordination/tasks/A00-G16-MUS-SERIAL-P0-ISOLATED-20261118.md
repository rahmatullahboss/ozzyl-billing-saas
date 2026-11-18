# A00 G16 + MUS/Serial P0 isolated safety candidate — 2026-11-18

Source parent: GitHub PR #102 head `bed8fb10a7d1e85acddb7a7610d66129f9852fd8`.
G16 inspected: `a8c06137e7aff270e390118c512e52a795f01a52` (source proposals already selectively reconciled into parent).
Worktree/branch: `/data/pos/ozzyl-a00-g16-mus-p0-20261118`,
`task/a00-g16-mus-p0-20261118`.
No modification to `main`, no production SQL apply, no production flags, no deploy.

## Candidate changes

- `src/commerce/mus03-pack-safety.ts`: read-only, tenant-scoped fail-closed guard against
  physical pack configuration/reclassification when serial units exist, serial tracking is
  enabled, the two optional serial tables are mismatched, or G16 stock authority is ACTIVE.
  No new stock, finance or serial mutation writer; no broader RLS privileges. Pack operations
  still use their original canonical stock loss writer.
- `src/commerce/mus03-pack-transactions.ts`: guard inside caller's existing scoped
  transaction after canonical `catalog_products FOR UPDATE` lock.
- `src/commerce/mus03-pack-routes.ts`: same guard before creating initial
  sealed/loose physical-pack allocation.
- `tests/mus03-transaction-adapters.test.ts`: rejects tracked serial
  opening/repacking, previously recorded serials after tracking disable, incomplete
  schema and G16 ACTIVE; preserves legacy non-serial single-shop stock.
- `scripts/g16-pg18-runtime-qa.ts`: live PG18 G16 ACTIVE pack writer fence, plus
  concurrently executed **actual legacy checkout stock engine**
  `applyReservationAwareImmediateSale` vs approved G16 warehouse dispatch.
  Checkout is denied by ACTIVE authority fence, dispatch succeeds and
  `location_stock + in_transit = 50`, canonical catalog remains 50,
  no SALE movement. This proves refusal/conservation, **not working
  location-aware checkout**.
- `tests/pos-elec05-canonical-http-pg.ts`: synthetic administrative fixture binds
  `app.shop_id` on its own owner session, respecting real FORCE RLS. No app-role
  privilege or production code relaxation.

## Execution (disposable local databases, never production)

- `npm run typecheck`: PASS.
- `npm run build`: PASS.
- 70/70 targeted unit tests (G16, packs, canonical serial domain): PASS.
- `npx tsx scripts/g16-pg18-runtime-qa.ts`: 26/26 PASS,
  87 unique registered migrations applied **only to ephemeral g16qa PG18**,
  unnumbered G16 candidate SQL applied **only** in that synthetic DB.
- `OZZYL_ELEC05_PG_QA=YES npx tsx --test tests/pos-elec05-canonical-pg.test.ts`:
  1/1 PASS, real PG18 + Fastify and serial custody/canonical invoicing,
  handover, partial/full returns, warranty, idempotency and two concurrent
  claims to the same exact unit.
- `node scripts/g16-chromium-ui-qa.mjs`: 6/6 PASS (synthetic browser/mocked API).
- Playwright serial chooser 3/3 PASS; MUS-02B browser 2/2 PASS.
- `npm test` all-project run exceeded 120-second command ceiling at
  partial output; no full PASS claim.
- `node scripts/a00-audit-electronics-mus-namespace.mjs` reported the
  **old source branch proposals** reused 087–092 six times; the current
  unified manifest already maps MUS=087–094 and Electronics=095–100
  and applied 87 migrations in disposable PG18. Installed ledgers
  across all deployments are still **not audited**, so no authorization
  for live migrations.

## Exact P0 HOLD gates

1. G16 real **successful** location-aware checkout, reservations, GRN,
   handover/partial delivery, returns/refunds, owner stock adjustment and
   finance attribution must be implemented within one canonical
   transaction/stock authority. Legacy checkout is deliberately denied
   while G16 ACTIVE rather than silently writing wrong location stock.
2. No activation while prior location opening counts, unknown reservation
   lineage or active line-to-location provenance remain unresolved.
   Reconcile by installation, independently; never manufacture counts.
3. MUS Carton -> Box -> Piece needs physical serial/IMEI custody per
   base piece on receiving, pack opens/repack, sales, partial deliveries,
   return/refund and warranties; current code rejects packed serial sale
   instead of allocating too few serial units. Do not remove this fence
   without exact-unit end-to-end PG18 proof and conservation.
4. Full financial attribution / RLS / idempotency and independent
   exact-SHA security, stock and finance reviewer certifications are
   **not present**. Browser interoperability with authenticated HTTP
   and a live multi-branch backend is also not proven by mocked UI QA.
5. Every installed schema_migrations ledger and immutable checksum must
   be reconciled before selecting a forward-only migration strategy.
6. Production `OZZYL_G16_RUNTIME_ENABLED`,
   `VITE_G16_BRANCH_UI_ENABLED` and serial/pack releases stay **OFF**.
   No merge of `main`, no live SQL, no deployment.

A00 recommendation: keep PR #102 Draft and this isolated branch separate;
independent reviewers should certify this branch's exact HEAD only after the
full G16+MUS/Serial P0 implementation, with a fresh combined PG18+HTTP/browser
and financial invariant test run.
