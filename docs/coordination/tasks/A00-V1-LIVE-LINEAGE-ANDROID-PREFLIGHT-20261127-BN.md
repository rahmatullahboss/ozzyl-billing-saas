# Ozzyl Billing — Live canonical migration identity / Android source build preflight

**Observed:** 2026-11-27, UTC ~17:35 · **Repo:** `rahmatullahboss/ozzyl-billing-saas`.
**Tested source:** `4dd11b64d0f9d0f364014fa7085cb1a539d446a5` on the Integration-derived isolated QA worktree.
**Disposition:** **PREP PASS / PRODUCTION HOLD**. No migration admission, main merge, traffic cutover or deployed code is implied.

## 1. Production canonical lineage (read-only, live)

New `npm run release:v1:live-lineage:check` invokes `scripts/a00-v1-live-canonical-ledger-readonly.mjs`.

- Fixed local canonical container `ozzyl-billing-postgres-1`, database identity `ozzyl_billing`, within a genuine PostgreSQL **BEGIN TRANSACTION READ ONLY**.
- Reads only `schema_migrations.filename/checksum`; never accesses customer, tenant, invoice, money or PII rows. No SQL writes, environment secrets emitted, or changes to source/expected historical evidence.
- Parses exact database+filename+hex SHA-256 identities and rejects duplicate/malformed/extra rows.
- Reuses the **87 historical +144 review-only proposal source SHA-256 verification** and original canonical historical lineage checker; compares all current rows to the previously authorized read-only raw snapshot. Mismatch of any raw row or unauthorized proposed 102–245 entry fails closed; does not infer any new production admission.
- Live **72/72** raw source identities match the prior snapshot. Canonical raw SHA-256 **`926eb3ad6275f77aeb298df2f3e6bdd543aef68ad46eb55361f9860096515ca7`** identical on both sides. **EXIT 0; `LOCAL_CANONICAL_LINEAGE_MATCH`**.
- The tool reports `allInstallationsAttested:false`, `allInstallationsInspected:false`, `productionSqlAuthorized:false` and `ownerAndDeviceReleaseAccepted:false` regardless of a canonical match. This is deliberately not a whole-estate or cutover GO control.

Native source tests `node --test tests/a00-v1-live-canonical-ledger-readonly.test.mjs` **5/5 PASS** including fake DB, duplicate or malformed row, canonical historical drift, proposed unadmitted SQL and missing rows.

## 2. Existing full admission gate

`npm run release:v1:admission:check` remains **exit 2 / HOLD**, precisely:
- `INSTALLATION_CENSUS_NOT_ATTESTED` — actual complete Billing PostgreSQL installation list, including off-host/offline, not established
- `NOT_ALL_INSTALLATIONS_INSPECTED` — fresh authorized per-installation read-only checksum evidence unavailable for unknown additional installations

`src/migration-manifest.ts` has 87 registered identities; canonical production applied only 72. `A00-G11-G16-231-REVIEW-MANIFEST-20261127.json` tracks additional **144 forward proposals (102–245)** and explicitly has `ADMISSION_HOLD`, `a00NumberReservationApproved:false` and `productionSqlAuthorized:false`. Do **not** run arbitrary candidate SQL on live PostgreSQL or claim 231 migrations are installed by the existing `npm run db:migrate`.

Existing read-only encrypted R2 PostgreSQL + private-media paired restore-marker check **PASS** at `2026-11-27T03:25:01.612Z`, no manual backup/recovery triggered.

## 3. Android source-level and native build readiness

On the existing clean Integration-derived React/Vite + Capacitor Android worktree:

- `npm run mobile:android:sync`: **PASS**; reuses built shared web assets and generated `android/app/src/main/assets/capacitor.config.json`; does **not** release an APK.
- `npm run mobile:android:release:preflight`: **PACKAGE_CONFIG_PASS** (no remote JS WebView, no cleartext/network override, no native debug logging, protected Android backup / scoped provider).
- `npm run mobile:android:doctor`: **PASS**.
- `ANDROID_HOME=/opt/android-sdk JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 ./gradlew :app:testDebugUnitTest --tests com.ozzyl.billing.OzzylApiPolicyTest --no-daemon`: **PASS**, local JVM native API transport policy tests. First attempt without SDK variables failed; fixed command environment, no source-code bypass.
- Same environment `./gradlew :app:assembleDebug --no-daemon`: **PASS**. Debug-only local APK SHA-256 `50b6350a1a9d37992f4b73de2a267a66c341c4b9e20b49b12777a18fa823cd39`. Debug APK is **not signed production release**.
- Android ADB device inventory was **empty**. Therefore emulator integration, Android10 physical merchant, camera HID scanner and real Bluetooth/USB POS58/POS80 printer acceptance are **NOT RUN / NOT CERTIFIED**.
- Capacitor sync rewrote one *generated tracked* Gradle module path to a linked QA dependency checkout. That one local generated edit was restored to the exact original HEAD, ensuring no transient QA path is merged into source; after restore, git status **clean**.

## 4. Deployment boundary

Read-only host inventory identified `ozzyl-billing` as the only observed running canonical PG18 billing deployment; `ozzyl-billing-local` is stopped dev candidate, and `nexopos-demo` is unrelated MariaDB. This is **not** proof that no off-host/offline installations exist.

Available /data shared filesystem free space approximately **37 GB of 1.4 TB (~2%)**. No new large Docker full source image build, clone or protected backup duplication should proceed without approved storage headroom and nondestructive plan. Build is already validated locally; running live release on uncertain disk headroom is risky.

**Outstanding release gates:** owner-attested whole actual Billing installation census; per-installation raw checksum lineage; reviewed original-source equivalent 144 migration admission/namespace approval; non-fabricated unknown historical COGS exceptional acceptance; final independent entire-V1 source/hardware acceptance; owner Finance and serial/inventory signoff; signed Android/merchant physical UAT; exact production image/source build identity and controlled rollback/traffic cutover.

**No live PostgreSQL DML/DDL, migration application, main merge, production container replacement, hardware/provider activation, signing, deletion or release occurred in this audit.**
