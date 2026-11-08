# Ozzyl Billing — POS Quality & Growth (2026-11-08)

> **Historical Wave-1 planning record.** The initial “not main/production” status below describes its frozen starting checkpoint, not today's deployed system. For verified current runtime SHA, release QA and remaining merchant/hardware UAT, see [15 — Current POS Status and Merchant UAT](15-CURRENT-POS-STATUS-AND-MERCHANT-UAT-BN.md). Do not replace or erase this historical evidence.

Status: IMPLEMENTATION WAVE 1 IN ISOLATED BRANCH, NOT MAIN/PRODUCTION.
Repo: `rahmatullahboss/ozzyl-billing-saas`. Frozen base main: `77afa406c86feb79fb9aa819843761aaab3ce183`. Working branch: `task/pos-quality-p0-wave1-20261108`.
**Dealer Program**: independent branch, owners and migrations. Don't touch `docs/dealer-program-v1/**`, `web/LandingPage.tsx`, `web/PlatformOnlyApp.tsx`, dealer platform APIs, shop subscription charging or any other agent work.

## Owner goal
Improve current retail POS reliability, cashier throughput, shop onboarding and future distribution, benchmarked against Square, Shopify POS, Lightspeed, Loyverse, Zoho POS, without building all enterprise functions. Existing stack Fastify + React/Vite + PostgreSQL retained. No direct production, DB or R2 mutation during wave 1.

## Baseline evidence checked
- 2026-11-07 Release 68 `docs/68-20261107-PARTIAL-RETURN-PRODUCTION-RELEASE-BN.md`: runtime `ef6efe2`, migration 025-027, refund/credit event controls, independent tests and encrypted backup/restore. Physical printer and authenticated live shop UAT still not certified.
- `web/main.tsx` `scanProduct()`: checks only stock >0 before increment, not already cart quantity. `quickAddProduct()` only checks first matching row, and `chooseProduct()` doesn't by itself check cart stock; server remains authoritative at submit.
- `web/main.tsx` `submit()`: after successful POST, receipt GET must also succeed before the form clears its in-flight key and reports success. Transient receipt failure can make already-committed bill look unsuccessfully posted, tempting duplicate manual attempts.
- `web/CustomerPicker.tsx`: phone and name required by current tenant contract, owner-controlled walk-in mode requires explicit policy/schema/financial QA; not wave 1.
- `src/db.ts`: pool max=8, idle timeout 15s; pool/acquisition/lock/statement waits and unknown-commit handling need separate measured engineering.
- `web/main.tsx` eagerly imports numerous admin modules; performance measurements first, then scoped lazy loading.

## Priority and ownership
### P0 wave 1 (this branch, UI-only; exact billing server unchanged)
1. Guard scanner and product quick-add against aggregate cart selected units > available stock (including duplicate lines), display Bangla error, preserve manual row editing/server authority.
2. On acknowledged POST success, *immediately* clear posted in-flight operation and mark committed receipt recoverable by bill ID; a failing GET must show clear saved-bill status and one-click **রসিদ আবার খুলুন** without repeating POST. Unknown POST outcome keeps same operation key and payload; never assert success without POST acknowledgment.
3. Focused tests: cart stock guard; committed-vs-unacknowledged outcome guard; printed/recovered receipt; cashier/owner regression; no price/discount/stock ledger changes.
No database migration and no backend route change.

### P0 before wider dealer rollout — separate gated work
Physical POS58/POS80 Bangla glyph, cutter, USB/BLE/barcode scanner and A4/A5 print UAT; signed merchant Owner/Cashier 2-shop flow, production p95 checkout and receipt, backup restore with **nonempty** real media; independently verified results only. Follow existing 50 guardrails and release 68 recovery gates.

### P1 lean checkout / operational UX
Measure p95 and break down search/scan/post/receipt/print. Keyboard and cart Hold/Recall only with safe finite sessions and clear draft semantics; customer quick lookup; optional walk-in only after explicit owner policy/credit-sale protections; CSV product import with preview + same-shop validation; focused onboarding and printer setup; split heavy frontend chunks after measurements.
### P2 demand-gated
Basic supplier purchase/stock-in, variants/units, serial/batch, offline billing, multi-shop. No premature full ERP, General Ledger, unsafely cached financial mutations, wholesale rewrite or offline queue.

## Acceptance
- Sale with product stock=2: 1st and 2nd scan accepted; 3rd blocked in UI with unchanged cart. Aggregate duplicate cart rows enforced; untracked products unaffected. Back-end remains source of truth and concurrent stock race still handled at POST.
- Receipt request fails after confirmed POST: user sees committed bill ID/number and retry-receipt action; no second POST; retry by GET only.
- POST times out/rejects before acknowledgment: existing stable inFlight operation remains, same POST retry semantics, no false committed notice. Avoid false recovery from unknown bill ID.
- Manual source change unaffected; no foreign dealer files touched.
- Typecheck/build + focused UI/browser tests must pass in isolated Fastify tree; if unavailable report SKIP and leave branch unmerged.
- Follow `AGENTS.md`, `docs/50-ENGINEERING-GUARDRAILS-BN.md`, `docs/02-ARCHITECTURE-ADR.md`, `docs/03-DATABASE-TENANCY.md`. Financial release requires original R2 DB+media encrypted backup, independent restored copy, full role/RLS and merchant checks.
- Documentation, code branch, main integration, production deployment are DISTINCT states. No invented PASS.
