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

## Production release
- Exact feature source `700ced7ca9525fb59da3f3f33f2de22c875eef5a`, merged non-force to Main; Docker Web/API build PASS. Image `ozzyl-billing:gl05i-refund-700ced7c-20261205`, independently inspected healthy with exact revision.
- GL264 owner-socket dry-run and apply **PASS**. SQL SHA256 `05ff8280654835aed63de5af36b8176073269cd935f835de5f8e6142b6949ef3`. Previous 249 checksums intact; **250/250** receipts after. Historical GL257 journal and source-audit table still FORCE RLS, `ozzyl_app` direct DML and **all three** posting function EXECUTE denied; no actual merchant journal/source audit rows inserted. PostgreSQL container unchanged.
- App image-only dry-run/release/already-live PASS, preceding 35 Compose overlays unchanged, only image changed, existing paired recovery evidence checked, Storefront parity and anonymous Owner report HTTP401 PASS. Prior image retained for rollback. `ops/releases/gl05i-refund-700ced7c.image.yml` canonical and `/data/pos/ozzyl-gl05i-refund-700ced7c-release.yml` stable.
- Android UI/native unchanged since debug v32, so no redundant APK build. Deployment does not enable automatic posting. Full merchant return/settlement and end-to-end accounting acceptance remain OPEN.
