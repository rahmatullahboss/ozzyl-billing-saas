# REST-09 — Release acceptance and hold ledger

**Date:** 2026-12-14 (Bangladesh). **Owner:** POS A11. **Branch:** `task/rest09c-kitchen-consumption-writer-20261214`.

## Current implementation (unreleased)

1. `343` — tenant-scoped immutable KOT preparation batches, partial portions, ingredient COGS evidence and dispositions. App read-only with FORCE RLS.
2. `344` — narrowly constrained location-based G16 ingredient `OUT` source and surgical extension of the latest SQL202/206 source-aware WAC trigger; legacy Pharmacy/transfer/refund branches not replaced.
3. `345` — default-off Owner-only PG18 prepared ingredient writer, exact KOT/Recipe source, bounded base units, cumulative partial count, original purchase/opening provenance, location/global stock and valuation transaction, exact idempotency.
4. `346` — GL257 canonical debit prepared-food cost / credit raw-ingredient inventory, immutable journal/audit receipts and **deferred commit trigger in the original prepared-stock transaction**. Missing GL account/mapping/owner evidence rolls stock and GL back atomically.
5. `347` — bounded `FOOD_SOLD` disposition in the original canonical Restaurant invoice transaction and explicit Owner-approved `FOOD_WASTE` when the KOT is cancelled, without turning cooked food back into raw stock.
6. Source service and route: Owner-signed PREPARED command and WASTE action. The idempotent replay path excludes the previously committed request batch from the planner's cumulative preview, while SQL independently rechecks its fingerprint and every stock/cost source.
7. Billing safety: published Recipe products remain guarded even when Recipe/Restaurant editing flags are turned off. Normal POS direct bypass has no trust to consume ingredient stock. Default-off prepared billing requires source KOT, exact portions, GL receipt, same-transaction G16 invoice origin, and source-linked SOLD disposition. Non-Recipe/mixed lines and unsupported payment situations must fail closed.
8. Refund/Void safety: regular Retail refund/void cannot restore consumed raw ingredients. The source fence keys on immutable prepared KOT batches **even when SOLD disposition or GL link is unexpectedly missing**.

## Locally verified on disposable PG18

| Focus | Checks | Qualification |
| --- | ---: | --- |
| Pure partial portion planner | 8/8 PASS | Isolated Node, source snapshot/digest |
| Preparation source RLS/immutability | 13/13 PASS | PG18 18.6 isolated |
| Historical SQL202+206 preservation | 15/15 PASS | Surgical source patch + schema, no full historical runtime |
| Physical partial/replay/rollback | 29/29 PASS | **Synthetic COGS trigger** |
| GL257 original journal storage | 32/32 PASS | Actual original journal validator, partial schema |
| Atomic stock + GL transaction | 34/34 PASS | **Synthetic COGS trigger + original GL257 validator** |
| Sold/Waste schema permissions | 25/25 PASS | PG18, original 202+206 patch |
| Sold/Waste transactions | **50/50 PASS** | GL257 original validator and synthetic source; prepared waste retains 400 minor cost without stock restore |
| Cooked-food refund source fence | 3/3 PASS | Isolated Node mock SQL adapter |
| Recipe safety despite flags OFF | 4/4 PASS | Isolated Node mock SQL adapter |

Check counts overlap; **do not sum them as unique end-to-end validations**. Isolated tests use temporary `docker run --network none postgres:18-alpine` containers, removed afterward. No live merchant data or Production schema modified.

## New authentic PostgreSQL18 reconciliation (2026-12-14)

- **333/333 manifest SQL applied successfully** to disposable `postgres:18-alpine --network none`. Exact git blob SHA1 matched **333/333** historical + forward SQL paths after SQL346 period lock permission fix.
- The complete schema's **actual historical COGS202/206 trigger** posted 200 ingredient G base units (on-hand 500 → 300), recognized 400 minor original cost, and committed one GL257 audited 400 debit/400 credit journal. Repeat request returned original receipt without extra stock/GL.
- Owner KOT cancellation classified the prepared batch as `FOOD_WASTE`; original 400-minor expense stayed and no raw stock was restored.
- Second new KOT with deliberately empty GL mapping failed on the real GL commit and rolled back stock, valuation, preparation source and journal, preserving 300 physical on-hand and the one prior GL receipt.
- Discovered and corrected SQL346's original GL260 `SELECT ... FOR SHARE` restricted-period permission mismatch. After adding narrow Owner-checked UPDATE policy and UPDATE(revision) privilege to the no-login poster, the full authentic chain passed.
- Synthetic GL and Waste regressions rerun after SQL346 modification: 32/32, 34/34, 25/25 and 50/50 PASS. Backend TS syntax checks 4/4, flag-off billing guard 4/4 and fail-closed refund source guard 3/3 PASS.
- **Not yet complete:** authenticated HTTP E2E, current-code full TypeScript/Web/Android build, real multi-user browser tests, payment-linked non-restocking Refund/Void recording, audited waste-specific account classification, final UAT. No Production access/mutations.

## REST-09K/L Owner UI and final source-reconciliation work

- Added original Restaurant invoice Refund Readiness read-only service and Owner screen. It compares canonical linked invoice status/paid amount, recorded collection, **original payment cashier/branch/time provenance**, correction/refund/return counts, prepared source, GL batch links and immutable FOOD_SOLD classification; **never permits automatic Refund, Retail return or raw ingredient restock**.
- Added Owner monthly Preparation Food Cost / Food Waste report. Preparation-month original COGS is recorded **once** at PREPARED. SOLD/WASTE/Unclassified are exclusive subdivisions of that original GL expense; Waste is **not** a second expense or a synthetic journal.
- Added canonical Original KOT Prepared Progress view: reads cumulative portions, missing GL batches, remaining portion quantities; the Owner UI no longer defaults to reposting every KOT portion on a partial batch retry. SQL definer remains the sole stock authority.
- Added **15/15 pure source reconciliation tests PASS** in an isolated scratch runner before the payment provenance hardening; **1 additional original payment-custody negative test** is now added but NOT RUN on approved local pcare. Read-model queries executed on a fully migrated disposable PG18 (333/333 schema, real SQL202/206 COGS and GL257 journal), returning the exact 400-minor FOOD_WASTE subset. Full tested source parity still needs local gate attestation.
- **Important release host finding:** the repository's `scripts/require-local-qa-host.mjs` rejected the connected `/data/pos` remote environment with `LOCAL_ONLY_QA_HOST_REQUIRED`. Authorized `pcare` machine is currently **offline**. All remote/disposable results are **exploratory technical evidence**, not the repository's final local-`pcare` acceptance. They must be reproduced on `pcare` before Main or Production.
- Owner UI, authenticated HTTP, full project TS build and Browser QA are still **NOT RUN on approved pcare**. No Production endpoint or stock authority has been enabled.

## Must pass before Main/Production

- [ ] Rebase candidate against verified Main and check no other POS/GL/Pharmacy protected migration or trigger changes have intervened.
- [x] **Full PostgreSQL 18 ordered migration chain:** 333 manifest entries through numbered SQL347; SQL source Git blob parity 333/333 against GitHub candidate. Real SQL202+206 original COGS trigger posted 200 G base units from 500, original source cost 400 minor, GL257 journal debit/credit 400, exact replay, FOOD_WASTE retained COGS without raw-stock restore. Original account mapping omission rejected a second KOT and atomically rolled back all physical, COGS and GL rows. [Exact-source scenario](../scripts/qa/rest09-full-real-cogs-gl-waste-pg18.sql). This is an isolated PG18 real-source **SQL** acceptance, not authenticated browser/production acceptance.
- [ ] Run project-wide API TypeScript, Web/Android TypeScript, production build, auth/HTTP E2E, Owner/Cashier browser regression and targeted Review Approval/AGENTS governance.
- [ ] Verify two-tenant RLS, unauthorized call, simultaneous partial KOTs, concurrent invoice+preparation+refund, shortage rollback, arbitrary crafted SQL input, payment allocation and account/fiscal close.
- [ ] Build certified **non-restocking Restaurant Refund/Void cash/GL reconciliation** with original invoice/payment source and legal/money policy; current endpoints deliberately block prepared-food refund/void to prevent false raw stock receipt.
- [ ] Decide whether Food Wastage needs dedicated expense account/reporting rather than present retained COGS+FOOD_WASTE disposition. Add audited GL reclassification only with approved chart mapping and exact journal lineage; never auto-recover consumed ingredients.
- [ ] Complete merchant-facing Owner UI browser acceptance and reporting (the Owner-only PREPARED and WASTE controls and read-only capability API are now implemented in candidate behind both default-OFF flags; unit/browser behavior and recovery UX still need full TypeScript/browser testing).
- [ ] After all acceptance gates pass: reviewed Main merge, database backup/restore gate, migration/app version compatibility, protected deployment and post-deploy smoke. Only then consider flag and merchant opt-in activation.

**Release:** HOLD. Keep `OZZYL_RESTAURANT_PREPARED_WRITER_ENABLED` and `OZZYL_RESTAURANT_PREPARED_BILLING_ENABLED` **OFF**. Keep `restaurant_ingredient_posting_authority.enabled=false` for every shop. Existing REST08 recipe Billing Guard must remain enforced. Do **not** call this candidate Production Live or claim full Refund/Void support.
