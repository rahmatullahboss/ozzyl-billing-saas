# A00 — Android Emulator Recovery + Real Fastify and Pharmacy Post-094 PG18 QA

**Date:** 2026-11-17 (Asia/Dhaka)
**Repository:** rahmatullahboss/ozzyl-billing-saas
**Base A00 source:** \`integration/a00-non-electronics-final-20261116\`
**Local exact tested source checkout:** original A00 code tree \`bf1e44c5b8be75a738c77981d5665604df180fbd\`; later A00 \`f274f6e23086d78e1c042d5302370a10e5c16680\` differs only by *two added files*, a focused QA documentation file and a pure guest calculation test. GitHub compare confirmed **no production source file diff** for these tests.
**Disposition:** Additional, genuine QA progress. **NOT Production GO.** Existing canonical main, live DB, live flags and production service unchanged.

## Emulator recovery — not reinstalled

The previously provisioned Android SDK was fully present at \`/opt/android-sdk\`, with Emulator 37.1.11, Android 15 google_atd/x86_64 system image and KVM acceleration. Pre-existing AVDs: \`ozzyl_billing_cap8_qa\`, \`ozzyl_agent03_p1_qa\`, \`mfs_e2e_api35\`. Initial \`adb devices -l\` showed **no online device**. Old \`emulator-5560\` was an ADB port/serial, not an AVD name.

Started existing \`ozzyl_billing_cap8_qa\` in headless KVM mode on port 5560. Android boot property \`sys.boot_completed=1\`, ADB \`emulator-5560 device\`, Android 15. **No uninstallation, reinstall or image download.**

## Verified native app and real server/PG evidence

1. \`npx cap sync android\`, \`npm run mobile:android:doctor\`, \`npm run mobile:android:release:preflight\`: **PASS**.
2. \`ANDROID_HOME=/opt/android-sdk OZZYL_ANDROID_QA_EMULATOR=emulator-5560 npm run mobile:android:qa\`: **9/9 instrumented cases PASS**:
   - Login cookie storage and restart persistence (2)
   - Native login cookie/session expiry and token redaction (1)
   - Private PDF URI sharing permission (1)
   - Native camera overlay/keyboard policy (1)
   - Startup login screen and read-only public API (1)
   - Guest Invoice draft WebView restart, route validation, explicit PDF document-picker approval (3)
3. **Real Android ↔ Fastify ↔ PostgreSQL 18**: Started a unique QA-only \`postgres:18\` container bound exclusively to \`127.0.0.1:55492\` (not the production \`ozzyl-billing-postgres-1\` container). Ran:
   \`ANDROID_HOME=/opt/android-sdk OZZYL_ANDROID_QA_EMULATOR=emulator-5560 npm run mobile:android:qa:fastify\`
   Result: **ANDROID_REAL_FASTIFY_QA_PASS, 2/2 Android instrumentation**; isolated 80-entry PG18 migration, restricted Auth Control/Auth Session login roles, three verified QA identities and two shops, three exact invoice postings, duplicate replay prevention, restricted Cashier/Cross-shop access, one idempotent WebP media event. The test script dropped its unique per-run QA database and temporary TLS key/issuer; outer ephemeral PG18 container was then stopped with \`--rm\`. **No production data, web host or live service changed.**

## Combined A00 Pharmacy Post-094 technical QA

Used a separate disposable PG18 container exclusively bound to \`127.0.0.1:55559\`, database \`pharmacy_post094_qa\`, synthetic shop identities and zero real approvals. This meets the script's explicit disposable-only URL/role/environment checks.

1. Applied all 80 registered combined A00 migrations: \`applied=80, skipped=0, ledgerEntries=80\`.
2. Applied \`docs/pharmacy/sql/UNNUMBERED_PHARMACY_POST094_CUSTODY_SAFETY.sql\` **only to this disposable QA database** using \`psql -v ON_ERROR_STOP=1\`; it was NOT numbered/registered in canonical migration manifest.
3. Ran:
   \`OZZYL_PHARMACY_POST094_DISPOSABLE_QA=1 NODE_ENV=test ... node --import tsx scripts/pharmacy-post094-pg18-qa.mjs\`
   Result: **PHARMACY_POST094_PG18_PASS, 21/21 groups PASS**; exact original GRN, FEFO 2-lot sale, recall/quarantine, controlled disposal and retry, canonical stock conservation, original supplier lot/AP credit, partial returned sale event attribution, idempotency under concurrent requests, independent operator revocation, cross-shop FORCE RLS, cashier denials, unaffected ordinary non-pharmacy checkout, and no false bank/refund proof.
4. Replayed registered manifest afterward: \`applied=0, skipped=80, ledgerEntries=80\`, no checksum mismatch.
5. Stopped and removed the ephemeral PG18 container. The experiment does **not** attest to actual production populated history, real licensed operator, physical dispensing or pharmaceutical regulatory approval.

## The gating differences and remaining P0/P1 blocks

- **Eliminated:** "Emulator missing" local infrastructure blocker; actual Android Native QA 9/9 and real Android/real Fastify/isolated PG18 2/2 have now executed and passed.
- **Eliminated for this source-only technical scenario:** "Combined A00 pharmacy Post-094 PG18 never run"—this 21-group isolated test actually ran. **Still NOT approved** as a numbered forward migration or real business activation.
- **Unresolved:** The six 087–092 MUS/Electronics SQL identity collisions. Independent Electronics owner must coordinate with A00 and real applied filename+SHA256 history before reserving/applying forward-only numbers. The new pharmacy SQL remains unregistered. Do not rename applied SQL or overwrite its checksums.
- **Unresolved:** G10 real downgrade physical cash payout + internal credit split, MUS combined financial promotions and selected-unit exchange, G16 actual branch/warehouse stock writer/cutover/transfer API/UI, high-volume RI coverage and exact source-based refund/supplier-return COGS, external marketing/bank settlement.
- **Unresolved:** Real physical Android printer/scanner/scale/merchant acceptance, regulated pharmacy operator/DGDA evidence, independent combined integration certification, populated production-copy/upgrade restore lineage and actual live rollout backup/cutover checks.
- **No deployment or main merge:** The entire A00 combined candidate remains OFF/HOLD until each release's applicable independent finance, schema, security and external requirements are satisfied.

This supplementary evidence updates the previous A00 hold's **Android emulator and Post-094 disposable PG18** test status only, **not** the main release decision. Risk-based QA rule applies: no needless repeat of unchanged tests.
