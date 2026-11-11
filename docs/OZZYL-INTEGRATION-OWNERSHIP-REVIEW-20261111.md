# Ozzyl Billing — Consolidated Integration Program (11 November 2026)

**Authority:** integration planning and branch inventory only. This document is not a production release approval. Re-check `origin/main`, target branches, and live database migration ledger before every action. Preserve existing Fastify + PostgreSQL + React/Vite + Capacitor app; do not create replacement services or duplicate modules.

## Evidence reviewed

- GitHub had two open **draft** PRs: [#14 Dealer DB security](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/14) and [#15 BN/EN localization](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/15). #13 (combined Dealer/Consent/COGS source) and #16 (CP88 restore evidence) were merged.
- Snapshot inventory: 192 remote branches including `main`; 120 non-main-ancestry branch tips; 191 local worktrees, 58 with tracked modifications, about 22 with non-visual tracked changes. **These numbers do not mean 120 features remain unfinished.** A historical release fork can be behind main while still hosting important rollback evidence. Do not delete, reset, clean or force-push those worktrees.
- Main source has SQL `001–055`. Last independently checked production schema had 35 migration ledger rows through `039`, no `040+`; the last UI-only catalog/cash hotfix was healthy. **GitHub merge is not a live migration/deploy.**
- Current main includes Capacitor Android source, RI-06 verified-margin source, Catalog/Cash UI polish and existing core POS. Android Play release and physical printer/scanner acceptance have not been certified.

## Workstream ownership and exact next gates

| Lane | Owner (single implementation authority) | Candidate/source | Verified progress | Next gate / release state |
|---|---|---|---|---|
| **A00 Integration** | Coordinator only | Latest `main`; all branches reviewed before selection | Main includes POS/Android/RI-06 and current UI fixes | Protect existing code and migrations, freeze ownership, run combined exact-SHA tests before non-force integration. No blind deploy. |
| **I18N** | Translation/UX agent | Draft [PR #15](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/15), `task/ui-i18n-main-sync-20261111` | 77 PR files; focused localization and language browser QA reported PASS | Finish Dealer Admin/blocked legal pages, backend errors, approved legal versions, full native/browser plus dark/light and print on current merged candidate. Keep draft until accepted. |
| **Invoice Maker** | One existing Invoice Maker agent | `task/global-invoice-maker-free-mvp-20261111` | 15 changed files; guest local editor/IndexedDB, exact BigInt currency scales, six existing themes, Android PDF/share adapter; focused QA reported PASS | Review/forward-port from latest main, reconcile `web/main.tsx`, `LandingPage`, `SecureAuth`, Android `MainActivity`; full regression, actual phone save/share/PDF and Bengali page-break acceptance. No duplicate app/backend, no live release from branch QA. |
| **Instant Print** | Existing print + Capacitor owner | `task/instant-print-capacitor-integration-20261111` | 26 changed files; five informational-ticket templates and reused POS BLE/SPP codecs; focused tests reported PASS | Start only after shared Invoice Maker and main route/import ownership settled. Check overlap in `web/main.tsx`, `MobileAppNavigation`, native printer, actual 58/80mm prints. Non-fiscal tickets are not posted POS receipts. |
| **Dealer** | Dedicated Dealer Agent, independent of A00 | Draft [PR #14](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/14) and `integration/g11-main055-dealer-secure-058-20261111` | SQL 056–058, isolated privilege/RLS/rollback and concurrency QA reported PASS | Independently review platform role and atomic 040–058 cutover, legal/contract authority, real merchant UAT #11 and separate owner/security approval. **Production HOLD.** No payout, real dealer login or provider settlement. |
| **Consent/G11** | Consent agent under A00 migration coordination | `task/a00-g11-cp86-consent-059-20261111` plus main 054 | Candidate 059 row lock; quote-only coupon branch exists | 059 must not race 056–058 or change past migration hashes; verify consent authority/revoke. Outbound WA/SMS/EMAIL and coupon redemption OFF until provider/compliance and atomic checkout approvals. |
| **RI-05/RI-06 COGS** | Existing finance/reporting reviewer | Already in main as source; depends on main SQL 055 | Verified read-only margin candidate, focused QA PASS reported | Distinct financial/security review, complete approved 040–055 production migration chain and restored-copy QA. No synthetic/UNKNOWN margin promoted to net profit. |
| **Pharmacy/HMS** | Later dedicated pharmacy agent | `feat/quick-sale-pharmacy-hms-catalog-20261108` | Prior branch has opt-in pharmacy/batch/MedEx/HMS import candidate | Old `029` numbering conflicts with canonical existing 029. Redesign migration forward-only and verify medicine source/rights; no clinical or DGDA verification claims. Defer until main release stabilized. |

## Merge order and sequencing

1. **P0: Branch ownership register.** Tag each unmerged branch as ACTIVE, BLOCKED, HISTORICAL-QA, LIVE-RELEASE/ROLLBACK, or SUPERSEDED only after inspecting actual unique patches, not just `rev-list` ahead count. Do not delete branches or dirty local worktrees in this pass.
2. **P1: I18N #15 complete and independently certify.** Protect all current Dark Mode fixes, scanner, Invoice Studio and print. Only a reviewed non-force integration candidate goes to main; production is a separate release gate.
3. **P1: Invoice Maker guest P1 integration.** Reuse existing POS web shell, native Capacitor and templates. Do not implement Pro, official issued invoices or financial writes as a shortcut. After isolated QA, review for main merge; keep live rollout off until smoke and device checks.
4. **P1: Instant Print integration.** Consume existing print contracts and one native transport. Resolve overlap after Invoice Maker instead of independently cherry-picking shared UI entrypoints.
5. **P0 security lane in parallel:** Separate Dealer owner reviews PR #14 and 059 dependency; A00 owns final integration/release. Neither Dealer nor I18N may mutate live PostgreSQL or enable real finance/messaging.
6. **Later:** G11 coupon atomic redemption and marketing consent/send gating; pharmacy/batches; variants/stock-count/exchange/persistent draft/offline/multi-branch per Universal Gap Master.

## Non-negotiable gate for any runtime merge or deploy

- Re-fetch latest main; diff branch against merge base; list overlapping changed files; preserve other agents' patches and original `001–055` checksum history.
- Exact candidate SHA: TypeScript/build, native tests, relevant browser Desktop/Mobile Dark/Light, two-shop RLS, auth, payment/refund/idempotency regression. Record PASS/FAIL/SKIP separately; no claims from stale ancestor test suites.
- SQL candidate: disposable PostgreSQL18 apply/replay, role/ACL negative tests, actual restored production copy, immutable migration manifest, ordered forward-only cutover. Do not apply only SQL 055 to bypass required 040–054.
- Production: fresh encrypted DB+private media backup and independent restore; explicitly authorized release window; retained previous Docker image; app-only rollback where safe; live API/RLS/schema/financial fingerprints and post-release backup.
- Physical owner-witnessed thermal receipt, 38mm label, barcode scanner, cash drawer acceptance [#11](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/11) must be tracked independently; a simulated browser PASS is not physical certification.
- No forced merge/reset, no blind branch purge, no production migration or payout/marketing sender without specific approval.

## Current immediate assignments

- **Translation owner:** return an exact-commit PR #15 gap/failure list and updated full regression evidence; finish missing locale surfaces but preserve draft until review.
- **Invoice Maker owner:** forward reconcile the 15-file candidate with latest main; report actual conflicts and P1 physical Android PDF/share failures; do not rebuild feature.
- **Dealer owner:** independently own PR #14 + dependency 059 and deliver a secure migration map; no direct production changes. A00 final sign-off only.
- **A00 coordinator:** keep all release/rollback branches, compare latest sha before integration and publish a status matrix with main/branch/QA/live distinctions.

**Status vocabulary:** BUILT / TESTED / IN MAIN / LIVE / HOLD / SUPERSEDED are distinct. No source-only green test authorizes a live release.
