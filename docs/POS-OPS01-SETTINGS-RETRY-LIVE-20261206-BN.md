# OPS01 — Settings retry/readback reliability LIVE (2026-12-06)

Prior [release HOLD and verified rollback](POS-OPS01-SETTINGS-RETRY-RELEASE-HOLD-20261206-BN.md), PR #149, source `e66958273017a44c67956608066db8377b713325`. New image `ozzyl-billing:ops01-settings-retry-e6695827-20261206`; prior stable GL05AC `ozzyl-billing:gl05ac-tracked-origin-2ddc8481-20261206` remains available.

## Exact-image isolated startup QA

`OPS01_IMAGE_STARTUP_QA=YES node scripts/ops01-settings-exact-image-startup-qa.mjs` on pcare, tested commit `7d7f15b3a1a325cd9a04e991016de5409c83f1a8`. Initial bridge network allocation failed; runner switched to a disposable PostgreSQL18 network-none namespace with only the synthetic image containers sharing its loopback. No production network, credentials, volumes, external mail, or merchant data. Random QA identities and cleanup by label.

- Actual bundled migrator installed 262 canonical migrations on the disposable cluster.
- Old exact image: direct readiness 200 in 6754ms, Docker healthy in 16183ms.
- Candidate exact image: direct readiness 200 in 1794ms, Docker healthy in 16364ms.
- Both returned Settings page and JS asset 200, anonymous Settings 401, disabled G07/G08 routes 404. Runner exited 0, disposable containers removed.
- Earlier production readiness timeout was not reproduced. Its exact cause remains unconfirmed; no claim that a particular host condition caused it.

## Production retry and independent readback

Read-only dry-run verified 63 existing Compose overlays, exact 262 checksums, valid existing paired recovery evidence and image-only delta. Same reviewed candidate and existing release runner `scripts/ops01-settings-retry-image-only-release.mjs` were reused (no new source, no migrations, no new backup). Actual explicit deployment returned `OPS01_SETTINGS_RETRY_IMAGE_RELEASE_PASS` in 29689ms. App healthy, PostgreSQL container unchanged, other Compose fields unchanged, public Storefront parity PASS, anonymous Settings denied 401, G07/G08 routes 404.

Independent post-release inspection: new image running healthy, PostgreSQL18 healthy, restricted Commerce writer configured, owner credential absent, G07/G08 flags unset, both allowlists empty, 262 migration receipts and zero inventory module preference rows. No merchant activation, stock change or financial mutation. Local browser 2/2 and real HTTP 9/9 acceptance remain applicable to the unchanged underlying backend.

**Status: Settings reliability fix LIVE, G07/G08 default-OFF.** Approved production QA shop and authenticated live activation/merchant hardware UAT remain open. Earlier paired-flags image is stale; regenerate from the actual current source before any pilot rollout. Do not reuse GL05AB paired image. Preserve the writer overlay and all previous financial configuration. 
