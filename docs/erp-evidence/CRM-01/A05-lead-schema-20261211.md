# CRM-01 / A05 — Lead/Follow-up Schema Contract (2026-12-11)

## Scope
- Bounded, unblocked CRM foundation slice only: isolated lead/follow-up contract/schema module.
- No messaging send, no publish side effects, no payment/stock writer, no app wiring.

## Base
- Repo: `/data/pos/ozzyl-billing-saas` (isolated worktree)
- Worktree/branch: `/tmp/opencode/a05-crm-lead-schema` / `task/a05-crm-lead-schema-20261211`
- Base: `origin/main` @ `3c10b7935281577dba14c870a50a65c1ea3f588f` (`feat(ap): add by-supplier AP aging grouping`)

## Files changed (new only)
- `src/crm/lead-schema.ts`
- `tests/crm-lead-schema.test.ts`
- `docs/erp-evidence/CRM-01/A05-lead-schema-20261211.md`

## Contract (implemented)
- `CrmLead` strict schema (`z.strictObject`) with no side effects.
- Fields:
  - `leadId` (UUID, required)
  - `shopId` (UUID, required)
  - `customerId` (UUID, optional)
  - `name` (trimmed, 1..120, required)
  - `phone` (BD mobile, normalized to `+880...`, required)
  - `source` (trimmed, 1..60, required)
  - `status` enum: `new | contacted | qualified | won | lost`
  - `nextFollowUpAt` (optional ISO datetime with timezone, strict regex + parse check)
  - `note` (optional, trimmed, 1..1000 when present)
- Exports: status values/type, field schemas, `crmLeadSchema`, `parseCrmLead`, `safeParseCrmLead`, inferred types.
- No imports from existing business modules; no DB/network/send/publish logic.

## Commands / QA
- `npx tsx --test tests/crm-lead-schema.test.ts` (worktree; used existing node_modules symlink to `/data/pos/ozzyl-billing-production/node_modules` because worktree had no node_modules)

## Result
- PASS: 7 tests, 7 pass, 0 fail.

## Not touched
- `src/app.ts`, migration manifest, tracker, existing modules/routes/writers untouched.

## Blockers / risks
- No runtime route/DB table wired (intentional; out of bounded slice).
- `nextFollowUpAt` accepts ISO datetime with explicit timezone (`Z` or offset); naive local datetime is rejected by design (strict).

## Next (A05)
- Add CRM lead persistence/repository contract (shop-scoped) with explicit migration/manifest ownership via A00.
- Add follow-up listing/filter schema (status, due before/after) and API read/write slice with tenant/RBAC tests.
- Keep messaging/publish/campaign sends separate (coordinate with existing G11 consent/messaging boundaries).
