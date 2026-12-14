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

## Must pass before Main/Production

- [ ] Rebase candidate against verified Main and check no other POS/GL/Pharmacy protected migration or trigger changes have intervened.
- [ ] Run the **full ordered 347-migration PostgreSQL 18 database**, not merely synthetic schema fixtures; execute the **real historical SQL202/206 COGS trigger in actual prepared stock posting**. Prior partial-schema attempt failed due to absent historic cross-module tables, not because a complete run succeeded.
- [ ] Run project-wide API TypeScript, Web/Android TypeScript, production build, auth/HTTP E2E, Owner/Cashier browser regression and targeted Review Approval/AGENTS governance.
- [ ] Verify two-tenant RLS, unauthorized call, simultaneous partial KOTs, concurrent invoice+preparation+refund, shortage rollback, arbitrary crafted SQL input, payment allocation and account/fiscal close.
- [ ] Build certified **non-restocking Restaurant Refund/Void cash/GL reconciliation** with original invoice/payment source and legal/money policy; current endpoints deliberately block prepared-food refund/void to prevent false raw stock receipt.
- [ ] Decide whether Food Wastage needs dedicated expense account/reporting rather than present retained COGS+FOOD_WASTE disposition. Add audited GL reclassification only with approved chart mapping and exact journal lineage; never auto-recover consumed ingredients.
- [ ] Complete merchant-facing location/prepare/retry/reversal UX, irreversible confirmation, receipt/reporting and conflict messaging.
- [ ] After all acceptance gates pass: reviewed Main merge, database backup/restore gate, migration/app version compatibility, protected deployment and post-deploy smoke. Only then consider flag and merchant opt-in activation.

**Release:** HOLD. Keep `OZZYL_RESTAURANT_PREPARED_WRITER_ENABLED` and `OZZYL_RESTAURANT_PREPARED_BILLING_ENABLED` **OFF**. Keep `restaurant_ingredient_posting_authority.enabled=false` for every shop. Existing REST08 recipe Billing Guard must remain enforced. Do **not** call this candidate Production Live or claim full Refund/Void support.
