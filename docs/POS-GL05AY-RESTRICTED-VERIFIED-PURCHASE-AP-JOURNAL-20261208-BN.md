# GL-05AY — Restricted Verified Original GRN/AP Journal Engine

**Date:** 2026-12-08  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Phase:** **LIVE VERIFIED RESTRICTED SCHEMA / SOURCE-LOCKED ENGINE / NO APPLICATION GRANT**. See [Production SQL287 release receipt](POS-GL05AY-SCHEMA-ONLY-RELEASE-20261208-BN.md). This is **not** a Supplier AP auto-posting release, bank settlement attestation or full GL certification.

## Why this slice exists

The existing Owner `GL05AU` physical Purchase Receipt ↔ Supplier AP source audit and `GL05AV` settlement/return audit are explicitly **read-only**. GL05AX added an Owner-configured optional `SUPPLIER_AP_PAYABLE` **LIABILITY** Chart mapping, but not any journal writer. GL05AW remains NO-GO for certified payable reconciliation. GL05AY introduces a narrowly restricted, source-locked PostgreSQL accounting **engine for internal isolated acceptance**, not any permission to run it in ordinary POS transactions.

## Exact operation, scope and boundaries

- New forward-only `sql/287_gl_verified_original_purchase_ap_post_restricted.sql` creates **only** `public.g17_post_verified_purchase_ap_engine(shop_uuid,receipt_uuid)` (SECURITY DEFINER, shop/Owner cryptographic bearer validation). There is **no route**, no trigger on business transactions, no job, no default mapping, and **no EXECUTE grant to `ozzyl_app`**.
- Uses the existing immutable Journal `gl_journal_entries` + `gl_journal_source_audit`. `source_kind=PURCHASE_GRN_AP_VERIFIED` with the original receipt UUID as source ID. An independently computed server/DB source digest includes receipt, order/supplier, AP, timestamps and **all** verified physical stock/COGS receipt-line evidence.
- **Phase-1 admission only:** maximum 100 lines, original regular **PCS** quantities, complete purchase-order pack/line/cost math, a unique corresponding `PURCHASE` stock movement with verifiable sidecar `cogs_stock_events` cost evidence and no unknown stock source, exact total against original receipt and payable, same supplier and same tenant, no prior supplier payment/return/refund receivable. Mixed/unknown, missing, partial, stale, changed and existing adjustment sources fail closed.
- Independent revision-matched active `INVENTORY_ASSET` (ASSET) and `SUPPLIER_AP_PAYABLE` (LIABILITY) mappings are mandatory. Posting two balanced lines debits verified Inventory Asset and credits recorded Supplier AP amount. Enforces configured fiscal policy, **OPEN** accounting period and existing immutable journal constraints. Original journal receipt and source audit are stored in the same transaction.
- Exact same source replay returns the original journal ID + digest if source/audit still match. Advisory locks serialize concurrent first attempts; source ID uniqueness prevents duplicate posting. Changed original/source after posting is not silently replayed.
- **Scope not implemented:** source-specific supplier payments, return/refund credit offsets, future correction/reversals, multi-unit or partial/unknown inventory sources, independent vendor invoice, actual cash/bank disbursement, opening balances, end-to-end inventory parity, generic app-facing financial posting, full financial statements. Existing merchant purchase/stock/payment flows remain untouched.

## Actual isolated acceptance evidence

- Canonical **PostgreSQL 18**, all **273** migrations fresh apply + no-op replay PASS; no production data or real money used. `scripts/gl05ay-verified-grn-ap-pg18-qa.mjs` creates a disposable 18 DB with synthetic Owner/other Owner/Cashier + tenant-scoped GRN → stock-movement → COGS evidence → matching Supplier AP.
- **Positive**: synthetic **৳1,000** debit Inventory Asset and **৳1,000** credit Supplier AP; exact persisted journal, historical Chart snapshot, receipt digest and source audit. Replay and concurrent first-attempt result in only **one** immutable journal.
- **Negative**: anonymous/Cashier/foreign shop/revoked Owner, closed or absent period, missing physical event, missing Payable, altered Payable after posting, stale account revision, missing mapping slot, recorded supplier payment, incompatible source all deny without creating a new journal; generic `ozzyl_app` function EXECUTE/Journal INSERT privileges remain false.
- Existing `GL05AU` + `GL05AW` source/safety unit suites **10/10 PASS**, `GL05AU+AV` Chromium **22/22 PASS**, Owner Chart/GL05AX Chromium **13/13 PASS**, compiled API esbuild PASS. No change to the live accounting UI, purchase source, receivables or supplier payment code.
- `scripts/gl05aw-supplier-ap-journal-gate-readonly.mjs` recognizes a verified future 273/SQL287 manifest + checksum while preserving the independent `NO_GO` decision until financial writer permission and payout/journal coverage are separately approved.

## Release guardrails

Installing migration **287** would install a **migration-owner-only function**; it would **not execute it**, auto-post a journal or grant `ozzyl_app` access. Before live schema installation compare exact Main and current live image; verify isolated 273 schema, current paired DB/private-media cold-restore marker, no concurrent migration, existing 272 ledger checksum, shop and journal row invariants, current Compose flags, app/DB container identity. Separate from application deployment. If newer Main/schema appears, stop and rebase; never force-reset or delete a migration. A rollback to a 272-only app while schema is 273 must not be treated as a DB rollback.

**Next authorization slice (GL05AZ):** verified Owner-only, source-scoped write command + recording/return compensation and independent journal-to-source readback. No merchant financial posting is authorized merely by merging this migration.

## Production status — 2026-12-08

The restricted SQL287 function is now installed as canonical migration **273**, SHA256 independently matched. The live GL05AX app remains healthy and unchanged, generic `ozzyl_app` has **no function EXECUTE or Journal INSERT/SELECT**, and Production still contains **0 posted GRN/AP journals**. Only a disposable PG18 environment actually executed positive journal writes. GL05AW audit remains explicitly **NO_GO** for source-to-journal coverage, general posting, refund/payout and banking claims.
