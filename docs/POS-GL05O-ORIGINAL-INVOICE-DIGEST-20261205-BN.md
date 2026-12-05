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
- TypeScript PASS, Vite/Capacitor sync PASS, Android **v40 debug** `1.2.37-invoice-source-digest-qa.20261205` offline Gradle PASS, APK SHA256 `a4259b6140c06e428c0057f94f9adc730844fb8af7150ed76205305d80040e6f` (rebuilt after GL-04K merge). No physical Android installation or production-signed binary asserted.

## Verified Production release — December 5, 2026

- **Source and image:** exact integrated source `b374b98e44dcd696b4d0d02cf1be40c7001dc0f7` includes concurrently merged GL-04K Opening Balance guide. Docker image `ozzyl-billing:gl05o-invoice-b374b98e-20261205` built with the same revision label, deployed image-only and inspected **Healthy**. Subsequent Main documentation-only GL-04K commit is an ancestor/descendant reconciliation, not a different live application image.
- **Migration:** SQL272 SHA256 `d55b75a7b6d9782494ef331907d6be34ea286cae2b371006ec552821d8035360`. Guarded Owner-socket dry-run, apply and read-only `--verify` all PASS, prior **257→258/258** immutable migration receipts and historical SHA parity. PostgreSQL container unchanged.
- **Permissions and nonmutation:** `ozzyl_app` and Owner session may execute **only** the signed Owner-authorized SQL272 read-only projection, not GL262 invoice writer or GL269 COGS writer. PUBLIC EXECUTE denied. Ordinary app cannot SELECT/INSERT GL journal or source audit tables. Production has **0 GL journal entries and 0 source audit entries**; no merchant finance posting performed.
- **Image release:** `GL05O_INVOICE_IMAGE_RELEASE_PASS`, then idempotent `GL05O_INVOICE_IMAGE_ALREADY_LIVE_PASS`; 46 existing Compose config overlays preserved, app image only replaced, paired encrypted recovery media validated, prior GL-04K image retained for rollback. Storefront parity and anonymous Owner-only GET HTTP 401 PASS.
- **Canonical evidence:** `scripts/gl05o-gl272-owner-socket-admission.mjs`; `scripts/gl05o-invoice-image-only-release.mjs`; `ops/releases/gl05o-invoice-b374b98e.image.yml`; stable VPS release overlay `/data/pos/ozzyl-gl05o-invoice-b374b98e-release.yml`. No owner credential or financial source content emitted.
- **Final merged source QA:** GL-04K + GL-05O combined tests **22/22 PASS** (real synthetic native PG18, unit, migration and opening-guide logic), Owner Fiscal Chromium **6/6 PASS**, TypeScript PASS. Android `v40` debug rebuilt against **GL04K+GL05O combined source** after the branch merge: `a4259b6140c06e428c0057f94f9adc730844fb8af7150ed76205305d80040e6f`. No physical-device install or production signing was performed.

## Explicitly still open

- Physical stock running asset balances including original verified openings, GRN cost, transfer/movement continuity and GL Balance Sheet Inventory Asset parity.
- GL262 immutable **journal receipt_digest** recomputation is not covered by this task. Source digest equality is not a whole financial-statement certification.
- Tracked/partial returns, exchange/correction, source-specific COGS reversals and safe exactly-once app-issued journal writes after full source coverage.

No real merchant journal/stock/invoice posting is needed or authorized for this migration.
