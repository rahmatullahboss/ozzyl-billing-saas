# ERP-ASSET-01 / A04 — Asset register schema foundation

- Agent: A04 (Assets/Budget)
- Slice: isolated asset register contract/schema foundation (no GL posting, no depreciation journal)
- Branch: `a04/asset-schema-foundation`
- Base: `origin/main` @ `3c10b7935281577dba14c870a50a65c1ea3f588f` ("feat(ap): add by-supplier AP aging grouping")
- Worktree: `/tmp/opencode/a04-asset-20261211`
- Date: 2026-12-11

## Scope / contract

Implemented a pure, isolated asset-register schema/contract module (new files only). No DB, no routes, no GL posting, no depreciation journal, no shared-file edits.

Fields covered (strict validation):
- `assetId` (UUID, required)
- `shopId` (UUID, required)
- `name` (trimmed string, 1..160, required)
- `category` (trimmed string, 1..120, required)
- `acquisitionDate` (ISO `YYYY-MM-DD`, real calendar date, required)
- `acquisitionCostMinor` (integer minor units, safe, 0..1_000_000_000_000)
- `residualValueMinor` (integer minor units, safe, 0..acquisitionCostMinor)
- `usefulLifeMonths` (integer, 1..1200)
- `status` (`draft | active | disposed`)
- `branchId` (UUID, optional/nullable)

Guards: `z.strictObject` rejects unknown keys; residual cannot exceed acquisition cost; money/life are integer+safe; date is calendar-validated.

## Files changed (new)

- `src/assets/asset-schema.ts`
- `tests/asset-schema.test.ts`
- `docs/erp-evidence/ERP-ASSET-01/A04-asset-schema-20261211.md`

## Commands / QA

Environment note: worktree had no `node_modules`; used existing local symlink for QA only (no package install):
- `ln -s /data/pos/pos-gl05be-qa-20261209/node_modules node_modules`

Targeted test (requested):
- `npx tsx --test tests/asset-schema.test.ts`

Result: **PASS** (10 tests, 10 pass, 0 fail, 0 skipped).

## Pass / fail

- PASS: targeted schema contract tests.
- NOT RUN: full `typecheck`/full suite (not requested; out of scope for this isolated slice).

## Blockers

- None for this isolated foundation slice.
- ERP-ASSET-01 lifecycle/posting work depends on A01 GL posting contract/mapping authority (per parallel plan: "draft events only until A01 posting contract"). No GL/journal work attempted.

## Next

1. A00 reviews/assigns next ERP-ASSET-01 sub-slice (e.g. asset register repository/DB migration number reservation via A00, or depreciation schedule pure contract) on a fresh branch from refreshed main.
2. When A01 provides approved asset posting event contract, add draft asset lifecycle events (acquisition/depreciation/disposal) without direct journal posting.
3. Keep fixed-asset register separate from inventory-for-resale and do not infer opening cost without evidence.
