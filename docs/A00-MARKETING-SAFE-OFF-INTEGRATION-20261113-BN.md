# A00 / Agent09-M Marketing — Safe-Off Source Integration, 2026-11-13

## Exact scope
- Source: `agent/09m-campaigns-20261113` (based on older main), reviewed and merged non-force with the ongoing isolated A00 integration worktree on top of current `main`. A00 is the accountable integration owner; final shared integration SHA is recorded at PR #30.
- Integrated the existing Owner Campaign Draft/Preview routes and UI, independent Marketing writer guard, provider signature *verifier*, pure operation policy, and synthetic **TEST-ONLY** queue. Marketing cannot send any real SMS/WhatsApp, book provider fees or claim real deliveries. Regular checkout does not use Marketing writer.
- `sql/candidates/agent09m_g11_marketing_campaigns.sql` remains **UNNUMBERED/UNREGISTERED**, deliberately NOT included in `src/migration-manifest.ts`. It was applied in a disposable PG18 test database only after canonical 65 migrations. Marketing draft storage therefore fails closed 503 against live databases missing this candidate and independent writer credential. No live marketing DB/schema activation occurred.
- A00 release plan tentatively reserves 073 AFTER unregistered 070 (G12), 071/072 (Loyalty). Do not create a hole or renumber historical 001–069, do not install 073 before dependent migration numbering is settled.
- Real live messaging/queue/provider/verified customer consent remains Agent09-M ownership. Current PR is **SOURCE READY, ACTIVATION NO-GO**.

## Verified current-source QA
- `node --import tsx --test` focused G11 Marketing draft/API, execution policy, provider webhook verifier, synthetic queue, preview: **56/56 PASS**.
- Real isolated Docker PostgreSQL 18 at loopback 127.0.0.1:55679, `agent09m-pg-acceptance.mjs`: **65 canonical migrations** created from this A00 source; unregistered Marketing SQL candidate applied in ephemeral DB, 5 forced RLS Marketing tables; app role write denial; distinct two shops, Owner-only draft and fake scheduling blocked: **PASS**.
- `agent09m-pg-runtime-acceptance.mjs`: actual Marketing writer test role, draft save/read, same-key replay, mismatched changed request 409, other-shop/other-owner 403 and missing writer 503: **PASS**.
- Playwright `g11-campaign-draft.config.ts`: **6/6 PASS** including 320/390px owner/cashier and draft-only UI; no provider calls.
- TypeScript and Vite/Fastify production build **PASS**, historical Coupon/CP80 migration checksum test **16/16 PASS**.
- Full **6-shard combined PG18 native QA** after incorporating Marketing source: shard1 153/156 PASS with 3 SKIP, shard2 133/136 with 3 SKIP, shard3 159/161 with 2 SKIP, shard4 116/120 with 4 SKIP, shard5 136/137 with 1 SKIP, shard6 145/145. **Total 855 tests, 842 PASS, 0 FAIL, 13 SKIP.** Each shard used a uniquely named disposable PG18 database, applied/replayed the 65-migration canonical manifest and ran local synthetic database restore/tenancy checks. This is NOT production backup + media archive verification.
- The disposable Marketing PG18 Docker container was stopped immediately after QA; no real SMS or WhatsApp provider was contacted.

## Remaining external release gates
1. Agent09-M independently verifies opt-in/STOP identities, official WhatsApp/SMS provider accounts and webhook authentication, actual durable queue/locking/consent rechecks, refund/suppression/budget policy and lack of POS checkout impact. Current synthetic queue is **not** a production sender.
2. A00 reserves a fresh continuous migration name with all concurrent agents, audits SQL role grant scope, per-shop forced RLS and future RI07 WhatsApp channel constraints; tests combined named migration on a fresh PG18 with production-copy restore.
3. Independent Agent12 positive/negative Auth security certificate, Agent13 **fresh encrypted R2 DB and private media joined restore** and full upgrade failback before any live release.
4. Existing live app remains on older image, DB has 61 applied through Coupon 065; 066–069 and Marketing candidate not installed. Human merchant UAT will follow qualified deployment.
