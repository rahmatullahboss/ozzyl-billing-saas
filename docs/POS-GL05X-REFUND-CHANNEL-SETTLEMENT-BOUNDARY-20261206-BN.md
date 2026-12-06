# GL-05X — Refund Channels, Settlement Evidence Boundary and Reversal Readiness

**Date:** 2026-12-06 (Asia/Dhaka). **Feature source SHA:** `0740fce8fd7180a123de8cedf5d6f9f22f983b22`. **Owner:** Accounting source contributor. **Base Main:** `70c93e3c3931e705c0748e69e6dbb33953c89495`.

## Implemented

The existing Owner-only Return/Partial Return COGS source review (GL05Q–W) now classifies the immutable recorded refund source by canonical `refund_records.method` into **CASH**, **MANUAL_BANK**, **MANUAL_MOBILE** and **EXCHANGE_CREDIT**. Count and exact poisha for each method are correlated to the authorized shop/invoice, verified against the recorded refund total and event count; CASH is additionally reconciled to the GL05V existing internal drawer-payout source count/amount. A malformed, missing or inconsistent method summary blocks even a read-only cost candidate.

A manual bank/mobile reference or receipt is **not independent provider settlement**. A cash drawer event or closed cash shift is **not a bank reconciliation or independently observed physical handover**. Exchange credit is **noncash**, not a bank or cash payment. The Owner UI displays the method totals and one of `NO_REFUNDS`, `INTERNAL_CASH_NOT_INDEPENDENT`, `MANUAL_NONCASH_UNVERIFIED`, `EXCHANGE_CREDIT_NOT_CASH`, `MIXED_CHANNELS_UNVERIFIED`, `SOURCE_CONFLICT`. The API explicitly returns `externalSettlementVerified:false` in every case. GL05X provides classification **not external settlement confirmation**.

No migration, new role, source money mutation, journal write, extra identity authority or API route. Existing `canPostJournal:false`, `refundMoneyReconciled:false`, `postedReversalJournal:false` and GL05R full tracked source blockers remain.

## Verified local QA

- `tests/gl05q-return-cogs-source.test.ts`: **31/31 PASS** including GL05Q–W regression and GL05X negative count/amount/cash-source conflict, manual bank/mobile and noncash credit cases.
- Installed PG18 schema with restricted `ozzyl_app`: `scripts/gl05s-return-custody-readonly-pg-qa.ts` **4/4 read-only PREPARE/EXPLAIN PASS** against source-exact Owner query, with fake UUIDs and no merchant writes.
- `Dockerfile.pilot` exact-source image build (TypeScript, Vite and backend esbuild) **PASS**; image `ozzyl-billing:gl05x-refund-channels-0740fce8-20261206` has revision `0740fce8fd7180a123de8cedf5d6f9f22f983b22`.
- No SQL274 and 259-entry existing immutable checksum ledger retained.
- Reproducible live read-only census: `node scripts/gl05x-readonly-live-source-inventory.mjs` **PASS**, with 16 invoices / 1 SALE movement / 0 booked COGS journal / 0 returns, 0 refunds; restricted app function EXECUTE and journal INSERT **both false**. No merchant source rows printed, no write.

## Critical production data boundary

Production read-only aggregate measured **16 invoices, 20 invoice lines, 1 SALE movement, zero `gl_journal_entries`, zero `gl_journal_source_audit`, zero `SALE_COGS_VERIFIED`, zero physical Return/Partial Return, zero refund records, zero internal cash refund payouts** as of 2026-12-06. Those zero counts are not a completed merchant acceptance. An immutable COGS reversal requires a **real original booked, audited SALE COGS journal and a subsequently sourced physical Return**; none exists in Production. Do not synthesize money/accounting entries or enable a normal app writer to fabricate acceptance.

## Remaining dependency before true GL-05 completion

1. Record a real authenticated merchant original sale with verifiable Opening/GRN cost and a booked audited `SALE_COGS_VERIFIED` journal under restricted posting rules.
2. Record the corresponding real Full/Partial Return with exact original movement, location/serial/pharmacy batch and physical-restock evidence. Distinguish undelivered release, quarantine/disposal and nonrestock from asset restoration.
3. Reconcile refund date/method, actual independent cash handover or provider/bank statement proof, and original invoice + GL mapping/fiscal boundaries without treating manual reference as settlement.
4. Implement and independently test source-locked **exactly-once immutable partial/full Return COGS journal** with scoped privileges, concurrency/replay/rollback and historical financial integrity; run isolated PG18 negative/cross-tenant tests before enabling any production writer.
5. Complete actual merchant E2E acceptance, restore evidence and applicable report/trial-balance/inventory-asset reconciliation.

No completion claim is made for any of these five absent dependencies.

## Verified Production release — 2026-12-06

- **Feature image source SHA:** `0740fce8fd7180a123de8cedf5d6f9f22f983b22`, OCI-labeled Docker image `ozzyl-billing:gl05x-refund-channels-0740fce8-20261206`; running app independently inspected `healthy`.
- Guarded `GL05X_CHANNEL_IMAGE_DRY_RUN_PASS` and `GL05X_CHANNEL_IMAGE_RELEASE_PASS`; post-release repeat dry-run `alreadyLive=true`, `productionChanged=false`. Production app image change only.
- **259/259** PG18 immutable migration ledger receipts; PostgreSQL container unchanged; 56 prior Compose overlays preserved (57 after GL05X), paired backup/recovery preflight PASS; Storefront compatibility PASS and Owner-only anonymous HTTP401 PASS.
- Repeatable source inventory after release `GL05X_READ_ONLY_SOURCE_INVENTORY_PASS`: invoices 16, SALE stock movement 1, booked SALE COGS journal 0, GL journal 0, source audits 0, full/partial return records 0, refund records 0, internal cash payouts 0; normal app EXECUTE/INSERT privileges **false/false**.
- Previous GL05W image `ozzyl-billing:gl05w-shift-close-46bbaff1-20261206` retained as rollback. Guarded release script `scripts/gl05x-channels-image-only-release.mjs`, canonical `ops/releases/gl05x-refund-channels-0740fce8.image.yml`, protected VPS config `/data/pos/ozzyl-gl05x-refund-channels-0740fce8-release.yml`.
- **Do not call GL-05 complete**: no genuine merchant Return/refund/settlement evidence or immutable COGS reversal writer success. No external payout was verified; no journal was posted; source data readiness remains **false**.
