# Multi-Unit Selling — Foundation Verification / A00 Handoff (2026-11-15)

## Source

- Repository: `rahmatullahboss/ozzyl-billing-saas`
- Started from verified `main`: `b9e999a7657c2dee8281d1a82fe4a713bd851d58`
- Task branch: `task/complete-multi-unit-selling-20261115`
- Tested exact task commit: `c7a51b84a96db702f09e4b08f8826d3dfad57522`
- GitHub refs of test source were fetched at that commit, and four shared files including unchanged `quantity-units.ts`, plus three tests, were copied into an **isolated** local QA folder `/data/pos/ozzyl-unit-selling-qa-20261115`. This is NOT a checkout of running production, and shared user WIP was not overwritten.

## Scope of implementation

- Pure `shared/selling-units.ts`: exact multi-UOM factor/price/wholesale quote, hierarchy and input rejection; no production API/db integration.
- Pure `shared/physical-pack-allocations.ts`: conservation-preserving sealed open/repack plan; refuses reclassification while existing reservation allocation is unknown.
- Pure `shared/mixed-bundle-quote.ts`: mixed component recipe/base deductions, price total and sorted product lock plan; no financial posting.
- `tests/selling-units.test.ts`, `tests/physical-pack-allocations.test.ts`, `tests/mixed-bundle-quote.test.ts`.

## Targeted LOCAL tests

```sh
cd /data/pos/ozzyl-unit-selling-qa-20261115
/data/pos/ozzyl-billing-saas/node_modules/.bin/tsx --test \
  tests/selling-units.test.ts \
  tests/physical-pack-allocations.test.ts \
  tests/mixed-bundle-quote.test.ts
```
**PASS 12 / FAIL 0 / SKIP 0** at tested commit `c7a51b84a96db702f09e4b08f8826d3dfad57522`.

```sh
/data/pos/ozzyl-billing-saas/node_modules/.bin/tsc --noEmit \
  --module nodenext --moduleResolution nodenext --target es2022 \
  --strict --skipLibCheck --types node \
  --typeRoots /data/pos/ozzyl-billing-saas/node_modules/@types \
  shared/quantity-units.ts shared/selling-units.ts \
  shared/physical-pack-allocations.ts shared/mixed-bundle-quote.ts \
  tests/selling-units.test.ts tests/physical-pack-allocations.test.ts \
  tests/mixed-bundle-quote.test.ts
```
**PASS (exit 0, no diagnostic)**. This is a scoped typecheck, not full-app typecheck.

## Explicit SKIP/HOLD

- Full-app TypeScript, API, PostgreSQL/tenant RLS, migration apply/replay, real cash/stock/invoice, browser/WebView, scanner hardware, pharmacy FEFO and production release smoke: **NOT RUN**. Pure contracts do not touch those surfaces yet. They become mandatory when integrated by MUS-01..04.
- No migration, finance writer, catalog CRUD, browser selling-unit selection, service route, stock event, or production feature switch added by this foundation. The presence of a helper is **not proof that an end-user selling mode works**.
- No production backup test was requested/performed for this source-only branch. Production deployment not attempted.
- During verification the task branch was 7 commits ahead and 1 commit behind latest `main`, with merge base `b9e999a7657c2dee8281d1a82fe4a713bd851d58`. A00 **must** reconcile latest remote main and obtain exact combined-SHA QA before any integration.

## Implementation tracking

- GitHub #36 MUS-01 — catalog/schema
- GitHub #37 MUS-02 — checkout/scanner/return
- GitHub #38 MUS-03 — sealed packs/bundle
- GitHub #39 MUS-04 — scale/pharmacy/supplier/alerts

**A00 handoff:** Master contract: `docs/commerce/MULTI-UNIT-SELLING-MASTER-20261115-BN.md`. Pure helpers may be reviewed/integrated first only if dependency compatibility is confirmed. Keep all retail physical-stock and money mutations server authoritative, and preserve old invoices/discounts/commissions. **Do not report full Multi-Unit Selling as complete or deployed.**
