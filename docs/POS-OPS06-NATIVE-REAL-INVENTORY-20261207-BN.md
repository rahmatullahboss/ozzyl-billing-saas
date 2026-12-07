# OPS-06 — Android native transport → real Fastify/PG18 inventory QA (2026-12-07)

Scope: reuse existing native Android E2E class and disposable Fastify/PG18 harness. Base Main `9a51e35c7c3618f7d29ac448be1937afeead1ab3`; tested task `2544b8f7be94da9841f34f7068640176fd3c45ca`. No runtime or database schema changes. Exact previous v43 APK remains byte-identical: SHA256 `7772bfaeb445118d48d8e10087eb7003dec9b8ccde66be9996e495202ecfddc6`.

## Engineering

- Added focused native transport test in existing `OzzylFastifyBillingE2ETest.java`, reusing test-only TLS trust, native session cookie handling and isolated server. Reused `verify-android-real-fastify.mjs` and `verify-electronics-disposable-pg18.mjs` with new `android-inventory` suite. Restricted Commerce settings writer created only for this suite in disposable PG; no generic app grants.
- Early attempts exposed environment blockers: cold emulator boot, generic managed terminal CI marker on pcare, occupied legacy QA port 55492, and Docker dynamic host port reported in runtime NetworkSettings rather than requested HostConfig. Explicitly opted-in local pcare-only focused suite permits generic CI marker, still blocks production mode/GitHub Actions/Codespaces. Dynamic loopback port selected by Docker; validate exact random container name, label, postgres:18-alpine, tmpfs, requested loopback-only binding and actual allocated port before writes. Other services untouched. Failed temporary containers cleaned. No live credentials or database access.
- Local Android instrumentation APK build PASS, Node syntax checks PASS. Existing dedicated AVD booted read-only/no snapshot; actual installed native test executed over isolated TLS proxy and Fastify with synthetic identities, not synthetic API responses.

## Exact result

`OZZYL_ELECTRONICS_DISPOSABLE_QA=YES OZZYL_ANDROID_QA_EMULATOR=emulator-5560 ANDROID_HOME=/opt/android-sdk JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 node scripts/verify-electronics-disposable-pg18.mjs android-inventory`

Exit 0, `ANDROID_REAL_INVENTORY_QA_PASS` / `A00_ELECTRONICS_DISPOSABLE_PASS` / `A00_ELECTRONICS_DISPOSABLE_CLEANED`.

- Native instrumentation **1/1 PASS**; real password login for three synthetic verified identities, two distinct shops; unauthenticated denial and logout.
- Both G07/G08 default ON without per-shop opt-in or allowlist. Owner A creates a variant, stock count 10→9, exact approval replay, independent module opt-out/re-enable and Settings replay. Owner B still has both features with no overrides/events; foreign shop access and cashier writes denied.
- Independent database readback: 1 variant, 1 count, stock 9, 4 immutable preference events for A, 0 for B, **0 invoices**. Synthetic database removed, dedicated restricted roles cleanup and own Docker container removed. Own verified emulator stopped. Production app and PostgreSQL healthy, previous system-wide live image unchanged.

## Disposition

This closes focused real Android native inventory API engineering QA, complementing earlier installed WebView synthetic UI (1/1), 28 JVM, 7 emulator tests and isolated exact-image HTTP evidence. It is not real merchant data testing, full Android UI-to-real-API billing acceptance, physical phone/scanner/printer verification, production signing or package distribution. No runtime redeploy necessary; no new app version or APK needed. Existing Android artifact retained. Earlier `android-real` general billing suite not rerun; focused mode only.

[Prior native emulator evidence](POS-OPS06-V43-NATIVE-INVENTORY-EMULATOR-20261207-BN.md) · [Production system-wide evidence](POS-OPS01-G07G08-SYSTEMWIDE-LIVE-20261207-BN.md)
