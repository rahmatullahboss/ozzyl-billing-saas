# Ozzyl Billing — একই VPS-এ Merchant Custom Domain: Security ও Release Runbook

**তারিখ:** 14 November 2026. **Status:** নিরাপদ সোর্স ও isolated PostgreSQL QA প্রস্তুত; production activation ও প্রকৃত DNS/TLS provider evidence আলাদাভাবে প্রয়োজন। এই নথি production GO নয়।

**Production read-only configuration check (14 November 2026):** বর্তমান Billing VPS-এর protected production environment-এ `DOMAIN_CONTROL_DATABASE_URL`, `OZZYL_CF_SAAS_ZONE_ID`, `OZZYL_CF_SAAS_API_TOKEN` এবং `OZZYL_STOREFRONT_CNAME_TARGET`—চারটিই configured নয়। তাই API fail-closed; কোনো বাস্তব custom domain/TLS activation দাবি করা যাবে না। Credential/zone/site validation ছাড়া কাল্পনিক value বসানো বা existing provider permissions বাড়ানো নিষিদ্ধ।

**Deployment update (15 November 2026):** SQL083 command-only security and verified-host resolver are now installed in production as part of the **72/72 migration**. The production `DOMAIN_CONTROL_DATABASE_URL` and independent Cloudflare for SaaS/DNS/TLS configuration remain unconfigured, so real merchant custom-domain activation is still **OFF/HOLD**. This is intentional fail-closed behavior; core Billing on the same VPS is live. See [A00 production cutover](A00-20261115-PRODUCTION-CUTOVER-EVIDENCE-BN.md).

## Architecture: নতুন VPS নয়

Ozzyl Billing-এর Fastify/React/PostgreSQL/Docker **বর্তমান একই VPS-এ** চলবে। দোকানদার তাদের নিজস্ব `shop.example.com` ব্যবহার করলে HTTP request প্রথমে **Cloudflare for SaaS (Custom Hostnames)**-এর DNS/TLS edge-এ পৌঁছাবে, তারপর বর্তমান Billing origin/tunnel-এ যাবে। একটি Verified hostname কেবল তার নিজের shop-এর public storefront দেখাবে; billing API, cashier/admin route, অন্য shop বা private API প্রকাশ করবে না। Database tenancy ও RLS অপরিবর্তিত।

যে Cloudflare for SaaS zone/Custom Hostnames সক্ষম এবং উপযুক্ত API token আছে, সেই edge-ই বর্তমান implementation-এর TLS provisioning ব্যবস্থা। **শুধু VPS-এ Cloudflare tunnel থাকলেই arbitrary merchant host-এর certificate/ownership automatic হয় না।** Cloudflare for SaaS না থাকলে আলাদা audited Caddy/on-demand ACME + domain approval endpoint/issuance limit দরকার হবে; সেটি এই patch-এর অংশ নয়। কখনো অজানা DNS/CNAME/Cloudflare zone ID বানিয়ে কনফিগার করা যাবে না।

### Owner onboarding

1. authenticated shop OWNER নিজস্ব public **subdomain** দেন। Canonical IDNA/ASCII নাম; scheme, path, port, wildcard, IP, internal domain, `ozzyl.com` reserve rejection।
2. Server একটি cryptographic 256-bit random challenge দেয়। Owner DNS-এ `_ozzyl-verify.shop.example.com` TXT-তে নির্দিষ্ট proof প্রকাশ করেন; backend DNS lookup দিয়ে মিলিয়ে নেয়।
3. Owner domain-এ approved `OZZYL_STOREFRONT_CNAME_TARGET` CNAME দেন; সেটি বাস্তবে lookup করে যাচাই করার পর edge-এ **একটি** hostname provisioning request যায়।
4. Cloudflare response অনিশ্চিত হলে `RECONCILE_REQUIRED`; blind duplicate POST নিষিদ্ধ। API result-এর hostname, provider ID, SSL status এবং পুনরায় TXT+CNAME proof মেলানোর আগে public hostname bind করা যায় না।
5. DB transaction একসঙ্গে domain row + `shops.storefront_active_hostname` আপডেট করে। DNS/TLS ভেঙে গেলে `REFRESH` public mirror clear করে। Offboard-এ আগে public mirror unbind, পরে provider DELETE এবং confirmed ফলের ভিত্তিতে record update। Provider uncertain হলে automatic reuse নিষিদ্ধ।

## Database authority (P0 fix)

- `ozzyl_app` generic role: domain status read **শুধু tenant RLS-এর অধীনে**; কোনো domain INSERT/UPDATE/DELETE, mirror UPDATE, বা protected command EXECUTE নয়।
- `ozzyl_domain_control_writer`: **NOLOGIN, NOINHERIT, no CREATE/BYPASSRLS/superuser** group; dedicated separate server-side LOGIN-এ কেবল membership ও command EXECUTE দেওয়া হবে। কোনো `shops`, domain, audit table SELECT/INSERT/UPDATE/DELETE granted নয়, even if `SET app.shop_id` forged।
- `public.domain_control_command(shop,actor,session_digest,action,payload)`: SECURITY DEFINER, fixed search path, static action whitelist, no dynamic SQL, required current owner email+session+membership+active subscription validation **on every command**; row locks and every table mutation explicitly constrained by `shop_id`. Credential theft alone cannot update global mirror or claim another merchant's edge/TLS state.
- Commands: REQUEST, READ, DNS_VERIFIED, PROVISION_BEGIN, MARK_RECONCILE, SAVE_EDGE, REFRESH, DISABLE_BEGIN, DISABLE_FINISH. Unknown commands, stale state, wrong shop/session, duplicate hostname and revoked/expired owner fail closed. Immutable append-only audit for request, activation and confirmed offboard.
- Public `resolve_active_storefront_hostname(host)` returns only shop ID/slug, not private token or provider data; canonical `ACTIVE` + `ssl_status=ACTIVE` + verified Cloudflare registration and exact mirror must all match. Generic application role cannot query cross-tenant domain rows through FORCE RLS. A stale mirror, unknown hostname or disabled shop yields no result.
- Dedicated credentials `DOMAIN_CONTROL_DATABASE_URL` must be stored only in protected server config, different from ordinary `DATABASE_URL`, DB owner, Auth, Finance, dealer and consent writer logins. App role never inherits Domain Control. Enforce least privilege and deny every new direct grant in migration guard.
- SQL 083 **not applied in live production** as of previous 62-entry source audit. Editing it is only allowed while exact live migration-history readback proves 083 absent. If 083 becomes applied with a different checksum, **STOP** and create a separately numbered forward-only containment migration; never change a previously applied checksum.

## Request throttling and edge readiness

- `PUT /storefront/domain`: 6/hour; `verify`: 12/10 minutes; `provision`: 3/hour; `refresh`: 12/10 minutes; `disable`: 4/hour, under the existing trusted-ingress Fastify IP rate-limit policy. Provider API also has an 8-second bounded timeout and rejects redirects; failed/uncertain provisioning cannot silently retry POST.
- Official Cloudflare edge readiness is `result.status=active` **and** `result.ssl.status=active` **and** DNS pointing at the real SaaS target; one without the others is not accepted. Cloudflare for SaaS fallback origin must already route to the same VPS app/tunnel through trusted HTTPS ingress.
- References: https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/start/getting-started/ and https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/domain-support/hostname-validation/validation-status/ .

## Same-VPS production setup and certification

Before feature flags or merchant hostnames are activated:

- Confirm Cloudflare for SaaS custom hostname capability for the selected zone, approved scoped API token, real `OZZYL_CF_SAAS_ZONE_ID`, `OZZYL_CF_SAAS_API_TOKEN`, `OZZYL_STOREFRONT_CNAME_TARGET`, trusted host forwarding and TLS to the existing VPS origin. Use one verified backend destination and HTTPS; do not expose Docker/PostgreSQL publicly.
- Provision a unique least-privileged `DOMAIN_CONTROL_DATABASE_URL` login with secret rotation plan, no `ozzyl_app` membership, no owner/superuser/financial privileges. Independently verify **effective** PG18 grants and denials for both separate LOGINs, not only code regex.
- Use actual DNS TXT+CNAME+provider hostname+TLS proof, including wrong-tenant, revoked membership, expired subscription, ambiguous provider response, offboard, stale refresh, cross-shop/Host header and conflict tests. Confirm rate limits on write/provision/refresh operations and Cloudflare hostname quota.
- A00 must approve exact SHA and forward-only migration namespace; complete real current R2 DB+private-media backup/independent restore and affected PostgreSQL schema/replay/Finance/RLS gate. Verify rollback (application-only, never destructive SQL rollback), 24h operational alerts and actual public/owner route smoke. **Do not activate feature until these finish.**
- Real printer/scanner UAT and unrelated billing module tests are separately scoped: do not rerun the entire 900+ suite merely for this domain permission change. Run focused local SQL/HTTP/role and real restored-copy migration evidence.
