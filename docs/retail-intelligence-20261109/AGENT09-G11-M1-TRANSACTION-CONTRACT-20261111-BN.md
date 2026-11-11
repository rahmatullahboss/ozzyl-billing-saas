# G11 Agent 09 — M1 Coupon Posting Contract, M2 Preview | 11 Nov 2026

**GitHub base**: main `6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df`  
**Branch**: `task/g11-agent09-m1-coupon-transaction-20261111`  
**Ownership**: Agent 09 contract and synthetic tests; A00 exclusively owns main merge, migrations and release.

## Existing modules reused, no duplicate application
- `src/customer-intelligence-service.ts`: authoritative RI-03 owner-only segments. Do not build a second segmentation engine.
- `shared/marketing-consent-*.ts`, `src/marketing-consent-*.ts`, `sql/054_marketing_consent_events.sql`: pre-existing RI-07 SMS/EMAIL owner-recorded evidence. Verified-customer transport remains fail-closed. Missing customer verification / WhatsApp / STOP must not be interpreted as consent.
- `src/bill-discount.ts`, existing invoice/stock/return posting handlers: existing financial authority. New `src/g11-coupon-checkout-contract.ts` is **UNWIRED** and never registers an API endpoint.
- `shared/g11-coupon-quote.ts` and original 16 tests: exact unchanged blobs from earlier G11 quote branch.
- `shared/g11-campaign-preview.ts` and 10 tests: carried from Agent 09 previous branch, aggregated estimate only; no recipient PII, provider, message or activation.

## M1 incremental code
`src/g11-coupon-checkout-contract.ts` contains a **port specification and transaction-bound orchestration**:
1. Assert actor/tenant and require canonical coupon code/idempotency key.
2. In the existing POS transaction, recheck mutable actor authority; lock the coupon row BEFORE counting uses; replay same-key claims only if same actor/customer/shop/offer fingerprint.
3. Read only server-derived basket, eligible item subtotal, existing bargaining discount and DB time. Reuse the BigInt quote helper; reject expiry, limits and non-stackable discounts.
4. In the **same** existing checkout transaction, pass the exact discount to the existing invoice posting logic; verify invoice/customer/amount evidence; append immutable redemption. On failure the adapter MUST rollback the original posting, not create a half-invoice.
5. Return/void compensation is a deterministic plan only, not a ledger write or refund handler. Verified canonical return credit must be combined with previous compensation without exceeding the original coupon discount; restore usage only after full reversal.

**CRITICAL missing implementation**: no real PostgreSQL `CouponPostingPort`, offers/coupon schema, immutable use ledger, signed approval/owner edit route, unique constraints, actual row locks, per-product eligibility, discount tax allocation, atomic invoice adapter, return adapter or browser UI. No new migration allocated. Thus G11-04 remains PARTIAL and entirely NOT LIVE.

## Test evidence and scope
- Locally tested the same orchestration behavior on a test-only transactional emulator using `tsc --noCheck ...` and Node 22 `node --test`: **16 PASS / 0 FAIL / 0 SKIP**. Synthetic tests used Git-blob-matching orchestration source and test content; the original coupon quote helper was behaviorally mirrored in the isolated sandbox, not byte-identical. Isolated strict TypeScript typecheck using globally available Node typings also PASS. This is not PG18 or the repository-wide TypeScript acceptance; full `npm run typecheck`, `npm run build`, browser and production DB restore checks **NOT RUN**.
- Original coupon quote 16/16 PASS at its older reference commit; latest-main integration requires retesting.
- Agent 09 M2 preview from previous branch 10 synthetic functional tests PASS. Sending remains OFF.
- Same-key replay after disabled offer is allowed for historical invoice evidence, while new claims are denied. As of this checkpoint, no production mutation, external messages, provider costs or conversion claims.

## Mandatory A00 integration gates / dependencies
1. A00 has an active `task/a00-g11-cp86-consent-059-20261111` candidate for authority locks. **Do NOT replace, renumber or merge** candidate 059 here; independent DB ledger review first.
2. Reserve later new forward-only schema with A00/Dealer Security. PG18 fresh and restored-copy migrations, composite shop FKs, FORCE RLS and least-privileged app grants, unique coupon code/key/invoice and append-only compensation indexes.
3. Wire the port into the **existing** invoice and return transaction; never start a nested checkout or independent coupon transaction. Cover simultaneous different-customer claims, archived customer, mid-transaction owner revocation, same-key replay, different-body conflict, partial/full returns, tax and exact-poisha allocation.
4. Production consent/WhatsApp/SMS still OFF until verified affirmative opt-in, authenticated STOP, official provider approval/signed webhook and legal review. User-entered phone or past purchase is not permission.
5. Perform exact combined SHA local native/PG18/browser tests, independent review, encrypted DB+media paired restore and A00 non-force merge/release gate. **HOLD** until evidence is complete.

## Slice status
G11-01 DONE (already live RI-03); G11-02/03/04/06 PARTIAL (non-sending preparatory code); remaining G11-05,07–15 OPEN. **1 DONE / 4 PARTIAL / 10 OPEN**. Ordinary POS must not depend on any G11 optional module.
