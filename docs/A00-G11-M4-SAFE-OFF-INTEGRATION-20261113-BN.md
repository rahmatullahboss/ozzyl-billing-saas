# A00 — G11 Marketing M4 verified inbound and durable-source integration
Date: 2026-11-13 (isolated A00 branch only)

## Sources and rollout
- Agent09-M branch continuation `agent/09m-campaigns-20261113` merged non-force into the A00 worktree after Marketing M3 safe-off, real-HTTP Loyalty, Storefront, Warranty, G07/G08 and current `main`.
- M4 contains provider-signed inbound channel evidence, sticky STOP/unsubscribe, RI07 immutable consent proof, bounded owner schedule, PG18 leased durable jobs, signed status events, HMAC-aware routes and a separate explicit dispatcher entrypoint. Default no real provider credentials, provider-account approval, independent writer credentials or worker deployment. **DO NOT turn on SMS or WhatsApp sending.**
- Source SQL `sql/candidates/agent09m_g11_marketing_campaigns.sql` (M3) and `sql/candidates/agent09m_g11_verified_marketing_m4.sql` (M4) remain **UNNUMBERED/UNREGISTERED**, not in canonical `MIGRATION_FILES`. They depend on ordered application; M4 additionally changes RI07 immutable consent guard, so need independent role/permission review before ever registering.
- Provisional A00 reservation 073 covered older M3 only; M4 requires a separate reviewed forward-only slot or an explicitly approved combined migration, while preserving the parallel 070–079 plans. No SQL registration/production application performed.

## Actually executed against combined A00 source
- TypeScript/build PASS, focused Marketing webhook/draft/queue/preview tests **47/47 PASS**, canonical Coupon 065 + CP80 lineage **16/16 PASS**.
- Isolated disposable Docker PG18 bound to `127.0.0.1:55679`: Agent09-M baseline runner applied **65 canonical raw SQL files plus M3 and M4 candidates** to a fresh disposable DB. That runner does not create a `schema_migrations` table; A00 corrected its supplementary verifier to check actual M3/M4 tables, source manifest length, FORCED RLS and INSERT privilege without fabricating ledger evidence. A00 readback PASS: both M4 tables FORCE RLS, ordinary `ozzyl_app` cannot INSERT, dedicated marketing writer can INSERT.
- M3 real runtime PG18: Owner draft save/read, idempotency replay, changed-payload 409, other-owner/other-shop deny, absent writer 503 PASS.
- **M4 real PG18 runtime PASS:** signed-source synthetic inbound opt-in and STOP, immutable RI07 events, verified aggregate preview, Owner safe-off scheduling with budget, test-only dispatch, provider status replay/no downgrade, HTTP 429 retry, unknown-acceptance fencing, cross-shop deny and normal app write-deny. It did NOT call external Meta/SMS providers or send real messages.
- Disposable Docker container stopped; no persistent marketing test data, no live provider credentials.
- A full six-shard native PG18 regression of the combined integration branch still must be rerun after this source merge and future G12 candidate.

## Outstanding
Official provider-account credential onboarding/template approval and fees, genuine identity-bound consent/STOP webhook from independent sandbox, last-mile two-shop authenticated browser QA, exact numbered migration contract/checksum, production-size recovery/upgrade review, Agent12 auth/session and Agent13 offsite encrypted DB + private R2 media independent restore. Never treat a synthetic signed mock event as production delivery/verified billing.
