# GL-05T — Exact Return Document ↔ Original SALE linkage (read-only)

**Date:** 2026-12-06 (Asia/Dhaka). **Feature source:** `c1e7bbd32fd224a9dfa22b3f9f44e156ea4aab30`. **Branch:** `task/gl05t-exact-return-document-linkage-20261206`.

## Scope and failure mode addressed

Continue the current GL05Q/GL05R/GL05S Owner-only Return original COGS evidence review. Prior source counted **every** `refund_records` financial event together with `invoice_order_partial_returns` and `invoice_order_returns`, and compared that sum to **physical Return movement documents**. A legitimate partial Return with one refund-money record therefore appeared as two physical documents, with only one restock, and was unnecessarily marked incomplete. Full tracked returns also had no full-document ID or conservative unique original-SALE fallback for a RETURN stock movement without `reverses_id`.

GL05T does not treat a refund as physical proof. It separates total financial+return records from the **physical return document count** while preserving the original Owner view and no-store read-only endpoint:

- Legacy `REFUND` movement: document class `LEGACY_REFUND`, only standalone non-partial refund record (no same-invoice full return), with existing original `reverses_id` evidence. Financial refund itself cannot certify physical restock.
- `RETURN` movement with `order_partial_return_id`: class `PARTIAL`, exact partial-return document and matching inspected/restockable line, with same shop/invoice/line and `restocked_pieces=delta_pieces`.
- `RETURN` movement with `order_return_id`: class `FULL`, exact full-return document and line, matching shop/invoice and physical-restocked quantity. A **conservative optional original SALE ID** is discovered only if the same invoice line and product have *exactly one* SALE movement, and that SALE's location and negative quantity exactly match the physical restored amount; duplicate/partial split sales cannot be silently resolved.
- Financial `refund_records` are still disclosed in the total, but those attached to a partial or full Return are **not counted again as physical documents**. Physical document expectation is `fullDocuments + partialDocuments + standalone legacyRefundDocuments`. Any mismatched class, count, missing doc, missing source, inconsistent quantity, original booked cost, location/batch/serial custody or audit **BLOCKS**. The full tracked case also retains GL05R's independent full-custody blocker pending remaining financial reconciliation.
- Existing six custody counters (G16 location, pharmacy batch, serial unit pairing) remain enforced as in GL05S. No new PII or individual serial IDs are returned; Owner UI shows total record count and physical document count separately.
- No SQL migration, table change, privilege grant, new API write, normal-app GL EXECUTE, merchant financial posting, money adjustment, hidden approval or new independent ledger. The source can only be an **uncertified** candidate; `canPostJournal=false`.

## Local verified QA

- **15/15 targeted GL05Q–GL05T unit tests PASS**, including GL05T partial-with-refund (2 total records but 1 physical document), full-paid return+refund (also 1 physical document but still BLOCKED), mismatched document kind and physical count, duplicated movement/cost evidence, missing/malformed original custody.
- Reused **actual PostgreSQL18 schema SQL** through GL05S read-only prepared-statement parse/plan under restricted `ozzyl_app`: **4/4 PASS**, no row modification. Existing source-only deterministic fake UUIDs exercise SQL shape, **not actual merchant-level positive acceptance**.
- Exact-source `Dockerfile.pilot` image `ozzyl-billing:gl05t-return-link-c1e7bbd3-20261206` with OCI revision `c1e7bbd32fd224a9dfa22b3f9f44e156ea4aab30`: **PASS** (TypeScript, Vite/React and Fastify API esbuild).
- No migration replay, full regression battery, Android native rebuild, live merchant data change or local backup triggered by this implementation.

## Remaining

Authenticated real merchant full/partial return history and money reconciliation, source-specific receipt digest, serial/lot disposal and cross-branch transfer, compensation/period rules, and an immutable idempotent COGS reversal with inventory asset account audit remain OPEN. A successful GL05T **source read** is not financial posting acceptance.

## Verified Production release — December 6, 2026

- **Exact feature source:** `c1e7bbd32fd224a9dfa22b3f9f44e156ea4aab30`; Docker image `ozzyl-billing:gl05t-return-link-c1e7bbd3-20261206`. Docker OCI revision label matches and running `ozzyl-billing-app-1` inspected **healthy**.
- **Guarded acceptance:** `GL05T_RETURN_LINK_IMAGE_DRY_RUN_PASS`, then `GL05T_RETURN_LINK_IMAGE_RELEASE_PASS`, then repeated dry-run `alreadyLive=true`, `productionChanged=false`.
- **No data schema or operator-credential change:** same PostgreSQL container; migration hash receipts **259/259**, no SQL274; **52 existing Compose overlays** preserved (53 after release); code-only app image change. Existing paired backup/recovery-readiness guard PASS. Old GL05S image remains available for rollback.
- **Smoke:** API readiness and app health **PASS**, Storefront public read parity **PASS**, anonymous GET of Owner-only Return source endpoint **HTTP401**. No authenticated real merchant return evidence or inventory money posting was performed.
- **Reproducibility:** `scripts/gl05t-return-document-image-only-release.mjs`, `ops/releases/gl05t-return-link-c1e7bbd3.image.yml`, protected VPS `/data/pos/ozzyl-gl05t-return-link-c1e7bbd3-release.yml`.
- **Financial boundary unchanged:** source remains an uncertified review, `refundMoneyReconciled=false`, `canPostJournal=false`, original journal/receipt digest and Inventory Asset closing not certified. `ozzyl_app` was not granted new posting privileges.
