# GL-04D — revision-bound Owner reference review

Base Main `d83cdffab385903a3114e0de7d657dd3bad769e1` (2026-12-04). GL255 adds a tenant-scoped append-only reference review history, not financial posting or independent evidence verification.

- Existing GL254 draft, G17 cryptographic Owner session and fiscal/account revision checks reused. SQL copies exact saved line snapshot (source/account/amount/reference/side), date and revision, identifies actual Owner from session, timestamps on server. Current draft, fiscal and account revisions locked for new event. Prior revisions readable; no new reviews on stale revision. Exact UUID retry returns the immutable old receipt; changed payload/actor conflict. Corrections append, not rewrite.
- FORCE RLS, no direct generic app SELECT/INSERT/UPDATE/DELETE, restricted SECURITY DEFINER list/add, update/delete rejection trigger. Paginated history by requested revision (50 plus lookahead). No balance, approval flag or journal. Owner review means reference reviewed or correction required, never external proof verified.
- Existing shared React Opening Draft UI adds line selection, decision, bounded note, historical revision, history paging; exact server receipt required, retry retains same ID, unsaved edit hides review; previous snapshot retained on server. Reference metadata only; do not enter confidential information or upload source documents here. Actual independent custody/verification of external documents remains separate.
- Source versionCode 26; APK not yet built.

## Local QA
- Real PG18 disposable fixture, exact GL252–255 SQL and manifest tests: 6/6 PASS, zero skips. Includes concurrent same-ID replay, changed-payload conflict, stale draft, invalid line/forged flag, owner/cashier/foreign shop denial, prior revision history, FORCE RLS, zero direct app rights and immutable update rejection. Synthetic data, not live merchant evidence.
- Chromium 390px 6/6 PASS, receipt proof failure, same UUID retry, stored actor/history and local edit reset. TypeScript PASS.
- Remaining GL-04: actual external source document custody/independent verification, robust large historical inventory cohort, revision-bound review *eligibility* for future GL05 writer (no auto-approval).

## Production release receipt
- Main source `8822f8afb65f51e77a48066c54d96e7e74e202eb`; non-force push. Dockerfile.pilot TypeScript/Vite/API build PASS. Image `ozzyl-billing:gl04d-review-8822f8af-20261204`.
- GL255 migration SHA256 `dcf499fc0affdcd9bd61d3f1837fc592adac8c690ab7607c4b595e59334bfef9`. Existing owner-socket receipt lock and recovery guard reused by `scripts/gl04d-gl255-owner-socket-admission.mjs`. `GL255_ADMISSION_DRY_RUN_PASS` and `GL255_ADMISSION_PASS`: 240 prior immutable receipts, 241 after; new empty review table, FORCE RLS, no generic app direct table rights, same PostgreSQL container.
- `GL04D_REVIEW_IMAGE_DRY_RUN_PASS` and `GL04D_REVIEW_IMAGE_RELEASE_PASS`: only app image changed, prior 25 Compose overlays, existing recovery evidence verified, same PostgreSQL container, other Compose fields unchanged, public Storefront parity, anonymous review GET HTTP 401, app healthy. Guard `scripts/gl04d-review-image-only-release.mjs`, canonical override `ops/releases/gl04d-review-8822f8af.image.yml` matches stable `/data/pos/ozzyl-gl04d-review-8822f8af-release.yml`.
- Independent Docker inspect confirmed exact running source; `SOURCE_LEDGER_MATCH` 241/241 with no unknown/mismatch/pending. No production merchant review submitted or source document independently verified, no journal/financial write. Android source v26; last verified debug v22.
