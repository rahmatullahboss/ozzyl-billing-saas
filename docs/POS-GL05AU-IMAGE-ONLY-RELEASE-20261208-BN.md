# GL-05AU — OFF-01 preserving Owner GRN/AP image-only release

**Date:** 2026-12-08  
**State at creation:** STAGED / NOT DEPLOYED.  
**Reviewed runtime Main SHA:** `b2a40865c8b50ce938987a33aa6ec12bb8be2aee`.  
**Current Production before cutover:** `ozzyl-billing:off01-g15-shop-optin-20261208` (healthy; original image revision `3f631b59a8306d7c8d23ae3fbb28c9a14ed33ca1`).  
**Candidate:** `ozzyl-billing:gl05au-owner-grn-ap-readonly-20261208`.

## Scope

GL-05AU Owner-only read-only `purchaseReceiptApSourceScope` joins original Purchase Receipt, receipt line, exact physical PURCHASE/COGS source and Supplier Payable under the existing `REPEATABLE READ READ ONLY` Owner Inventory Asset report. It is separate from and preserves live GL-05AV recorded settlement / return allocation evidence. No new numbered migration, account/writer, stock, supplier payment, invoice, journal, cash/bank transaction or permission is created.

## Verification used

- Source projection 4/4 unit PASS.
- Full 271-file PostgreSQL 18 canonical migration fresh apply and second no-op replay PASS. Synthetic authenticated Owner/Cashier/foreign shop/revoked Owner Fastify HTTP tests PASS. Physical GRN/COGS→AP linked and unmatched physical/missing payable contradiction cases PASS. The synthetic historic valuation event was backdated **only in disposable QA** to exercise an as-of cutoff; no live accounting evidence changed. Test source `scripts/gl05au-canonical-owner-http-pg18-qa.mjs`.
- Owner UI 390px & 1280px Chromium, including all 10 GL-05AV regression tests and 12 GL-05AU scenarios **22/22 PASS**. Focused strict TypeScript PASS; API esbuild and complete Web Vite G07/G08-ON bundles PASS. No claim of full monorepo TypeScript.
- Candidate image built network-disabled, based on **current OFF01 live image**, copying only `dist/server` and `dist/web`; no runtime dependency reinstall, SQL migration copy or data operation. Compilation/runtime syntax and GL-05AU + GL-05AV bundled source symbols PASS. Labels declare both G07/G08 and GL-05AV/GL-05AU/OFF01 true.
- Guarded read-only preflight `GL05AU_SCOPED_APP_ONLY_PREFLIGHT_PASS`: **75 inherited Compose overlays**; only app image changes, all runtime env identical; PostgreSQL 18 container healthy, **271** migration receipts, G07/G08 ALL_SHOPS and G12/G15 shop opt-in unchanged, COM02 public registration remains OFF. `/data` capacity above release floor.
- Rollback target is exact previous OFF01 healthy image. Release script requires explicit `GL05AU_IMAGE_RELEASE=YES` and reruns fresh preflight before touching app. Replaces only the app service, verifies health, DB identity, env, API anonymous denial, public features, then reports result; on failure it attempts guarded app-only rollback. No DB rollback is required.

## Operational custody

Worktree: `/data/pos/pos-gl05au-release-20261208` — keep it while its Compose override is active.

```sh
node scripts/gl05au-live-image-preflight.mjs
GL05AU_IMAGE_RELEASE=YES node scripts/gl05au-live-image-deploy.mjs
```

**Outstanding limitations:** Production Owner account acceptance is not simulated by synthetic Owner QA; vendor invoices, external bank payment, refund receipts and GL journal source coverage are not certified. The read-only review never permits journal posting or autonomous supplier payment. Any later release must inherit current OFF01 Owner opt-in and G07/G08 defaults instead of reverting to older pilot mode.
