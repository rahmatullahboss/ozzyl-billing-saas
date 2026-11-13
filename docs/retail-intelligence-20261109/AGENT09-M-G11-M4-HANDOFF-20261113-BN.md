# Agent 09-M — G11 M4 Customer Marketing implementation handoff
**Date:** 13 Nov 2026 (Asia/Dhaka)
**Branch:** `agent/09m-campaigns-20261113` (continuation of Draft PR #31)
**Integration owner:** A00. **Production:** not deployed. **Outbound sending:** OFF.

## Reused code, not duplicated
- Owner campaign UI: `web/G11CampaignDraftPanel.tsx` + existing `web/G11CampaignDraftApi.ts`.
- RI03 authoritative cohort SQL: `src/customer-intelligence-service.ts::CUSTOMER_INTELLIGENCE_SQL`.
- RI07 immutable event history and `evaluateMarketingConsent`: `sql/054`, `sql/059`, `sql/060` retained unchanged.
- Candidate G11 M3 draft, queue, suppression and delivery evidence tables (unregistered).
- Coupon 065 remains independent. No change to invoice, discount, stock, receipt or Finance writers.

## Implemented
- `src/g11-verified-inbound.ts`: provider-signed inbound events bind a recognized shop-specific business account, exact customer phone stored within the *same tenant*, explicit versioned YES PROMO/YES LOYALTY or STOP command, immutable provider event ID and HMAC address proof. Historical phone/purchase or owner-affirmed checkbox alone cannot grant deliverability. Duplicate event replay cannot mutate consent; conflicting replay denied.
- `sql/candidates/agent09m_g11_verified_marketing_m4.sql`: **additive follow-up candidate** after M3, extends RI07 forward-only trigger with exact signed-channel-event proof check and restricted dedicated writer identity. Historical 059 guard remains safe for other callers, `ozzyl_app` cannot forge verified events or INSERT consent. Adds two FORCE-RLS tables and queue lease/provider metadata. This is **NOT** in the migration manifest.
- `src/g11-meta-webhook-routes.ts`: official Meta WhatsApp Cloud API GET challenge and raw-body HMAC SHA-256 POST, bounded batched event parsing, account map from server environment, no untrusted shop ID. Only the exact signed endpoint bypasses browser CSRF.
- `src/g11-sms-webhook-routes.ts`: narrowly typed HMAC timestamp inbound SMS adapter; accepts **only** a provider contract explicitly configured for `HMAC_SHA256_TIMESTAMP_V1` with a verified account map/secret. This is **not a generic official SMS provider**. Outbound SMS remains unimplemented and OFF until an actual provider is selected/approved.
- `src/g11-durable-schedule.ts`: owner-only shop-scoped schedule request, RI03 500-recipient cap, complete RI07 event history, verified signed channel evidence, STOP, exact integer-poisha budget reservations, one durable queue row/customer/campaign; scheduled campaign remains kill-switch ON.
- `src/g11-durable-worker.ts`: leased PG18 jobs with consent recheck and fencing, approved WhatsApp template sender via Meta Graph v26 under explicit production activation, definite HTTP 429 retry/backoff, ambiguous acceptance quarantine and stale lease -> UNKNOWN_ACCEPTANCE (no automatic duplicate sends). Normal POS never starts this worker.
- `src/g11-signed-delivery.ts`: signed Meta provider status matched by shop, account and WAMID, event fingerprint dedupe, immutable DELIVERY/FAILED evidence and out-of-order no-downgrade. Provider ACCEPTED is not DELIVERED.
- `src/g11-marketing-schedule-routes.ts`: owner-only safe-off queue scheduling and PII-free provider delivery analytics. If Meta webhook has no authenticated numeric BDT charge, `actualProviderCostMinor=null` rather than inventing a figure. Attribution remains unknown.
- `src/g11-campaign-preview-service.ts`: optional, bounded, verified RI03+RI07 aggregate preview behind `G11_PREVIEW_VERIFIED_ENABLED=YES`; without it or required proof/schema, old all-suppressed preview remains. No contact IDs/addresses leave the endpoint.
- `scripts/g11-marketing-dispatch.ts`: explicit shop+mode-only, separate entrypoint. No default cron/worker deployment or trigger from Billing startup.
- Shared Web/Capacitor Owner composer has safe-off queue scheduling action after durable draft save; no send button.

## Activation safety
- Default no official provider credentials, no approved business account+template, no webhook proof, no writer login => no real messages. `G11_REAL_MARKETING_SEND` must be deliberately enabled in production and requires a qualified independent writer, approved shop provider, official Meta access token and Meta app secret; all worker sends still require active consent and a scheduled non-killed campaign.
- SMTP, SMS or personal WhatsApp are never substituted for a missing approved provider. The CMS/marketing UI is not an authorization authority.
- STOP is intentionally sticky; a later opt-in never clears a prior STOP automatically. Unsubscribe must be processed from independently authenticated provider inbound, not an arbitrary merchant request.
- A signed webhooks-only receiver may be activated independently of outbound sending after its credentials and account bindings are verified. No production provider is configured in this branch.
- The quote-based budget reserves funds conservatively. Provider-delivered costs remain **unknown** until independent provider billing evidence exists; reserved funds are not misleadingly released as free.
- Future A00 work: migration namespace reservation/checksum, approved provider account provisioning, retry/error policies per official SMS vendor, up-to-date provider template signoff, independently isolated provider sandbox E2E, real delivery/cost reconciliation, a supervised per-shop scheduler, 2-shop browser UAT and explicit release approval.

## Executed evidence
- Disposable PostgreSQL 18 on isolated local Docker port 55679: **61 canonical migrations + M3 + M4 candidates PASS**, seven Marketing FORCE RLS tables, no `ozzyl_app` writer rights, two shop isolation.
- Actual PG18 runtime: Owner draft save/list, idempotency and cross-shop rejection; verified inbound OPT_IN + STOP with RI07 immutable append; signed-evidence replay; verified audience aggregate; owner scheduling, one-recipient exact cap; synthetic-only durable worker; signed-status event replay/no downgrade and null unknown actual cost; HTTP 429 retry and stale lease fencing. **PASS**. No real external message was sent.
- Fastify signed webhook tests: HMAC rejection, CSRF exact-match exemption, unbound provider, SMS fail-closed, Meta GET verification: **3/3 PASS**.
- Marketing/RI07 unit and HTTP focused regression: **73/73 PASS** at the first M4 checkpoint.
- Chromium Owner draft/schedule UI: **6/6 PASS**.
- TypeScript and Web/API build PASS.
- Full unfiltered `npm test`: **720 PASS / 5 FAIL / 34 SKIP (759 total)**. Remaining failures predate M4 and involve AUTH_CONTROL_WRITER_NOT_READY, Customer API HTTP 500 in local environment and migration 029 namespace conflict. Do not assert all-system PASS.

**Status:** source implemented and staged for A00 guarded integration. Production OFF, no real provider credentials or live deliveries certified. No user/customer contact data or credentials committed.
