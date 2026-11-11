# Agent 05 — Agent 00 integration handoff

Date 2026-11-08. Repo rahmatullahboss/ozzyl-billing-saas. Issue #4.
A05 base ceab25d81f8ab0ec6715c56602d66aa6e2c506d8.
A03 reference ed376d02923f532a0cbd679302a35995056f476c.
Status: component-only GitHub task branch; NO main merge, deployment, SQL apply or backend certification.

## Own code
- web/platform-dealers/dealer-admin-api.ts — same-origin CSRF client, strict response boundaries, idempotency guard, private BigInt fee formatting.
- web/platform-dealers/DealerAdminDashboard.tsx — Bengali overview, cursor list/status filter/current-page search, detail, gated private contract, applications, authorized decision dialogs, disabled unsafe flows.
- web/platform-dealers/dealer-admin.css — 640px/380px mobile, focus-visible, status/empty/error/loading.
- tests/dealer-a05-admin-ui.test.ts — synthetic API/idempotency/session-scope tests.
- tests/dealer-a05-fixture/index.html + main.tsx — independent synthetic React test host only, not a production import.
- tests/dealer-a05-browser.spec.ts — opt-in Playwright R01/R02/R03, 360px, 403/503 and keyboard checks.

## A00 routing (A00 owns all shared files)
Only A00 may edit web/PlatformOnlyApp.tsx and web/main.tsx to route /platform/dealers in the existing authenticated platform shell.
Import DealerAdminDashboard from ./platform-dealers/DealerAdminDashboard.js.
Pass authorized=true ONLY after verified platform-only session, not a merchant role or a client assertion.
**NEW R01 REQUIRED:** Pass sessionScope as a non-secret, 12+ character opaque A00-issued
identity/revision key, ROTATED on EVERY login, logout, principal change or effective
authorization/permission revision. Do NOT pass raw session cookies or tokens.
If sessionScope is missing, page fails closed, even if authorized=true.
Pass enableWrites=false and allowPrivateContracts=false initially. All component defaults are false. Server adminEnabled must remain false pending independent QA, least-privileged PG18 and legal review.
Backend still verifies the authenticated platform role and live session on every request; UI props are NOT authorization.
A05 keys its inner component by sessionScope + write/private grants, so PII, cached
contracts and in-flight UI state cannot survive a role/session transition as rendered
DOM. Old async results are ignored by the disposed keyed child. A00 MUST rotate
sessionScope after an auth transition; this prop is a cache boundary, not server auth.
Do not register A03 routes in src/app.ts until A00-owned original migration, grants, independent role/lock tests and flags are accepted.

## Exact consumed platform routes
GET /api/platform/dealer-analytics?limit=20 => active_dealers,attributed_shops,submitted_leads ONLY; paid/collection/commission null.
GET /api/platform/dealers?cursor&limit&status => dealers,hasNext,nextCursor. No total or server search; text search is current-page only.
GET /api/platform/dealers/:dealerId => basic record, not shop/territory/approval history.
GET /api/platform/dealers/:dealerId/contracts?cursor&limit => private fee_quote_minor, only if separately authorized. Only first page is displayed.
GET /api/platform/dealer-applications?cursor&limit => consent-backed unexpired application page.
POST /api/platform/dealers/:dealerId/approve => userId,reason,requestKey.
POST /api/platform/dealers/:dealerId/suspend => reason,requestKey.
POST /api/platform/dealer-applications/:applicationId/decision => decision,reason,requestKey.
All POST buttons are OFF by default and require explicit confirmation, reason, stable retry key, ID/status verification. No response means NO success.
**R02:** On uncertain POST (network, 503, invalid receipt, 403), user can close
the modal to READ-ONLY without claiming cancellation; the original body and
requestKey remain in an outer in-memory guard. All fresh writes stay blocked.
The original request may be retried only under the exact same sessionScope AND
write/private permission revision after reauthorization. Scope mismatch blocks
replay even when a different admin is logged in. An unresolved operation blocks
new writes until server-confirmed replay; merely refreshing a list is not a receipt.
A05 adds beforeunload warning and optional onUnresolvedChange(boolean) callback;
A00 should use the callback to block SPA route departure while unresolved.
Full-page process termination cannot guarantee persistence; A00 needs durable
server-side request-key read/reconciliation to fully recover after tab closure.
Never claim "operation cancelled" from closing a dialog.

## Intentionally unavailable
No registered total/applications total API. No admin-side server search, assigned shops/territory grant list, territory catalog, application/dealer approval history, lead review, attribution dispute audit or KYC reference.
Do not substitute dealer-scoped APIs or create invented totals.
Contract creation/signing and new territory grants are disabled until verified signed authority, legal contract and territory information.
A03 B02 shop geography and B03 consent provenance block attribution transfer and lead creation regardless of UI flags.
Commission/verified paid shops/collection/payout remain unavailable; no actual payment receipts/ledger, no money/posting/approval calls.

## Evidence and gate
R03: modal has ARIA label and description, initial focus, Tab/Shift+Tab containment,
focusin re-entry, Escape and previous-trigger focus return. An isolated Playwright
fixture uses only synthetic records, not production routes.
Review commands (disposable clone with node_modules):
  npx tsx --test tests/dealer-a05-admin-ui.test.ts
  npm run typecheck
  npm run build
  npx vite tests/dealer-a05-fixture --host 127.0.0.1 --port 5187
  A05_BROWSER_URL=http://127.0.0.1:5187 npx playwright test tests/dealer-a05-browser.spec.ts
Actual executable TSX/React/build/browser/360px and Fastify/PG/RLS/restore evidence:
SKIP in this GitHub-only execution environment; test definitions do NOT count as passes.
The scoped GitHub source assertions are separate and are not native test PASS.
A07/Master Reviewer must inspect exact final SHA independently. A00 alone may integrate reviewed code; do not merge or deploy from this handoff.
