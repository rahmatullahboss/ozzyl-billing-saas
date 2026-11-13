# Ozzyl Billing — Storefront + Automatic Courier + Custom Domain (13 Nov 2026)

## Latest owner-approved scope — Merchant-controlled Steadfast + Pathao

**Current source candidate includes both courier adapters.** Provider integration code is shared as a stateless library, but *each shop owns and enters its own credentials*. Steadfast and Pathao settings use shop-scoped FORCE RLS and separately encrypted account envelopes, never a system-wide courier account. The platform's single AES-256-GCM master key is for encryption at rest only. No production courier secrets are embedded in source.

- **Steadfast:** merchant's own API Key + Secret; opt-in auto-book after canonical POS COD acceptance; explicit replay/reconciliation safety
- **Pathao:** merchant's own Client ID, Client Secret, Email, Password, Store ID and SANDBOX/PRODUCTION mode. Owners explicitly select the provider and must enter the **actual 0.50–10 kg packed parcel weight** per accepted online order. City/zone/area IDs are *omitted* under Pathao's 23 July 2025 full-address auto-detection feature; addresses must be complete (street, upazila and district)
- **Pathao operator gate:** `OZZYL_PATHAO_LIVE_BOOKING_ENABLED` defaults OFF; production mode cannot turn on auto-booking unless the service operator specifically enables it. SANDBOX consignments are durably identified as **TEST BOOKED**, not live. Provider status is read-only by known consignment ID, and does not create POS payment/delivery events. Ambiguous Pathao booking is never re-sent, as the documented API does not look up an unknown consignment by merchant reference
- **Custom domain:** a shop's own verified subdomain, owner TXT challenge, CNAME, Cloudflare for SaaS TLS ACTIVE check and strict Host isolation. Edge/global DNS zone and TLS token are platform infrastructure, not a shared courier credential

New candidate migrations are `066_storefront_requests.sql`, `067_storefront_courier.sql`, `068_storefront_custom_domains.sql`, `069_merchant_pathao_courier.sql`, `070_courier_environment_evidence.sql`. The separate **QA-only** G11 branch inserts the unapproved `065_g11_coupon_financial_ledger.sql` first; it is NOT inserted in the production feature branch.

**Latest isolated evidence:** 65 migration records without 065, 66 when 065 is inserted in QA-only branch; Storefront/Courier/Host 5/5 PG18 integration, Pathao policies 4/4, Steadfast/Domain policies 5/5, browser 2/2, Auth/Android 2/2 (latest pre-070 candidate; full exact-candidate rerun follows), Ops 18/18 and latest shared-context `npm test` 734 total / 694 PASS / 5 FAIL / 35 SKIP. All five remaining legacy failures PASS in dedicated new disposable PostgreSQL 18 environment with appropriate restricted auth roles. **Never present the default full suite as green.**

**Release remains DRAFT/HOLD:** no main merge, production schema change, live courier API call, custom domain TLS activation, provider billing/COD settlement, or signed Android package has been performed. Real-account booking, Cloudflare DNS/certificate, production PostgreSQL+private-media paired backup and independent restore, correct 065 lineage and operator approvals are still required.

---

## Implementation status

Implemented on **feature branch** `feat/storefront-courier-domains-20261113`. This is **not** a production deploy, and the migration namespace still requires A00 coordinated integration with pending G11 065. The latest main was reconciled through non-force integration; all work and tests are local-only. Scalius was consulted as a flow/reference. **No Scalius AGPL source, credentials, production records, or marketplace/settlement engine has been copied.**

## Current customer flow

1. OWNER opens POS `/app/online-store`, enables storefront, publishes selected active PCS products.
2. Public customer visits `/store/<slug>` or, after DNS/TLS activation, the configured HTTPS custom hostname.
3. Customer checks out with name, valid Bangladesh phone, **delivery address**, items and optional note, Cash on Delivery. Server recomputes prices and available stock.
4. The POST is a `REQUESTED` buyer **intent**. No payment or reservation until owner acceptance. Idempotency key protects network retries.
5. OWNER chooses delivery date; accept creates exactly one **existing POS tracked order** and stock reservation in a tenant-scoped transaction. No separate invoice, customer/stock ledger or checkout writer.
6. When merchant's Steadfast auto-book is ON and credentials configured, insert a unique courier intent within the same transaction. After invoice commit, send one `create_order`. Return receipt status `BOOKED`, `REJECTED` or `RECONCILE_REQUIRED`. Manual retry is possible only after definitive rejection, limited to 3.
7. Courier tracking link appears on merchant screen after confirmed booking. An unknown/timeout result **never triggers auto retry**. Owner `Courier-এ যাচাই করুন` makes READ-ONLY `status_by_invoice` query to reconcile; it does not create another booking. If the process stops after invoice commit but before courier HTTP, a `READY` row can be safely dispatched by the owner; a `DISPATCHING` row older than two minutes is first moved to `RECONCILE_REQUIRED`, never blindly resent.
8. Courier status **does not** mark a POS invoice paid/delivered. Cash from courier COD is not silently posted to bank/cash. The owner must record actual settlement and handover using existing canonical POS workflows.

## Steadfast configuration

- Each merchant needs their own active Steadfast merchant API key and secret. Enter both in `Online Store → Courier & Custom Domain`, then switch automatic booking ON. Default is **OFF**.
- Deployment requires `OZZYL_COURIER_CREDENTIAL_KEY_B64`: a securely generated random 32-byte AES-256-GCM key encoded as canonical base64. Keep off source code and from logs; back it up in an approved secret store, because losing it makes stored credentials unreadable.
- Hardcoded provider endpoint is `https://portal.packzy.com/api/v1`. No merchant-supplied base URL, avoiding SSRF. Provider request `cod_amount` is a BDT JSON **number** converted from the authoritative integer-poisha amount (the POS financial ledger remains integer). Provider communication uses per-call deadline, no blind retries and one booking reference per invoice (`OZZ-<invoice-uuid>`).
- Do not enable production booking without sandbox/mock tests, actual merchant keys, trusted credentials, supported COD rules/fees and actual small-shipment UAT.
- **Pathao is NOT enabled in this version**: Scalius' Pathao driver requires merchant OAuth credentials/store ID and exact provider city+zone (optional area) ID mapping, which Ozzyl's existing address form does not yet collect. Do not invent these mappings or send invalid Pathao orders.

## Custom domain setup (subdomain v1)

- Owner enters a **subdomain** such as `shop.example.com`; system returns a secret proof value: DNS `TXT` at `_ozzyl-verify.shop.example.com` with `ozzyl-verification=<generated token>`.
- After TXT resolves, merchant selects DNS Verify; then point `CNAME shop.example.com` at the securely configured `OZZYL_STOREFRONT_CNAME_TARGET`, and choose HTTPS Provision.
- Server environment must have `OZZYL_CF_SAAS_ZONE_ID`, `OZZYL_CF_SAAS_API_TOKEN`, and `OZZYL_STOREFRONT_CNAME_TARGET`, with Cloudflare for SaaS activated and fallback origin / reverse proxy preserving the verified public hostname. Dedicated API token permissions must only cover the intended zone's custom hostnames. DNS ownership and correct CNAME **alone are not enough**: mark ACTIVE only if Cloudflare custom hostname and certificate both report `active`.
- `/api/storefront/host` is public only for active TLS-bound hosts; merchant-owned hostname may access its own storefront/own public COD order route and build assets, **never POS admin/auth endpoints or another shop**. Origin/CSRF still enforced for POST.
- Lost/unclear Cloudflare create/delete result remains `RECONCILE_REQUIRED` to avoid double-provisioning; offboarding clears live shop binding first. Manually inspect Cloudflare before retrying an ambiguous operation.
- Apex/root domain setup, arbitrary DNS providers, automatic certificate recovery and true third-party domain issuance have **not** been production-certified. v1 only advertises subdomains. No claim a customer's live domain is already registered or SSL-active.

## Schema

- `066_storefront_requests.sql` (existing candidate) – default-OFF publish flag, COD intent and FORCE-RLS.
- `067_storefront_courier.sql` – encrypted merchant credentials and one shipment row/invoice.
- `068_storefront_custom_domains.sql` – owner proof, SSL activation state and active-host binding.
- These migration numbers are **candidate slots**, not permission to rewrite or skip pending **G11/065**. A00 must reconcile exact main, preserve checked historical migrations, run backup+restore and forward-only migration tests on a copied database BEFORE production DDL.

## Local verification

Executed on isolated local PostgreSQL 18 databases and Android emulator, not merchant or production data:

- Exact task-candidate TypeScript `npm run typecheck`: PASS.
- `npm run build`: PASS (existing Vite chunk warnings).
- `node --import tsx scripts/verify-storefront-disposable-qa.ts`: PASS; 63 migration entries + 5/5 policy/HTTP-PG including 2 shops, idempotency, courier mock booking/replay, uncertain result/reconciliation, domain host isolation; **disposable DB deleted**.
- `node --import tsx --test tests/storefront-courier-domain-policy.test.ts`: 5/5 PASS (credential encryption/AAD, exact currency, host policy).
- `npx playwright test --config browser-tests/storefront.mock.config.ts`: 2/2 PASS (desktop and mobile checkout, mocked public API).
- `npm run test:ops`: 18/18 PASS.
- `npm run mobile:android:sync`: PASS; `npm run mobile:android:release:preflight`: PASS.
- `npm run mobile:android:qa`: PASS emulator login/session read-only/Capacitor.
- `npm run mobile:android:qa:fastify`: previously failed 503 because legacy QA harness lacked new dedicated identity executors. It now provisions **separate disposable role-backed AUTH_SESSION and AUTH_CONTROL writer credentials**, and **PASS 2/2** genuine Android login/billing/tenant/role/invoice E2E. Does not test real printer or a production-signed Play package.
- Existing `tests/stock.test.ts` against a shared/non-disposable default DB still fails auth 503 without isolated writer credentials. Do **not** compensate by enabling generic `ozzyl_app` identity mutations.
- Any full suite which has FAIL/SKIP requires explicit recording; it is not a substitute for exact-SHA production/certification gates.

## Release HOLD

A00 must:
1. Reconcile the branch with the latest live `main`, pending 065 G11 lineage and other concurrent work. No silent reserved-migration renumbering, no dirty worktree/force pushes.
2. Run exact merged SHA full regression on properly configured disposable PG18 with least-privilege roles, web browser, Android and negative courier/host tests.
3. Take encrypted offsite **production PostgreSQL + private-media** paired backup and independently restore to a clean environment; verify fingerprints, migrations, RLS/roles, read/tenant isolation and rollback readiness.
4. Configure server secrets, Steadfast merchant accounts and Cloudflare zone/CNAME/SSL. Ensure Cloudflare proxy routes verified custom Host to the same Ozzyl app, not an untrusted Host header.
5. Deploy only with qualified rollback window, smoke health/sign-in/owner POS flow/tenant access, then use a separate merchant courier booking and custom-domain certificate UAT. Do not claim provider/TLS ACTIVE without real evidence.
6. A web deploy is NOT an Android APK/AAB update. Use a new signed version and release acceptance for users' installed APKs.

**Online payment gateway explicitly deferred.** Sales, stock, catalog and finance remain authoritative in Ozzyl.


## Final source-candidate QA audit (2026-11-13)

Verified candidate code SHA: `f9537e5ea544ef9ba7618c05e15131642fbc71f0`. Remote main reconciled to `6490524b777561e9dc6c11b12436cb9ae4eb29c4` without force push or touching main.

- Web+API production build: PASS.
- Disposable PostgreSQL 18 migrations: 63/63 applied cleanly; 5/5 Storefront tests PASS including courier real DB/mock provider, idempotency, last-stock and custom-host isolation.
- Courier/Domain pure policy: 5/5 PASS, browser desktop/mobile: 2/2 PASS, Ops: 18/18 PASS.
- Android sync and release package preflight PASS. Real Fastify+Android emulator 2/2 PASS with separate, least-privileged, **disposable** Auth Session and Auth Control writer role credentials. No merchant funds/data or real printer verification.
- Full older `npm test` corpus: **730 total / 688 PASS / 7 FAIL / 35 SKIP**. Not a complete release pass. Breakdown:
  1. RI03 and G11-M2 PG fixture tests still assert an old fixed `60` migration count; candidate manifest has `63`.
  2. API, Staff Restore and Stock tests run with a local default QA DB/session lacking the Auth062 dedicated control writer login and fail `AUTH_CONTROL_WRITER_NOT_READY` (503). Do not relax the least-privilege guard.
  3. Old Order Credit API fixture conflicts on migration 029 (`029_catalog_measured_units.sql` vs `029_pharmacy_mode.sql`) and stops before SQL mutation.
  4. Customer API test uses an outdated local fixture missing canonical `walk_in_full_paid_enabled` column (migration 034); it fails HTTP 500 at legacy bill creation.
- These are release-test fixture and migration lineage issues, **not PASS**. A00 must reconcile test fixture expectations, dedicated writer access and isolated schema before declaring full suite passed. The storefront-specific disposable QA succeeded without modifying any shared DB.
- Provider calls are **mocked**, not actual Steadfast production bookings. Cloudflare DNS/TLS issuance is **not** verified on a merchant domain. External keys/domain and secure production Compose environment are required.
- No production DB/image, R2 media, cloud DNS, courier account or live POS order was modified for this candidate.

Status: `SOURCE_IMPLEMENTED_QA_FOCUSED_PASS / FULL_RELEASE_HOLD`.


## Follow-up integration verification — 2026-11-13 (branch after baseline SHA)

The 7 legacy FAIL report above is retained as a historical **default shared-environment snapshot**, not the final result after repairs. Two tests were corrected to pin the immutable **first 60** migration names through 064 instead of assuming no future additive migrations. They now pass with the latest 63-file source manifest.

New strict disposable PostgreSQL 18 verification scripts prove the remaining five legacy failing tests behave correctly in canonical clean environments. No shared or production database, courier, Cloudflare zone or funds were modified:

- `node --import tsx scripts/verify-customer-disposable-qa.ts`: Customer Management API 1/1 PASS; old shared fixture was missing the `walk_in_full_paid_enabled` column.
- `node --import tsx scripts/verify-pos-legacy-disposable-qa.ts`: Billing API 1/1, Stock API 1/1 and Staff Lifecycle/Restore 1/1 PASS using two **distinct, randomly credentialed, role-inherited but non-superuser Auth Session and Auth Control LOGINs**. Auth guards were not bypassed. Local Mailpit only.
- `node --import tsx scripts/verify-order-credit-disposable-qa.ts`: Order Credit V1 1/1 PASS with 63 canonical migrations; never connected to the conflicting legacy QA port 55502.
- `node --import tsx --test tests/a00-ri03-pg-integration.test.ts` and `node --import tsx --test tests/g11-campaign-preview-pg.test.ts`: 1/1 PASS each, checking immutable 064 prefix with additive 066/067/068.
- `node --import tsx scripts/verify-storefront-disposable-qa.ts`: 5/5 PASS, including custom-domain state race protections (pending Cloudflare edge reconciliation rejects stale verify and refresh).
- TypeScript check PASS after those changes.

A renewed **legacy default `npm test` run** shows 730 total / 690 PASS / 5 FAIL / 35 SKIP. Those five are the exact same legacy shared-environment tests that now each pass in the independent fresh QA scripts above. **This does not certify the old all-in-one command or production readiness.**

**Release status remains HOLD.** A00 must reconcile the pending 065 migration contract (production still has 60), exact runtime/secret injection, trusted courier credentials, custom hostname DNS/TLS and paired DB/media restore evidence before any production DDL or deployment. The PR stays draft.

## 13 Nov 2026 — Expanded negative courier review and isolated 065 experiment

- Steadfast `status_by_invoice` reconciliation now **refuses** `cancelled`, `cancelled_approval_pending` and `returned` as a green `BOOKED` state. A new disposable HTTP/PostgreSQL test confirms cancellation is held at `RECONCILE_REQUIRED`, produces zero duplicate `create_order` calls, and allows a later confirmed `in_review` status to resolve normally. `node --import tsx scripts/verify-storefront-disposable-qa.ts`: 5/5 PASS; TypeScript PASS. This does not automatically mark any invoice delivered/paid.
- Independent **QA-only** branch: `qa-only/storefront-with-g11-065-20261113`. It registers the G11 065 SQL solely for a disposable integration experiment, **not** for production. Full synthetic PostgreSQL 18 migration chain `001–064,065,066,067,068` = **64/64 PASS** with Storefront 5/5 PASS, Billing 1/1, Stock 1/1, Staff 1/1 and Android Real Fastify 2/2 after Capacitor sync; no production or live courier/provider contact.
- The main feature branch **does not** activate 065, and the draft PR remains `RELEASE HOLD`. Fresh-schema compatibility is useful but is not a populated production clone or a trusted G11 Finance activation review.
