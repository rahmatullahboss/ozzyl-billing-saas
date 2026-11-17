# A00 — Electronics + MUS combined source integration evidence (2026-11-17)

**Status: REVIEWABLE DRAFT — PRODUCTION NO-GO.**

## Exact source boundaries
- Combined working branch: `integration/a00-commerce-combined-source-20261117`.
- Merge parents: `integration/a00-non-electronics-final-20261116@f274f6e2` plus `integration/a00-electronics-mus-lineage-audit-20261117@2d043b9d`.
- The Electronics branch's older 087–092 SQL was **not edited in place**: six byte-identical candidate files are staged as 095–100 in the combined lineage. Applied database histories and production data were **not** changed.
- Existing first 72 canonical migrations remain in their original order. MUS 087–094 precedes six Electronics additions 095–100. Every migration must still pass site-by-site applied-ledger review before any upgrade.
- The original A00 audit and overlap guard continue to report the unmerged *source-branch* collision by design; that is not permission to apply the new combined lineage to any existing database.

## Executed evidence (isolated, synthetic, real PostgreSQL 18)

1. `npm run typecheck` — PASS.
2. `npm run build` — PASS (size warnings only).
3. `OZZYL_ELECTRONICS_DISPOSABLE_QA=YES node scripts/verify-electronics-disposable-pg18.mjs migration` — PASS, all 86 fresh migrations, exact checksum replay, FORCE RLS and restricted grants; container removed.
4. The same runner `serial` — PASS canonical PG18/Fastify exact-serial GRN/sale/handover/return; rerun after safety guard PASS.
5. `sms` — PASS isolated real PG18 outbox, due, dedupe and RLS; no provider sent.
6. `elec06` — **11/11 PASS** real PG18 + Chromium EMI/Invoice, including >1,000 plans and shop restrictions.
7. Six isolated native QA shards, fresh PG18 every run, complete read-only snapshot/restore against independent database, random restricted QA roles; all **1,298 PASS / 0 FAIL / 29 SKIP**:
   - 1: 216 PASS, 5 SKIP
   - 2: 193 PASS, 11 SKIP
   - 3: 217 PASS, 3 SKIP
   - 4: 252 PASS, 3 SKIP
   - 5 (two disjoint subsets due to execution timeout): 85 + 96 PASS, 2 + 2 SKIP
   - 6: 239 PASS, 3 SKIP.
8. Cross-module safety regression `tests/electronics-serial-domain.test.ts` and capability policy tests: **14 PASS**, 0 FAIL. This test now explicitly refuses a physical serial mismatch for multi-unit packs, mixed bundles and scale.

## Fixed integration regressions

- Resolved 19 source conflicts preserving MUS immutable unit snapshots, bundle and scale inputs, Serial/IMEI inputs, pharmacy original lot, returns, and the same canonical restricted checkout/payment/stock writers.
- Reconciled 087–100 manifests and migrated candidate names across disposable PG18 smoke tests.
- Updated R04 analytics QA to use the complete real COGS schema; no fabricated zero cost.
- G13 provisional evidence API remains safe-off: its standalone candidate schema is not part of this canonical release. Added explicit opt-in to its own QA test instead of silently changing 404 to 401.
- Isolated QA Mailpit only listens on localhost 55493/55494, is labeled, and gets removed. Real email/Resend is never called in QA.
- Restored schema fingerprint comparisons use deterministic bytewise C collation across different PostgreSQL 18 images. Fingerprint equality remains mandatory, not bypassed.
- Legacy session, cash-refund and SMS NOLOGIN RLS groups remain restricted; restored QA retains exact immutable ledger comparison.
- A serial-tracked SKU sold through a BOX/CARTON with factor >1, mixed bundle or scale now **fails closed before any serial movement**; supporting true physical per-piece serial selection across those workflows is **not completed**.
- Web serial selection is opt-in via `VITE_ELECTRONICS_SERIAL_ENABLED='true'` (legacy server activation still literal `OZZYL_ELECTRONICS_SERIAL_ENABLED='1'`); otherwise it does not render a broken 404 picker.

## Remaining release HOLD (do not claim complete)

1. **Per-shop persisted capability authority** (owner enrollment, immutable change audit and FORCE RLS) still must be independently implemented and tested. Global web/runtime flags are not equivalent to a durable shop entitlement.
2. **Serial + MUS multi-pack interoperability** is safe-off for factor >1; a full authoritative physical serial count, accurate handover and original return/refund needs a dedicated shared canonical writer.
3. **G10 downgrade / cash refund** complete restricted payout and combined serial exchange still need final PG18 reconciliation.
4. 29 skipped tests require documented ownership of specialized QA environments and independent release evidence; six native shard PASS results do not certify those SKIPs.
5. Physical Android/Capacitor barcode scanner, Bangladesh thermal printing/Bangla PDF, genuine external SMS provider callbacks and delivery, production backup/restore, and independent owner/security reviewer acceptance are unavailable here.
6. Other parallel branches and updated `main` may contain newly accepted code. A00 must rebase/review exact SHAs and rerun all gates before main.
7. NO main merge, production migration, live provider, SMS, financial posting or production deploy was performed.

**Disposition: candidate code ready for Draft PR and independent review; not safe to approve production rollout.**
