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
