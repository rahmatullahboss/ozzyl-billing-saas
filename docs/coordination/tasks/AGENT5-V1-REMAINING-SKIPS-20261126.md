# Agent 5 — V1 skipped-test gap reconciliation (2026-11-26)

Baseline A00 application SHA: `b0ebb2b31cf3b5c23ab1cb12f340e20af13f9572`. QA task branch: `task/agent5-v1-acceptance-gaps-20261126`. Real local isolation: dedicated labeled PostgreSQL18/Mailpit containers, temporary `ozzyl_r08_qa_*` and `ozzyl_a00_ri57_*` databases; never production. A00 integration is not yet frozen for final whole-release certification.

## Disposition of all 35 original broad-native skips
Original six-shard whole-native QA: **1,636 PASS / 0 FAIL / 35 SKIP**. The 291 lexically sorted `tests/*.test.ts` files are partitioned by index modulo 6, with shards 4–6 split at midpoint. This exact list is derived from those files and their conditional guards, not inferred from generic test category names.

**Current original-skip dispositions: 30 PASS, 0 FAIL, 5 BLOCKED** (four independent Agent09L G11 runs not yet accepted on current final source; one owner-deferred SMS). The 24 first dedicated passes from PR #146, plus A00's subsequently documented weighted KG/Gram original test 1/1, plus five newly executed original skip tests = 30. New test runs were not counted twice despite nested extra assertions.

| Original shard | Exact file | Exact original skipped test name | Disposition | Evidence |
|---|---|---|---|---|
| 1 | tests/a00-ri05-ri07-pg.test.ts | A00 RI05+RI07 real PG18: consent, cash isolation and immutable COGS stock evidence | PASS | New: RI57 1/1; core 35/35; distinct restricted consent credential |
| 1 | tests/agent05-combined-cycle-variant-pg.test.ts | G07+G08 PG18 combined: counted variant stock and ordinary checkout share revision | PASS | Reused dedicated inventory PG18 |
| 1 | tests/g11-loyalty-pg18-finance.test.ts | Agent09-L PG18 refund/expiration/wholesale immutable finance evidence | BLOCKED | Agent09L G11 exact current source needed |
| 1 | tests/product-variant-api.test.ts | G08 PG18: variant parent, child SKU/barcode/stock, checkout+void, RLS and concurrent conflicts | PASS | Reused dedicated inventory PG18 |
| 1 | tests/retail-audit.test.ts | real isolated PostgreSQL audit permissions, filters, pagination, null-IP and append-only | PASS | New R06 audit 3/3, 0 skip |
| 2 | tests/a00-commerce-shop-capability-pg.test.ts | A00 commerce 101: restricted owner-only, RLS, immutable audit, CAS and lost-ACK replay | PASS | Reused capability 1/1 |
| 2 | tests/agent05-g02-pack-order-return-pg.test.ts | G02 PG18: KG/L pack receipt through reserved partial handover, two returns and supplier credit | PASS | Reused G02 1/1 |
| 2 | tests/g11-loyalty-pg18.test.ts | Agent09-L: real PostgreSQL 18 tenant-RLS/ledger/concurrent redemptions | BLOCKED | Agent09L G11 exact current source needed |
| 2 | tests/stock-cycle-api.test.ts | G07 PG18: owner, two-tenant RLS, exact count, approval, replay, ABA and reject | PASS | Reused dedicated inventory PG18 |
| 2 | tests/storefront.integration.test.ts | PostgreSQL 18 isolated storefront: tenant, publication, idempotent request and canonical stock reservation | PASS | Reused storefront 5/5 |
| 2 | tests/weighted-tracked-stock.test.ts | measured order: reserve kilograms, hand over grams, exact stock and immutable unit snapshot | PASS | A00 2026-11-25 skipped-acceptance weighted 1/1 |
| 3 | tests/a00-electronics-migration-pg.test.ts | A00 Electronics 095–100 / MUS 087–094: full local PG18 bootstrap, checksum replay, tenant RLS and restricted grants | PASS | Reused dedicated migration PG18 |
| 3 | tests/agent05-g07-g08-receiving-race-pg.test.ts | Agent05 combined G01/G07/G08: variant receiving invalidates pending count, concurrent approval, sale/void and supplier return | PASS | Reused dedicated inventory PG18 |
| 3 | tests/pos-elec05-canonical-pg.test.ts | ELEC-05 complete migration candidate on isolated real PostgreSQL 18 with canonical Fastify transaction acceptance | PASS | Reused serial PG18 1/1 |
| 3 | tests/retail-media.test.ts | isolated QA PostgreSQL: owner mutations, tenant reads, RLS, retry, replace, remove, failure | PASS | Reused media 5/5 |
| 4a | tests/agent07-verified-margin-pg.test.ts | Agent07 PG18: 2-shop source COGS, refund-adjusted margin and Owner-only comparison | PASS | Reused dedicated corrected margin PG18 |
| 4a | tests/g11-coupon-eligibility-pg18.test.ts | G11 coupon targeting: actual PostgreSQL18 scope, immutable activation and RLS | BLOCKED | Agent09L G11 exact current source needed |
| 4a | tests/g13-reconciliation-api.test.ts | G13 PG18 API: owner/two-shop RLS, manual import, exact match/reversal, forged event, dates and no ledger writes | PASS | New G13 074 QA-only, focused 8/8 |
| 6a | tests/g11-loyalty-owner-dashboard-pg18.test.ts | G11 dashboard: actual two-shop PostgreSQL18 aggregate equals exact per-customer balances | BLOCKED | Agent09L G11 exact current source needed |
| 6b | tests/retail-regression.test.ts | R10 Chrome matrix on independently disposable PostgreSQL | PASS | New R10 real Chromium independent PASS; isolated dynamic Mailpit |
| 6b | tests/retail-regression.test.ts | R10 specialized R02/R06/R09 isolated database gates | PASS | New R10 specialized independent PASS |
| 6b | tests/pos-sms-e2e-pg.test.ts | POS-SMS-04: PG18 outbox, EMI due, dedupe, RLS and non-revoking links | BLOCKED | Owner-deferred; no provider activation |
| 6b | tests/smart-pack-api-pg.test.ts | Smart Pack authenticated HTTP/PG18: two tenants, roles, idempotency, immutable stock and RLS | PASS | Reused Smart Pack 1/1 |
| 6b | tests/showroom-emi-pg.test.ts | PG18: same-invoice concurrent EMI create serialized; only one active plan | PASS | Reused dedicated EMI 12/12 |
| 6b | tests/showroom-emi-pg.test.ts | PG18: exact canonical later collection, idempotent replay, no extra financial writer | PASS | Reused dedicated EMI 12/12 |
| 6b | tests/showroom-emi-pg.test.ts | PG18: simultaneous different-key collections cannot overcollect | PASS | Reused dedicated EMI 12/12 |
| 6b | tests/showroom-emi-pg.test.ts | PG18: shop RLS and composite cross-shop invoice FK fail closed | PASS | Reused dedicated EMI 12/12 |
| 6b | tests/showroom-emi-pg.test.ts | PG18: owner revision keeps original and blocks edit of history | PASS | Reused dedicated EMI 12/12 |
| 6b | tests/showroom-emi-pg.test.ts | PG18: return credit and refund reconcile without altering original agreement | PASS | Reused dedicated EMI 12/12 |
| 6b | tests/showroom-emi-pg.test.ts | PG18: voided invoice has no active EMI reminder or collectible plan due | PASS | Reused dedicated EMI 12/12 |
| 6b | tests/showroom-emi-pg.test.ts | PG18: actual invoice payment/return/refund history reconciles EMI without fictional money | PASS | Reused dedicated EMI 12/12 |
| 6b | tests/showroom-emi-pg.test.ts | PG18: synthetic EXCHANGE_CREDIT payment without approved restricted allocation is denied | PASS | Reused dedicated EMI 12/12 |
| 6b | tests/showroom-emi-pg.test.ts | PG18: signed manual downpayment correction reopens real due and owner reschedules without rewriting original terms | PASS | Reused dedicated EMI 12/12 |
| 6b | tests/showroom-emi-pg.test.ts | PG18: original partially adjusted EMI requires an explicit owner-signed revision | PASS | Reused dedicated EMI 12/12 |
| 6b | tests/showroom-emi-pg.test.ts | PG18: original financed exchange EMI uses restricted source, rolls back and cancels without fake money | PASS | Reused dedicated EMI 12/12 |

## Executed on application baseline b0ebb2b3 with test-harness-only deltas
- `env OZZYL_ELECTRONICS_DISPOSABLE_QA=YES node scripts/verify-electronics-disposable-pg18.mjs audit`: **3/3 PASS, 0 SKIP**, append-only audit and RLS. Original relevant skipped test explicitly executed.
- `env OZZYL_ELECTRONICS_DISPOSABLE_QA=YES node scripts/verify-electronics-disposable-pg18.mjs ri57`: **RI05/RI07 real PG18 1/1 PASS**, combined core tests **35/35 PASS**, 0 SKIP. Original initial 503 was `CONSENT_WRITER_NOT_READY` because old QA setup omitted a distinct consent credential. Provisioned a temporary NOLOGIN-group member via a random synthetic LOGIN; retained original 404 forbidden cross-tenant expectation. Drop QA database + role after tests. No permissive app grant or production role changes.
- `env OZZYL_ELECTRONICS_DISPOSABLE_QA=YES node scripts/verify-electronics-disposable-pg18.mjs g13`: **G13 8/8 PASS, 0 SKIP**; only on disposable DB with original 87 migrations and unregistered 074 QA-only candidate. No bank provider acknowledgement or production admission.
- `env OZZYL_ELECTRONICS_DISPOSABLE_QA=YES node scripts/verify-electronics-disposable-pg18.mjs r10-specialized`: **R10 specialized PASS** and baseline PASS, intentionally other R10 Chromium opt-in skipped in this distinct invocation.
- `env OZZYL_ELECTRONICS_DISPOSABLE_QA=YES node scripts/verify-electronics-disposable-pg18.mjs r10-browser`: **R10 authenticated real Chromium PASS** and baseline PASS; intentionally specialized opt-in skipped in this separate invocation. QA Mailpit ports dynamically assigned to own disposable container (no shared Mailpit); exact tenant, financial, stock and login guards unchanged.
- `npm run typecheck`: **PASS**.
- Each successful isolated invocation reports `A00_ELECTRONICS_DISPOSABLE_CLEANED`; R10 Browser also reports `A00_ELECTRONICS_MAIL_CLEANED`.

## Reproduced defects and scope of corrections
1. R10 `tests/retail-regression.test.ts` appeared only in deterministic shard **6/6-B** (sorted index 227), yet its optional source guard incorrectly demanded 1/6. Adjusted the expected shard to 6/6 without altering the other 12+ isolation, role and source checks. Focused opt-in accepts only exact 6/6-B partition. No business source changed.
2. RI05/RI07 original test received **503** rather than required 404 because QA had omitted the distinct restricted `CONSENT_WRITER_DATABASE_URL`. Added proper synthetic restricted credential provision and removal in dedicated QA runner. Cross-tenant assertion remains 404. Retry passed; no runtime defect inferred.
3. R10 browser first attempt was unable to receive local verification email because port 55493 was already occupied by another agent. Created an own-label dynamically mapped loopback Mailpit for R10 only; `tests/mailpit.ts` accepts validated optional port while preserving original default. Real Chromium passed on retry.
4. Initial attempts that failed for QA infrastructure are **not** silently erased from this report. No reproduced original financial, RLS, stock, tenant or authorization source defects needed weakening or modifications.

## Dependencies and independent freeze gate
- **Agent09L:** return exact current verified PostgreSQL18 evidence (not opt-in SKIP) for four G11 named tests listed above, including coupon immutability, refund-adjusted loyalty, concurrency, owner dashboard and two-shop isolation. Preserve existing canonical writers; no SMS/provider activation. Attach test commands, source SHA, PG18 schema ledger, restricted role and error/disposition.
- **Agent6:** the 87 originals, 134 proposed, 221 installed-ledger successor schema and six Warranty cases have **synthetic** evidence in the A00 tracker, not signed production admission. Review RI05/RI07 restricted writer and provisional 074 in dependency-ordered numbered package, every installation lineage, effective grants, historic SHA checksums and rollback; no production SQL.
- **A00:** integrate QA test-only changes and Agent09L/Agent6 reviewed source selectively, then freeze one exact combined SHA. Agent5 must independently retest changed relevant negative RBAC/RLS/Finance/stock/PG/Chrome assertions on that **frozen SHA** and issue final separate PASS/FAIL/BLOCKED full V1 matrix. This report is **not that future certification**.
- External physical merchant handover, scanner/ESC-POS hardware, provider settlement, signed Android release, installed-lineage authorization and joined DB/private-media recovery applicability remain owner/operator-dependent release BLOCKED, not converted to PASS by synthetic tests.
- Owner-deferred SMS remains OFF; `POS-SMS-04` is explicitly **BLOCKED / DEFERRED** rather than counted as a test FAIL. No production deployment.

**Pre-freeze verdict: 30/35 original skips closed, 0 new code failures, 4 G11 awaiting independent acceptance, 1 SMS deferred. Overall V1 production release HOLD; final frozen-SHA certificate BLOCKED pending A00 freeze and external gates.**
