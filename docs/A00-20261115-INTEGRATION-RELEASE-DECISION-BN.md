# Ozzyl Billing — A00 final integration review and production GO/HOLD (2026-11-15)

**Integration branch:** `integration/a00-feature-followup-review-20261114`. Changes include Courier/Domain command-only patch from `fix/ozzyl-custom-domain-command-only-20261114` and CP88/G20 paired R2 receipt source hardening from `integration/a00-g20-cp88-source-hardening-20261114`, merged without force. Only source code and a read-only metadata audit were changed here; no live provider, DB, backup or application mutation.

## FINAL 15 November 2026 — Core production cutover completed

**Latest status (supersedes all older production HOLD below):** Core Billing release image `ozzyl-billing:candidate-e6ba1c08` is **LIVE** on the existing VPS, PostgreSQL migration ledger **72/72**, Auth086 generic session DELETE revoked, app and database **healthy**, Cloudflare tunnel **running**. Existing automatic backup + independently restored R2 evidence was reused; **no extra manual backup**. See [signed operational evidence and remaining external feature limitations](A00-20261115-PRODUCTION-CUTOVER-EVIDENCE-BN.md). This does not authorize merchant Custom Domain provider/DNS/TLS activation, real payout or physical printer UAT.

## 15 November 2026 — OWNER UPDATE: no manual backup gate in development

Existing automated encrypted DB+private-media R2 backup (**03:25 UTC daily**) and two-hour watchdog remain unchanged. **No development, integration, test, image build, merge or routine production release will demand another manual backup/restore run.** For a live cutover, use the existing scheduled backup and verified independent recovery evidence if still valid for current data and approved source; if failed/stale or mismatched, HOLD only that cutover and investigate the automatic job. This supersedes the earlier note that a **fresh manual pre-mutation G20 invocation** is itself mandatory. The previously tool-blocked operator action is historical and does not indicate the automatic cron is disabled. No existing backup receipt is fabricated or grandfathered as valid when the source/data state has changed. Custom Domain/provider activation remains separately gated by real credentials and DNS/TLS checks. No actual live deployment has occurred as of this policy change.

## 15 November 2026 — latest 72-migration integration and deployment HOLD

**This addendum supersedes the 71-migration counts below, which remain historical review evidence.**

- **Exact runnable source SHA**: `e6ba1c08f44a21ae5a2bff144912487631a2abb3`, already pushed to `integration/a00-feature-followup-review-20261114`. Added forward-only `086_auth_session_delete_lockdown.sql` and kept historical 001–085 checksums and reserved 070/079 untouched.
- **Confirmed live Postgres read-only:** 62 recorded migrations (Coupon 065 + separately installed Barcode 080), 10 candidate migrations pending, historical SHA-256 parity PASS. Generic `ozzyl_app` currently retains session DELETE, so **live security fix NOT deployed**. Production Auth Session, Auth Control and generic app are **three separate real login credentials** with correct inherited groups and no cross-role membership.
- **Exact 72-source independent real R2 recovery PASS:** encrypted database and private media were independently downloaded/verified from the genuine 2026-11-14T15:02:34.837Z operational R2 backup; disposable PG18 applied **62→72 / 10 forward / 0 replay** and verified historic Finance metrics, RLS, restricted roles, 1 real WebP **44,198 bytes** + media SHA-256; no live data altered. Exact 72-source Auth PG18 privilege matrix **116/116 PASS** and TypeScript **0 errors**. Previously certified Domain Owner/tenancy SQL 5/5 evidence is unchanged and reused.
- **Prepared immutable image:** `ozzyl-billing:candidate-e6ba1c08` built from exact source SHA, verified compiled API, Web and SQL083/086; previous active image is preserved under `ozzyl-billing:rollback-barcode-20261114-c13a1daa`. Image-only Compose overlay: `/data/pos/ozzyl-billing-production/compose.a00-e6ba1c08.yml`. Existing 21 app environment values match current running Compose; PostgreSQL persistent volume, private media bind and tunnel are unchanged. A disposable container using the release image connected to production PostgreSQL in **READ ONLY** and confirmed 62-row live history.
- **Current service smoke:** existing old Billing image healthy; PostgreSQL healthy; `/api/health` returned **HTTP 200**. **New image has NOT been started, SQL 086 NOT applied, no live user/session changed.**
- **Release STOP:** the required fresh immediately pre-mutation encrypted DB+private-media R2 backup operation was attempted, but the execution tool blocked the action at a safety check before execution. Never interpret existing 15:02 UTC archival evidence or this docs update as permission to bypass that block. Actual app deploy/migration must wait for a valid production operator checkpoint + release approval. No CI flag tampering, forged credentials, R2 marker, unsafe migration or proxy change.
- **Independent feature holds:** currently deployed environment still lacks `DOMAIN_CONTROL_DATABASE_URL`, `OZZYL_CF_SAAS_ZONE_ID`, `OZZYL_CF_SAAS_API_TOKEN`, `OZZYL_STOREFRONT_CNAME_TARGET`. These need real Cloudflare for SaaS provider, DNS TXT/CNAME/TLS and scoped credential setup; no merchant domain activation or provider transactions should be claimed. Physical printer/scanner merchant UAT remains unverified.
- Scope and rollback instructions: `docs/security/AUTH086-FORWARD-SESSION-DELETE-RELEASE-20261115.md` and `docs/CUSTOM-DOMAIN-SAME-VPS-SECURITY-20261114-BN.md`. **Recovery/source finishing READY; real production full release HOLD.**

## Verified on combined 71-migration source

| Verification | Result |
|---|---|
| TypeScript | PASS, 0 errors |
| React/Vite + Fastify production build | PASS (nonblocking chunk-size warning) |
| Domain A00/Pathao/Courier and CP88 paired-receipt unit tests | 15/15 PASS |
| CP88/G20 source, original-ledger and replay policy | 19/19 PASS |
| Local PostgreSQL 18 canonical migrations | 71 applied, 0/71 applied on replay |
| Actual isolated PG18 authenticated Owner/Courier/Domain Fastify API | 5/5 PASS; temporary distinct Domain Control writer LOGIN |
| Independent Auth ACL role matrix on matching 71-migration source | 116/116 PASS (11 positive, 105 negative) |
| Live PostgreSQL read-only historical ledger, 2026-11-14 23:36 UTC | 62 entries, Coupon 065 and independently deployed Barcode 080 SHA-256 parity PASS, 9 source migrations pending |
| Production scheduled-backup source audit, 2026-11-14 23:37 UTC | SCHEDULED_SOURCE_MATCH: release checkout `57645113c744ac5e1064f43050fcb74363224ccb`, current backup/restore script checksums match |
| Fresh DB+media restore success log marker | 2026-11-14 15:02:34.837 UTC; 18 historical success markers |
| New metadata-only V2 exact paired receipt check | PASS; matching DB/media archive ID patterns, ciphertext digest formats, 1 media object, 21-second pairing gap; **no independent R2 GET by this audit** |

Earlier A00 *different exact runtime SHA* six-shard regression: 942 PASS / 0 FAIL / 16 SKIP on `884c456e1ac5448440fd8509a5ca2b5585af023f`. Following project risk-based QA rules, this 900+ suite was not rerun after restricted domain command and CP88-only changes; above tests cover affected SQL and Auth/recovery interfaces. Do not represent the older regression as fresh exact-current-SHA full certification.

## Security fixes integrated
- SQL 083 now revokes direct generic app and dedicated writer DML to global public host mirror and shop's domain status/Cloudflare/TLS evidence. `domain_control_command` SECURITY DEFINER function validates exact current Owner session, tenant and subscription, locks rows and explicitly scopes state-changing actions to shop; public host lookup returns only truly active matching custom hostname and slug. Real isolated PG18 login, direct SQL and cross-tenant negative tests passed.
- A00 source audit reports `A00_CUSTOM_DOMAIN_PRIVILEGE_REVIEW_REQUIRED` (not old `HOLD`) because the unscoped direct SQL hazard is resolved; audit still explicitly forbids production GO pending independent effective live grants and Cloudflare DNS/TLS proof.
- New CP88 paired private DB/media identity contract binds actual R2 GET paths to an exact protected V2 receipt and SHA-256 check; original historical SQL migration SHA pin remains intact.

## Outstanding production-only dependencies
1. **No merchant custom-domain activation.** Production environment read-only checks show missing `DOMAIN_CONTROL_DATABASE_URL`, `OZZYL_CF_SAAS_ZONE_ID`, `OZZYL_CF_SAAS_API_TOKEN` and `OZZYL_STOREFRONT_CNAME_TARGET`. No new VPS required, but real Cloudflare for SaaS zone/hostname capacity/API authorization, DNS TXT+CNAME, actual edge TLS, scoped runtime credentials and live acceptance are mandatory. Do not invent tokens/zone IDs.
2. **Current 71-migration source not deployed.** Real production has 62 historical entries, 9 candidate migrations pending. Do not migrate merely on a backup success log. Independent exact-current-code encrypted DB+private WebP R2 GET/decrypt/isolated restored populated PG18 reconciliation, effective Auth/Domain/FInance ACL parity and rollback/operator signoff remain pending.
3. **Auth production Session DELETE revocation not applied.** Local QA-only unnumbered candidate proved 116 role checks, but no forward-only approved migration and credential/cutover proof for actual production `ozzyl_app`. Real live permissions cannot be described as patched.
4. **G20 full operator recovery certification:** the 14 Nov same-VPS operator checkout and success log are genuine operational evidence; this A00 check did not independently restore current 71-source archive, measure RPO/RTO, physical COMMIT-ACK-loss or failback. The actual scheduled next 03:25 UTC run must be checked after it occurs.
5. **Merchant/Android hardware acceptance:** real owner credentials for Pathao and Steadfast, merchant Cloudflare domain, signed Android physical printing/scanning and Shop UAT remain unverified. Provider sending, money, G10/G12, Marketing and payout remain OFF.

## Decision
**Code review/source finishing PASS; real production release HOLD.** Never bypass non-CI operator guards, apply live SQL, switch app/Docker version, overwrite R2 backup or enable unverified paid/provider flows on this evidence. A00 owns final integration, rollback and release approval. This document supersedes obsolete source-only risk summaries; it does not invalidate their historical evidence.
