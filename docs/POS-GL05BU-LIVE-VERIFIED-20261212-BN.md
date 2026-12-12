# GL-05BU — Production app-only release: independently verified LIVE

**Date:** 2026-12-12. **Source:** `c7deb8b96c36ce54b24b1c83d42e650e56ea93a7` on isolated release branch. **GitHub Main functional implementation:** `56980afd88771d677b43b1c80a0504751652f781` (GL05BT).

## Guarded deployment result

`GL05BU_CONTROLLED_REBASELINE_PREFLIGHT_PASS` on exact live parent `ozzyl-billing:ops04-pharmacy-readiness-20261212` pinned to `4a3c3053f512f583b388e9af3e80321497e361d2`. Parent PostgreSQL Compose hash matched, existing historical app Compose hash could not be reconstructed, therefore the approved app-only **runtime-parity overlay** was used instead. All 29 runtime environment overrides were referenced symbolically, with no literal credentials in overlay. Existing security controls, localhost-only port, network and mounted private media were preserved. Prior encrypted R2 DB+media backup, checksum and isolated restore marker verified at `2026-12-12T03:25:01.899Z`. Canonical SQL300 SHA and schema **299** matched.

**Actual cutover returned `GL05BU_APP_ONLY_RELEASE_PASS`**, image `ozzyl-billing:gl05bu-ap-source-integrity-20261212`, source label `c7deb8b96c36ce54b24b1c83d42e650e56ea93a7`.

Independent post-cutover verification:
- Docker app image exactly GL05BU, health **healthy**; PostgreSQL health **healthy** and original PostgreSQL container preserved.
- HTTP `/api/ready` **200**.
- Anonymous Owner `/accounting/supplier-ap-source-integrity` **401**, existing mapping API **401**; thus no bypass of Owner-only authentication.
- Active Web bundle includes `Check Receipt–Payable Integrity` action.
- Schema migrations remain **299**; Production supplier Receipt **0**, Payable **0**, GL Journal **0** and app generic journal INSERT grant **false**.
- Independent latest-Main `GL05AW` audit read-only on Production: **299/299 canonical migration filename + SHA256 receipts match**, `status:NO_GO`, no journal/bank/merchant approval. Expected exit code **2** on NO_GO; no false schema drift.
- Original full pinned-source QA: TypeScript and Web/API production build PASS using existing inventory Web flags; Fiscal Chromium **12/12 PASS**, GL05BT unit **6/6 PASS**.
- No DB migration or financial/source table changes by the application release; no rollback required.

## Operational behavior and boundary

Owner Accounting → Supplier AP readiness → **Check Receipt–Payable Integrity** now scans a bounded, actual shop-local 0–100 recorded Receipt/Payable cohort. It returns exact source linkage/amount conflicts or explicit incompleteness at 101+, not a bank settlement proof or financial-accounting approval. All financial posting permissions remain **OFF**. No actual live Supplier AP data were fabricated.

**Full Supplier AP accounting go-live remains NO-GO** until the business has real purchase receipts/payables, an independently reviewed current mapping and signed external bank/cash settlement proof. This release **completes the GL05BT/GL05BU code, Main integration and live read-only capability**, not full financial posting.

Rollback history and release mechanics are recorded in the guarded script, and private overlay/rollback files were written under `/data/pos/ozzyl-billing-production/`. The historical Compose app hash is still not recovered; do not reuse this fixed-parent script on a later live image without new runtime-parity checks.
