# GL-05CE — Supplier AP isolated financial acceptance and live NO-GO proof

**Date:** 2026-12-12

**Classification:** **ISOLATED FINANCE ENGINE ACCEPTANCE PASS / PRODUCTION FINANCIAL POSTING NO-GO**.

This milestone closes the technical QA gap between tested private journal primitives and their actual business financial admission. Four independently disposable local PostgreSQL 18 containers run source-locked cash, supplier return, and refund variance loss/gain journal integration suites. An *independent* Production Supplier AP gate is then read through existing GL05CD without changes to any Production financial records or app image.

## Verified command

```sh
OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare NODE_ENV=test \
  node scripts/gl05ce-supplier-ap-isolated-acceptance.mjs --isolated-plus-live-readonly
```

The script is locked to local Linux host `pcare` with test environment; refuses DB connection environment variables (including `DATABASE_URL`, `DATABASE_OWNER_URL`, `PGHOST`, `PGPORT`, dealer DB URLs). Isolated scripts use `docker run --rm --pull=never postgres:18` with random containers, random ephemeral localhost ports and random QA credentials; each harness destroys its own test container. It validates exact named acceptance markers and 299/299 apply + no-op migration replay from every independent run. It rejects missing markers, nonzero test exit, malformed live gate and Production container/image drift.

The Production step calls only `scripts/gl05cd-supplier-ap-acceptance-handoff.mjs --live-readonly` and demands its explicit **NO-GO/exit 2**. On success it emits JSON `technicalQaStatus:'ISOLATED_FINANCE_ACCEPTANCE_PASS'`, `financeGoLiveStatus:'NO_GO_EXTERNAL_EVIDENCE'`, `canPostJournal:false`, `productionWrites:0`, `productionRuntimeUnchanged:true`. Overall exit code **2** intentionally means the *finance go-live is still blocked*, not that technical QA failed.

## Actual executed results (2026-12-12)

| Acceptance suite | Actual result |
|---|---|
| Isolated Original GRN + Supplier Cash Journal and concurrent replay/denied grants | **PASS** |
| Isolated Supplier Return, AP offset, receivable allocation, WAC variance and replay | **PASS** |
| Isolated Supplier Refund Reconciliation with **loss** carrying cost variance | **PASS** |
| Isolated Supplier Refund Reconciliation with **gain** carrying cost variance | **PASS** |
| Canonical PG18 migrations on each independent disposable DB | **299/299 apply + 299/299 replay PASS** |
| Negative source/snapshot/audit tests (including fabricated optimistic approval) | **27/27 PASS** |
| Production app before/after snapshot | **UNCHANGED** |
| Live source audit/checksum | **299/299 verified; read-only PASS** |
| Production receipts, payables, supplier recorded payments, valid AP mapping shops | **0 / 0 / 0 / 0** |
| Production financial posting admission | **NO-GO / expected exit 2** |
| Production write operations | **0** |

The exact running Production image at acceptance was `ozzyl-billing:gl05cb-payment-evidence-20261212` source `654e5b815b096b7fa9e04fcc8bac2211460fd78b`. Its app and PostgreSQL containers were Healthy before/after, with identical instance IDs and running image. The Production database retains 299 canonical migrations. This task has **no new numbered SQL migration, no app redeploy, no journal role grant**.

## External evidence required before independent finance approval

1. Authentic merchant Supplier Purchase Receipt + matching payable and documented inventory/cost/supplier origin.
2. Correct current `SUPPLIER_AP_PAYABLE` LIABILITY account mapping with separately recorded independent accountant approval, not merely Owner-selected configuration.
3. Source-locked journal receipt/audit and balances reconciled to genuine merchant records (including partial payments, returns, credit note and refund receivable).
4. Externally verified bank/mobile statement or signed cash-handover record for each claimed settlement. Manual POS `recorded_only` entries are **not bank verification**.
5. Separate security + release review of fiscal periods, FORCE RLS, tenant isolation, signer/actor rights, no generic app journal grants, paired encrypted DB + private media restore and rollback before a specifically approved source-locked posting release.

**Nothing in the isolated QA or handoff changes those approvals to true.** Do not synthesize merchant evidence, enable a generic financial writer, or reclassify a merely recorded bank payment as settled. Once real evidence is present, an independent accounting reviewer must evaluate it before any Production financial admission.

## Subsequent canonical schema update (2026-12-12)

The 299 migration counts and GL05CB live image above are **historical results from this original acceptance run**, not today's latest live state. After the independently deployed OPS04 migration, Production reached **300/300 verified** canonical migration receipts with the source-pinned `ozzyl-billing:ops04-primary-medicine-20261212` runtime; subsequently it advanced again to **301/301 verified** and healthy `ozzyl-billing:ops04-medicine-revisions-20261212`. See [GL05CF schema-evolution gate regression fix](POS-GL05CF-SUPPLIER-AP-SCHEMA-EVOLUTION-GATE-20261212-BN.md) for the latest 301-migration isolated QA, 27/27 tests and unchanged AP financial posting NO-GO. GL05CE gates no longer hard-code 299; the original historical evidence above remains reproducible as recorded.
