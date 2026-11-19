# MUS/Serial — physical-piece selector QA, isolated source checkpoint (2026-11-19)

Repository: `rahmatullahboss/ozzyl-billing-saas`.
Owned workstream: shared React/Capacitor SerialSelection's commercial-unit → exact physical-piece count.
Reviewed parent of this worktree: `b6661f4e`, descendant of `094e0a1e`.

## Corrected gap

- Previous selector counted *commercial quantity* instead of actual tracked pieces; e.g. one Carton (factor 4) requested only one IMEI despite the canonical PostgreSQL writer requiring four.
- The shared selector now previews exact `quantity × selling_factor` in integer milli-units (no floating point), refusing missing factor, fractional physical pieces, invalid inputs and more than 50 serials per checkout/handover/refund request. Selection always remains subject to the server's immutable invoice snapshot and original canonical stock, money and audit transaction.
- Basic checkout, tracked checkout, invoice-specific handover, partial return/cancellation and full return use their relevant factor. Tracked delivery/return uses the ORIGINAL invoice DTO's `sellingFactor`; basic/tracked checkout uses the current explicitly chosen selling-unit profile only for its UI hint.
- The checkout/cart/return backend, canonical G16 writer, stock ledger, migration manifest, serial warranty and native scanner code are unchanged by this workstream. Web and Capacitor reuse one UI.

## Isolated checks

| Check | Result | Notes |
| --- | --- | --- |
| `npm run typecheck` | PASS | On the modified UI source |
| `npm run build` | PASS | Full shared web/API build; existing Rollup large chunk warnings |
| `node --import tsx --test tests/serial-physical-quantity.test.ts` | 2/2 PASS | Carton/Box/Piece, precision, unknown factor and refusal |
| `npx playwright test --config browser-tests/pos-elec05-serial.config.ts` | 4/4 PASS | Desktop selector, carton factor, mobile 390px and unauthorized API |
| Serial/pack domain focused suite | 24/24 PASS | Run before UI patch; backend contract unchanged by this workstream |
| `OZZYL_ELEC05_PG_QA=YES node --import tsx --test --test-concurrency=1 tests/pos-elec05-canonical-pg.test.ts` | 1/1 PASS | Disposable localhost PG18, with Fastify GRN→Carton/Box/Piece→sale→partial delivery→return→warranty and cross-shop/race evidence |
| `git diff --check -- <owned UI files>` | PASS | Whitespace audit |

The PG18 case ran against a disposable `ozzyl_ele05_p0_*` database with unnumbered trigger patch applied there only. It proves the pre-existing canonical Serial lifecycle, **not** pack opening/repacking, G16 ACTIVE location-aware lifecycle, hardware acceptance or release readiness. Background G16 edits may continue concurrently, so these results are not independent exact *future combined-SHA* certification.

## Mandatory remaining HOLD gates

1. Serialized **sealed Carton/Box opening and repacking** still lack exact serial-to-physical-pack membership and per-location custody. The existing `PACK_SERIAL_UNIT_MAPPING_REQUIRED` fail-closed guard must remain until independently verified per-pack provenance and conservation.
2. **G16 ACTIVE** location-aware GRN, checkout, reservation, handover, returns, transfer, loss/adjustment and finance attribution require the G16 canonical owner’s finalized single-writer integration and combined race acceptance. This UI patch does not authorize legacy stock posting in ACTIVE.
3. Exact source+installed migration-ledger reconciliation, independent security/stock/finance exact-SHA review, real authenticated Web+Android hardware scanner/print acceptance and G10 exchange authorization are still outstanding.
4. A separate G16 agent's existing untracked `sql/candidates/g16_active_immediate_sale_UNNUMBERED.sql` and G16 WIP must be preserved unchanged and must not be staged in a MUS/Serial UI commit.

**RELEASE HOLD:** No production SQL, feature activation, `main` merge or deployment.
