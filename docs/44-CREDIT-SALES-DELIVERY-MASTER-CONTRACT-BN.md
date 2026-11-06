# MASTER AGENT 00 — Ozzyl Billing: বাকি টাকা, অগ্রিম, পণ্য রিজার্ভ ও ডেলিভারি ট্র্যাকিং

**তারিখ:** ২০২৬-১১-০৬  
**Project:** `rahmatullahboss/ozzyl-billing-saas`  
**Baseline:** `main` commit `d8d61e3` at audit time  
**Architecture:** Existing Fastify 5 + PostgreSQL 18 + React/Vite + Docker/Cloudflare Tunnel. Hono/D1 migration বন্ধ।

> এই নথি **Phase-0 architecture / implementation contract**। এতে কোনো নতুন production endpoint/schema চালু হয় না। পরবর্তী agents-কে independently code ও test করতে হবে; Master Agent 00 একমাত্র integrator/release owner।

## 1. Owner intent

আজ ৬ নভেম্বর মেমো/বিল করা হলো; গ্রাহক ১০ দিন পরে পণ্য নেবেন; আজ ৳০/৳৩,০০০/পুরো মূল্য দিতে পারেন। কিছু পণ্য আজ নিয়ে বাকিগুলো অন্য দিনে নিতে পারেন। পণ্য পুরো/আংশিক নিলেও টাকা বাকি থাকতে পারে, আবার টাকা পুরো পরিশোধ হলেও পণ্য অপেক্ষমান থাকতে পারে। **Payment এবং Physical Delivery স্বাধীন অবস্থায় চলবে।**

| Scenario | Invoice | Payment | Delivery | Expected outcome |
|---|---:|---:|---|---|
| স্বাভাবিক POS | ৳১০,০০০ | ৳১০,০০০ | সব আজ | PAID + DELIVERED |
| অ্যাডভান্স, পরে pickup | ৳১০,০০০ | ৳৩,০০০ | ১৬ নভেম্বর | PARTIAL + NOT_DELIVERED; due ৳৭,০০০ |
| অগ্রিম নেই, পরে pickup | ৳১০,০০০ | ৳০ | ১৬ নভেম্বর | UNPAID + NOT_DELIVERED |
| সম্পূর্ণ টাকা, পরে pickup | ৳১০,০০০ | ৳১০,০০০ | ১৬ নভেম্বর | PAID + NOT_DELIVERED |
| পণ্য দেওয়া, টাকা পরে | ৳১০,০০০ | ৳০ | আজ সব | UNPAID + DELIVERED |
| ডেলিভারি, কিছু টাকা বাকি | ৳১০,০০০ | ৳৮,০০০ | আজ সব | PARTIAL + DELIVERED |
| ৫টির মধ্যে ২টি ডেলিভারি | ৳১০,০০০ | ৳৫,০০০ | ২/৫ | PARTIAL + PARTIAL |
| তিন কিস্তিতে আদায় | ৳১০,০০০ | ৩,০০০+২,০০০+৫,০০০ | স্বাধীন | PAID once full; every collection is an event |

অর্ডার **Pending / Ready / Partial / Fulfilled / Cancelled** stage ও delivery progress আলাদা থাকবে। Date expired `OVERDUE` is a computed flag, not delivery completion; no daemon required.

## 2. Current code audit — why UI-only is unsafe

1. `src/app.ts:805-851`: current `POST /bills` requires `sum(payments)=invoice.total`, saves `paid_minor=total_minor` in `invoices`, writes one or more payment events and applies `applySaleStock` **at checkout**.
2. `sql/001_init.sql`: invoices and invoice_payments exist; no customer, dated installment, pickup, delivery or reservation ledger. `invoice_payments` currently lacks collection date/actor/reference.
3. `src/stock.ts`: tracked product stock is physically deducted when bill posts. `stock_movements` requires uniqueness `(shop_id,invoice_line_id,kind)` for SALE; it cannot naïvely record multiple partial handovers of the same line.
4. `src/app.ts:883-938`: Sales reports currently group money by **invoice creation time**, not separate collection event date. Presenting later collections as original-day cash is incorrect.
5. `web/BillingWorkspace.tsx`: only payment *method* is selectable; no paid amount, customer, future delivery date or line fulfillment.
6. Existing `Owner/Cashier` constraints, invoice number/receipt formats, Bluetooth print, barcode, Expense Module and Super Admin must survive unchanged.

**Mandatory release blocker:** Never relax the full-payment rule to `<=total` without simultaneously implementing append-only later payments, stock availability/reservations, delivery events, reports, invoice void policy and tests. That would create silent financial and stock errors.

## 3. V1 product scope (functional end-to-end)

### Checkout

- Preserve the **existing one-tap fully paid and immediately delivered checkout** as the default; existing API payloads continue to work unchanged.
- Add an explicit **বাকি/পরবর্তী ডেলিভারি বিল** path, using `POST /api/shops/:shopId/orders` and the same invoice number sequence. It creates an actual posted invoice, not a second uncontrolled amount record.
- Inputs: item name, product reference, qty, unit price, customer name + mobile, payment mode `পূর্ণ / আংশিক / এখন কিছুই নয়`, initial amount (0..total), method `CASH/MANUAL_MOBILE/MANUAL_BANK`, delivery `এখন / পরে দোকান থেকে / পরে পাঠাব`, expected pickup date and note.
- When a bill is credit / deferred, customer identity is required. No silent anonymous receivable or ambiguous pickup.
- The backend recomputes exact invoice totals in integer poisha; UI never determines authoritative amount.

### Collections and receivables

- Any number of later payments, each time stamped with received date, actual actor, method and optional reference, idempotency + audit. Never overwrite original paid records.
- Every payment updates invoice paid amount atomically and requires `received + payment <= total`; two concurrent overpayments cannot succeed.
- Due = invoice total − sum(valid payments). Outstanding can be shown by customer and by invoice with date aging, search and owner-only CSV.
- Payment receipt (money receipt) for each installment and a current invoice/statement showing **previous paid, new payment, cumulative paid, current due**.
- Manual mobile/bank is a record of cashier statement, not externally verified transfer.

### Delivery and pickup

- Per-invoice-line delivered quantity, remaining quantity; multiple partial handover events, each recorded with actor, date, receiver and note.
- `READY` changes only readiness, **never** marks goods delivered or received.
- Separate delivery/pickup challan for each handover, supports 58/80mm and existing A4/A5 print profiles through coordinator integration.
- Disallow over-delivery and duplicate handover events. Handover event must not accidentally create a payment.
- Invoice `PAID` can remain `NOT_DELIVERED`; invoice `DELIVERED` can remain `UNPAID`. Neither state implies the other.
- Services/non-physical lines are explicitly `requiresDelivery=false` and do not create phantom stock movements.
- Tracked physical goods in inventory can be reserved in the shop until handover; free-text/untracked physical goods still have delivery status without a stock ledger.

### Dashboard / due list

- Owner sees: **বাকি টাকা**, আজ/আগামীতে ডেলিভারি, overdue deliveries, partial deliveries, full-delivered-with-due and fully-paid-awaiting-pickup; searchable by customer, phone, invoice no, product and date.
- Separate `বিক্রি (issued)`, `আজ টাকা আদায় (payment date)`, `মোট বাকি (snapshot)`, and `ডেলিভারি বাকি`. DO NOT call invoiced amount `cash collection` or claim this is profit/GL cash balance.
- Owner can print due list/CSV and follow up manually. No background scheduler, WhatsApp sending or unsolicited automated notification in V1.

## 4. Stock contract — physical vs available (CRITICAL)

For tracked products:
- `physicalOnHand = catalog_products.stock_on_hand`
- `reserved = catalog_products.reserved_pieces` (new, nonnegative)
- `available = physicalOnHand - reserved` (never negative)
- Deferred pickup: in the same transaction as the invoice create, increase reservation by qty. **Do not reduce physical on-hand** until handover.
- Handover: lock invoice and product rows; for each delivered piece, decrease physicalOnHand and reserved by exactly that qty, append physical stock movement and handover line. Atomically commit.
- Immediate sale (legacy too): validate against **available** rather than physical total. Direct stock adjustment OUT / CORRECTION cannot reduce physical below current reservations.
- Concurrent invoices cannot both reserve the last units. Use canonical sorted product row locking, atomic increments/guards and idempotency. Same product in multiple lines must aggregate quantities for correct availability checks.
- A deferred order cannot silently reserve items that do not exist. **Backorder/preorder of out-of-stock units is a separate explicitly enabled Phase 2 feature**; it must never create negative physical or phantom reserved stock.
- Existing `stock_movements` constraint permits only one SALE row per invoice line; migration 021 and stock agent must **design and test an explicit compatible immutable per-handover movement identity**. Do not mutate historical sale/void movement rows. The coordinator must review constraint/index impacts and full stock regression before release.
- Once reserved/delivered new orders exist, legacy invoice void logic must not blindly reverse them. Never invent a refund. For new orders: cancel only while no payment and no delivery; release reservations atomically. Paid/part-delivered cancellation requires a separate audited refund/return flow (Phase 2).

## 5. Backward compatibility / data migration

**Migration:** reserve `sql/021_order_delivery_credit.sql` ONLY after Agent 00 checks current migration registry. Do not edit existing or reserved migrations 001–020 (Retail agents own 011–016; Print agent owns 020), no live destructive SQL.

Candidate additive schema (Agent 01 owns migration):
- `invoices`: nullable `customer_name/customer_phone`, `tracked_order BOOLEAN DEFAULT false`, `handover_method`, `expected_delivery_on DATE`, `delivery_note`, fulfillment stage (with server-controlled transitions). Keep paid_minor accurate and invariant `0<=paid<=total`.
- `invoice_lines`: delivery-required flag and delivered quantity/reserved remaining fields on **new tracked orders only**; legacy lines read as fully delivered without backfill.
- `invoice_payments`: new nullable actual `received_on` date, `received_at` timestamp, `received_by` UUID, reference; historic rows retain unknown legacy event date, and reports explicitly use invoice date fallback for historical rows.
- `invoice_handovers` and `invoice_handover_lines`: append-only tenant-safe, unique event IDs, per-line qty, date, actor/recipient, recorded timestamp and audit.
- `catalog_products`: `reserved_pieces` with CHECK `0<=reserved<=stock_on_hand`; direct stock paths must respect it.
- New entity indexes for `shop_id`, expected due date, customer phone, invoice ID; composite shop/invoice/line FKs. RLS ENABLE + FORCE, minimal grants, no DELETE on financial/handover events.
- Use existing `idempotency_keys` and `audit_events` in **one tenant-scoped PostgreSQL transaction** per create/payment/handover/cancel.
- Invoice sequences remain one per shop; no separate `orders` financial totals. Reference the immutable invoice, not duplicate sales rows.

**Legacy rule:** All invoices created before migration remain **fully paid and fully delivered** as originally posted. Prior sales and stock totals must not change. Do not change historical payment dates to invented values.

## 6. API contract (new routes, no collision with existing /bills)

All under `/api/shops/:shopId`. Types in `shared/order-delivery-contract.ts` (Agent 00 owned).

| Method | Route | Purpose |
|---|---|---|
| POST | `/orders` | Create tracked posted invoice, optional 0..3 initial payment events, reserve or immediately hand over |
| GET | `/orders` | Filter/paginate by customer, invoice, due, expected date, independent statuses |
| GET | `/orders/:invoiceId` | Detail, payment events, delivery events and audit |
| POST | `/orders/:invoiceId/payments` | Later payment; no overpayment, row lock, idem |
| POST | `/orders/:invoiceId/handovers` | Full/partial physical delivery with per-line amounts; no overdelivery |
| POST | `/orders/:invoiceId/ready` | Mark ready without modifying delivered quantity |
| POST | `/orders/:invoiceId/cancel` | Only zero-paid, zero-delivered cancellation; release reservations |
| GET | `/order-tracking/summary` | Owner overview: due, scheduled/delivered status |
| GET | `/order-tracking/report` | Issued vs collected by event dates, current outstanding |
| GET | `/order-tracking/export.csv` | Owner-only CSV, formula-injection safe |
| GET | `/products` (existing) | Extend stock availability response with reserved + available without removing stockOnHand |
| GET | `/bills/:billId/receipt` (existing) | Preserve legacy receipt; tracked bill includes paid/due, pickup, delivered quantities |

Writes require valid `Idempotency-Key` `[A-Za-z0-9_-]{16,100}`; server-side actor/membership/active subscription validation, including transactional re-check. Reads are authorized by shop and role. Signed-in Cashier can create tracked bills as existing billing permits; by default **only Owner** may find older customer-ledger orders, collect later dues, confirm delivery or cancel. Future separate owner-granted staff permissions must be explicit, never an automatic Cashier privilege escalation. Platform Super Admin does not automatically gain a shop-customer ledger role.

## 7. Print and UI requirements

- Existing receipt/size-aware Print Profile/Bluetooth printer works unchanged for normal instant checkout.
- New tracked sale receipt: total, received now, cumulative paid, current due, delivery status/expected date, customer name/phone; do not label it PAID if still outstanding.
- Payment receipt: dated unique event ID, method, amount collected now, previous paid, total received, remaining due.
- Delivery challan: unique handover ID, line quantity handed over, remaining quantity, recipient and timestamp; payment info optional, do not falsely mark as an invoice.
- Owner screens: `বিল / বাকি আদায় / ডেলিভারি` grouped tabs with search and overdue badges; mobile 320/390px accessible touch, receipt printing on POS 58/80mm and A4/A5 without leaking private data in public link shares.
- Existing one-tap flow defaults **full payment + immediate delivery**. Cashier does not need extra fields for ordinary sale.

## 8. Required exact QA and adversarial scenarios

1. ৳১০,০০০ sale, 0 paid, 0 delivered, pickup +10 days → UNPAID/NOT_DELIVERED, full due and tracked reservation.
2. ৳১০,০০০, initial ৳৩,০০০ → later ৳২,০০০ → final ৳৫,০০০; no extra collection, no double posting. Due transitions ৭,০০০ → ৫,০০০ → ০.
3. FULL paid but 0 delivered; full delivered but 0 paid; partial paid + partial delivery; all independent.
4. 5 tracked units reserved; physically 5, reserved 5, available 0; concurrent cashier cannot sell the same 5. At handover 2, physically 3, reserved 3, available 0. At final handover, physical/reserved 0.
5. Multiple partial handovers **of one invoice line** persist independent immutable records; uniqueness constraint cannot block valid events. Duplicate event replay is idempotent.
6. Cannot hand over 6 of 5, collect > due, or cancel paid/delivered orders. No phantom refund or stock restore. If zero-paid undelivered cancellation, release exactly one reservation.
7. Cross-shop invoice ID, customer ID, payment/handover ID, CSV and reports all reject or hide foreign data. Unauthorized cashier due lookup/collection and platform admin probes denied.
8. Invoice created Nov 6, money received Nov 16: Nov 6 billed = ১০,০০০, Nov 16 collected = ৩,০০০; same money cannot count twice. Dates Dhaka calendar.
9. Historic production-like fixtures retain existing invoice amount, payment and stock hashes under additive migration.
10. Full project regression: Billing, Expenses, Stock/Barcode, Bluetooth/Paper Templates, Subscription/Super Admin, Identity/Google, Mobile. Isolated Pg QA, R2 backup+restore and rollback plan before production.

## 9. Execution / multi-agent ownership

**Master Agent 00** owns `AGENTS.md`, `src/app.ts`, `src/migrate.ts`, `src/stock.ts`, `src/stock-repository.ts`, `web/main.tsx`, `web/BillingWorkspace.tsx`, `web/MobileAppNavigation.tsx`, shared contract, Docker, final integration and release. Do **not** alter ongoing Retail/Invoice/Expense/Super Admin agent branches.

**Wave 1 (max TWO concurrent agents):**
- **Agent 01 — DB + Order/Payment/Delivery API:** `sql/021_order_delivery_credit.sql`, `src/order-delivery-schema.ts`, `src/order-delivery-repository.ts`, `src/order-delivery-routes.ts`, `tests/order-delivery-api.test.ts`, `tests/order-delivery-security.test.ts`.
- **Agent 02 — Stock Reservation & Handover Engine:** `src/order-stock-engine.ts`, `src/order-stock-types.ts`, `tests/order-stock-engine.test.ts`, `tests/order-stock-concurrency.test.ts`. Use Agent 01's migration contract, but do not edit SQL 021 or existing shared stock files. Export hooks for Agent 00 to integrate. Work with fixtures until schema exists.

**Wave 2 (max TWO concurrent agents, after Wave 1 schema/API signoff):**
- **Agent 03 — React Checkout + Customer/Due/Delivery UI:** `web/TrackedOrders.tsx`, `web/tracked-orders.css`, `web/TrackedCheckout.tsx`, `web/order-delivery-api.ts`, `web/TrackedOrderPrint.tsx`, `web/tracked-order-print.css`, focused browser UI tests.
- **Agent 04 — Owner Financial/Due Reporting:** `src/order-tracking-reports.ts`, `web/OrderTrackingInsights.tsx`, tests. No duplicate routes. Reconcile historical by-invoice reports with new by-payment collection dates; do not label profit.

**Agent 05 — Independent QA (after integration):** write new adversarial Postgres and browser test files, audit report, without editing implementation. Master Agent 00 is sole integration/release coordinator.

Agent constraints: exact frozen baseline SHA from Agent 00, isolated worktree, no PR, no independent main merge/push/deploy, no production customer data, no editing existing/reserved migrations 001–020 or sibling POS apps. Agent 00 reviews all results and adds shared integration once.

## 10. Release gates / rollback

- Complete real local PostgreSQL API + physical-reservation concurrency tests, independent Browser E2E incl invoice with due + delayed handover, Stock parity, old Billing/Expense/Super Admin/Invoice/Printer regression, DB migration 2x in isolated QA.
- Before modifying production: fresh encrypted R2 backup -> download checksum -> isolated restore PASS. Freeze concurrent agents against `main`, then deploy additive migration, compare existing invoice counts/sums and stock state, build clean Docker, restart only app, smoke tests with no customer mutation, post-migration R2 backup/restore.
- Preserve old Docker image; schema is additive and cannot simply be dropped once real new orders exist. On failure disable new tracked flow while preserving existing bills; never blindly revert financial data.
- No deployment from this **Phase-0 contract-only** commit.

## 11. Important explicit scope limits

New delayed delivery and credit sales are real core features; do NOT replace them with a decorative `delivered` checkbox. **V1 permits delivery of stocked physical products only if available to reserve, and no negative stock.** Future Phase 2 may include controlled backorders/preorders, audited returns/refunds and per-cashier dues/delivery permissions. No new generic warehouse, GL, bank book, subscription charges, auto WhatsApp bot or heavyweight background jobs unless separately authorized.

Current status at this document's creation: **planning + typed contract only**. No tables, API routes, UI changes, live rollout or future QA results should be claimed.
