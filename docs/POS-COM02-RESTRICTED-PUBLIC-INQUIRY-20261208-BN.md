# COM-02 — Public Partner Application Restricted Ingress
**Date:** 2026-12-08
**State:** VERIFIED_LOCAL, intake remains OFF by default. Not a live Partner registration, commission or payout release.

## Reused components
- Existing `/dealers` landing, `/dealers/apply` (still paused), current `dealer_applications` and `dealer_application_receipts`, admin application review, shared privacy version `dealer-inquiry-v1-2026-11-07`.
- Existing Dealer control plane and signed contract are unchanged. No new customer/merchant money tables or parallel Dealer program.

## Engineering slice
- New **SQL284** creates `ozzyl_dealer_public_ingress` as a NOLOGIN, non-superuser, non-RLS-bypass group; never grants it to ordinary POS app, Dealer membership group or Auth Control writer.
- A SECURITY DEFINER function executes only under an independent, externally provisioned, restricted LOGIN belonging to the new group. Direct application-contact table SELECT/INSERT/UPDATE/DELETE and raw rate-limit table access are denied.
- Inquiry is strict schema validated, consent-version bound and idempotent: HMAC-derived request key/contact/network fingerprints; exact retries return original immutable receipt; changed same-key data rejected. No bank, NID, money or credentials accepted by form. The server does not return contact existence or PII.
- A new PostgreSQL transactionally atomic abuse-control table limits the inquiry source to **4 new requests/hour/network** and **2 new requests/day/phone** across independent web instances, not just local Fastify workers. Database role cannot enumerate buckets; no public endpoint can erase them.
- A separately authenticated operator-only helper can delete expired rate buckets in bounded 1–100 SKIP LOCKED batches with explicit approved policy/role proof. It is NOT scheduled and never runs on Production without authorized retention procedure.
- Runtime switch requires distinct public-ingress credential, signed-off legal/retention/abuse release booleans, exact consent version, retention 1–365 days and runtime HMAC key. Default Production config remains OFF; browser Privacy/Terms/Contact are still published-paused until independently approved.
- No automatic dealer approval, territory assignment, signed contract, lead transfer, subscription collection, earned commission, payout, refund or entitlement.

## Verified isolated QA
- **270 canonical PostgreSQL 18 migrations fresh-apply and no-op replay PASS**.
- Real Fastify 202 inquiry, exact idempotent retry 202, mismatched replay conflict 409, forbidden extra field 422, normalized Bangladeshi phone and consent. Synthetic release flags were used **only in disposable QA**.
- PostgreSQL role checks: app/Dealer role cannot execute function, inquiry role can execute but cannot select/insert underlying contact tables. Independent login with NO superuser or bypass passes; network/contact quota enforced via database even outside Fastify. Real application and receipts only in temporary QA DB; no Dealer, money or settlement created.
- Restricted operator test removes one expired synthetic rate bucket; unapproved role rejected.
- Portal regression focused suite **24/24 PASS**; TypeScript and G07/G08-enabled Web/API build PASS.

## Not yet authorized for public launch
An enabled form collects names, phone numbers and other personal data. Real live release additionally requires:
1. Owner-approved truthful registered entity, contact, localized published privacy notice and Dealer Terms with exact purpose, retention, withdrawal/correction contact, processors, backup retention and complaint handling. **Do not assert a legal approval from a code flag.**
2. Confirm Cloudflare ingress cannot be bypassed or forged; distributed rate limits, audit without body/IP disclosure and abuse monitoring are tested against the real ingress.
3. Provision unique public-ingress DB LOGIN externally with least privilege and dedicated TLS-verified runtime credential; install SQL284 using exact canonical migration and fresh DB/media recovery evidence. No secret in git or docs.
4. Prove actual deletion/retention policy including receipts, APPROVED/legal-hold exceptions and all backups. Newly introduced HMAC rate buckets must be purged after expiry by approved operator.
5. Independently review any stored same-phone application whose original `purge_after` has expired before release; append-only request receipts do not automatically refresh an expired application's lifecycle.
6. After those steps, authorize legal publication and deliberately activate runtime + frontend gates. The exact frontend code intentionally does **not** display a live application link in this slice.

No Production request, payment, commission or payout should be fabricated to test this path.
