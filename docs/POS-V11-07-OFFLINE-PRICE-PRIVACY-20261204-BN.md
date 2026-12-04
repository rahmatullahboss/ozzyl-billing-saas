# POS V11-07 P0 — G15 Offline Catalog Price-At-Rest Redaction

**Date:** 2026-12-04 · **Base remote main:** `da74e5d794a346a33d90a79727ec7ddb937299da` · **Owner scope:** privacy-first G15 safe nonfinancial draft; no billing/financial-posting implementation or activation.

## Confirmed source finding
- Existing opt-in `G15ConnectedOfflinePanel` passes current catalog `unitPriceMinor` into `G15LocalRepository.cacheCatalog`. Original `G15IndexedDbStore` persisted the full product snapshot, including price; this was not a posted sale or negotiated customer quote, but a merchant financial value stored at rest despite nonfinancial-only cache intent.
- This change **stops writing the price** into IndexedDB and scrubs old stored v1 catalog prices on the next authorized scoped read. Existing local product IDs/name/unit/active/stock availability remain available as nonfinancial hints; customer PII, payment, session and negotiated invoice information are never introduced.
- Existing `G15MemoryStore` tests use the same real repository parser. No IndexedDB schema version bump or second database: a saved legacy record `revision:n` is read, price removed by an exact compare-and-set to `revision:n+1`, then the sanitized result returned. Concurrent CAS conflict fails closed; no old price is exposed on a failed migration. Old scopes not accessed by the current authorized actor are **not** silently enumerated or modified.

## Fresh server price requirement
- Existing G15 Reconnect API still returns the strict fresh price in **volatile review memory**; the server remains authoritative.
- Because the old offline price baseline is intentionally unavailable, every valid product review includes `PRICE_RECHECK_REQUIRED`. The operator must review the freshly retrieved unit price and explicitly acknowledge it before the **same existing G12 Hold-only** commit. Silent price changes, changed unit/stock, incomplete MUS mapping, revoked roles, uncertain requests and stale tokens remain blocked.
- `G15DraftSyncCoordinator.confirmServerDraft` requires explicit price acknowledgment and still sends the **exact same operation UUID** only to canonical server-held `DRAFT_ONLY`. It does **not** post bills, create payments, reserve stock, issue numbers or claim offline financial sale.
- Reused `web/commerce/g15-offline-store.ts`, `g15-draft-sync.ts`, `G15OfflineDraftPanel.tsx`; no new Billing page UI, POS financial writer, API, schema or settings flag.

## Actual QA
- `node --import tsx --test tests/g15-offline-sync.test.ts tests/g15-offline-concurrency.test.ts tests/g15-recovery-finish.test.ts` → **41/41 PASS, 0 FAIL, 0 SKIP**, including 3 new tests for omitted persistent price, legacy price CAS cleanup and mandatory fresh quote acknowledgment.
- `npx playwright test --config browser-tests/g15-price-privacy.config.ts` → **2/2 PASS** in real Chromium IndexedDB: new cache never includes price even across browser reload; old v1 cached quote is removed, revision incremented and another actor's catalog remains inaccessible. The first attempt hit transient Vite navigation reload; exact rerun was **2/2 PASS**, without changing the tested source. QA uses no Production account/API and 0 financial writes.
- `npm run typecheck` PASS, `git diff --check` PASS.
- `npm run mobile:android:sync` PASS, `npm run mobile:android:release:preflight` `PACKAGE_CONFIG_PASS`. `ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk ./gradlew :app:assembleDebug --offline --no-daemon` → **BUILD SUCCESSFUL** on the second run (first host-side 120s command timeout). Android internal QA `com.ozzyl.billing` versionCode **17**, versionName `1.2.14-offline-privacy-qa.20261204`, minSdk24 targetSdk36, APK v2 **debug** signature verified. Local debug QA APK SHA256: `688e63644e012c1dbc8398263c14ef92157fb8584e8008168d25d30de313a5f0`.
- Production source ledger independently read-only verified **237/237**, no pending or mismatch before release. Reuse earlier same-app 28/28 connected PG18 cash/GRN/refund evidence; no changed financial writer.

## Scope and open blockers
- G15 safe Offline Draft remains explicit opt-in **default OFF**. Do not unilaterally enable an encrypted financial queue, post offline invoices/payments or store provider/card data. Current G15 can only create a reviewed **G12 server Hold**, not a completed offline sale. Full completed-sale offline custody needs reviewed encrypted device key store, authorization expiry/revocation, immutable signed quote, idempotent canonical invoice writer, device theft/recovery and independent physical Android acceptance.
- Legacy catalog price cleanup occurs when **that actor/shop catalog is next read**, not across other actors' offline stores. No production-client IndexedDB content was read by this QA. The app does not certify that every existing device was migrated.
- Android debug package is **not** release signed, installed on a real device or Play-distributed. Financial GL, provider-confirmed bKash/Nagad settlement, VAT compliance and physical device merchant tests are separate OPEN work.

## Release
Source/production state will be filled only after an actually verified guarded image-only release. A Git merge alone is not proof of a live Web rollout.
