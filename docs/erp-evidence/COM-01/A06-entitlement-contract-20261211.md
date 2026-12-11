# A06 COM-01 — Entitlement contract slice (2026-12-11)

## Scope
Bounded, isolated SaaS entitlement contract slice only. No runtime activation, no provider integration, no DB access, no activation mutation, no shared-file wiring.

## Base / branch
- Base: `origin/main` @ `3c10b793` ("feat(ap): add by-supplier AP aging grouping")
- Worktree: `/tmp/opencode/a06-com-entitle-20261211`
- Branch: `task/a06-com-entitlement-contract-20261211`
- Code commit: `1ebc5dda` (`feat(commercial): add fail-closed entitlement contract module`)

## Files changed (new files only)
- `src/commercial/entitlement-contract.ts`
- `tests/entitlement-contract.test.ts`
- `docs/erp-evidence/COM-01/A06-entitlement-contract-20261211.md` (this handoff)

No existing modules touched. No `src/app.ts`, no manifest, no tracker, no migration, no runtime wiring.

## Contract implemented
- Model: `planCode`, `featureKey`, `enabled`, optional `limits` (`{ key, value }[]`), `source` (`manual | admin | system`).
- Pure evaluator: `evaluateEntitlement({ planCode, featureKey, entitlements })`.
- Fail-closed results for: unknown plan, unknown feature for a known plan, disabled entitlement, invalid input, malformed matching record, ambiguous duplicate plan+feature records.
- No DB reads/writes. No activation/subscription mutation. No external provider calls.

## Commands run (targeted local QA)
```bash
# in /tmp/opencode/a06-com-entitle-20261211 (node_modules symlinked to /data/pos/ozzyl-billing-saas/node_modules)
npx tsx --test tests/entitlement-contract.test.ts
```

## Result
- PASS: `tests/entitlement-contract.test.ts` — 9 tests, 9 pass, 0 fail.

## Blockers
- None for this isolated contract slice.
- Not implemented (out of scope by design): DB-backed entitlement storage, admin settings/UI, runtime route/middleware enforcement, activation/renewal state machine, provider/payment verification, plan versioning/publish workflow.

## Next
1. A00 review the contract shape against COM-01 settings-driven plan/entitlement direction.
2. Next bounded slice: define a versioned plan/entitlement catalog source (settings/DB contract + migration owned by A00) and a server-side read-only resolver that maps shop subscription plan -> entitlement records without mutating activation.
3. Wire enforcement only through existing authorized server paths after A00 shared-file coordination; keep fail-closed default and immutable historical entitlement decisions.
