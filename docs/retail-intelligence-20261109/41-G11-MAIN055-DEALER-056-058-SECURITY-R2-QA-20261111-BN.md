# G11 — Dealer CP84 055 Lineage, Forward-only 056–058 Security and Latest-Main Integration QA
Date: 2026-11-11 (Asia/Dhaka)

**Disposition: feature code/security candidate reviewed and isolated QA PASS; MAIN/PRODUCTION RELEASE = HOLD.** No new production login, no live schema writes, no external payment or marketing activation.

## Exact integrated source and preservation

- GitHub main at verified reconciliation: `9f9ca0d39e69b1b016ae8a130a87fdee74dc8e28`, which includes the latest dark Billing Counter contrast/theme work; source branch: `task/g11-main055-dealer-db-boundary-audit-20261111@7e0dbbd94004ac2633e8fa8c5d11ffce98bc928d`.
- Two-parent, no-force source integration commit **`6644a4888ec6f8479299b130d8acdac45fdb357f`**; target `integration/g11-main055-dealer-secure-058-20261111`.
- 17 security/QA paths overlaid on latest main, **zero path overlaps** with the five intervening main commits. Original 001–055 migrations, RI-02/03 dashboards, RI-05 COGS, RI-07 Consent, Fastify billing, scanner/barcode, dark-mode CSS, branding and PWA assets were not replaced.
- This markdown report is a documentation-only commit after the independently verified exact source SHA above.

## Security fix: 30 Dealer tables, 13 shop tables

- `056_dealer_platform_acl_lockdown.sql` revokes table **and column-level** `ozzyl_app` privileges across all **30** Dealer, manual SaaS, settlement/finance tables; also revokes Dealer private views and special function execution from ordinary POS/PUBLIC access. Preserves ordinary merchant billing/stock/finance permissions.
- `ENABLE/FORCE ROW LEVEL SECURITY` for all **13** Dealer `shop_id` tables. Only DB migration owner maintenance policy; no trusted `app.shop_id` shortcut to global Dealer finance.
- `057_dealer_platform_dedicated_role.sql` creates a **NOLOGIN, NOBYPASSRLS, NOSUPERUSER** group `ozzyl_dealer_platform`, with the original Dealer control-plane's narrowed read/insert and column-specific update grants and **13 platform-only RLS policies**. Normal POS app is not a member. The group cannot read POS invoices/payments, sessions or users.password_hash; no real credential is generated.
- `058_dealer_verified_identity_lock.sql` adds an owner-executed, fixed-search_path verified user row-lock function, available only to the dedicated platform group; ordinary POS app cannot execute it. Avoids dangerous general user UPDATE privilege for Dealer approval.
- Server-only `DEALER_DATABASE_URL` and `DEALER_PLATFORM_ENABLED`, both required; separate lazy restricted `src/dealer/platform-db.ts` transaction pool. It rejects owner, POS and cash-refund credentials, insists on same canonical DB/host and verifies real current DB role plus locked live Platform Admin or Dealer membership/session on every transaction.
- `src/dealer/dealer-repository.ts`: removed all seven legacy `(tx??pool).query` fallbacks. All Dealer SQL must use the authorized transaction.
- `src/dealer/dealer-auth.ts`: verified actor/HttpOnly cookie proof; mandatory explicit dealer selection, then the dedicated session+member-locked transaction. Client-supplied dealer selector is **never** authority.
- `src/dealer/dealer-service.ts` retains the canonical CP74–CP78 source and finance flags, while routing admin/read/write through restricted TX and using 058 verified identity locks for member approval. Public PII dealer application intake is **unconditionally OFF** until lawful consent/abuse-protected ingress is independently implemented. Existing app mounts Dealer routes with `{}` flags, so operative Dealer endpoints remain default 503.
- The runtime maps disabled or unauthorized platform DB access to 503/403. No provider verified settlement, SaaS payout, commission transfer, SMS/WhatsApp sender or external bank verification is enabled.

## Exact source `6644a48...` QA evidence

| Gate | Observed result |
| --- | --- |
| Fresh disposable PostgreSQL 18 migration apply | **54/54 PASS** |
| SHA ledger replay | **54/54 skipped** |
| Dealer SQL grants | **30/30 POS role access denied** |
| Dealer `shop_id` FORCE RLS | **13/13 PASS** |
| Group `NOLOGIN`, no role escalation, no credential leakage | PASS |
| Independent synthetic Platform login | Positive authorized access + denied POS invoice/password/session/UPDATE/SET ROLE |
| Actual Dealer Service lifecycle | Register → Approve → Member read → foreign Dealer denied → Suspend → Revoked denied **PASS** |
| Actual Fastify Admin/Dealer HTTP reads | 200 for approved Admin/own Dealer; foreign header 403 **PASS** |
| Admin disabled/expired session/no Dealer membership | All deny handler execution |
| New dedicated tests + migration tests + RI-05/07 | **45 PASS, 0 FAIL** |
| CP70/73–78 and original Dealer portal/permissions tests | **66 PASS, 0 FAIL** (some overlap in broader suite possible; do not add to other evidence blindly) |
| RI-02 product + RI-07 consent 390px Chromium component | **2/2 PASS** |
| Billing Counter dark contrast | **17/17 sample checks PASS** |
| Typecheck, Vite + Fastify production build | **PASS**, nonblocking chunk-size advisory |
| Temporary PostgreSQL Docker cleanup | PASS |
| Production SQL/data changes | **NONE** |

**Actual encrypted R2 production-copy preflight on exact `6644a48...`: `G11_MAIN055_058_PRODCOPY_R2_REHEARSAL_PASS`.**

- Read-only archive dated 2026-11-10 from independently verified paired encrypted DB+private-media restore marker, SHA-256 `093e837830bb609d57bf78bda6d370cc6d8ead60335ecc6658108b794a4391d3`. Restored to a loopback-only disposable PostgreSQL18 container; migrated current candidate **twice**.
- **20 original financial/stock/customer data fingerprints retained**, **12 original invoices**, 23 old merchant FORCE RLS, 4 new RI-05/RI-07 FORCE RLS, **13 Dealer FORCE RLS**, 30 Dealer POS grants denied. Restricted app grants, two-tenant isolation, expense balance and finance integrity PASS.
- Temporary encrypted archive deleted before PASS; **productionDatabaseMutated=false**. This specific run **did not re-download media bytes**, although prior paired-media restored marker exists separately.

## Live authority / exact release holds

- Latest production ledger read-only: **35 historical canonical applied, last `039_supplier_paid_return_receivables.sql`; 19 candidate files `040–058` are NOT applied**. Zero unknown/checksum mismatches; main remains live source unchanged.
- Full exact-SHA **all 114 native test files and 48 browser specs was NOT re-run**; the older CP84 51-migration full regression is ancestor evidence only. Use independent ephemeral PG18 Docker per batch; do NOT run the prior local 37-migration harness or apply 054 migration to a shared test cluster.
- Real physical merchant POS58/POS80 receipt/cutter, 38 mm QR/Code128 label printer, barcode scanner and cash drawer UAT Issue #11 remains OPEN. Hardware witness is not replaced by browser simulation.
- Dealer public application and all finance/settlement/entitlement writes stay OFF; real server-only Dealer login provisioning is not approved. End-to-end CP74–CP78 read-only/finance evidence should be adversarially tested with future real-role QA before activation.
- Require current-main changed-file verification, exact-source complete regression, final paired DB/media backup and independent restore/failback, release authorization and postdeploy owner/cashier/tenant smoke. No production deployment or main merge has occurred.

**Decision:** This isolated branch closes the observed 30-table/13-RLS security gap and preserves canonical latest-main source. Do **not** release to production without remaining acceptance gates.
