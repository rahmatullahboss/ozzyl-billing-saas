# Agent D — exact PCS quarantine permanent disposal (2026-11-21)

Base: A00 combined `e845609e`, canonical 36-candidate source `fe67867b`; previous D quarantine, opening, multi-shelf and owner-triggered expiry already integrated. The parallel 37-candidate acceptance report is historical; do not enroll its alternate compatibility migrations.

## Implemented
- Original owner-authenticated quarantine route can permanently dispose only a specific ordinary PCS hold or original transfer receipt. Requires ACTIVE authority, actual quarantine location, exact revision, physical availability, evidence, non-overlapping source and capped quantity. Product and location locks serialize release/disposal, which share one origin consumption cap. No unknown-origin stock write, saleable stock disposal or special-custody bypass.
- Forward-only SQL extends existing immutable quarantine receipt with exactly one original DAMAGE stock movement link, no new stock or money ledger. Existing restricted NOLOGIN bill poster posts original canonical global/location reduction, requires corresponding original COGS sidecar quantity evidence, and commits atomically with receipt and replay. Revoke generic app execute and enforce restricted receipt writer. Existing cost policy marks damage cost unknown; response explicitly REVIEW_REQUIRED, moneyPosted=false. No invented cost or cash movement.
- Shared Web/Capacitor owner UI selects original held quantity (including expired hold), requires explicit irreversible disposal confirmation, verifies receipt and preserves same idempotency key/body for uncertain responses. Expiry remains unreleasable. History includes canonical stock movement ID.

## Exact new candidate — QA only, NOT_ADMITTED
`sql/candidates/g16_original_pcs_disposal_UNNUMBERED.sql`
SHA256 `d886d0fdf5e1ca5ada8e04711aafaca4b0c406884874ba92acb902ef050c3e49`.
Requires exact existing quarantine, original G16 stock and COGS authority plus canonical combined read/trigger dependencies. A00/Agent E must reconcile candidate ordering, review privileges and admit exact bytes independently; existing 36-file manifest and original 87 numbered migrations unchanged.

## Executed QA
- Fresh task-owned PostgreSQL 18 loopback 55004 and 55005, existing 87 numbered migrations plus all canonical 36 candidates installed from exact manifest; candidate appended only inside guarded disposable QA. Final 55005 run: `A00_COMBINED_DISPOSABLE_QA=YES A00_FINAL_COMBINED_QA=YES AGENT_D_QUARANTINE_QA=YES AGENT_D_DISPOSAL_QA=YES G16_QA_PORT=55005 node --import tsx scripts/agent-d-opening-http-pg18-qa.ts` — 17/17 groups PASS, including prior opening and quarantine, owner denial, wrong original source, stale revision, insufficient stock, concurrent exact replay, release/dispose race, actual original DAMAGE/local/COGS quantity match, transfer receipt origin and absent cost-sidecar evidence rollback. No financial loss cost claim. Both task containers stopped.
- `node scripts/g16-chromium-ui-qa.mjs`: 9/9 PASS (mocked desktop/mobile shared component, irreversible confirmation, incomplete receipt retry, prior owner/cashier scope).
- `npm run typecheck`: PASS prior to final read-only history field and QA extension. No native hardware or production acceptance inferred.
- Remaining explicit functional holds: approved loss cost valuation, actual cross-branch fulfillment, split a single line across claims, pharmacy/special pack supplier returns, broader historical transfer certification, unattended reservation expiry, combined independent security/admission/native/production gates. The A00 combined acceptance reports remain their own exact source scopes. No main merge, production deployment or numbered migration.
