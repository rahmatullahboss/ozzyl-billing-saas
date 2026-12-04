# GL-04B — recorded POS receivables source comparison

Base Main `cbae76403e71239f54f29b438c7a6f9c01b79ee4`, 2026-12-04. Read-only slice of GL-04; existing draft persistence and all financial writers unchanged.

## Implemented
- Owner-only GET `/api/shops/:shopId/accounting/opening-draft/source-comparison?revision=...` requires exact saved revision, authenticated active Owner, existing cryptographic draft reader and tenant-scoped REPEATABLE READ transaction. No client-supplied amounts, cutoff or evidence accepted.
- Reuse `g16HistoricalDueTx` with null branch selector for shop-wide recorded-time historical receivables. The saved opening date is the Asia/Dhaka midnight cutoff, not an operator-entered receipt date. Unknown history, stale fiscal policy, missing or invalid account mapping never becomes zero or matched. Current operational stock/cash/AP is not assumed to be historical opening evidence.
- Shared comparison uses BigInt and existing preflight/evidence code; supports multiple mapped source lines, missing vs explicit zero, exact difference. MATCHED_RECORDED_TOTAL only means aggregate POS receivable equality; it does not verify individual evidence references. Other nine groups require their own evidence. All import, posting and evidenceVerified flags remain false.
- Existing Opening Draft UI displays comparison only for an unchanged saved draft; verifies returned revision, date and scope, hides result after edits or shop change. Stale responses fail closed. No server-side write or migration.
- Android shared source versionCode 24, package build/signing not asserted.

## Local verification
- Targeted source tests (opening source comparison, opening evidence, opening draft, G16 finance period): 28/28 PASS.
- Exact GL252/253/254 SQL in disposable PostgreSQL fixture, existing chart/draft integration suite extended with real historical reader query: 1/1 PASS, 0 SKIP. Synthetic invoice before cutoff, boundary invoice excluded, foreign tenant excluded, missing payment timestamp unknown, Owner/Cashier/anonymous/other-shop denial, stale revision 409 and no draft update.
- Chromium chart/draft 390px: 5/5 PASS, saved comparison GET-only, stale proof rejected, local edits hide results, shop switch resets.
- TypeScript PASS. No live merchant data or financial write in tests. The targeted PG fixture exercises actual reader SQL against synthetic table interfaces; it is not a complete replay of all production migrations.
- Remaining GL-04: independently reconcile remaining groups (physical cash, bank/mobile, historical inventory, supplier AP, legacy AR, liabilities/equity); revision-bound audited review; no verified external proof has been supplied. GL-05 posting is separate.

## Integration and production receipt
- Feature commit `67df01b6508550714f5ba541f0a3531c13d50d28`; concurrent GL-05A nonposting proposal `29b0fcd5` integrated without force; only tracker conflict reconciled. Combined source `b12e4796e754ada58e5f1fcf3dc7e7045998d79d` pushed Main. Combined journal proposal/comparison/PG test command: 13/13 PASS, overlapping prior tests not additive. Dockerfile.pilot build includes TypeScript/Vite/API; PASS.
- OCI image `ozzyl-billing:gl04b-source-b12e4796-20261204` built from exact source. Existing image-only guard pattern, `scripts/gl04b-opening-source-image-only-release.mjs`, canonical override `ops/releases/gl04b-source-b12e4796.image.yml` copied to stable `/data/pos/ozzyl-gl04b-source-b12e4796-release.yml`.
- `GL04B_SOURCE_IMAGE_DRY_RUN_PASS`: 240 immutable receipts, 23 prior Compose overlays, only app image differs, existing paired recovery evidence fresh. `GL04B_SOURCE_IMAGE_RELEASE_PASS`: healthy app, unchanged PostgreSQL container, all other Compose fields unchanged, Storefront public parity and anonymous source comparison 401.
- Independent inspect confirmed exact source and healthy image; `SOURCE_LEDGER_MATCH` 240/240, no unknown/mismatched/pending migration. No schema changes, no live authenticated merchant action or independent external proof, no journal/posting. Android versionCode 24 source only; last verified debug v22.
