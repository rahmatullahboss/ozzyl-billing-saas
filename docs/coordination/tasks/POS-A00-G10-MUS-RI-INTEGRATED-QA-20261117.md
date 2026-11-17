# POS A00: combined G10 / MUS-G11 / RI source QA (2026-11-17)

**Exact tested A00 SHA:** e48f4d0e9c6135f0427e23d2e1b43f8463c28118
**Canonical main at review:** 2125f37ee04dcc9035df50f6e5c63d7a7613cf54
**Status:** Source integration verified / overall Production NO-GO.

## Source merges into integration branch only

- PR #78 merged G10 exact discounted return/exchange, real 038 physical cash split under restricted executor, immutable drawer payout evidence and existing finance/stock writers. Provisional 079 and cash split SQL remain unnumbered/unregistered, route not activated.
- PR #79 merged MUS-G11 canonical bundle and selected-unit coupon-eligibility line evidence; G12 stale unit/version held-cart rejection. No new finance ledger, no production feature enable.
- PR #80 merged RI original full-REFUND source-proof reader. Proof means original SALE cost provenance, NOT a valued inventory asset return or bank refund; unknown asset value stays UNKNOWN.

## Independent exact merged-SHA verification

Created detached QA worktree at /data/pos/ozzyl-a00-final-combined-qa-20261117, checked out the exact SHA; no tracked code changes.

| Validation | Actual evidence |
| --- | --- |
| G10 + MUS-G11 + RI focused Node suites | 37 PASS, 0 FAIL, 0 SKIP |
| npm run typecheck | PASS |
| npm run build (Web + Fastify API) | PASS; size/third-party annotation warnings only |
| G10 restricted real canonical writer, --isolated-only exact SHA | PASS, automatically disposed PostgreSQL 18 alpine test container; confirms 6000 internal + 4000 physical cash downgrade, replay/cross-shop/FORCE RLS/rollback and source-derived reports |
| MUS selected-unit canonical checkout in separate disposable loopback PostgreSQL 18 | 11 PASS, 0 FAIL; quote, pack/unit physical stock, immutable invoice snapshot, credit reservation, partial return, concurrent last-stock, replay and tenant negative |
| Disposable PG18 schema fresh apply/replay | 80 applied, 0 skipped on first pass; 0 applied, 80 skipped on replay; migration SHA checks PASS |

Focused command: node --import tsx --test tests/agent06-exchange-atomic-workflow.test.ts tests/g10-web-android-client.test.ts tests/mus-g11-finance-interoperability.test.ts tests/mus-g11-held-cart-requote.test.ts tests/ri-exact-source-proof.test.ts

G10 PG command: node --import tsx scripts/agent06-g10-079-real-pg18.mjs --isolated-only e48f4d0e9c6135f0427e23d2e1b43f8463c28118

MUS PG command: MUS_A00_PG18=1 NODE_ENV=test ... node --import tsx scripts/mus-a00-pg18-checkout-qa.mjs, against disposable 127.0.0.1:55499/postgres (not any production DB).

Both temporary PostgreSQL test containers removed afterward. No production DB, main branch, schema ledger, provider credentials, or live financial posting changed.

## Remaining P0 release blockers

1. G10: unnumbered split + provisional 079 schema, dedicated restricted executor and independent Auth/Finance review; partially-paid original, active tax, coupon/loyalty, serial and pack exchange remain fail-closed. Source inclusion does NOT authorize activation.
2. MUS-G11: real combined coupon+loyalty/wholesale mixed-bundle checkout, commission, duplicate redemption and multi-event partial return reward reversal still require PostgreSQL finance certification; isolated unit checkout does not prove those cases.
3. RI: physical inventory-asset refund compensation and original supplier-return WAC must be implemented with real original source writer; read-only proof does not post cost. 12,000-invoice query limit proposal requires production-like query plan/budget and exact source completeness.
4. G16: branch/location transfer kernel isolated PG18 22 PASS and Chromium 5 PASS, but ACTIVE branch full stock-writer cutover, cashier receipt/delivery/collections/refund and cash shifts not integrated; requires large implementation before A00 merge.
5. Migration authority: cross-installation filenames, applied checksum histories, approved 087+ lineage, coordination with separate Electronics PR #77, backup/restore and independent reviews remain unresolved. Candidate 80 migration PASS on disposable DB is not cutover approval.
6. Final physical printer/scanner, Android selected-unit/promotions and merchant acceptance, independent global finance/security signoff and safe production rollback evidence remain pending.

**Conclusion:** Complete source-only finishing for G10, MUS-G11 and RI audit. Keep all incomplete financial/stock/regulatory provider and production activation flows OFF.
