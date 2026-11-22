# Agent E — G16 pharmacy damaged receipt and batch picker (2026-11-22)

Parent: 6a3c8cffb919575879d9596acf64546831f778aa. Fetched main bf792fff7ca4bcc079bc652b1770ef7f2d347340, D 0d12a8d6c300442f42e1957aa88338b3dbf2b70f, A 9ddc5de979025db02fbd0cd9e9f21794eb2193a6, C 940e0440b9871e11b940b6cdc62f50d9ea08aaa0; fetched, not merged. A00 must reconcile shared G16 form/detail files with concurrent D work.

## Delivered
- Forward-only `docs/pharmacy/sql/UNNUMBERED_PHARMACY_G16_QUARANTINE_RECEIPT.sql` follows exact transfer. Exact original batch, owner permission, destination-branch quarantine location, inspection evidence and same-transaction canonical movement required. Accepted, damaged, rejected/returning quantities remain separately conserved. Conservative whole-original-lot hold via existing post094 owner function (including sibling locations/transit); no automatic release, no new ledger. A mixed receipt may accept physical pieces, but the entire lot becomes held. Reverse arrival never clears the hold.
- Deferred transfer event and partition proofs include quarantined quantity. The owner report reconciles physical location plus forward/reverse transit with original lot total. Exact quarantine receipt view is immutable canonical evidence.
- Original transfer detail returns bounded eligible source batch options (250; FEFO order) and pins selected lot after dispatch. Restricted app read verified. Existing Web/Capacitor shared transfer form requires batch for dispatch, carries pinned batch through receipt/reverse receipt, requires owner inspection and destination quarantine location for damaged medicine, and disallows unadmitted loss. No new route or inventory writer.

## Verification
- Fresh disposable real PG18 Docker: 87 numbered migrations and eight unnumbered candidates applied in order: post094, exact partial return, G16 location runtime, active immediate sale, original GRN, pharmacy G16 GRN FEFO, exact transfer, new quarantine receipt.
- Expanded `scripts/pharmacy-g16-grn-fefo-pg18-qa.mjs`: 18/18 PASS. Prior 14 plus exact source options/pinned identity (restricted app), wrong quarantine location/evidence/owner/missing post rollback, partial damage exact custody plus original hold, sibling sale denial/reverse receipt and reconciled authenticated report.
- Legacy post094 PG18/Fastify 23/23, pharmacy source 49/49, final typecheck and full npm run build PASS. Vite emitted existing large-chunk and Zod pure annotation warnings.
- Synthetic stock/owner transaction fixtures exercise original physical repository, not full mounted authenticated restricted-executor transfer commands. Transfer form is compiled, not browser or physical Android/device certified. No production activation or main merge.

## Remaining
- Full authenticated G16 transfer commands including replay, role access, and combined agent acceptance; prior tool restriction on that optional scenario remains. No claim that production runtime activation or DGDA authorization is granted.
- Owner-certified recognized loss/shortage write-off and exact original COGS; G16 disposal and inspected release, reservations/delivery/cancel, customer/supplier return, multi-lot per line and physical pack integration, manufacturer snapshot, historical opening, device acceptance. Explicitly fail closed rather than infer lot identity/treatment. Whole-lot hold is deliberately stricter than partial-unit release; independent inspection release is not yet admitted.
