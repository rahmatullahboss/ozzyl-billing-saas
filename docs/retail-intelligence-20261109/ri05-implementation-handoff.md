# RI-05 Core COGS Implementation Handoff — 2026-11-10 (Bangladesh)

**Status:** `CORE_COGS_IMPLEMENTED_AWAITING_A00_ATOMIC_INTEGRATION` — NOT production ready.  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Exact base:** `ec30244a69794fbedfccc373ecf3734fb3487159`  
**Frozen ref:** `freeze/a00-ri02-ri03-latest-main-20261110`  
**Task ref:** `task/ri05-cogs-core-implementation-20261110`. Find final commit from task branch HEAD; no merge, deploy or schema change was made by RI05.

## Files and exports

| Source | Exports |
| --- | --- |
| `shared/cogs-exact.ts` | `cogsUnsigned`, `cogsPositive`, `cogsSafeMoney`, `cogsHalfUp`, `cogsQuantityBase`, `cogsVerifiedLineBase`, `cogsDistributeMinor` |
| `shared/cogs-contract.ts` | `CogsValuation`, `CogsSource`, `CogsCostSnapshot`, `CogsCompensation`, `CogsReplay`, `CogsDisposition`, unknown-cost reason types |
| `shared/cogs-wac.ts` | `cogsLegacyUnknownState`, `cogsValidateState`, `planCogsEvidence`, `planCogsPhysicalSale`, `planCogsDiscountedRevenue`, `assertCogsVersion`, `cogsWacRatio` |
| `shared/cogs-compensation.ts` | `planCogsCompensation`, `planCogsSupplierReturn`, `cogsReplayDecision` |
| `src/retail/cogs-atomic-contract.ts` | `CogsAtomicReceiptReader`, `CogsAtomicStockReader`, `CogsFutureAtomicWriter`, `requireCogsVerifiedEvidence` |
| `src/retail/cogs-preview-service.ts` | `buildCogsCostPreview`, `createCogsPreviewAdapter`, `CogsPreviewReadPort` |
| `tests/ri05-cogs-core.test.ts` | narrow non-DB developer tests; not independent QA |

All pure source paths are new. Existing order/return/purchase/refund/expense/cash/app/SQL/migration-manifest files were intentionally untouched. No UI or registered API route; read-only adapter is query-agnostic. No backend writes or autonomous jobs.

## Exact policy and rounding

1. **Unit:** Canonical integer base: PCS piece; KG/G gram; L/ML millilitre; M/CM millimetre. Use `shared/quantity-units.ts` authoritative conversion; reject incompatible dimensional conversion, precision loss or >1,000,000,000 base units.
2. **Money:** Canonical nonnegative integer *poisha strings*; BigInt for calculations, bound to `Number.MAX_SAFE_INTEGER` on monetary storage. Never float-multiply price or substitute editable `catalog_products` purchase cost as historical evidence.
3. **Receipt:** Verified **ACCEPTED** `purchase_receipt_lines` increases stock quantity and asset cost. PO drafts, quotation, payables, supplier payment and editable catalog unit-cost do **not** prove acquisition. Separately authenticated **OWNER-approved opening** evidence assigns a cost basis to the *already existing* stock, with **zero physical stock delta**, and only if its whole unknown baseline is covered. There is no automatic backfill.
4. **WAC:** `knownAssetMinor / onHandBaseUnits` is an *exact rational ratio*, not a rounded or truncated unit cost. At a physical stock exit of `q` units, `cost = halfUp(asset × q / onHand)`. Next asset = prior asset - cost; next stock = prior onHand - q. For simultaneous original lines of one product in one exit batch, calculate aggregate COGS **once**, sort by original invoice line ID, allocate using cumulative half-up of weighted quantities, including the deterministic 1-poisha remainder. A zero-cost **verified** receipt remains zero; an **unknown** receipt/opening never becomes zero by default.
5. **Timing:** Simple immediate checkout recognizes on original SALE stock exit. Tracked/deferred credit orders recognize only at their **physical handover stock exit** (`invoice_handover_lines` / SALE movement); reservation, subsequent payment/collection and unhanded cancellation do not create COGS. Each immutable partial-handover snapshot retains the **original invoice-line ID**, unique stock-exit/handover-line reference, cost, method/version, source-value version, verified source evidence and WAC before/after. Later same-invoice handovers are separate immutable source exits.
6. **Discount:** `planCogsDiscountedRevenue` proportionally allocates bill discount by original gross line amounts, stable original-line order, exact cumulative half-up; discounts change net revenue, **not original purchase cost**. Tax remains outside cost. Negative contribution is allowed and must not be coerced to zero. RI06 must independently validate discount/tax/report recognition and credit cutoff before exposing any margin.
7. **VOID/return:** Original cost is never recalculated from current WAC. Cumulative half-up against the *original stock-exit cost* subtracts prior physical reversals to give exact cost reversal on partial/full returns. Physically inspected returned pieces split into restockable and damaged: only restockable pieces increase on-hand and asset at the allocated *original cost*; damaged pieces become a separately planned loss, **never** saleable stock. Reserved/unhanded release has no physical or COGS delta. VOID with physical stock exit requires proof of ALL remaining physical stock returned (or separate approved loss treatment A00 must define). No duplicate reversal. Manual `RECORDED_ONLY` refunds and externally verified payout evidence only label the action: **none of these planners posts cash, bank, expense, supplier AP or accounting entries**.
8. **Supplier return:** Original accepted receipt cost yields a **supplier credit** by `planSupplierReturnCredit` and optional existing `planSupplierPaidReturnAllocation`. The physical inventory asset exit uses **CURRENT verified WAC** and may differ from that credit. This variance is **unposted** until A00 defines accounting policy. Reserved stock cannot be returned. Existing supplier refund receipt remains *recorded-only*; no cash/bank implication.
9. **Idempotency/optimistic concurrency:** Each product valuation includes monotonic `version`; planner rejects stale expected version. Caller must lock canonical products + event evidence, claim unique scoped (shop,kind,source-event) and hash, use `cogsReplayDecision` on a previously committed result, reject changed replay, sum prior reversal by original stock-exit ID, and atomically persist snapshot/valuation/audit/idempotency. In-memory pure planners **cannot provide database concurrency by themselves**.
10. **Coverage:** Legacy stock is explicit `unknownBaseUnits`; mixing new verified receipts with any unknown opening units keeps the whole product WAC `UNKNOWN`. Sale planner returns `costMinor:null` + `unknownCostReason` + no persistable next valuation, so no cost/asset mutation is authorized on unverifiable provenance. Preview denies non-owner before reading; no immutable complete source snapshot means `UNKNOWN`, never fabricated zero-cost or verified profit. Mixed lines make aggregate cost unavailable. No automatic background recomputation.

### Arithmetic evidence

- Accepted 10 PCS at 1,000 poisha + another 10 PCS at 3,000 poisha → 20 PCS, asset 4,000 poisha, exact WAC **200 poisha/PCS**. A 5 PCS stock exit → COGS **1,000 poisha**, remaining 15 PCS and 3,000 poisha asset.
- A 1-poisha asset over 2 PCS sold as two separate original lines in the **same batch** allocates 1 poisha to lexically first line, 0 to second. Allocation totals 1 poisha; neither line uses floating point.
- An original 4 PCS physical handover with 400-poisha COGS later returns 2 PCS: cost reversal 200 poisha; if 1 restockable/1 damaged, asset increases 100 poisha, damaged-loss proposal 100 poisha, stock increases by only 1 PCS. Separate 2 PCS unhanded reservation release adds 0 physical stock and 0 COGS.
- A cheaper source receipt with 2 PCS proportional supplier credit 200 poisha can have current-WAC asset exit 400 poisha. Treat `supplierCreditMinor=200` and `inventoryAssetExitMinor=400` separately; **do not** post 200 as COGS/expense and do not infer a bank payout.

## A00 — missing evidence and atomic-persistence integration BLOCKERS

**No dedicated COGS migration number reserved.** Current main contains canonical 031 Label and 032–039 Purchase/Paid Return; CP70/71 task 039/040 collision remains A00-owned. Do not silently take 040. Until reconciled, NONE of the interfaces may write events.

A00 must define a new forward-only, FORCE-RLS, shop-composite-FK persistence schema for (a) per-product `cost_valuations` with on-hand, unknown-base quantity, exact known asset, version, unit; (b) immutable purchase/opening source cost references with receipt or approval **version/hash**; (c) immutable per stock-exit / invoice-line cost snapshots, including UNKNOWN; (d) append-only compensation/supplier cost-exit events; (e) idempotency key + canonical request hash and unique physical-event/source-exit constraints. Apply grants for the nonowner `ozzyl_app` runtime only after tests. Compare catalog stock-on-hand with cost valuation inside the accepted transaction: A00 must define reconciliation when older non-valued stock exists. One receipt must **never be counted as physical stock twice** just because `planCogsEvidence` returns a stock delta: purchase route already changes `catalog_products.stock_on_hand`.

Required missing inputs and verification under locks: 
- Accepted receipt: true accepted `purchase_receipts` parent status/evidence and immutable `purchase_receipt_lines` ID, product, shop, base quantity, exact received cost, parent version/hash, correct pre/post stock snapshot, unique movement and payable source; invoice/return stock line must be linked to the SAME physical movement/transaction.
- Opening: an explicit durable, owner-approved historical opening evidence/decision with original physical count, exact value, actor, date/time, immutable source ID and version; existing catalog `cost_minor` alone is **NOT** sufficient. No such approved opening evidence is currently supplied by these pure modules.
- Sale: immutable original invoice-line product/unit/base-quantity, stock `SALE` movement and handover ID (if tracked), original invoice-line identity, source valuation version and unambiguous sold units, whether a legacy unvalued line is permitted to remain UNKNOWN.
- Return: original immutable sale exit, cumulative prior reversals across all return paths, real physical receipt and inspection, restockable-vs-damaged proof, reserved-unhanded quantity, VOID authorization, refund's **recorded-only** versus independently confirmed physical payout evidence. Physical returns and original refund/credit amounts remain distinct.
- Supplier paid return: immutable receipt/return link, paid/offset/receivable totals and original receipt valuation; **AP credit vs WAC asset exit variance** needs explicit future finance treatment, never a silent expense/receipt.
- Concurrent write: lock shop/membership and source invoice or PO, then sorted product rows; CAS `cost_valuations.version` while existing stock effect remains in the same `scopedTx`; persist snapshot(s), compensation, audit and idempotency result before commit. Reject hash/version mismatch, duplicate stock-exit and over-return; replay exact saved result. Future schema and unique keys enforce alternate-writer safety; pure tests are not DB evidence.

**Unknown-cost operations:** Never block existing valid billing merely to manufacture a cost; A00 must decide and verify an UNKNOWN immutable event/safe no-costing-path in one transaction. Until proven, planner deliberately returns no next known valuation. A00 owns reconciliation and independent PostgreSQL 18 RLS, concurrency, mixed legacy, release/restore tests; no fake profit or dashboard claim.

## Local self-tests and intentional limits

| Command (local task QA worktree; reused existing node_modules symlink) | Result |
| --- | --- |
| `./node_modules/.bin/tsx --test tests/ri05-cogs-core.test.ts` | focused tests PASS (see run logs / handoff response for exact count) |
| `./node_modules/.bin/tsc --noEmit` | PASS |
| `npm run build` (tsc, Vite and esbuild) | PASS, existing Vite large-chunk warning only |
| PostgreSQL 18/RLS, full backend/browser E2E, combined latest-main regression | **SKIP**: no database integration or A00-owned independent QA |
| Production migration, shared Docker, CI, merge/main, deployment | **NOT RUN** by explicit RI05 scope |

**Release gate:** independent A00 code review, dedicated reconciled schema, accepted original transaction hooks, version/idempotency/RLS tests, concurrency, complete finance and RI06 recognition decisions, production recovery gate. Current status remains `CORE_COGS_IMPLEMENTED_AWAITING_A00_ATOMIC_INTEGRATION`.
