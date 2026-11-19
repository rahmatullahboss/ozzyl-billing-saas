# A00 MUS/Serial P0 — Exact physical piece custody, isolated QA (2026-11-19)

**Source:** Draft PR #104 `task/a00-g16-mus-p0-20261118`, initially based on
PR #102 `bed8fb10a7d1e85acddb7a7610d66129f9852fd8`.
**Release:** HOLD. The change is only a review candidate. No merge to main,
no live SQL, no production feature activation or deployment.

## One authoritative physical stock writer preserved

- `electronics-serial-domain.ts` reads the ORIGINAL invoice immutable
  `selling_unit_id`, `selling_factor`, `base_stock_units`, legacy unit and
  immutable commercial `quantity`. It demands exactly one physical serial
  per resulting PCS, whether the commercial unit is Carton, Box or Piece.
  Missing/inconsistent identity, bundle/scale, fractional physical output,
  excessive quantity or duplicate serials fail before any state mutation.
- `electronics-serial-canonical.ts` reuses this same snapshot for
  physical handover, received partial returns, release of unhanded pieces and
  complete returned items; the prior stock, money and journal owners remain unchanged.
- Retail full refund reads ORIGINAL posted invoice quantity, not client-selected
  serial count. Existing invoice, money, stock movement, serial warranty and
  original return event remain auditable. No new posting endpoint.
- `sql/candidates/a00_mus_serial_piece_counts_UNNUMBERED.sql` replaces
  two existing deferred guard functions for invoice/handovers to count
  `quantity * selling_factor` physical pieces; leaves triggers, applied
  `097_electronics_serial.sql`, function privileges, FORCE RLS and
  historic ledgers untouched. **Never apply to installed databases without A00
  installed-ledger audit, numbered migration approval and independent review**.
- Previously added `mus03-pack-safety.ts` still prevents serial-tracked
  physical pack opening/repack without individual per-pack serial provenance.
  This patch is **not** proof that sealed serial pack opening/repacking is complete.

## Real tests in disposable PostgreSQL 18

`OZZYL_ELEC05_PG_QA=YES npx tsx --test tests/pos-elec05-canonical-pg.test.ts`
**PASS 1/1** on full synthetic Fastify + PostgreSQL, with additional
`ELEC05_MUS_CARTON_BOX_PIECE_SERIAL_PG18_PASS` assertion. Contains:
- Unique immutable default Piece plus nested Box (factor 2) and Carton (factor 4).
- Original supplier purchase/GRN creates exactly eight actual serials.
- Two Boxes allocate four units; partial Box handover starts warranty for
  exactly two and reserves the other two.
- Partial return and undelivered cancellation release the exact original units.
- One Carton sells four physical units; duplicate sale denied.
- Carton retail full refund returns the original four physical units.
- Final canonical `stock_on_hand=8`, `reserved_pieces=0`,
  `AVAILABLE serials=8`; original sale and refund each recorded **once**,
  invoice cash paid/refund amounts preserved.
- Historical serial-only claims, source RLS, two-shop isolation,
  original invoice identity, duplicate concurrent sale and old retail
  and credit routes were also exercised in the surrounding suite.
- Only in the throwaway test DB, current 87 migrations applied and
  unnumbered candidate trigger bodies applied separately. No new entry
  inserted in `schema_migrations`; no migration checksum rewritten.

Additional exact working source checks:
- TypeScript `npm run typecheck`: PASS.
- `npm run build` (Web and API): PASS.
- Targeted G16/pack/serial tests: 71/71 PASS.
- Real G16 PostgreSQL 18 preflight: 26/26 PASS, including legacy checkout
  vs warehouse dispatch contention with conservation and fail-closed denial.
- G16 synthetic Chromium UI: 6/6 PASS.
- Serial chooser browser: 3/3 PASS.
- MUS scanner/label browser: 2/2 PASS when run independently.
  One parallel-browser load timeout was not counted as successful,
  but a clean isolated rerun passed.
- Full monorepo `npm test` is NOT certified (earlier 120s execution ceiling).

## Remaining P0 blockers

1. G16 must implement successful, authorized **location-aware** checkout,
   reservation, GRN, handover, partial/full return, physical correction and
   finance attribution under ONE canonical transaction and source-of-truth
   epoch. Current ACTIVE branch deliberately fences the old checkout writer.
2. Sealed physical Carton/Box/Piece pack-opening and repacking needs exact
   individual serial-to-pack mapping and partial inventory provenance;
   current fail-closed guard remains.
3. Full fresh/upgrade/replay and installed migration-ledger/checksum audit
   for every installation is not complete. Never infer missing opening stock.
4. No independent exact-SHA security, stock and finance certification or
   authenticated multi-branch live-HTTP browser acceptance on the *combined*
   candidate.
5. Keep production flags OFF; no live migration, merge or deploy until all
   applicable sign-offs and authorizations.

**Result:** MUS selling-unit serial custody advances materially, but
G16+MUS/Serial full release remains HOLD.
