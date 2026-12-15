# GL05AJ — Original Tracked COGS source review LIVE verified

**2026-12-14** source and deployment SHA: `5a5e13b25d6ab75a202ff05cf73384be20fa8dca`, OCI image `ozzyl-billing:gl05aj-tracked-cost-source-20261214` healthy.

The Owner Return Cost source calculator no longer aliases legacy immediate Sale COGS booked journal into tracked order accounting. Only for tracked orders with signed matching SQL340 Invoice + COGS journal receipts, exact original physical Sale source and total cost, and no legacy collision can historical tracked Original Booked COGS be classified as read-only candidate. Incomplete, tampered, cross-kind or missing readback refuses the candidate. Never posts a journal, issues a refund or reconciles an asset/settlement.

Acceptance verified `tests/gl05aj-tracked-original-cost-source.test.ts`, GL05Q and GL05AI, focused **45/45** and **8/8**, browser 390px Chromium **4/4**, `npm run build` TS/Web/API PASS. Historic GL05AB tracked fixture corrected to source-kind appropriate SQL340 paired journal, not downgraded for compatibility. Non-blocking preexisting Rollup comments/large chunk warnings.

Preflight `node --import tsx scripts/gl05aj-tracked-cost-live-release.mjs preflight` returned `GL05AJ_PREFLIGHT_PASS` with exact prior GL05AI OCI source, sha256 build and 328 migration ledger, fresh paired encrypted DB/media restore marker under 12h, existing Postgres hash/env/Compose parity.

Apply `GL05AJ_OPERATOR_RELEASE=YES node --import tsx scripts/gl05aj-tracked-cost-live-release.mjs apply` returned `GL05AJ_LIVE_VERIFIED`. App healthy, previous PostgreSQL container unchanged, same environment/host mount configuration, same stock and finance counts, anonymous Return and Restaurant GET both 401, no rollback. No migration and no finance writes were done by release.

**Outstanding:** real authenticated merchant financial UAT; independent external bank/mobile/cash settlement evidence, chart/period consistency across partial Return transaction, compensation journal adjustment with replay/rollback, and actor-controlled posting workflow. Generic app still cannot execute private tracked original pair engine or raw journal INSERT.
