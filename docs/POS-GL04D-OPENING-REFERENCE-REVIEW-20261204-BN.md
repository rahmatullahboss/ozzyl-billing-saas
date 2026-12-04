# GL-04D — revision-bound Owner reference review

Base Main `d83cdffab385903a3114e0de7d657dd3bad769e1` (2026-12-04). GL255 adds a tenant-scoped append-only reference review history, not financial posting or independent evidence verification.

- Existing GL254 draft, G17 cryptographic Owner session and fiscal/account revision checks reused. SQL copies exact saved line snapshot (source/account/amount/reference/side), date and revision, identifies actual Owner from session, timestamps on server. Current draft, fiscal and account revisions locked for new event. Prior revisions readable; no new reviews on stale revision. Exact UUID retry returns the immutable old receipt; changed payload/actor conflict. Corrections append, not rewrite.
- FORCE RLS, no direct generic app SELECT/INSERT/UPDATE/DELETE, restricted SECURITY DEFINER list/add, update/delete rejection trigger. Paginated history by requested revision (50 plus lookahead). No balance, approval flag or journal. Owner review means reference reviewed or correction required, never external proof verified.
- Existing shared React Opening Draft UI adds line selection, decision, bounded note, historical revision, history paging; exact server receipt required, retry retains same ID, unsaved edit hides review; previous snapshot retained on server. Reference metadata only; do not enter confidential information or upload source documents here. Actual independent custody/verification of external documents remains separate.
- Source versionCode 26; APK not yet built.

## Local QA
- Real PG18 disposable fixture, exact GL252–255 SQL and manifest tests: 6/6 PASS, zero skips. Includes concurrent same-ID replay, changed-payload conflict, stale draft, invalid line/forged flag, owner/cashier/foreign shop denial, prior revision history, FORCE RLS, zero direct app rights and immutable update rejection. Synthetic data, not live merchant evidence.
- Chromium 390px 6/6 PASS, receipt proof failure, same UUID retry, stored actor/history and local edit reset. TypeScript PASS.
- Remaining GL-04: external source documents independently verified, robust large historical inventory cohort, revision-bound review *eligibility* for future GL05 writer (no auto-approval).
