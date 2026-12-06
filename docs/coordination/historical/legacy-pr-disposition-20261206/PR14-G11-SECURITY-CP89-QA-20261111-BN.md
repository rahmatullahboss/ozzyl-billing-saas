# G11 — PR #14 Latest-main, RI-06 + CP89 Dual-Lineage Gate, Full Regression and 059 Dependency
**Date:** 11 November 2026 (Bangladesh)  
**Decision:** SOURCE INTEGRATION / ISOLATED QA PASS — **PRODUCTION RELEASE HOLD**.

## Exact source identity

- Fully tested application runtime + QA: **`3c9123a34161a9d916973e9691764329670f3fc1`**.
- Original latest main at review time: `10298710d9417fed3cbaf70a13ff19fadf465b2e` (RI-06 Verified Gross Margin, Catalog/Cash spacing and CP89 055 release gate).
- Later latest main: `627fd769ecb8ea3c61c8daa5fb00175e4c4591f0` adds **only** `docs/OZZYL-INTEGRATION-OWNERSHIP-REVIEW-20261111.md`.
- Safe two-parent, non-force branch reconciliation to preserve that document: **`75a8d33f541368e99a3c20e850a0386f10520fb7`**, documentation-only after the fully tested runtime; no application source/schema/runtime changed.
- PR #14: `integration/g11-main055-dealer-secure-058-20261111` → `main`, **DRAFT**.
- Existing original `001–055` SQL file bytes not modified. Candidate appends `056` POS Dealer ACL lockdown, `057` independent NOLOGIN platform role and `058` verified-user lock; no live migration applied.

## Native and browser regression — exact `3c9123...`

- **129 Native test files** across 13 independent batches on disposable Docker PostgreSQL 18: **609 PASS, 0 FAIL, 8 SKIP**.
- **53 Browser specs** across 11 independent Playwright batches with disposable PG18: **89 PASS, 0 FAIL, 2 SKIP**. Two intentionally skipped RI-02/RI-07 project-specific specs separately ran on the same source with dedicated 390px Chromium config, **2/2 PASS**; they are *not* counted in the 89.
- TypeScript `npm run typecheck` and full Vite/Fastify `npm run build`: **PASS**; only existing chunk-size advisory.
- New Catalog/Cash spacing desktop/mobile dark/light: 1/1 PASS; Billing Counter contrast: **17/17 PASS**.
- RI-06 source-backed gross margin, CP89 readiness, restricted Dealer auth focused test command: **36/36 PASS** (subset of the 609, not additive).
- All component tests, stock/refund/cash shift, CP88 guard, Android/Native bridge and old Billing/Customer/Finance integration test batches cleaned up their isolated databases. No real customer data or money mutated.

## CP89 051/054 compatibility defect — fixed in PR #14

The latest main's `scripts/a00-055-release-readiness-readonly.mjs` was hard-coded to 51 migrations, which would reject a 54-file Dealer security source as noncanonical. **Fixed without relaxing release authorization**:
1. Recognizes the **exact 51-file original 039→055 schema** and its 16 pending migrations; or the **exact 54-file security extension** with required ordered `056_dealer_platform_acl_lockdown.sql`, `057_dealer_platform_dedicated_role.sql`, `058_dealer_verified_identity_lock.sql` and 19 pending migrations.
2. Rejects mutated/reordered/duplicated or extra version names, mismatched manifest/ledger, partial 51/54 rollout and stale GitHub identities. Retains separate `ALREADY_055` / `ALREADY_058` post-migration observation while never issuing GO.
3. Even 14/14 *synthetic* completed hardware paperwork cannot impersonate human witness approval. Independent exact-SHA DB+media restore review, signed release rollback window and Dealer/provider finance activation remain explicitly false.
4. Old 11 + new 7 adversarial CP89 tests: **18/18 PASS**; existing main 051 behavior preserved. Production source-head mismatch on an integration branch must report `LATEST_MAIN_NOT_RECONFIRMED` and HOLD.
5. **Actual live read-only CP89 invocation (exit 2):** `HOLD_RELEASE_NOT_AUTHORIZED`; running ledger **35** through `039`, source manifest **54**, pending **19** `040–058`, source not exactly latest remote `main`, incomplete physical witness, unsigned window, Dealer activation OFF. This is **expected**, not a pass-through release.

## PG18 Dealer security, migration and disaster recovery

- Exact runtime `3c9123...`: `G11_MAIN055_DB_ISOLATION_PASS` — **54/54 apply and 54/54 checksum replay**, 30 global Dealer/Manual Finance tables inaccessible to ordinary POS database role, 13 FORCE RLS shop-scoped Dealer tables, 19 restricted functions and 4 private views inaccessible to app/PUBLIC, no unsafe role escalation.
- Synthetic Dealer register → approve → own read → foreign denied → suspend → revoked denied, session expiry and **concurrent Admin revocation row-lock race** PASS.
- `040–058` all-or-nothing fault injection: intentionally fail **058**, verify original **35** ledger entries unchanged and no Dealer/Consent table/Platform role leaked, clear error, apply **19**, replay **54** PASS. This proves pre-COMMIT rollback only; post-COMMIT recovery requires approved restored copy/failback.
- Exact-source encrypted R2 backup `2026-11-11` restored to disposable PG18 copy; upgrade twice, **20 historical money/stock/customer metric fingerprints retained**, **12 invoices retained**, finance integrity and two-tenant isolation PASS. Archive encrypted SHA-256 `35e32cf2dfaf34dfa734402534260d55069a49f32cb0ff02005d0679fe1c360e`; temporary encrypted archive deleted.
- **Important limit:** The G11 restore run verified the paired private-media marker and database references but **did not re-download/media-byte-check** the private image in this same run. Do not mark an independent exact-run paired media byte restore PASS.
- Live production ledger read-only: **35/35 recorded through 039, 19 pending 040–058, no unknown/mismatch**. Real finance/stock/bank/marketing/account records unchanged by this work.

## Independent CP86 Consent 059 dependency — not merged

- Candidate `task/a00-g11-cp86-consent-059-20261111@9b39c4079b65098f6794e746cf92b9636ac03636` appends `059_marketing_consent_authority_row_locks.sql`, retaining canonical `054` consent fields (`id`, `verification_ref`). It uses the current `056–058` Dealer security schema and modifies `src/marketing-consent-pg-repository.ts` plus the shared `src/migration-manifest.ts`.
- Its QA assumes **55 migrations**. The G11 54-file tests **do not** certify 059. Do **not** transplant its whole older Dealer service, repos, QA wrapper or migration manifest over the tested PR #14/RI-06/CP89 lineage.
- Security review question for Consent owner: `marketing_consent_lock_authority` validates `app.shop_id` and Owner membership by caller-provided UUID. Confirm through a negative isolated app-role test that a caller who can issue SQL/SET LOCAL for another `app.shop_id` cannot forge owner-recorded consent with a valid Owner UUID, or strengthen this contract with a session-bound actor/command authority. Existing 059 tests prove revoke/archive lock ordering, not necessarily this adversarial actor-binding case. **This concern is a review hypothesis, not a reported reproduced exploit**.
- Keep `059` on separate Consent owner lane until identity authority is independently approved and full 55-migration/source, RLS, 2-shop, revoked member/customer, immutable event, native/browser, restore and rollback QA are rerun. No marketing outbound send or verified-customer transport activated.
- If both 056–058 and 059 release in one window, pin exact 55-file manifest and run all 20 pending migrations together under an approved single transaction/rollback plan. Never partially expose intermediate Dealer/Consent permissions.

## Hard release blockers, ownership and handoff

- **Hardware witness** [Issue #11](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/11) **OPEN**: 14 physical Owner-witnessed cases (POS58/80 Bengali printing/cutter, A4/A5, 38mm Code128/QR, barcode/camera, disconnect/retry, physical cash-drawer refund/payout/close, Supplier evidence, shop roles). UI simulation and owner-observed barcode alone are insufficient.
- Exact reviewed release window, independent paired DB+media **byte-level** restore at cutover, post-commit business-write-safe recovery plan, new images/rollback, active production checks, signed owner/security approval still required. No direct release from PR QA.
- I18N PR #15, Global Invoice Maker, Instant Print and later 059 Consent belong to **separate owners and branches**. New integration ownership register in current main is preserved; do not duplicate/overwrite or force merge.
- **Production GO = false.** Do not merge this Draft PR or run SQL 040–058 in production until outstanding acceptance gates are explicitly satisfied.

**Final classification:** **BUILT/TESTED in Draft PR, not IN MAIN and not LIVE.**
