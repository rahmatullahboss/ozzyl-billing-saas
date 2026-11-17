# A00 — Electronics + Non-Electronics Real Merge Blockers (2026-11-17)

Repo: `rahmatullahboss/ozzyl-billing-saas`.

**Both agent branches were independently source-integrated. Their combined release
is NOT integrated or QA-certified.** Base SHA shared by both:
`58977612f274a9f42e10a4d84e90714545a99ad2`.

## Reviewed source tips and exact branches

- Electronics source: `integration/a00-electronics-mus-lineage-audit-20261117`
  (stacked audit PR #65, parent Electronics PR #64).
- Non-electronics agent: `integration/a00-non-electronics-final-20261116@bf1e44c5`.
- Non-electronics source contains MUS, G10, pharmacy, G11/12/13, G15, G16
  pure contract and free global Invoice Maker; **does not include Electronics**.
- Existing main is source-only and ends historical SQL at 086.
- Dry-run merge was performed in **separate disposable A00 worktree** and
  immediately aborted; no untested merge commit, main mutation, SQL application
  or live provider activity.

## Source overlap and merge-risk report

`node scripts/a00-crossmodule-overlap-gate.mjs` uses only `git diff` and
`git merge-base` read-only. Result of the current source snapshots:

| Measure | Value |
| --- | ---: |
| Non-Electronics changed paths | 268 |
| Electronics changed paths | 141 |
| Changed paths touched by BOTH | **23** |
| Critical authoring paths requiring domain review | **11** |
| Files with actual content conflicts in attempted Git merge | **19** |
| Human-review content-conflict blocks | **37** |
| Unresolved distinct migration-number collisions | **6 (087–092)** |

**Overlap is not the same as actual Git conflict.** The 11 critical shared paths:

1. `src/migration-manifest.ts` — A00 only, immutable numeric identity and checksum.
2. `src/app.ts` — canonical bill validation, finance error semantics, route
   registration, store/tenant gates for both MUS and Serial/EMI.
3. `src/order-delivery-repository.ts` — one source of invoice, selected MUS
   selling-unit snapshot, serial allocations, bundle/scale, same-transaction
   stock and finance postings.
4. `src/order-delivery-routes.ts` — preserve idempotency, serial reservation,
   restricted member rights and normalized unit snapshots.
5. `src/order-delivery-schema.ts` — accept exact unit ID, version, bundle
   snapshot **and** serial/release-serial arrays; fail closed when inconsistent.
6. `src/retail/purchase-schema.ts` — one supplier GRN writer, original
   pharmacy batch/custody AND product-scoped Serial/IMEI evidence.
7. `web/BillingWorkspace.tsx` — preserve MUS unit/wholesale selector AND
   SerialSelection; do not drop either from row contract or callback props.
8. `web/TrackedCheckout.tsx` — preserve unit/bundle validation AND
   EMI deposit/plan option without generating a second invoice.
9. `web/main.tsx` — preserve lazy modules G11/G12/G13/RI and Electronics
   modules; combine unit quoting, serial selections and EMI links safely.
10. `web/retail/PartialReturnDialog.tsx` — original pharmacy quarantine
    guard and serial-specific return/release evidence must both survive.
11. `web/retail/SupplierPurchases.tsx` — original lot provenance AND serial
    assignment must have independent validations in one GRN transaction.

Additional overlaps requiring review: `src/retail/purchase-routes.ts`,
`src/order-partial-return-repository.ts`,
`src/commerce/exchange-canonical-writer-ports.ts`,
`src/commerce/exchange-preflight.ts`, `web/order-delivery-api.ts`,
`shared/order-delivery-contract.ts` and six historical regression-runner
files. Do not choose ours/theirs blindly; both source branches have valid
independent features and neither owns the entire canonical financial writer.

## Required A00 integration order

1. Read-only scan *all relevant applied* `schema_migrations` ledgers.
   Do not infer every other pilot/QA copy from production's 72-entry ledger.
2. Approve the single forward-only migration lineage with independent reviewer
   and namespace reservations before combining SQL. Possible MUS 087–094,
   Electronics 095–100 is **conditional only**, not approval.
3. Design/implement persisted opt-in capability authority with audited owner
   mutation, revocation and FORCE RLS.
4. Combine backend writers in the explicit order: request schema, canonical
   immutable checkout snapshot, order/stock writer, purchase GRN, partial
   return, shared sale/payment routes and finally feature flags. Keep existing
   line-scoped idempotency/lock order and negative tests.
5. Integrate typed React/Capacitor callbacks after backend contracts. Legacy
   single-shop behavior must remain unchanged with features default OFF.
6. Add a **combined** real-PG18 integration test on the same final SHA:
   multi-unit box -> serial exact-unit GRN -> quote -> payment/EMI ->
   partial delivery -> serial-specific return -> refund and pharmacy lot
   quarantine, including cross-shop and concurrent retry cases.
7. Reconcile existing G10 downgrade/physical refund only through canonical
   restricted payout writer; no duplicate refund or stock engine.
8. Run all six native shards, Android emulator and genuine Chrome on one
   exact SHA; independent RLS/finance/backup/restore/security review.
9. Only after all independent release gates pass, approve a normal PR merge
   and production rollout. No live provider or SMS until separately approved.

## Executable guard

- `node scripts/a00-crossmodule-overlap-gate.mjs` — read-only JSON risks.
- `node scripts/a00-crossmodule-overlap-gate.mjs --strict` — deliberately
  exits **2** on the current critical overlap, so it cannot be mistaken for GO.
- `node scripts/a00-audit-electronics-mus-namespace.mjs --strict` — also exits
  **2** on the six SQL namespace collisions.
- `node --test tests/a00-crossmodule-overlap-gate.test.mjs tests/a00-electronics-mus-namespace-audit.test.mjs`
  — **9/9 PASS** on these audit guards. This does not execute application
  integration or database migrations.

## Present verdict

**NO-GO**: cross-module source merge, migration implementation, persisted
shop capability controls and full combined QA have not been completed.
The 19-file textual conflict was intentionally rolled back from the
temporary integration worktree rather than misreported as a successful merge.
