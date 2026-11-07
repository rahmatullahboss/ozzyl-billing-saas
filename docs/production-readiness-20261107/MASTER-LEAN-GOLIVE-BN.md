# Ozzyl Billing — Lean Full Production Readiness Master Plan
**Date:** 2026-11-07 (Asia/Dhaka)  
**Owner decision:** Finish essential Billing SaaS capabilities and certify actual use; explicitly avoid a feature-bloated ERP.  
**Planning baseline:** inspected GitHub main 6ad380b; latest verified deployed application a512738 (release 65). Recheck at execution.  
**Product:** public multi-tenant billing.ozzyl.com; Fastify/Node/React/PostgreSQL + Docker/Cloudflare Tunnel.

## 1. Purpose and non-goals
Production-ready here means: a small retail shop can safely create/reprint a bill, identify a customer, collect fully/partially/later, deliver all/part/later, handle legitimate refunds/returns/corrections, maintain optional basic stock, record expenses, and get accurate owner/cashier-appropriate reports; real operators and physical devices have verified this. It does NOT mean all advanced POS/ERP features exist.

Do not build purchase orders, supplier AP, multi-branch, payroll, shift management, GL/bank book, payment gateway settlement, loyalty, restaurant KOT, offline sync, sophisticated fiscal invoicing, warehouse transfer, tax-on-credit or alternate framework as part of this gate. Tax activation stays OFF pending separate legal/compliance approval. Do not invent automatic bank/bKash/card reversals.

## 2. Existing verified baseline — do not rebuild
- Live release 65: a512738. Sales, expense, retail analytics and customer reports improved to read-only REPEATABLE READ; customer balance history and historical tax precision hardened; runtime health, R2 backup/restore and 20 live migrations documented. Report: docs/65-20261107-FINANCE-CUSTOMER-REPORT-PRODUCTION-RELEASE-BN.md.
- Earlier live release 59: basic checkout, Customer Directory (name/mobile required), product/category/cost/stock save, expense, owner-only reporting, restricted cashier, optional credit+installments+partial/later delivery, due/overdue filtering, POS/A4/A5 print templates. Local integration 100 PASS / 4 gated SKIP and Chrome 28/28 PASS in postrelease QA; these are *scoped* results, not real human/device UAT.
- Existing normal retail refund is present with audit/guards. Paid tracked-order refund/return is specifically unsupported and intentionally fail-closed; implement only a safe minimal policy.
- Encrypted daily R2 DB logical backup with restored-copy checks; 2-hourly watchdog; one Test Only Resend alert reported provider delivery, not a genuine failure/recovery alert. Media recovery against nonempty *real* production images remains unproven. Recent synthetic nonempty-media rehearsal is not real-shop evidence (see docs/64-20261107-GATED-QA-AND-SYNTHETIC-MEDIA-RESTORE-BN.md).
- Live RLS/counter migration 024, 20 version ledger entries; separate release report records 10 pre-existing invoices unchanged. No authorizing of real-money test sales is implied.

## 3. Critical work register
| ID | Priority | Work / objective | State as inspected | Release acceptance owner |
|---|---|---|---|---|
| G01 | P0 | Safe paid tracked-order refund/return, reservation release and delivered-stock return; ensure normal refund stays working | Missing / fail-closed | A01 backend + A02 UI |
| G02 | P0 | One consistent view of invoice total/adjustment, paid/refunded, due, physical/reserved/available/delivered; no phantom cash, duplicate consumption or over-refund | Partial, reconciliation scope open | A01 with A03 independent |
| G03 | P0 | Full 2-tenant owner/cashier E2E and negative permission/idempotency/concurrency regression | Good isolated QA; dedicated refund/UAT matrix pending | A04 |
| G04 | P0 | Authenticated live UAT by real operator(s) on a *dedicated approved test shop only* + read-only main-production smoke | Not certified | A05 and owner |
| G05 | P0 | Actual POS58/POS80 Bengali/cutter/Bluetooth, A5/A4 margins and scanner device UAT | Not certified | A05 + human device operator |
| G06 | P0 | Scheduled new-checkout R2 job observed; live-dataset nonempty media restore if media enabled, authentic notification delivery path and rollback/recovery drill | Partial | A05 |
| G07 | P1; P0 if defect | Financial snapshots under concurrent posting, exact money across modules, DB lock/retry/unknown-commit behavior, report event-date reconciliation | F3/F4/F7 partial; F5/F6 open | A03 |
| G08 | P1; P0 if unusable | Mobile quick bill, customer search, due/collection, receipts and measured p95 on representative shop/device/network | Browser QA, real p95 unknown | A02 + A05 |
| G09 | P0 | Fresh QA, source/release SHA freeze, backups/restore, audit, rollback, release GO/NO-GO | Not yet certified for all G01–G08 | A00 |

If a capability is already implemented by another agent, prove it against latest main, mark Verified, and skip duplicate coding. Do not close any item solely from documentation.

## 4. Minimum refund/return business contract (must be specified before coding)
A) Normal paid immediate sale: preserve tested full refund; support only confirmed safe partial/item refund if current model permits reconciliation. Original bill remains immutable. A refund is a separate reasoned, authorized, dated money-out record, not deletion or silent replacement.
B) Tracked paid but undelivered: support a clearly authorized cancel/return/credit event; release still-reserved quantities exactly once; refund only the *actually received* amount, with original method/reference and explicit manual settlement status. Never increase stock for an item not physically handed over.
C) Tracked partially paid and/or partially delivered: support a bounded line/quantity return, reduction of receivable via audited credit adjustment, optional actual-money refund only up to net collected/unrefunded payments, and restock of physically returned eligible items only once. Define how already-delivered goods are received and inspected; no automatic stock return if not received. Due must not turn negative. If a narrow case cannot be implemented safely, show a deliberate disabled action with clear operator guidance and record the limitation as NO-GO for that case (not fake PASS).
D) Distinguish credit adjustment (reduces what customer owes), refund payable/recorded, and externally confirmed payment reversal. Current app has manual CASH/MOBILE/BANK records; it does not reverse payment providers. Never label recorded refund as settled external transfer.
E) Owner-only by default, cashier only with existing explicit refund permission where safely compatible. Reason + actor + event date + invoice/line references required. Idempotency + invoice/product row locks + unique event identity. No double payment return, negative stock, double reservation release, or 2-shop access.
F) Prefer one compact Refund action from invoice/order detail, with amount/returned items/reason/method/stock disposition and preview of due/refunded/stock effect. No new dashboard, general-ledger or large approval process.

A01 first writes a 1-page explicit transition matrix in its report, then A00 approves/refines against owner direction before integrating schema. Additive forward-only SQL only if unavoidable; coordinate migration number, no editing 001–024.

## 5. Non-negotiable automated test matrix
| Test | Input/sequence | Expected evidence |
|---|---|---|
| T01 | Full-paid, immediately delivered ordinary bill + reprint | One invoice, one stock effect, exact receipt, unchanged fast path |
| T02 | Retry/double-click same idempotency key; concurrent last unit | No duplicate invoice, payment, audit, refund or negative stock |
| T03 | Credit bill 0/partial paid, two later installments | Exact paid, due, payment-day collection and event receipts |
| T04 | Full-paid not-delivered; unpaid fully-delivered; partially delivered/paid | Independent states, reserved/on-hand/available exact |
| T05 | Refund ordinary paid sale once and retry | One refund record, actual cash-out classification, audit, stock per return policy |
| T06 | Tracked paid undelivered cancellation/return | Reservation freed once; money returned <= received; no phantom physical in |
| T07 | Tracked partially delivered and partially paid item return | Restock only physically received qty; credit adjustment and refund separately reconciled |
| T08 | Overrefund, duplicate refund, overreturn, void/refund conflict, illegal credit | Reject atomically; zero partial side effects |
| T09 | Cross-shop IDs, cashier/owner privileges, expired membership, malicious payloads | 401/403/404 where appropriate, no customer or owner cost leakage |
| T10 | Sales issuance vs actual collection/refund dates, expense, customer due report | Totals and CSV reconcile with immutable events on Dhaka dates |
| T11 | 58/80 Bengali, cutter, reprint, A4/A5 and barcode on actual devices | Human/device evidence, model & firmware, pass/fail photos with customer PII redacted |
| T12 | R2 DB+media nonempty recovery, restricted role/20+ RLS, alert channel | Verified hashes, isolated restored app smoke, incident/restore evidence |
| T13 | Checkout latency/large report, DB lock waits and unknown commit | Measured p50/p95 & retry/recovery; no duplicate write |

Four environment-gated SKIPs must be enumerated: identify what they cover, enable safely if relevant, or explicitly classify as external/device conditions. Do not count SKIP as PASS. Preserve historical 10 invoices and live 20-migration ledger unless legitimately advanced by an authorized additive release.

## 6. Live UAT safety and evidence contract
1. Isolated disposable PostgreSQL + native Chrome automation is the primary *mutating* test environment; use synthetic data and two tenants, no production secrets.
2. Production run includes read-only health/public page/auth negative tests and actual authenticated Owner/Cashier journeys. Never test with a live merchant's real data, accounts, money or stock.
3. If user has approved a dedicated **test shop** in the live SaaS and provided authorized test credentials, A05 may perform tightly scoped test invoices ONLY in that shop, with clearly labeled synthetic customer/phone and zero real payments; record identifiers and reconcile using audited correction/refund, never direct delete. If no approved shop/credentials, report LIVE AUTH UAT BLOCKED and exact human steps; do not fabricate success.
4. A physical printer/scanner can only be certified through a connected real device and captured operator evidence. Browser preview, ESC/POS unit test and synthetic screenshot are not physical certification.
5. Backup failure alert must be tested without filling disk, killing shared services or falsifying a live outage. Use safely isolated fault injection or already approved test-only channel; real outage notification remains unverified until true end-to-end evidence exists.
6. Capture exact timestamps, environment, SHA, device and browser versions, test IDs, before/after accounting fingerprints, screenshot/log links without PII, expected vs actual, defects and re-test outcome.

## 7. GO/NO-GO and release procedure
- GO only after all applicable P0 test cases pass on exact merged SHA; no reproducible money/stock/tenant/privilege defect; refund scope documented and customer-visible; printer and authenticated merchant UAT either verified or explicitly limited to a controlled non-certified pilot; no false Full Production claim.
- If printer/hardware or human UAT is unavailable, verdict = Pilot-ready / NOT fully operationally certified. If any critical financial or tenant defect exists, verdict = NO-GO, even if API health is 200.
- A00 owns non-force merge and push. Before runtime/schema mutation: fresh encrypted R2 DB+media upload, remote SHA, isolated restore and migration rehearsal, full financial fingerprints/forced RLS+app role checks, preserve previous image. Controlled deploy only after all gates pass; verify public HTTPS, readiness, auth boundaries, images, receipts, cashier limits and previous invoice counts after deployment.
- Document release source SHA vs actual compiled runtime SHA, applied migration ledger, device evidence, P0 closed/blocked items, contingency rollback and RPO/RTO assumptions. A daily pg_dump is NOT PITR. No destructive rollback of financial migrations.

## 8. Agent sequence (at most 2 coding agents)
Wave 0: A00 freeze baseline and ownership, read other active work.  
Wave 1: A01 Refund backend + A02 Refund/UI work on separate exclusive files; align contract first.  
Wave 2: A03 financial/stock/DB review + A04 independent automation after integration candidate.  
Wave 3: A05 authenticated/live UAT, actual hardware and recovery operations (with authorized access); A00 final release GO/NO-GO and safe deploy.  
Do not run A04 final QA before integration SHA is frozen. If another agent already fixed G01, A01 pivots to independent verification, no duplicate implementation.

## 9. Agent prompt locations
- docs/production-readiness-20261107/AGENT-00-MASTER-INTEGRATOR-BN.md
- docs/production-readiness-20261107/AGENT-01-REFUND-BACKEND-BN.md
- docs/production-readiness-20261107/AGENT-02-REFUND-UX-BN.md
- docs/production-readiness-20261107/AGENT-03-FINANCE-SAFETY-BN.md
- docs/production-readiness-20261107/AGENT-04-INDEPENDENT-E2E-BN.md
- docs/production-readiness-20261107/AGENT-05-LIVE-UAT-OPS-BN.md

## 10. Official references and prior internal proof
- Current deployment: docs/65-20261107-FINANCE-CUSTOMER-REPORT-PRODUCTION-RELEASE-BN.md
- Operational evidence: docs/63-20261107-BACKUP-CRON-ALERT-DELIVERY-BN.md and docs/64-20261107-GATED-QA-AND-SYNTHETIC-MEDIA-RESTORE-BN.md
- Internal constraints: AGENTS.md, docs/50-ENGINEERING-GUARDRAILS-BN.md and docs/57-20261106-POS-COMPETITOR-UX-GAP-REVIEW-BN.md
- Shopify POS return/refund baseline: https://help.shopify.com/en/manual/sell-in-person/shopify-pos/order-management/complete-refund-orders
- OWASP authorization testing: https://wstg.owasp.org/v4.2/4-Web_Application_Security_Testing/05-Authorization_Testing/02-Testing_for_Bypassing_Authorization_Schema/
- PostgreSQL PITR architecture: https://www.postgresql.org/docs/18/continuous-archiving.html
