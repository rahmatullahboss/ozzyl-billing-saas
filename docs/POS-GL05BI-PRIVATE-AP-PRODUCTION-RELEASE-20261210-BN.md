# GL-05BI — Verified Private Supplier AP Production Release

**2026-12-10 Asia/Dhaka.** The source-specific Supplier AP private engines were installed in Production with **NO normal application posting grant**.

## Exact source and release identity

- Engineering Main: `592998aa6ac1fed59b9f2125c478b4d16f115f66`; current feature builds on the verified COM01 SQL298 image `ozzyl-billing:com01-latest-activation-evidence-20261210`.
- New production image: `ozzyl-billing:gl05bi-private-ap-engines-20261210`, built with SOURCE_SHA exactly equal to the engineering Main commit. Existing image labels for COM01/GL05BD/G07/G08/G15 retained.
- Exact new canonical file: `299_gl_supplier_ap_private_cash_return_refund_engines.sql`, SHA256 `4dd56d89defab412a389df396ba95df7070fbf705663899688e0306a8de3cef9`.
- Preflight: **PASS**; 284 existing migration receipts, healthy app+PostgreSQL, 89 prior Compose overlays preserved, exact proposed image-only service diff, source SHA and SQL image hash match. Paired encrypted DB + private-media R2 restore marker available; age at preflight 5.38 hours. No Production mutation during preflight.
- Schema: **PASS**, canonical migration 284 → **285**, exactly one new receipt/hash matched; five private source/proof functions present and application EXECUTE denied. Existing Owner GRN/AP readback grant retained; FORCE RLS, generic journal INSERT/SELECT denied. Financial source/journal/audit/stock/drawer/mapping row counts unchanged, PostgreSQL container unchanged, no journal posting calls.
- Application: **PASS**, new image Healthy, `/api/ready` 200, exact previous environment and 89 Compose overlays retained, PostgreSQL container unchanged. Owner mapping and GRN/AP endpoints reject anonymous HTTP 401. Public dealer application remains OFF. No rollback was required. Read-only config and feature flags preserved.

## Independent live admission audit after deployment

Ran `node scripts/gl05aw-supplier-ap-journal-gate-readonly.mjs --live-readonly` on exact source. Exit **2**, expected **NO_GO**, schema 285, read-only/zero production writes. Bounded source observation: receipts **0**, payables **0**, recorded payments **0**, supplier returns **0**, all journals **0**, supplier/AP mapping revisions **0**; AP-named DB functions **10**. Report explicitly flags `PRIVATE_ENGINE_INSTALLED_NO_APP_POSTING_ADMISSION`. No scheme drift. Production bank disbursement or financial posting **NOT independently certified**.

## QA reuse (unchanged code)

Before merge, disposable PostgreSQL 18 with exact canonical **285/285 fresh/replay** PASS in GL05BF, GL05BG, GL05BH loss and gain scenarios. Source-locked paid/cash-drawer, AP offset, refund claim, WAC source and variance, idempotency, closed period, wrong mapping, invalid role/bearer, and distinct operational–GL recorded-only bank gap PASS. Updated GL05AW audit unit tests **7/7 PASS**. Full TypeScript/Web/API build PASS. Earlier unchanged GL Chart Chromium **14/14 PASS**. No cloud CI.

## Boundary and remaining obligations

**Production private infrastructure + guarded mapping UI: DEPLOYED. Financial GL05 posting: NO_GO.** Migration does not post a journal and no non-privileged app interface can execute candidate engines. Cash recorded clearing is not bank proof; RETURN_GAIN/LOSS classification needs accounting policy review. Live merchant AP receipt/mapping/bank evidence absent; signed merchant/Owner business acceptance and independently verified end-to-end AP–GL for real data remain unproven. Never generate invented Production source rows or mark a recorded bank payment verified. Resume posting admission only when evidence exists, with explicit separate review.
