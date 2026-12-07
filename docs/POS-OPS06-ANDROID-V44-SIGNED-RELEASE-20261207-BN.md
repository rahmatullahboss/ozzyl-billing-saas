# OPS-06 — Android v1.2.41 (44) signed release evidence (2026-12-07)

Owner authorized creation and retention of the release key and completion of Android packaging. Existing shared Web/Capacitor source, no new app or backend implementation. Tested source `5826af366993be1c2d75e3e0722f3ae796705168`; equivalent version-only integration over current Main `3a8f15796915d2527fc0a4cf07bd686c1df6004f`. Diff from v43 tested source contains only version, docs and QA code; bundled runtime assets unchanged.

## Verified artifacts

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| APK | 28850818 | `87c3a77a4f1db76342522b976bf3961c69d8696246ed46d0cf4390c8128043d7` |
| AAB | 16703164 | `30f1f4e7467139b401c28c9b0f982b039eaa9efced7e172a846fcd4f628cd21a` |

Package `com.ozzyl.billing`, versionCode 44, versionName 1.2.41, min SDK 24, target SDK 36. Both signed by preserved owner-controlled RSA3072 key with public certificate SHA256 `DCF6F4E7E0DEEB9D3DAB0E704AC9E83CE8AF7D5F7F7D84CFB3E2881836603CFF`. Never publish credential contents or keystore. Local retained evidence worktree: `/data/pos/pos-ops06-systemwide-android-20261207`.

- Normal package preflight PASS. After earlier Gradle timeouts, separate cached offline assembleRelease and bundleRelease both BUILD SUCCESSFUL (36s/20s).
- APK apksigner v2 PASS, exactly one expected signer; aapt package/version confirmed. AAB jarsigner exit 0 and jar verified, no unsigned-entry warning, expected self-signed certificate and JarFile/JarInputStream ordering warnings; certificate fingerprint independently matched by Java keytool. No Play ingestion claim.
- 126/126 packaged Web files byte-identical to previously tested dist/web in both artifacts; no remote preview, mixed content or WebView debugging.
- Actual release APK installed on dedicated read-only emulator-5560; package version 44 and non-debuggable flag verified, cold activity launch PASS, login UI dump confirmed login/email/password controls. Removed only previous disposable AVD app; no real device or merchant login/write. Own AVD stopped. Prior v43 native tests reused for unchanged runtime; signed Google OAuth identity and physical scanner/printer not exercised.
- Build warning: Google identity library Kotlin metadata 2.4 vs toolchain 2.2 appeared during successful APK build; existing Gradle deprecation/SDK warnings. No claim that Google login with new release certificate has been certified.
- Production read-only probe PASS: G07_G08_SYSTEMWIDE_LIVE_CONFIRMED, both runtime/compiled flags true, ALL_SHOPS, writer intact, 262 migrations, anonymous 401. No server change.

## Distribution and custody

**Private owner-access distribution completed.** [GitHub release](https://github.com/rahmatullahboss/ozzyl-billing-saas/releases/tag/android-v1.2.41-signed-v44-20261207) at integrated source `c922475e`, published as a prerelease in the verified private repository. Both `app-release.apk` and `app-release.aab` are uploaded, and GitHub API readback confirms exact size and SHA256 for both. No secrets uploaded. Public Play Store submission, Google OAuth registration of release signing fingerprint, physical Android hardware/upgrade verification, off-host encrypted key backup remain separate. Earlier debug-signed QA installation cannot update in place to the newly signed release; preserve any required local draft data before removing a test installation. Subsequent releases must reuse the same retained key and increment versionCode. No per-shop activation required.

[Key custody](POS-OPS06-ANDROID-OWNER-KEY-CUSTODY-20261207-BN.md) · [Native inventory QA](POS-OPS06-NATIVE-REAL-INVENTORY-20261207-BN.md)
