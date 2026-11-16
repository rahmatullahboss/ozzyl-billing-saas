# G11 Campaign & Messaging — A00 integration handoff (2026-11-15)

## Identity / source of truth
- Repository: `rahmatullahboss/ozzyl-billing-saas`
- Base: `origin/main@31d8e757a5f545039977db9cd517b646f4298dfc`
- Isolated task branch: `task/g11-campaign-completion-20261115`
- Exact integration commit: see task-branch HEAD after commit. **Not merged / not deployed.**
- No real WhatsApp, SMS or email messages were sent. No live marketing activation.

## Reuse map (NO duplicate POS systems)
| Requirement | Existing canonical implementation | This task |
|---|---|---|
| RI03 customer segments | `src/customer-intelligence-service.ts` | reused inside existing G11 scheduler |
| RI07 channel/purpose consent | `src/marketing-consent-*.ts`, `shared/marketing-consent-*.ts` | unchanged, existing verified recipient and STOP path retained |
| Owner bilingual editor | `web/G11CampaignDraftPanel.tsx`, `web/G11CustomerCampaignSection.tsx` | added cancel, reports and shop policy controls |
| Product image preview | existing `ProductImageThumbnail` | reused |
| Durable queue / signed inbound | `src/g11-durable-*.ts`, `g11-meta-webhook-routes.ts`, `g11-sms-webhook-routes.ts` | hardened pre-send, limits and cancel |
| Sale/payment/stock | original canonical Checkout | **untouched** |
| Android | existing React/Vite inside Capacitor shell | same editor code, **no new native adapter/APK** |

## New/modified implementation
1. `src/g11-campaign-control.ts`: OWNER-only atomic cancellation, queued job suppression, exact budget reservation release, idempotent repeated cancel. Leased/accepted/unknown requests deliberately remain visible as in-flight, never represented as unsent.
2. `src/g11-marketing-schedule-routes.ts`: authenticated and CSRF-guarded cancellation endpoint; existing schedule and analytics retained.
3. `sql/candidates/agent09m_g11_campaign_completion_m5.sql`: separate shop policy, FORCE RLS, independent writer grants, job leasing timestamps. **Candidate only; unnumbered/unregistered, not executed on production**.
4. `shared/g11-dispatch-policy.ts`: fail-closed Dhaka quiet hours, rate cap and exact-poisha daily budget, enforced by worker.
5. `src/g11-shop-dispatch-policy.ts`: OWNER policy GET/PUT, immutable shop identity, writes only via independent marketing writer, default sending OFF.
6. `src/g11-durable-worker.ts`: per-shop locked policy check before official lease; final consent/STOP/cancelled-campaign recheck before calling provider; TEST dispatch remains compatible with existing M4 schema.
7. `src/g11-official-provider-adapters.ts`: Meta official template send transport isolated from finance writers, strict shop/provider binding, no uncertain-acceptance retries; SMS/Email outbound default deny until vendor-specific verification.
8. `web/G11CampaignDraftApi.ts`, `G11CampaignDraftPanel.tsx`, `G11ShopDispatchPolicyPanel.tsx`, `G11CustomerCampaignSection.tsx`: bilingual Owner cancel/report/shop policy, reuses shared Web+Android React UI.
9. `tests/g11-campaign-completion-policy.test.ts`, `g11-campaign-completion-routes.test.ts`: mocked provider path (NO external network), strict bindings, budget/rate/quiet-hour tests, Fastify owner/CSRF/two-shop negative tests.
10. `scripts/agent09m-pg-m5-runtime.mjs`: guarded disposable PG18 M5 candidate application, forced-RLS/grants, tenant deny and actual SQL transactional cancellation/duplicate replay/in-flight evidence.

## Tests (current branch, local only)
- `npm ci --ignore-scripts --no-audit --no-fund`: PASS.
- `npm run typecheck`: PASS.
- `npm run build`: PASS (final source build).
- `node --import tsx --test tests/g11-campaign-completion-policy.test.ts tests/g11-campaign-completion-routes.test.ts tests/g11-marketing-execution.test.ts tests/g11-synthetic-queue.test.ts tests/g11-provider-webhooks.test.ts tests/g11-m4-webhook-routes.test.ts`: **40/40 PASS**.
- `G11M_DISPOSABLE_PG18=YES NODE_ENV=test node --import tsx scripts/agent09m-pg-acceptance.mjs`: **PASS** (72 canonical migrations + unnumbered M3/M4 candidates; two-shop forced RLS and app write deny).
- `G11M_DISPOSABLE_PG18=YES NODE_ENV=test node --import tsx scripts/agent09m-pg-runtime-acceptance.mjs`: **PASS** (real owner draft save/list, replay, other shop deny).
- `G11M_DISPOSABLE_PG18=YES NODE_ENV=test node --import tsx scripts/agent09m-pg-m5-runtime.mjs`: **PASS** (new M5 candidate applied to same isolated DB; forced RLS, ordinary-app write deny, independent writer, shop policy, cancellation and immutable suppression evidence, one in-flight retained and duplicate cancel replay).
- `G11M_DISPOSABLE_PG18=YES NODE_ENV=test node --import tsx scripts/agent09m-pg-m4-runtime.mjs`: **PASS** (M4 signed synthetic inbound, STOP, immutable consent, budget, job, cross-shop denial and retry/unknown safety; zero external provider calls).
- Disposable PG18 container `ozzyl-g11-m5-disposable-20261115` was deleted after QA, without touching any production or other agent database.
- **Not certified:** canonical registered forward migration/recovery (M3–M5 remain unnumbered), real PG18 concurrency cancel-vs-send/rate races, Web browser/Android emulator acceptance, real Meta sandbox, official SMS/EMAIL provider onboarding, full combined-main regression. Current-branch source QA does not imply safe live activation.

## A00-owned integration checklist (mandatory before merging or activating)
- [ ] Refresh current `origin/main`, inspect exact task diff and other agent G11/G10/G12 shared change ownership; preserve uncommitted work.
- [ ] Reserve collision-free **forward-only** canonical migration identity/checksums for existing marketing M3, M4 and new M5 SQL in correct dependency order. Review all grants, trigger functions, FORCED RLS, consent authority and tenancy before registration. Do not rewrite historical SQL or reuse contested numbers.
- [ ] Test registered migrator, authenticated normal app `SELECT` vs denied `INSERT/UPDATE`, independent marketing writer privilege, two-shop RLS and 20+ concurrent leases/cancel/STOP on an isolated PG18 DB. Verify rate and daily budget under concurrency, database clock boundaries, webhook replay and unknown outcomes.
- [ ] Recheck that product image/media, RI03 segment, purpose-specific RI07 immutable customer verification and cross-shop authentication still work in owner Web + Capacitor Android. Require separate signed Android build/version and actual mobile QA for app delivery.
- [ ] Ensure durable provider-verified attribution can be tied to a **documented** campaign identifier and immutable posted invoice/coupon event before reporting conversions. Until then report `attributedConversions: null`, not zero.
- [ ] Require independently reconciled provider bills before exposing actual campaign cost. Existing Meta delivery webhooks are **not** provider financial evidence; keep unknown costs `null`.
- [ ] Define documented per-shop operator-approved Meta Business account / WhatsApp Cloud API phone-number ID, verified message template and locale, approved messaging category, current Graph API contract, token/app secret rotation, signed webhook subscriptions, webhook replay retention and external privacy/STOP process. Never use unofficial WhatsApp Web bots.
- [ ] For SMS choose a named **official provider**, complete its *vendor-specific* outbound API, verified inbound STOP webhook and delivery receipt protocol, idempotency and approved sender ID. Existing generic timestamp/HMAC SMS receiver is not evidence of a provider contract. **Outbound SMS remains OFF**.
- [ ] For Email add verified customer email identity storage + RI07 EMAIL purpose/action provenance, complaint/bounce/unsubscribe authenticated provider events, properly approved marketing email provider and templates. Existing customer PHONE is not an email verification. **Email remains preview-only**.
- [ ] Review per-shop owner-approved budgets/quiet hours (default 09:00–20:00 Asia/Dhaka), batch caps and subscription entitlement, delivery-key fencing, unknown acceptance manual reconciliation; prefer fail-closed over duplicate sends.
- [ ] Independently complete backup/restore, production-size recovery, latest-main full regression, security and browser/Android acceptance. Final activation only after explicit Owner and operator approval, individual channel validation, rollback and monitoring.
- [ ] Keep `G11_REAL_MARKETING_SEND` OFF until all above required evidence. Never auto-opt-in historical contacts.
- [ ] A00 alone may integrate/release. **This branch does NOT authorize independent deploy or real sending**.

## Open functional gaps / intentionally safe defaults
- Existing draft saver accepts **SMS/WhatsApp only**, not EMAIL. Birthday offer requires independent identity/date proof. Seasonal/new-arrival templates and product photo preview are implemented.
- M3/M4/M5 schema candidates are not canonical migrations; live DB will fail closed (503) until A00 migration and dedicated writer.
- Conversions remain `null` without immutable attribution; provider charges remain unverified `null`.
- Safe-off editing/preview/schedule/cancellation are implemented, but actual provider sending is separate and not activated. No live provider credential/token/user-contact evidence is fabricated.

## 2026-11-16 continuation — security, race and Web acceptance

**Scope:** continued the SAME isolated `task/g11-campaign-completion-20261115` branch; this is additive to the 2026-11-15 handoff, not a second campaign implementation. The existing RI07, RI03, scheduler/queue, signed inbound and owner editor remain canonical. No checkout, invoice, finance or inventory writer was changed.

### New verified source changes

1. M5 forward-only candidate now adds `g11_campaign_jobs.send_started_at`, a restricted marketing-writer UPDATE grant, a lease-only one-shot database trigger and a required `first_leased_at`. This prevents two confirmation attempts for the SAME lease from authorizing a second provider POST.
2. `confirmG11OfficialLease` applies the final signed consent/STOP/cancel checks and persists the irreversible send boundary BEFORE network I/O; stale, already started or suppressed leases fail closed.
3. The per-shop minute/daily-budget check now uses the **PostgreSQL clock**, and the local-day budget accounts by `last_leased_at`, including reattempts across Dhaka midnight, rather than losing their reservation after a prior day's first lease.
4. Meta HTTP 408 is `UNKNOWN_ACCEPTANCE`, never auto-retry. Any apparently retryable reply **after** the irrevocable provider-boundary fence is also held as `UNKNOWN_ACCEPTANCE`, never queued for a second POST. Signed callbacks and synthetic receipts are still distinct from delivered proof.
5. The OWNER delivery-evidence endpoint and Web panel now show `leasedCount`, `unknownAcceptanceCount`, provider attempt events and signed delivery events separately. `actualCostKnown=false` and `actualProviderCostMinor=null` until a separately certified provider-billing source exists; empty events no longer produce a false `0` cost. `attributedConversions=null` without immutable invoice-source evidence.
6. New official provider onboarding decisions and production holds are in `docs/G11-CAMPAIGN-OFFICIAL-CHANNEL-ONBOARDING-20261116.md`.

### Safe forward SQL handoff — A00 owns numbering

The files are **not registered canonical migrations**. A00 must inspect active migration receipts, reserve *new, collision-free* migration IDs, and apply them in dependency order **M3 → M4 → M5**, each in its own verified transactional/forward-only migration:

| Order | Candidate | Source SHA256 |
| --- | --- | --- |
| M3 | `sql/candidates/agent09m_g11_marketing_campaigns.sql` | `1602bc5d661f6a10317db9caca6acd2966fa0a4a664fd19f3813e8429c0961ce` |
| M4 | `sql/candidates/agent09m_g11_verified_marketing_m4.sql` | `72ba5e36f01aa7c2dfbecfb07873374555b1feb10c4055b54d771d806803a027` |
| M5 | `sql/candidates/agent09m_g11_campaign_completion_m5.sql` | `62830f6b231a4a4df8e929d57fbd165dc646a31c2c412ebc09e1e317217d1b0a` |

Preconditions: canonical baseline and RI07 consent guard; `ozzyl_app`; genuine independent `ozzyl_marketing_writer` role; verified customer contacts and appropriate RLS. M3 creates the role and queue, M4 adds provider/consent proof, M5 adds dispatch policy/send fence. No legacy numbered migration was edited or reapplied on production. **STOP** if active receipts diverge, ACLs are broader than documented, or operator approval is missing. A00 must prove actual restricted app session, FORCE RLS, cross-shop deny, transaction rollback and offsite restore before registering/applying.

### Isolated reproducible local QA

Used a fresh disposable PostgreSQL 18 on **127.0.0.1:55679**, never the production database:

```sh
G11M_DISPOSABLE_PG18=YES NODE_ENV=test node --import tsx scripts/agent09m-pg-acceptance.mjs
G11M_DISPOSABLE_PG18=YES NODE_ENV=test node --import tsx scripts/agent09m-pg-runtime-acceptance.mjs
G11M_DISPOSABLE_PG18=YES NODE_ENV=test node --import tsx scripts/agent09m-pg-m4-runtime.mjs
G11M_DISPOSABLE_PG18=YES NODE_ENV=test node --import tsx scripts/agent09m-pg-m5-runtime.mjs
G11M_DISPOSABLE_PG18=YES NODE_ENV=test node --import tsx scripts/agent09m-pg-m5-races.mjs
node --import tsx --test tests/g11-campaign-completion-policy.test.ts tests/g11-campaign-completion-routes.test.ts tests/g11-marketing-execution.test.ts tests/g11-synthetic-queue.test.ts tests/g11-provider-webhooks.test.ts tests/g11-m4-webhook-routes.test.ts
npx playwright test --config browser-tests/g11-campaign-draft.config.ts
npm run typecheck
npm run build
```

- **PASS**: 72 canonical PG migrations, M3 and M4 candidate staging, M5 candidate staging; ordinary app denied independent marketing writes, 2-shop RLS isolation and independent role grants.
- **PASS**: 41 real PG18 race assertions, including **20 parallel pre-send lease confirmations with exactly one authorized**, irreversible duplicate fence, cancel-before-send and cancel-vs-send, synthetic verified-inbound STOP-before-send and STOP-vs-send, UNKNOWN without replay, OWNER report with `null` unbilled cost/conversions and cross-shop denial. DB serialization conflicts are explicitly allowed/retried, not disguised as provider success.
- **PASS**: focused unit/integration 40/40; Chromium 7/7 (mobile 320px/390px, owner/cashier, cancel/report, unknown and in-flight display); TypeScript; Vite and Fastify bundles; git whitespace check.
- **SKIP / HOLD**: real provider sandbox contract, provider-billed costs, immutable invoice attribution, full canonical-main regression, actual Android emulator/device build and consent interactions, production migration runner/restore and owner-authorized activation. Web viewport tests verify the shared React UI, **not** native Android acceptance.
- **No real network delivery, no live credentials, no customer data, no deploy, no production schema mutation.**

### A00 acceptance and residual risk

- Confirm proper queue handling under genuine 20+ concurrent **different-job** OFFICIAL policy leases and multi-process worker contention; the new 20-way same-lease CAS race does **not** substitute for that throughput/rate test.
- Review the unavoidable network window between committed `send_started_at` and actual provider request. A concurrent STOP/cancel **after** that boundary cannot recall an accepted message; status must remain in-flight/UNKNOWN until signed provider reconciliation. Never auto-requeue it.
- Current inbound webhook binding needs a legitimate channel-specific operator; the generic SMS webhook is **not** certified as any vendor contract. EMAIL remains preview-only. Verify Meta's current Graph version and approved template language/category before online sends.
- Conversion attribution has no defensible immutable campaign-to-posted-invoice provenance in this branch; therefore the correct result is **null**, not an invented number. Implementation of attribution must depend on an A00-approved canonical invoice/coupon event identity, void/refund reversals and verified source linkage.
- A00 must own the final source reconciliation, migrations, PR/merge, full regression, actual Android test, release and separate explicit channel activation. Do not enable `G11_REAL_MARKETING_SEND` because local PASS is not production certification.
