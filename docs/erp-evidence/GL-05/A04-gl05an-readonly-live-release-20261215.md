# GL-05AR — GL-05AN read-only Production release receipt

**Date:** 2026-12-15 (Asia/Dhaka). **Verified, deployed GitHub Main:** `044ca86f62201fd95d320dc31180c2ddcc50cbb3`.

## Scope and guardrails

- Guarded app-only cutover: `ozzyl-billing:gl05ak-partial-adjustment-20261214` → `ozzyl-billing:gl05an-tax-receivable-readonly-20261214`.
- GL05AN Owner UI and server provide **read-only** partial-return recorded tax/receivable evidence review; privileged original tax data remains unexposed to generic app role.
- No production SQL migration, GL posting, automatic refund, source privilege change, manual backup, production database restore or financial/stock write.
- Main difference from the last GL05AN release build was documentation-only. Image pinned to exact GitHub Main SHA and code/container artifact checks by release guard.

## Actual verified release gates

`node --experimental-transform-types scripts/gl05an-tax-receivable-live-release.mjs preflight` returned:
```json
{"status":"GL05AN_PREFLIGHT_PASS","source":"044ca86f62201fd95d320dc31180c2ddcc50cbb3","schema":328,"productionChanged":false}
```

`GL05AN_OPERATOR_RELEASE=YES node --experimental-transform-types scripts/gl05an-tax-receivable-live-release.mjs apply` returned:
```json
{"status":"GL05AN_LIVE_VERIFIED","source":"044ca86f62201fd95d320dc31180c2ddcc50cbb3","image":"ozzyl-billing:gl05an-tax-receivable-readonly-20261214","schema":328,"postgresUnchanged":true,"envExact":true,"financialRowsUnchanged":true,"anonymousReturnHttp":401,"anonymousRestaurantHttp":401,"automaticPosting":false,"rollbackRequired":false}
```

**Independent post-cutover inspection:** `ozzyl-billing-app-1` = new image, `healthy`, revision = `044ca86f`; storage preflight = `HEALTHY`, 76.48 GiB free (5.4% /data), min 5%; existing canonical encrypted R2 DB+private media paired restoration audit = `FRESH_DB_MEDIA_RESTORE_MARKER` and no forced manual backup.

## Worktree cleanup and retained Compose sources

- Removed **22 confirmed clean, merged, inactive Git worktrees** via `git worktree remove` without `--force`.
- Preserved worktrees with local modifications, untracked files, or commits not ancestors of Main; preserved `/data/pos/ozzyl-billing-saas` and active Production data.
- Two PRC01 Compose overlay files were still referenced in the live container's 134-entry Compose file list. Restored **only** `ops/releases/prc01-global-price-app.yml` and `ops/releases/prc01-global-price-migrate.yml` under the required historical directory from the exact merged Main. Both were SHA-256 matched to source, with no full worktree recreation.
- All 134 Compose references were present for successful GL05AN preflight; unmodified Postgres Compose hash and runtime/env parity checks passed.

## Remaining scope (not claimed complete)

Automatic partial-return COGS posting (GL05AM candidate), independently verified original tax readback/adjustment, accounts receivable posting and refund settlement remain held behind separate PostgreSQL/security/accounting acceptance. This receipt certifies **GL05AN read-only Production application release only**, not production admission of private financial SQL candidates.
