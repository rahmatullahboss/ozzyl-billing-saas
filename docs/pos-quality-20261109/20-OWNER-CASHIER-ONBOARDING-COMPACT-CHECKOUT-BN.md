# Ozzyl Billing — Owner cashier onboarding & compact POS workspace
**Date:** 2026-11-09. **Scope:** read-only onboarding presentation and React/CSS checkout layout. No schema, API permission, payment, stock, invoice math, RLS, refund or role changes.

## What was wrong
- `GET /api/shops/:shopId/onboarding` exposes `cashierReady` only when an active, invited `CASHIER` membership exists. A merchant OWNER can bill directly, but the four-step dashboard considered a second employee mandatory even though the UI called it optional. Merchants with shop profile, catalog and first bill completed were left at 3/4, with the large onboarding panel always visible.
- In normal checkout, the large desktop hero, persistent instructional notes, spacious catalog fields, line card and large checkout header pushed useful inputs beneath the fold. At a typical 1360x900 desktop, workers had to scroll the document to finish checkout.

## New behavior
1. Only **three actual essentials** contribute to onboarding completion: shop contact/profile, at least one active product, and first recorded invoice. The existing backend `cashierReady` remains independently truthful (active second-employee cashier status), and is no longer misrepresented as a required step. Owner self-service billing is enough; there is **no automatic role promotion, simulated employee or additional permission grant**.
2. As soon as the 3/3 essentials are verified, the entire guided setup panel disappears from the Owner dashboard. Before completion, it displays Bengali-numeral progress and a small note that adding another cashier is optional. Real-printer verification still requires human action in Settings; no fictional printer PASS is inferred.
3. The wide POS view minimizes duplicated intro copy and space-heavy decoration. Search and barcode are side by side where space allows; product cards, item lines, customer fields and checkout content use tighter but readable spacing. Shortcut/stock/accounting reassurance is now shown on demand via accessible `details` controls. Notices are small, dismissible status rows, with errors/committed bills remaining visible and actionable.
4. On desktop viewports at least 1100 px wide and 740 px high, the cashier work area uses the remaining screen height with **internal product list, bill-item and checkout scrolling**. Long bills do not push all controls off the page. Smaller/zoomed/tablet/mobile viewports continue normal document scrolling. Scroll regions are keyboard-focusable and labelled. Financial fields remain readable, with the existing mobile checkout action preserved.

## Release safety
- React routing, current checkout requests, server calculations, authorization, invoice idempotency and stock logic are untouched.
- Desktop one-screen mode is not promised for tiny monitors, browser zoom or large quantities of rows. Every input must remain reachable by internal scroll/tabbing, and narrow devices can scroll the page.
- Browser regression added to check an OWNER without a second CASHIER can complete onboarding, incomplete onboarding remains visible, desktop 1120/1280/1360 widths do not overflow, long lists scroll internally, and 390 px mobile does not overflow.
- The existing CSV import browser test was updated to the intentional 3-step Bengali progress contract.

## Acceptance and remaining live checks
- Isolated PostgreSQL full Node suite: **139 PASS, 0 FAIL, 26 SKIP**. Note that SKIP is not PASS.
- Real product-media API integration: **5 PASS, 0 FAIL**.
- Operations: **18 PASS**, production dependency audit: **0 vulnerabilities**.
- TypeScript and Vite/server production build: **PASS**.
- Local Chrome full 17-batch / 33-spec regression: **PASS** on the first tested compact candidate; after the final searchable two-column refinement and scroll-region labels, the focused owner/billing browser batch, TypeScript and build were rerun and **PASS**.
- This design/QA note alone was not deployment evidence. The actual Docker runtime release and independent DB+media restore evidence are recorded in [release 21](21-COMPACT-OWNER-CASHIER-PRODUCTION-RELEASE-BN.md). Authenticated real-merchant visual acceptance and hardware printer checks remain separate.
