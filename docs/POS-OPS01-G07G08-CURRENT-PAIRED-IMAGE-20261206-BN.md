# OPS01 — Current source paired G07/G08 image (2026-12-06)

**Status: CURRENT_PAIRED_IMAGE_VERIFIED / WAITING_FOR_APPROVED_SHOP.** Production Settings reliability source `e66958273017a44c67956608066db8377b713325`; latest Main baseline `df192e84ecfc765a93ad26e17c09f4fc67c1d6a1`. Prior GL05AB paired image is stale.

## Build provenance
`node --experimental-transform-types scripts/ops01-g07g08-bounded-rollout.mjs --build-web-only`, after local offline locked dependency installation. Preflight authenticates exact live source input trees, ledger checksums, writer login, healthy app/PG, flags OFF. Reuse exact running Settings image, replace compiled Web bundle only, both Vite flags true; source label and paired flags on new image. Dockerfile-specific context contains only compiled web assets. Verified live base image ID and exact old layer prefix + two web layers, runtime user/command/entrypoint/workdir/env/ports unchanged. No change to backend, migrations or dependency layers. Full build remains supported; offline mode avoids earlier network install timeout.

New image: `ozzyl-billing:ops01-g07g08-pilot-e66958273017`. **Not deployed.** Existing release tooling still requires one explicitly approved UUID + slug, actual current source parity, restricted writer, recovery evidence, exact Compose delta and explicit deploy/apply flags.

## Exact-image acceptance
- Deployment policy: 6/6 PASS, syntax PASS.
- `OPS01_PAIRED_IMAGE_QA=YES node scripts/ops01-paired-image-http-qa.mjs` at `8d509ed344ee0dc179f0152574d922c1d6d67252`: disposable PG18 network-none namespace, actual bundled migration 262/262; no production network/volume/credential. Synthetic verified Owner A/Owner B/Cashier identity fixtures; real password login creates sessions (no direct session/preference seed). Restricted Commerce writer used via HTTP.
- Candidate readiness 200 in 4848ms, Docker healthy 16122ms, Settings HTML/JS 200, mounted anonymous Settings/Stock Count/Variants 401.
- Only A allowlisted; before Owner opt-in, both modules OFF and routes 404. Owner B outside allowlist denied, Cashier/foreign access denied; real Owner A opt-in of both modules and identical replay accepted. Only A gets both route reads 200, B 404, Cashier and foreign-shop access 403. Opt-out returns 404, four immutable history events, real logout. `OPS01_PAIRED_IMAGE_ISOLATED_HTTP_PASS`; runner exit 0, own QA containers removed. Prior real registration/stock/variant workflow 9/9 retained; this is additional exact-image acceptance, not a repeat or live UAT.
- Independent production preflight after build: WAITING_FOR_APPROVED_SHOP, 262 checksums, healthy services, writer verified, both flags OFF, current paired image ready, no shop selected. No production changes.

## Remaining external dependency
A genuine approved dedicated live shop and verified login access are required before activation. No existing real shop guessed; no production direct session, user, stock or preference write. Once supplied, re-read actual running source and regenerate paired image if needed, dry-run/apply one-shop overlay, then authenticate and opt in via existing Owner Settings and complete live UAT. Physical Android/scanner/printer remains separate. 
