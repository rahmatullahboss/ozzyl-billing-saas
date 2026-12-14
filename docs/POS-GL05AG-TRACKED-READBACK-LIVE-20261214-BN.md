# GL05AG — Tracked original readback SQL340 LIVE (2026-12-14)

Source and deployed OCI revision `405f0e1acc65614e6a7d8addb19abb25632a1665`. Image `ozzyl-billing:gl05ag-tracked-readback-20261214`.

- Canonical forward migration: SQL340 only, `g17_tracked_original_journal_readback(uuid,uuid)`, Owner/shop-authenticated, STABLE SECURITY DEFINER narrow readback, app FUNCTION EXECUTE true; generic app GL SELECT and INSERT false. Existing original tracked writer GL05AD not installed. Existing readback controller already capable of querying function when available.
- `env -u CI NODE_ENV=test node --import tsx scripts/gl05ag-tracked-readback-pg18-qa.mjs`: 326/326 PG18 fresh migrations and 0/326 replay, exact SQL checksum, owner/Cashier/anonymous/foreign shop/revoked auth, journal immutability, half-pair and unaudited synthetic invoices rejected; exact real Postgres-generated paired invoice/COGS receipt and audit recognized. All synthetic QA data on disposable PostgreSQL, no merchant write.
- `env -u CI NODE_ENV=test node --import tsx --test tests/gl05ae-tracked-journal-readback.test.ts tests/gl05af-partial-document-cost.test.ts`: 12/12 PASS.
- `npm run build`: TypeScript/Web/API PASS, preexisting zod annotation and chunk-size warnings not blocking.
- Guarded `node --import tsx scripts/gl05ag-tracked-readback-live-release.mjs preflight` -> GL05AG_PREFLIGHT_PASS (source allowlist, image inheritance/artifacts, live 325 SHA-locked schema, joined DB+media R2 backup younger than 12h, Compose and protected env).
- `GL05AG_OPERATOR_RELEASE=YES node --import tsx scripts/gl05ag-tracked-readback-live-release.mjs apply` -> GL05AG_LIVE_VERIFIED: 325→326, exact image healthy, unchanged PG container/host/environment, unchanged financial/stock row counts, anonymous Return/Restaurant 401, no rollback, prior GL05AF image retained.

Outstanding: actual merchant original tracked source, independent payment/asset evidence and canonical GL05AD posting, bounded Partial Return reversal journal writer, independent refund settlement. This release introduces no financial posting authority. Native Android package not rebuilt; authenticated merchant UAT not performed.
