# OPS-01 — G07/G08 bounded pilot release preparation (2026-12-06)

**Status: PAIRED_IMAGE_READY / WAITING_FOR_APPROVED_SHOP.** Production remains healthy with both modules OFF. No shop selected, no owner preference or merchant stock/financial record changed, and no new deployment performed.

Base Main `2864095a09018eafa55d31624c9931ddf93a8a29`; exact running GL05AB source `b2ffdf53165b80224cc453153f895133955b7d4f`. Main and running image build inputs are identical (src, shared, web, sql, Dockerfile, package files, TypeScript/Vite configs and expiry worker). Existing SQL275, restricted writer and 262 canonical receipts retained.

## Verified evidence

| Verification | Result |
|---|---|
| Read-only live preflight | PASS: app/PG healthy, 262 checksums, actual restricted writer login, three SQL275 tables FORCE RLS, normal app cannot execute writer |
| Explicit shop selection policy | 6/6 focused Node tests PASS; exact UUID + slug + explicit selection, paired flags, Compose delta, QA eligibility |
| Missing selection / wildcard negative execution | Both rejected before deploy (exit 1) |
| Paired Vite build | PASS, image `ozzyl-billing:ops01-g07g08-pilot-b2ffdf53165b`, source label and both build-flag labels verified |
| Post-build read-only check | WAITING_FOR_APPROVED_SHOP; image prepared, flags OFF, Production unchanged |
| Shop discovery | 8 live shops, no inventory preference or event rows; a name-pattern candidate has 15 invoices, 2 products, 1 active Owner and no active Cashier. Not verified as an approved isolated QA shop; no live merchant selected |

## Operator release procedure

Reuse `scripts/ops01-g07g08-bounded-rollout.mjs` (Node 22 `--experimental-transform-types`). Do not guess the shop or mint a session. Use the actual explicitly approved shop UUID and slug, supplied privately as `OZZYL_OPS01_PILOT_SHOP_UUID`, `OZZYL_OPS01_PILOT_SHOP_SLUG` and `OZZYL_OPS01_PILOT_OWNER_APPROVED=YES`.

- `--check`: exact selected identity and active Owner/subscription readback, separate conservative empty QA-shop check; no selection returns WAITING_FOR_APPROVED_SHOP.
- `--build`: paired Vite image from exact current live build inputs, no runtime changes. Rebuild if source inputs change.
- `--deploy` with `OZZYL_OPS01_PILOT_DEPLOY=YES`: dry-run exact Compose delta (app image + two backend flags and two single-shop lists). Apply only with `OZZYL_OPS01_PILOT_APPLY=YES`. Preserves prior image, all other env/config, PostgreSQL container and recovery evidence; readiness/anonymous authorization/storefront postflight; rollback on failure.
- `--verify`: read-only source, image, allowlist, writer and Owner preference readback.
- Operator eligibility alone does not enable a feature. Owner must separately opt in through existing authenticated Settings. Perform actual write UAT only on explicitly approved isolated synthetic shop with legitimate Owner/Cashier credentials; no direct session creation or production data deletion.

The prepared image has not been started in Production. Actual selected-shop Compose dry-run, rollout, authenticated positive/negative E2E and native hardware acceptance remain pending. Other source-pinned releases currently require default-OFF; coordinate future image builds to preserve paired flags and the approved scope once a pilot goes LIVE. Do not alter the allowlist through an unrelated release.

Prior [writer release](POS-OPS01-COMMERCE-WRITER-LIVE-20261206-BN.md) · [Master Tracker](POS-MASTER-TRACKER-BN.md) · [Issue #28](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/28).
