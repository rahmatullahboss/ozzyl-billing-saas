# A00 owner batch reservation expiry acceptance — 2026-11-21

Implementation: `dc0501d1114d2cf709c750f3ac44107e67e3f163`. Canonical SQL baseline: `40cf7dc8de8a13ce287c8ed40a450a75ee71557d` (50 unnumbered candidates; 87 registered migrations unchanged).

## Scope
Explicit active-owner selection of 1–10 expired unpaid reservations, original Dhaka expiry date confirmation, reason and durable request key. Ineligible paid, handed-over, returned/refunded, or unknown-source orders cannot be released. The original cancellation owner is reused inside a single transaction with deterministic locking; no additional stock or money writer. Any failure rolls back the batch. Same-key retry returns verified receipts without a second release. Bengali/English UI supports exact-body retry and mobile selection. No unattended scheduler or new migration.

## Executed evidence
- Fresh isolated PostgreSQL 18: 50/50 candidate application, original 87 registered migrations unchanged.
- Real HTTP/DB QA: 9/9 groups (full returns, multishelf, single and batch expiry), including owner/cashier/session controls, stale date, duplicate, foreign, paid, rollback, concurrency and replay checks.
- Security catalog QA: 5/5 groups; 43 exact definer signatures/bodies, writer and reader role boundaries, 16 RLS tables, 18 private triggers.
- Focused Node regression 54/54; TypeScript and Web/API build successful on final implementation.
- Chromium mobile mock-transport batch UI 1/1, including selection limit, rejection and exact retry; not native hardware evidence.

## Not certified
No production migration admission, activation, deployment or main merge. Independent final cross-domain certification remains open. G16 ACTIVE warranty replacement/exchange, sealed pack cross-location transfer and damaged-pack custody, pharmacy lot custody, same-line split shelf/cross-branch fulfillment, authorized unattended expiry, and evidence-dependent valuation/payment corrections remain outstanding. Operator lineage, hardware acceptance and explicit approvals remain external gates.
