# OPS-06 — Owner-authorized Android release signing key custody (2026-12-07)

Owner explicitly authorized creation and secure retention of a new release signing key. GitHub release inventory at review time: 17 listed releases, all internal QA prereleases. No configured prior production signing environment or key in the checked project-specific custody directories. External/Play signing history not independently verified. Do not replace a legitimate pre-existing production signing identity if one is later identified.

## Actual custody and verification

- Server: pcare; outside all Git worktrees: `/home/user/.config/ozzyl-billing/android-signing/`.
- Encrypted PKCS#12 keystore `release.p12`, mode 0600; credential environment file `release.env`, mode 0600; directory 0700. Generated with a cryptographically random 256-bit password, RSA 3072, SHA-256 certificate signature, 12000-day validity. Private key generated in memory and persisted only in encrypted PKCS#12. Never print or commit passwords, key bytes or env contents. No other copy or offsite backup verified.
- Alias: `ozzyl-billing-release`. Public certificate SHA-256 fingerprint: `DCF6F4E7E0DEEB9D3DAB0E704AC9E83CE8AF7D5F7F7D84CFB3E2881836603CFF`.
- Initial Java generation attempts timed out, no keystore produced; Python cryptography successfully generated encrypted keystore, verified key/cert pair and reloaded the package. Independent Java keytool `PrivateKeyEntry` verification PASS with identical fingerprint. Do not regenerate this key on retry.
- Owner-signed Android v44 / versionName 1.2.41 candidate branch `task/ops06-android-release-v44-20261207` at `5826af366993be1c2d75e3e0722f3ae796705168`. Source fetch timed out twice during high server load; matching version-only local change applied to retained QA worktree `/data/pos/pos-ops06-systemwide-android-20261207`, not Main. Actual signed assembleRelease timed out twice; no signed release APK verified or distributed. Do not mark v44 released or merge candidate based on a failed build.

## Continue normal release, using existing key

Use exact reviewed candidate source, verify the existing shared bundled assets or run normal Capacitor sync, then normal Gradle signing configuration from the restricted `release.env` without printing its contents. Build APK/AAB, verify version, certificate SHA256, release security flags, artifact hashes and compatibility. Record actual results, merge without force and distribute only verified artifacts through the intended channel. Debug-signed earlier QA installations cannot in-place update to a different signing certificate; back up necessary local drafts before uninstalling any test installation. Owner key backup should be separately secured off-host; no automatic copying to an external destination performed.

Production Web/backend system-wide operation does not require Android package distribution. Do not redeploy the server or require per-shop activation for this Android-only change.
