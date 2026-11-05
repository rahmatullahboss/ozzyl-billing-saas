# Ozzyl Billing SaaS — V1-first documentation pack

**Updated:** 2026-11-05. **Status:** Planning/documentation only; implementation and production deployment have NOT started.

## Owner's revised instruction (single source of truth)
**V1 is a VERY BASIC online billing and sales record system. Absolutely NO inventory in V1.** Staff can create and reprint only their permitted bills and see a limited today's summary; only the shop OWNER can view complete revenue totals, historical reports, all-staff analytics and financial exports. Build quickly and correctly. Future versions may add inventory and support every type of business, without forcing redesign.

## V1: what is in
- Private multi-tenant SaaS: shop registration, owner login, invite staff, role separation.
- Free-text invoice line: item/service description, quantity, unit price, line amount. **No product master, barcode, stock, purchase or supplier.**
- Create/commit bill, automatically assigned unique invoice number, server-authoritative total, simple payment modes (cash/manual mobile/bank record; external verification not claimed), print/reprint receipt.
- Owner ledger: every bill and payment, totals by day/date-range, employee-wise sales, void/correction log and CSV export. **Revenue is not profit** because purchases/costs are not tracked.
- Staff default: create bill; view/reprint own bills; today's own billed/collected summary, not historical/all-staff/overall totals. Optional owner-configurable store-wide TODAY total only (no historical series), if truly needed; default OFF.
- Audit, safe bill cancellation/void by OWNER only, idempotency/retries, data isolation, minimal SaaS trial/subscription enforcement. Billing and SaaS payment records are separate.
- Simple cash/money paid vs due **V1 policy**: first pilot requires fully-paid invoices; optional due/customer ledger is Phase 1.1 and must not block initial launch. Expenses and net profit also deferred.
- Ordinary merchant receipts only; specific VAT/NBR-certified invoices require separate legal/regulatory check.

## V1 intentionally NOT in
NO inventory, product catalog, stock, SKU, variants, barcode, purchases, suppliers, shifts, expense accounting, salary, multi-branch, online PSP, subscription auto-charge, customer due ledger, offline sale, restaurant KOT, pharmacy, full accounting, POS hardware integration, or GitHub Actions/CI.

## Tech choice
TypeScript strict; Vite + React frontend, Fastify Node API, PostgreSQL 18; one modular monolith, Docker/Compose for local tests and optional server deployment. Use Node 26 LTS if runtime/platform supports it; pin exact tested version. Do not build a microservice infrastructure.

## Local / GitHub workflow
- Local project: /data/pos/ozzyl-billing-saas — wholly independent of NexoPOS sources.
- GitHub remote: **private code-backup only**. NO GitHub Actions, workflows, runners, GitHub CI/CD or automated deployments.
- Local Git is source of truth for work: task branch / optional git worktree from updated local main, local build/tests, independent review, local non-force merge main, then push ONLY main to GitHub as remote backup.
- Do not edit/delete any sibling POS directories, NexoPOS code, data, secrets or backups.
- **Verified GitHub remote:** https://github.com/rahmatullahboss/ozzyl-billing-saas (PRIVATE, main pushed by gh CLI; GitHub Actions DISABLED via repository settings API).

## Read order
**বাংলায় শুরু:** [START-HERE-BN.md](START-HERE-BN.md). Then 00 Executive decisions, 01 PRD, 02 Architecture, 03 Data model, 04 Billing workflow, 05 Subscription, 06 API, 07 UI/printing, 08 Security/legal, 09 Local QA, 10 Ops, 11 Agents, 12 Future modules, 13 Research sources, 14 UAT, 15 Starter steps, 16 Comparison, 17 Risk/timebox, 18 Local Git workflow, 19 Secure bill posting, 20 SQL/RLS blueprint, 21 Local QA runbook.

## Launch gate
Two synthetic shops, each owner+employee, create a fully-paid bill -> print -> correct/void (owner only) -> owner reports -> cashier restricted summary; tenant/role adversarial tests, retry test, backup independently restored. NO release claims until actual evidence.
