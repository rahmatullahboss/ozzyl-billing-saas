# 17 — Risk register, timebox, operating costs
## Risks and mitigation
| Risk | Impact | Mitigation | Gate |
|---|---|---|---|
| Endless scope expansion | Missed pilot | Frozen billing-only V1; no inventory or modules | M1 |
| Role leakage / staff sees totals | Confidentiality | API-level deny, own-today, cross-user tests | M2 |
| Duplicate invoice on retry | Financial mistake | Transaction + idempotency + uniqueness | M1 |
| Wrong arithmetic / timezone | Wrong reports | fixed exact values, UTC storage Asia/Dhaka reports | M2 |
| Hidden tenant data leak | Critical | scoped composite FK + RLS + adversarial tests | M2 |
| Subscription bypass | SaaS revenue loss | server-side entitlement on post | M3 |
| Printer unknown hardware | Can't issue physical bill | browser print and A4 fallback, test model | M4 |
| No recovery | Permanent loss | encrypted separate DB backup and clean restore | M4 |
| Legal fiscal mismatches | Regulatory exposure | merchant VAT applicability and certified device review | before production |
| No CI platform | regressions unnoticed | local mandatory verify script, human merge gate | each merge |
| GitHub backup mistaken as DB backup | loss of customer data | separate encrypted DB backup with retention | M4 |
| Too many local worktrees | complexity | small capped agent concurrency, predictable branch cleanup | each milestone |

## Estimate and financial assumptions
No validated delivery time or local benchmark yet. Suggested initial timebox: first end-to-end posted+printed demo bill before expanding owner dashboards; then two-tenant/role test; then SaaS/trial and recovery. Measure engineer-hours/workdays, defects and blockers at each milestone; only then forecast public launch.
Budget line items to measure: managed PG/VM, object storage/backups, email, domain/TLS, print device and support. No fabricated monthly prices; fetch current provider quotes when choosing host.

## Pilot go/no-go
GO only after core billing, roles, isolation, repeat/void, backup restore, compliant receipt path for chosen shop, owner sign-off and release approval. Otherwise QA-only.
