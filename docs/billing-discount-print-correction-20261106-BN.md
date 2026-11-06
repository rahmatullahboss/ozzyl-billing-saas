# Ozzyl Billing SaaS — Discount & Print UX Correction (2026-11-06)

## Scope and user requirements
- Keep the normal full-payment/stock checkout as quick as before; **discount is optional and OFF by default**.
- Support an invoice-level fixed taka discount or percentage discount; never trust UI totals.
- Invoice preview is **read-only**, with paper/template loaded from the shop's saved Invoice Settings. Never allow design/paper switching inside preview.
- Reduce A5 printed margins and nested whitespace, while keeping normal hardware-safe printable edges.

## Implemented
- `src/bill-discount.ts`: exact integer poisha/basis-point calculations; server rejects negative, over-100%, over-subtotal or unsafe amounts.
- `sql/021_invoice_discount.sql`: additive immutable invoice discount fields, legacy rows default to `NONE/0`. No second ledger, queue or worker.
- Billing POST uses discounted subtotal to calculate payable (and QA-only tax), checks the actual payment amount, writes immutable snapshot in the same transaction, includes discount in idempotency fingerprint and retains original invoice-line amounts and stock movements.
- Receipt includes `discountMinor`, `discountMode`, `discountRateBps`; both thermal and page receipts display original line subtotal, discount and final total. Existing void/refund history unchanged.
- Checkout shows compact Discount: None / Fixed taka / Percentage. Input is displayed only when selected; mobile and desktop summaries show final amount. Reset restores None.
- Invoice preview shows the **saved** paper and template and retains Print/PDF/Bluetooth actions; design gallery and mutable paper/printer selectors removed from the preview. Settings still owns all design selection.
- A5 named print page uses exactly `148mm × 210mm` with a single `5mm` physical page margin, zero nested canvas padding and compact headings/settlement. A4, Letter and thermal profiles retain their own policies.
- QA-only tax-preview schema accepts optional saved `productId` to preserve catalog-assisted tax quote compatibility.

## Acceptance evidence
- `OZZYL_RETAIL_BROWSER_QA=1 npx tsx scripts/verify-retail-qa.ts`: 64 PASS, 4 intentionally gated SKIP, 0 FAIL on isolated PostgreSQL; migration applied twice and local restore of 21 tables/16 forced RLS PASS.
- Chrome: **17/17 PASS** across Billing, Expense, Settings, Discount fixed/percent, invoice print format/50-line pagination, Bluetooth success/failure, refund and responsive POS. A5 PDF MediaBox matches approximately 420 × 595 PDF points.
- `npm run typecheck`, `npm run build`, `npm run test:ops`, `npm audit --omit=dev --audit-level=high`: PASS; no production dependency vulnerabilities. Vite warns main bundle >500KB (not a billing-integrity blocker).
- Production device-specific margins must still be verified on the actual selected physical printer; browser PDF page sizing alone cannot certify device hard margins.

## Rollout safety
Before any production schema/runtime change: fresh encrypted private-R2 PostgreSQL backup, independent restore, restored-production-copy migration 021 twice and unchanged invoice/payment/stock fingerprints. Deploy with a private media overlay and the existing backup watchdog. Keep the previous Docker image for rollback. No new production bills or synthetic customer transactions.
