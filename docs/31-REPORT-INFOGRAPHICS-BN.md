# Owner Report Infographics — 2026-11-05

## Technology decision
KEEP the existing Fastify/Node.js backend (TypeScript), React/Vite frontend and PostgreSQL. It is VPS/Docker ready, and currently accessible through Cloudflare Tunnel at billing.ozzyl.com. No framework migration or new products are needed. Any future Cloudflare Workers/Hono migration must separately qualify authentication, transactions, tenant isolation, billing and restoration. Existing experimental Hono branch remains excluded from production.

Cloudflare Node.js compatibility is improving but cannot guarantee all Fastify/plugins work unchanged. Cloudflare Hyperdrive officially supports the pg driver for PostgreSQL.

## Owner-only dashboard (same app)
Reports now show:
- Revenue, posted invoice count, average posted invoice value, void count.
- Responsive line/area trend for sales grouped in Bangladesh-local calendar days.
- Ranges longer than 28 days are displayed as roughly 28 contiguous buckets, preserving aggregate amounts. Source SQL returns daily totals for the full requested period.
- Payment method stacked share bar and amount + percentage labels. Mobile/bank values are MANUALLY recorded.
- Employee sales amount comparison bars and bill counts.
- Quick date choices Today / last 7 / last 30 days, custom date filters, existing CSV export and full invoice table.
- Empty/loading states, accessible SVG title/description and visible numeric labels.
- No charting dependency or external analytics service.

## Server correctness and permissions
The existing owner-only GET /api/shops/:shopId/reports endpoint adds byDay rows {date,count,totalMinor}, computed within the same shop-scoped RLS transaction as existing totals.
- Group dates in Asia/Dhaka, matching the dateWindow.
- Only POSTED invoices contribute to revenue; VOIDED invoices counted separately.
- Aggregates cover ALL matching invoices, regardless of 500-row display limit.
- byDay amounts reconcile to the report totalMinor.
- No change to invoice posting, payment calculations, identity, schema or permissions. CASHIER still only accesses own today.

## Verification
- Real PostgreSQL integration 9/9 PASS, including daily sum parity, void reversal and cashier-denied reports.
- Chrome E2E 6/6 PASS, including owner charts, payment breakdown, 390px mobile layout, filter button, empty report and CSV.
- TypeScript, build, PostgreSQL restore parity, dependency audit all PASS.
- Deployment gate: encrypted production R2 backup and isolated restore, non-force main merge, build/deploy app only, public read-only browser check.
- No real merchant invoices created for production smoke testing.

## UX references
https://www.nngroup.com/articles/choosing-chart-types/
https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/title
