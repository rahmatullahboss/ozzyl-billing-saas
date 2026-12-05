# GL-05O — Original Invoice Source Digest Replay (Read-only)

Date: **2026-12-05**. Repository: `rahmatullahboss/ozzyl-billing-saas`. Branch: `task/gl05o-original-invoice-digest-20261205`.

## Exact feature boundary

GL05O fills the remaining **original Invoice SOURCE digest** gap behind GL05L→GL05N. This is not an external accounting certification, a journal-receipt digest replay, an Inventory Asset balance reconciliation, or automatic posting.

**SQL272** `g17_recompute_invoice_source_digest(shop,invoice)` is STABLE, Owner-authorized and **read-only**. It reuses GL262's exact canonical construction: original Invoice UUID/shop, UTC microsecond issuance timestamp, Invoice total, discount, ordered original line ID+amount, validated exclusive tax snapshot (or null), original payment sum and lifecycle/return/correction eligibility. It computes SHA256 from the **live source**, compares it with the original `INVOICE_ISSUED` journal `source_digest`, immutable audit, original issue day and no reversal. SQL262 and SQL269 restricted writers are not called. No row locks, duplicate certification gates, posting actions, merchant ledger updates or new authorization switches.

- Result `source_verified=true, digest_matches=true, audit_matches=true` requires exact original source and original posted audit. Same-net or changed originally posted invoice details produce a different digest; the caller fails closed instead of relying on matching monetary totals alone.
- Owner-only `GET /api/shops/:shopId/accounting/cogs-reconciliation/:invoiceId` reuses GL05K source proof, GL05M posted audit/amount check and GL05N canonical COGS digest. The UI says **both digests match** only if all previous evidence and SQL272 match.
- Missing COGS posting or incomplete source never implies an accounting entry exists, never calls GL272 unnecessarily, and never promotes a zero value to true.
- Normal `ozzyl_app` has EXECUTE on SQL272 *read-only* lookup only; **no EXECUTE on GL262 or GL269**, no direct journal table SELECT/INSERT, no PUBLIC EXECUTE.

## Validation

- Genuine isolated PostgreSQL18 replay: GL252–272 SQL chain, GL262 actually creates an original `INVOICE_ISSUED` journal and SQL272 independently returns **byte-equal SHA256**, full audit and correctly classified missing original journal; changed live invoice line amount + matching invoice total remains arithmetically valid yet yields **DIGEST MISMATCH** and GL262 rejects exact replay, restoring original source restores SHA equality. GL269 existing COGS posting stays unchanged.
- Combined source/projection/migration/PG tests **19/19 PASS**, including 3 new GL05O contract cases for exact match, tamper/missing audit/unknown source fail-closed and no false proof when unposted.
- Owner mobile Chromium suite **6/6 PASS**, 390px, anonymous/cashier/other-shop rejection, no posting affordance.
- TypeScript PASS, Vite/Capacitor sync PASS, Android **v40 debug** `1.2.37-invoice-source-digest-qa.20261205` offline Gradle PASS, APK SHA256 `db95fdeefa5a7b076910ff48e2de4a927a9231dda2150ee0ed5ade70f7b1bd1b`. No physical Android installation or production-signed binary asserted.

## Explicitly still open

- Physical stock running asset balances including original verified openings, GRN cost, transfer/movement continuity and GL Balance Sheet Inventory Asset parity.
- GL262 immutable **journal receipt_digest** recomputation is not covered by this task. Source digest equality is not a whole financial-statement certification.
- Tracked/partial returns, exchange/correction, source-specific COGS reversals and safe exactly-once app-issued journal writes after full source coverage.

No real merchant journal/stock/invoice posting is needed or authorized for this migration.
