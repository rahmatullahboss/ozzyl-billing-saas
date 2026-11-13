# Ozzyl Billing — Agent 09-M / G11 Customer Marketing (13 Nov 2026)

**Branch:** `agent/09m-campaigns-20261113`
**Base:** cached `origin/main` `ffe6eeec4` (do not merge stale branches blindly).
**Scope:** G11 Issue #12, RI03 segments, RI07 consent, Coupon 065 (read-only dependency; **no financial writer**).

## Implemented in this branch

- Existing Owner customer campaign composer extended for product / seasonal offer selection, SMS and WhatsApp Business **planning**. Email remains M2 preview-only; Birthday can preview but is blocked from durable save until independently verified birthday proof is implemented.
- Existing `/g11/campaigns/preview` remains count-only. WhatsApp preview is allowed with **zero eligible** when independently verified consent and channel identity are unavailable. Never export recipients or phone numbers.
- Owner-only `GET/POST /api/shops/:shopId/g11/campaigns/drafts`, strict schema, CSRF, per-shop membership recheck, rate limit and unique request-key/payload fingerprint; persistent **DRAFT** only, `kill_switch=true`, `sendingEnabled=false`, `providerConfigured=false`. Saved draft list in UI. Returns fail-closed 503 if A00 migration/writer is absent.
- Independent `G11_MARKETING_WRITER_DATABASE_URL` pool with role/target validation; no credentials fallback to POS application, schema-owner, Finance or coupon writer.
- `shared/g11-campaign-operations.ts`: recipient eligibility contract (verified customer action only), contact verification, STOP precedence, scheduling window, exact poisha budget reservation rules, independent test adapter, disabled official provider adapter and non-fabricated analytics aggregation.
- `shared/g11-provider-webhooks.ts`: Meta WhatsApp Business `X-Hub-Signature-256` raw body verification, optional provider-specific timestamp-bound SMS HMAC, provider-account/message binding, fail-closed provider activation checks.
- `shared/g11-synthetic-queue.ts`: **test-only**, in-memory parallel duplicate dispatch, synthetic queue, caps, time-window, STOP, revoked consent and failure containment. It cannot dispatch real messages or run in production.
- **Unnumbered A00 candidate** `sql/candidates/agent09m_g11_marketing_campaigns.sql`: DRAFT campaigns, queue jobs, immutable delivery/suppression/webhook evidence, FORCED tenant RLS and independent NOLOGIN writer. It widens RI07 consent channel constraint *only if applied later in an approved forward-only migration*. Not in canonical migration manifest and **NOT deployed**.

## Measured acceptance (only where actually executed)

- New domain and HTTP tests: `14+7+4+10 = 35/35 PASS` (execution core, Owner draft API, signed webhooks, synthetic queue).
- Existing M2/G11 route and draft regressions: `28/28 PASS` after updating obsolete WhatsApp-draft-only expectation; still forbids personal WhatsApp, forged provider auth, recipient exports, cross-shop and activation.
- Disposable PostgreSQL **18**: applied canonical **61 migrations** and unnumbered marketing SQL candidate to a *fresh isolated Docker DB*; RLS FORCE on five marketing tables, independent role, prohibited `ozzyl_app` inserts, two shop isolation, Owner draft-only and fake scheduling blocked: **PASS**.
- Disposable PG18 runtime with actual `src/g11-campaign-store.ts`/isolated writer: safe draft save, list/read, idempotent same-key replay, changed-payload 409, wrong owner 403 and absent dedicated writer 503: **PASS**.
- `npm run build` (TypeScript + Vite + esbuild): **PASS**. Latest separate `npm run typecheck`: **PASS**.
- Chromium `browser-tests/g11-campaign-draft.config.ts`: **6/6 PASS**, including 390px test-only save/list; no outbound provider calls.
- Unfiltered repository-wide `npm test`: **717 PASS / 5 FAIL / 34 SKIP (756 tests)**. The five failures involve existing auth-control writer not configured, customer API environment 500 and migration-029 namespace collision. Do **NOT** report the full suite green. No assertions were skipped or weakened to conceal these failures.

## Mandatory follow-up before real production Marketing

1. **A00 release owner** reserves a new forward-only migration number after current 065 and audits SQL candidate + independent writer role credentials with disposable PG18 upgrade/backup-restore. No claim that this branch is live or merged.
2. **Identity/consent:** approved independently verifiable SMS/WhatsApp customer opt-in and channel proof, consistent with RI07 immutable event authority; STOP/UNSUBSCRIBE must be recorded through a verified inbound identity binding. A stored phone, owner checkbox, invoice or existing WhatsApp contact is **not** consent. WhatsApp requires updated RI07 runtime channel handling in a dedicated reviewed migration/API change. In current state all Whatsapp recipients remain suppressed.
3. **Official providers:** signed and bound WhatsApp Business and Bangladesh SMS Business provider account, approved templates, verified customer address resolver, real fee quote, configured webhook sender identity, secure tokens and test-sandbox approvals. Generic SMS HMAC verifier is **not** a universal SMS-provider integration.
4. **Durable worker:** transactional schedule/claim/lock + per-recipient consent recheck, reserved budget release, retries, verified delivery receipts, anti-replay exception processing; current synthetic queue is **not** production scheduling. Activation API is deliberately absent.
5. **Real analytics:** aggregate verified provider events only. Test adapter `ACCEPTED_TEST` is **never** live delivered, and no real delivery cost or conversions are claimed.
6. **Safety release gates:** two-shop PG18 concurrency/adversarial suite, full auth-control migration reconciliation, security review, human UAT and explicit owner approval. Regular Billing must remain independent.

**Current status:** Owner campaign planning/preview and inactive draft persistence code ready for guarded A00 review. All real sends, provider callbacks, scheduling, STOP ingestion and campaign activation are OFF.
