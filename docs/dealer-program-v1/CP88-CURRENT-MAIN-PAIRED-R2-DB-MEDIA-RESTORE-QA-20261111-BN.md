# CP88 — Current-main-safe joined R2 Database + Private Product Media Restore QA

**Date:** 11 November 2026 (Asia/Dhaka)  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Safe branch:** `integration/cp88-current-main-joined-media-qa-20261111`  
**Exact tested code SHA before this report:** `e86d78abe41d5a5ecd5e13b1f0ff0c51f74103bf`  
**Latest main incorporated:** `57668948c4a162979743f3db80c75b5cf92fd381`  
**Decision:** **Real paired private R2 DB/media recovery QA PASS; live migration, legal consent activation and production release NO-GO.**

## Why a new main-based branch was necessary

The older `integration/cp88-media-restore-release-evidence-20261111` inherited CP86's alternative `054_marketing_consent_event_custody.sql` and `055_marketing_consent_authority_locks.sql`. The actual reviewed latest `main` now has entirely different authoritative forward-only SQL:

- `054_marketing_consent_events.sql`
- `055_cogs_evidence_sidecar.sql`

Both use the same numeric migration slots and must **never** be merged or re-labelled as equivalent. CP88 **did not merge** that old branch into latest main. Instead it created `integration/cp88-current-main-joined-media-qa-20261111` *from main*, imported only four additive backup/media verification helper and test files, and patched the latest-main restore checker additively. All current-main SQL `001–055`, consent/COGS app routes, Dealer application routes, checked-in legacy finance code and core UI remain unchanged.

In particular the newest main restores/certifies four additional FORCE RLS tables: `marketing_consent_events`, `cogs_product_valuations`, `cogs_opening_evidence` and `cogs_stock_events`, and the existing specific consent/COGS INSERT/UPDATE/DELETE grant checks. The CP88 patch **retains** these tests. It also validates entire migration filename/SHA-256 ledger, exact rerun idempotency, product-media metadata SHA digest and restricted cash-refund executor ACL.

The current main **registers** customer Consent and COGS evidence source routes and provides different SQL permissions from CP86. Do not apply CP86's old "no consent route/no app INSERT" claim to current-main source; check actual policy and deployment separately.

## Actual read-only R2 recovery run

At exact SHA `e86d78abe41d5a5ecd5e13b1f0ff0c51f74103bf`, executed:

```bash
CP88_R2_QA_READONLY=YES CP88_EXPECTED_SHA=<exact HEAD SHA> \
 node --env-file=/data/pos/ozzyl-billing-production/.env.production \
 scripts/cp88-r2-joined-media-restore-qa.mjs
```

Observed **`CP88_INDEPENDENT_DB_MEDIA_R2_RESTORE_PASS`**.

- Source production-backup log marker: **2026-11-10 11:04:19.424 UTC** for the encrypted DB.
- Matched unique private media archive timestamp: **2026-11-10 11:04:56.082 UTC**, exactly **37 seconds** later. R2 object listing occurred via **authenticated GET only** and backup object retrieval via **Wrangler R2 GET**; no bucket object created/deleted/uploaded.
- Two authenticated AES-256-GCM encrypted backup archives independently downloaded under a random 0700 local temporary directory. The PostgreSQL archive restored into **disposable PG18 loopback-only Docker**, authenticated and migrated only there.
- Main's source manifest **51/51 filenames and SQL byte SHA-256** matched final `schema_migrations` table. Restored backup originally had **35** historical migrations; **16** candidate migrations 040–055 applied; second replay applied **0, skipped 51**.
- **20 historic money/stock/customer/finance aggregate fingerprints** unchanged; **23 historical FORCE RLS tables** PASS plus **4 current-main Consent/COGS FORCE RLS tables** PASS; Shop-to-Shop isolation, finance integrity **7/7**, app role least privileges, restricted cash-refund NOLOGIN role and refund function isolation PASS. No actual production query was changed.
- Independently decrypted **one actual WebP media object, 44,198 bytes** from the private encrypted media archive. Exact 64-hex object key, SHA-256 and byte count were compared to an independently restored `product_media` table's `[object_key,content_sha256,byte_size]` canonical digest. Full bytes were written to a new 0700 temporary directory with file mode 0600 and **re-read from disk for independent SHA-256**.
- `productMediaDbReferenceSha256Matched=true`, `independentMediaDiskByteSha256Pass=true`, `mediaObjectBytesCertified=true`, media object count **1/1**, **no mismatch**, no missing or extra manifest offsets.
- SHA-256 encrypted media archive: `7ba4c714ed4649f590e1e8983bca487ffb7c4ff5fa1553afdbd2cca1da291452`.
- All temporary R2 archive copies, decrypted private files and disposable PostgreSQL container **removed** in finally/cleanup; no production media directory, database schema, billing data, live Docker app, or payment-provider service changed.

The exact pairing is corroborated by timestamps and full metadata checksum parity; there is no false claim that *every* subsequent R2 archive or new production write was recovered. This specifically certifies the 2026-11-10 11:04 UTC paired backup set.

## Exact-SHA regression matrix

| Verification | Outcome |
|---|---|
| CP88 independent encrypted-media hardening, current-main migration collision guards, source role and R2 read-only tests | **11/11 PASS** |
| Dealer, RI02/03, RI05 and RI07, current-main migration/security/native focused suite | **173/173 PASS** |
| POS finance, supplier refunds, stock and money calculations | **100/100 PASS** |
| Dealer Admin Chrome | **31/31 PASS** |
| CP82 synthetic Dealer Public/Portal Chrome | **7/7 PASS** |
| Built React Dealer Public/Portal Chrome | **6/6 PASS** |
| Built React Owner/Cashier Intelligence Chrome | **4/4 PASS** |
| RI02 Product Intelligence Chrome + RI07 Consent UI Chrome | **1/1 + 1/1 PASS** |
| **Total selected browser regression** | **50/50 PASS** |
| TypeScript `npm run typecheck`; Vite frontend, Fastify build | **PASS** (nonfatal existing Rollup chunk size warnings) |
| Actual live production ledger READ-ONLY inspection | **35 recorded, 0 unknown/checksum conflicts; 16 pending 040–055** |
| Actual source files `sql/054_marketing_consent_events.sql`, `sql/055_cogs_evidence_sidecar.sql` | **Unmodified, authoritative main** |
| Current-main ancestry at final fetch | **PASS**, 0 commits behind `57668948...` |
| Main merge, live production migration, customer campaign, payout | **NOT PERFORMED** |

## What is NOT certified or enabled

1. **Customer identity/legal consent:** Source integration is NOT verified customer authorization or an approved privacy/notice/retention/STOP policy. The new main's consent SQL/route registration must be independently reviewed for intended security and default-on/off behavior. Historical phone data is not affirmative marketing permission. No actual SMS/WhatsApp/Email campaign was sent.
2. **COGS and Dealer finance activation:** The 055 COGS source sidecar and 040–053 Dealer migrations are candidates; production still has only 35 historical SQL entries. Main-side route presence does not prove actual production deployment or verified historical profit. Bank/bKash Merchant remains unverified; no Dealer commission payout authorized.
3. **Real merchant physical UAT:** 38mm barcode/QR sticker printer, POS58/POS80 printer, cutter, scanner, Bangla thermal encoding, cash drawer and staff/shop-witnessed usage require separate real-hardware verification. Browser tests are not physical device certification.
4. **Future backups:** This tested a particular actual paired R2 DB/media archive, not continuous verification of all later objects, offsite retention policy, restoration time targets or a production failback event. Repeat on newest approved backup at any actual change window.
5. **Release authority:** Human-reviewed legal/privacy and provider approvals, current live schema/consent identity checks, hardware/UAT, main release freeze and explicit Owner GO are **still missing**. Never call the paired backup recovery PASS a production release GO.

**Conclusion:** CP88's original real R2 DB+media recovery achieved independently proven byte integrity and has now been safely rebased *by selective additive changes* onto the authoritative current main. **NO-GO for main deploy or production migrations until separate sign-offs; old conflicting CP86/CP88 SQL branch must not be merged.**
