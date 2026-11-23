# Agent 4 — Pharmacy functional source handoff (2026-11-23)

## Ownership / exact candidate

- Repository: `rahmatullahboss/ozzyl-billing-saas`.
- Owner/agent: Agent 4 (previous Agent E pharmacy lineage). Dedicated branch: `task/agent4-pharmacy-canonical-posting-20261123`.
- Starting exact integration SHA (GitHub): `6dbca238ae4efa32085e3ce0df0fc5d9da275795`.
- New committed source (pre-handoff): `0f1284a12ac436b4856c6e961dbd428d079868a5` (4 commits ahead of starting integration).
- Previous Agent E source `bdb1a5c95a8adaf389cfb9a8dbcaf9c8ead3d5ff` is already ancestor of integration. **Do not replay its earlier commits or override existing GRN/FEFO/hold/movement history.**
- A00 alone admits SQL/migration numbers and integrates after independent review; this branch is **NOT V1 released, NOT merged to main, NOT deployed**.

## Actual new business transaction on this branch

An owner can record a **manual, operator-reported recall follow-up attempt** against an original recalled pharmacy batch and an invoice with an immutable original SALE of that same batch. It is not an auto-SMS, phone dial, verified contact, regulator notice or cash transaction.

1. Forward-only **UNNUMBERED / NOT ADMITTED** proposal `sql/candidates/agent4_pharmacy_recall_manual_contact_UNNUMBERED.sql`: one append-only receipt table, composite shop/batch and shop/invoice FKs, FORCE RLS, INSERT-only app grant, immutable trigger, required recalled lot + original batch SALE proof, owner and active membership precondition. No replacement medicine inventory or financial ledger.
2. Extended existing owner-authenticated `src/pharmacy/batch-routes.ts` with idempotent POST `/api/shops/:shopId/pharmacy/lots/:batchId/manual-contact`, canonical `scopedTx`, same-tx receipt + audit + idempotency; GET existing trace includes bounded historical manual receipts and explicit schema capability flag.
3. Existing shared React/Capacitor component `web/retail/PharmacyCustodyPanel.tsx` displays eligible original affected invoices, guarded manual attempt form and immutable receipt history. It is disabled until the forward-only schema is admitted and the lot is recalled. Web source change requires a **new Android package** to reach installed Android clients.
4. `tests/agent4-pharmacy-recall-manual-contact-contract.test.mjs` checks security/immutability/original-sale/idempotency/source UI contracts.

The database is unchanged on live or shared installations. No provider contact is claimed. Existing original stock/money writer and medicine batch events are untouched.

## QA evidence now / limits

| Verification | Result | Exact scope |
|---|---|---|
| GitHub diff | PASS | Integration `6dbca238` → source `0f1284a1`: 4 owned paths only |
| Local source contract | **4/4 PASS** | `node --test tests/agent4-pharmacy-recall-manual-contact-contract.test.mjs`, staged byte-for-byte from GitHub in isolated `/data/pos/reviews/agent4-source-qa-20261123` |
| TypeScript parse/transpile | **2/2 SYNTAX PASS** | Existing TypeScript compiler parses new Fastify/React files; not full semantic TypeScript check |
| PG18 migration, owner/wrong tenant/concurrency/rollback | **NOT RUN / BLOCKED** | Candidate remains UNNUMBERED; A00 migration manifest & disposable full-stack fixtures required |
| Authenticated Chromium actual POST | **NOT RUN** | Schema not admitted; source contract alone is not business QA |
| Android device/APK/BT camera | **NOT RUN** | New signed APK and real-device verification required |
| Independent security/stock/finance review | **PENDING** | A00/Agent F must verify exact final combined SHA |
| Production rollout | **HOLD** | Migration ledger, backup+media restore evidence, QA, regulation and activation gates unresolved |

## Mandatory original scope: implementation truth and next owner

| Requested work | Verified source baseline / current disposition |
|---|---|
| Recover Agent E; medicine master and classification | Earlier source already in A00; preserve and independently verify import/tenant/classification |
| Original purchase + batch GRN; expiry/manufacturer | Existing source/QA candidates; original purchase receipt and immutable movement are mandatory |
| Tablet/Strip/Box/Carton | Source unit conversion and FEFO helpers present; combined sale/handover release not accepted |
| Located lot stock, FEFO | Original G16 view/GRN/immediate FEFO QA candidates present; **reserved FEFO unfinished** |
| Exact batch reservation; partial/full handover; cancellation/release | **P0 OPEN**: `g16_apply_original_tracked_order_line` explicitly raises `G16_ORDER_BATCH_CUSTODY_NOT_CERTIFIED` for pharmacy and pharmacy location guard forbids reservation events. Neither UI nor separate stock-ledger workarounds permitted |
| Expiry restriction/automatic handling | Source restriction logic exists; no auto-release/mutation without original reservation and expiry expiry-worker proof; combined acceptance pending |
| Recall/quarantine/bulk hold/location relocation | Existing A00/Agent E/Agent C original-lot QA-only functionality preserved; no implicit saleable release |
| Authorized inspection/release | Independent operator verification required; merchant cannot approve own licence; human/regulatory sign-off still external |
| Original customer partial/full returns and original sold-batch COGS reversal | **P0 OPEN / PARTIAL**: existing `pharmacy094_original_lot_return` and newer exact batch event paths present, but combined G16 located receipt, money/COGS & refund E2E not certified. Returns must enter quarantine |
| Expired/damaged/recalled dispositions; supplier return and AP credit | Existing original source QA candidates preserved; original GRN, location custody, AP offset and credit sources must reconcile |
| Recall affected customers and contact | Original sold-lot trace already available; **new manual attempt POST source committed**, QA-only schema, no provider delivery or contact verification |
| Original invoice/print/batch history | Existing `readOriginalInvoiceBatchesTx` and shared receipt; verify combined output after actual handover |
| Cross-branch pharmacy transfer and reverse | Existing physical lot transfer candidate + original G16 provenance; combined reserve/return/receipt still P0 OPEN |
| Web/Android end-to-end | Shared component updated for contact receipts. Full Pharmacy UI, new APK, real hardware and authenticated purchase→FEFO→reserve→partial handover→return acceptance pending |

## Next required P0 implementation, not a checklist-only review

1. Agents 4/G16 must add **one canonical, exact batch reservation claim** against original `invoice_lines` and original G16 `location_stock`; it may be reservation provenance, **not a second physical location or stock authority**. Fixed-order product/location/batch locks; deterministic FEFO including currently reserved lots; finite expiry; one admitted original GRN and unit factor.
2. Extend **the existing** `g16_apply_original_tracked_order_line` and `pharmacy092_apply_canonical_movement` in an additive SQL candidate to reserve/release/hand over the same immutable batch IDs, with original `stock_movements`, `location_stock_events` and `pharmacy_batch_events` inside one original invoice scoped transaction. Resolve current pharmacy guard veto by exact proof, not by removing it. Gate SQL function ownership, no new stock ledger.
3. Enable original pharmacy partial/full return only via original SALE/batch event, original COGS & refund writer and current quarantined physical location; verify price/stock/tax/credit accounting in one transaction. Recall/expiry/held lot cannot become saleable through the return path.
4. Run disposable PG18 sequential/concurrent negatives for wrong tenant/role/batch/location, expired/recalled, duplicate idempotency, insufficient stock, mixed units, cross-branch, partial return, finance rollback and serial conflict. Browser/Android authenticated flows follow with exact SHA.
5. A00: reconcile all previous 107 QA-only proposals, read actual installed migration ledgers **read-only**, reserve collision-free forward numbers; independently certify finance, RLS, regulated pharmacy operator and backup+media recovery before non-force merge and feature activation. Leave `ENABLE_MUS04_PHARMACY` OFF until accepted.

**Stop-rule:** Neither the four source-contract PASS cases nor proposed SQL prove the 24-item Pharmacy mission completed. Do not mark ADV-03/ADV-04/PHARMACY-POSTING DONE or deploy this candidate prematurely.
