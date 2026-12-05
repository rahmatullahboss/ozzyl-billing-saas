# GL-05I — Full Immediate Refund Compensating Journal Engine (restricted)

Date: 2026-12-05. Base Main: `dab88035a139a2d22a616644766cfc17d8f90d01`. Branch `task/gl05i-correction-source-review-20261205`.

## Financial contract

SQL264 `g17_post_full_immediate_refund_engine(shop_id,refund_id)` is **migration-owner-only**, not granted to the ordinary POS database user, and not exposed via any API. It records a *recorded-only immediate sale refund*, not an actual bank/provider reversal or certified drawer movement.

For a genuinely refunded, fully paid, non-tracked immediate sale, it requires the canonical immutable original invoice journal, **all** matching immutable, source-audited positive invoice payment journals, original line/discount/tax snapshot parity, and one recorded full refund for the exact invoice total. Any partial return, tracked order, cash payment correction, negative payment, missing posted payment, foreign shop, mismatched payment coverage or changed source is rejected. Dates/receipt IDs are checked and stored as original canonical references. The completed GL05G/05H events are prerequisites.

One locked PostgreSQL transaction creates **two** balanced and independently auditable immutable journal entries:
1. `JOURNAL_REVERSAL` references the precise original `INVOICE_ISSUED` journal, preserves its historical Revenue/Tax/Receivable account snapshot and flips every debit/credit side. GL257 permits reversing subsequently disabled Revenue accounts only via this original journal identity.
2. `REFUND_RECORDED` debits the *same originally booked* Receivable and credits the explicitly mapped **recorded** cash/bank/mobile clearing account for the original full amount. It does **not** claim verified money actually left a bank or cash drawer.

Source identity is the refund UUID plus immutable original receipt and audited payment receipt set. Exact retry returns both original journal IDs without inserting; a changed refund method or canonical invoice/payment receipt conflicts; the two operations cannot partially commit. Current Owner signed session, current fiscal revision, valid mapped Account revisions and Open month are rechecked by existing GL257/260 database guards.

**No outside certification or activation needed for ordinary software configuration.** This restricted function is intentionally not runnable from everyday POS until actual correction, partial return, exchanged items, tracked fulfillment, COGS and account reconciliation paths are connected; no merchant financial data is silently auto-posted.

## Isolated QA
- Exact PostgreSQL18 GL252–264 forward SQL + migrator manifest **6/6 PASS**. Synthetic refund with net Revenue 900 + original Tax 45 + booked Receivable/Payment 945 produced four independently audited balanced journal entries (original invoice, original payment, original invoice reversal and recorded refund), **account-by-account net ZERO**. Duplicate retry returns both same IDs. Original revenue account disabled after sale still reverses from the stored historical snapshot. Refund method change, original line allocation change, foreign refund ID and app role `EXECUTE` are all rejected. Closed period rejects new inserts via the shared GL260 guard, while unchanged exact retry is read-only.
- TypeScript **PASS**; unchanged user-facing UI and Android native code. No real merchant invoice/refund was written in tests.
- Full partial/mixed return, stock/COGS restitution, settlement and actual provider payment reversal are *not* implemented in this milestone. Do not claim complete GL or verified account coverage.
