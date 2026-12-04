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
