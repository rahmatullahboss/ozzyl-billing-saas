# REST-05 — Restaurant Ticket → Canonical POS Bill (2026-12-13)

**Accountable owner:** A00. **Task branch:** `task/rest05-ticket-bill-canonical-20261213`, reviewed start `84a22244dbc62205cc7524fb8793b75eb5989faf`; integrated with newer HR Effective Salary SQL328 Main `34e337c0129aeedd28b23e5cd0b2b43648097ee1`.

## Goal and exact source of truth

This is NOT a new restaurant billing engine. The only money, invoice, payment, stock, tax and SMS writer remains existing authenticated `POST /api/shops/:shopId/bills` from `src/app.ts`. Existing restaurant ticket APIs (SQL301–303), SQL326 transaction fence, G16/location controls, catalog pricing, and original POS idempotency/recovery remain authoritative. Restaurant Ticket must be `BILL_REQUESTED` before initiating a fully-paid checkout.

## Implementation

- Forward-only **SQL329** adds immutable, tenant RLS-enforced `restaurant_ticket_bill_links` with unique (shop,ticket) and unique (shop,invoice), composite shop-scoped foreign keys to original Ticket and Invoice, ticket version, SHA256 snapshot and actor audit. App role can SELECT/INSERT only, never UPDATE/DELETE. No existing schema/migration modified.
- Optional `restaurantTicket: {ticketId,expectedVersion,confirmedPricing:true}` in original `billInput`; old clients unchanged. The key is included in the original financial idempotency request fingerprint. There is NO new POST writer.
- Inside the existing **single checkout transaction**, after matching original idempotency evidence and before any Invoice/Payment/Stock write, REST05 requires the separate server `OZZYL_RESTAURANT_ENABLED=true`, the separately reviewable new `OZZYL_RESTAURANT_BILL_LINK_ENABLED=true`, and the Owner-approved shop activation through SQL326. Locked Ticket must have exact expected version and `BILL_REQUESTED` status. Active nonvoided item list must match checkout lines 1:1, in stable order, exact product ID/name/integer quantity; no unsupported variant/saveToCatalog.
- Catalog-linked ticket lines require the current ACTIVE catalog product and exact server price, locked `FOR SHARE`; unlinked free-text restaurant items require Cashier's explicitly confirmed positive manual unit price, never silently become catalog or stock. No loyalty/discount/coupon or credit/tracked posting through this initial linkage. Existing canonical full-payment equality, tax policy and location/stock rules still apply.
- After the original canonical Invoice/Payments/Stock/Audit are written, the **same transaction** marks the Ticket `BILLED`, links exact Invoice, stores SHA256 snapshot and appends Restaurant audit evidence; rollback undoes all these writes. A different idempotency key on the same Ticket sees BILLED and cannot post another Invoice; same original key and exact body returns the existing acknowledged Invoice.
- Existing read-only `/bill-handoff` now returns immutable Ticket version and the server `linkAvailable` feature state. React Restaurant Ticket only shows the Canonical Bill button at `BILL_REQUESTED` when available. It copies exact item lines into existing Billing screen, fills current linked catalog prices and leaves free-text prices blank for explicit entry. No Invoice/Payment/Stock generated until Cashier reviews and confirms the existing checkout. Hold/Advanced/new-line alternatives are blocked while linked; cancel drops the draft. UI reloading loses pending link intent safely.
- No native plugin changes; same Vite Web and Capacitor source. G16, refund/void and separate POS authority stay in charge.

## Isolated real PostgreSQL18 QA and Browser QA

- Canonical **315/315 migration apply + identical 315/315 no-op replay PASS**, inclusive of SQL327/328 HR changes from concurrent Main.
- REST01 Ticket + REST04 Owner-toggle/permission/advisory race tests PASS, including actual committed table mutation. REST05 positive POST `/bills` created one Invoice, one Cash Payment, exact linked ticket and immutable SHA; retry same key returned original ID. New key rejected second Invoice (HTTP409), after BILLED item append rejected.
- Strict stale expectedVersion, changed quantity, current catalog unit-price mismatch, attempting forbidden catalog save, cross-tenant request and unauthorized Cashier/from other shop denied without financial writes.
- Wrong payment total failed and left Ticket `BILL_REQUESTED` and no link. **Injected actual PostgreSQL link-table trigger failure after original Invoice/Payment steps** resulted in total transaction rollback (zero Invoice, Payment, Link, and no premature BILLED), then normal retry succeeded. Two simultaneous distinct-idempotency-key POSTs for the same new Ticket resulted in exactly one HTTP201 and one HTTP409, with one immutable link. Unlinked free-text menu line with explicitly manually confirmed price posted once with NULL product_id.
- REST01 Floor/Table PG18 regression PASS; TypeScript zero errors and scoped full Web/API production bundle PASS.
- React/Chromium mock E2E **5/5 PASS**: Restaurant Floor→Table→Ticket→KOT, status transitions to BILL_REQUESTED, Canonical Billing navigation and exact unlinked-item prefill, cashier/Owner separation, Pharmacy and business-type regressions.
- All tests use fresh disposable PG18 and browser fixture. No synthetic Production merchant invoice written.

## Boundaries

- This scoped version posts **fully paid immediate canonical bills only**, not partial credit/delivery. Invoice void/refund uses existing POS authorization; the Ticket stays historically BILLED and cannot silently rebill. A dedicated audited reversal/link history flow remains a separate future requirement.
- Free-text price is manual, not validated against a catalog menu; cashier must confirm price. Linked catalog item uses current price, not client-set arbitrary price.
- No kitchen dispatch, physical Bluetooth/thermal KOT certification, recipe consumption or full restaurant inventory integration. Pharmacy dispensing stays OFF.
- No shop auto-enablement. `linkAvailable` is a server feature flag only, Owner's shop setting remains separately required and defaults OFF. Real authenticated merchant acceptance/hardware testing pending.

## Verified production release — 2026-12-13
- Guarded preflight `REST05_CANONICAL_PREFLIGHT_PASS`: exact reviewed Main source `4d9e54286f24dda09975a4472e58b12cdb85de86`, healthy prior image `ozzyl-billing:hr-effective-salary-328-20261213` at `34e337c0129aeedd28b23e5cd0b2b43648097ee1`, 314 existing schema migrations with original immutable hashes, paired DB/media backup marker, storage and exact Docker Compose/environment/security configuration PASS. No production change at preflight.
- Guarded deployment `REST05_CANONICAL_LIVE_VERIFIED`: forward SQL329 applied by canonical migrator, live schema now 315. Exact source image `ozzyl-billing:rest05-canonical-ticket-bill-20261213` healthy, `/api/ready` returned `{"ok":true}`, PostgreSQL container unchanged; existing environment unchanged except new `OZZYL_RESTAURANT_BILL_LINK_ENABLED=true`. No rollback required.
- Independent readback: 315 canonical migration records; latest SQL329, HR SQL328 and SQL327 retained; all 32,777 BDMedData medicine reference records intact; **0 merchant Restaurant settings enabled, 0 Restaurant Bill links, 0 BILLED Restaurant tickets**. Existing financial/custody/Payroll row counts matched pre-deployment baseline. App DB role may SELECT/INSERT link evidence but cannot UPDATE or DELETE it. Anonymous Restaurant GET, Bill POST and Pharmacy readiness endpoints returned HTTP401.
- This is a source-backed **production capability release**, not evidence of a live merchant completed Restaurant checkout. Restaurant remains individually Owner opt-in; no shop has been auto-enabled, no synthetic Production invoice/payment was submitted.
- Next: authenticated merchant acceptance, guarded Kitchen order dispatch with real KOT printer/device evidence, recipe ingredient stock and audited reversal/return linkage. Pharmacy dispensing and legal source verification remain separately gated.
