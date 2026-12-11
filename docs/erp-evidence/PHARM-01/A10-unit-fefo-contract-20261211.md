# A10 — PHARM-01 unit-aware FEFO contract test (2026-12-11)

- Agent: A10 (Pharmacy)
- Branch: `task/a10-pharm-pg18-verify-20261211`
- Base: `origin/main` @ `3c10b793` (`feat(ap): add by-supplier AP aging grouping`)
- Worktree: `/tmp/opencode/a10-pharm-a10pg18` (fresh isolated from origin/main)
- Scope: ONE bounded pharmacy verification slice only. No rebuild, no gate weakening, no posting enablement.

## What changed

Added a focused pure contract test for an existing untested pharmacy rule: `src/pharmacy/unit-aware-fefo.ts` (MUS-04 multi-unit selling planner) had no dedicated test. The new test exercises the real planner (no mocks) for checkout unit-to-base-piece conversion, FEFO aggregation/split-back, and fail-closed return/original-factor behavior.

New file:
- `tests/pharmacy-unit-aware-fefo.test.mjs`

## Why this slice

- `planPharmacyUnitCheckout` / `planPharmacyUnitReturn` are existing pharmacy batch/dispense/return planning rules with no direct unit test coverage (confirmed by absence of `*unit-aware-fefo*` test).
- The prompt preferred a real local PG18 integration test for an existing pharmacy route/repo gap; the project's pharmacy PG18 QA scripts require a pre-provisioned disposable DB on fixed local ports (e.g. `127.0.0.1:55559/pharmacy_post094_qa` with `OZZYL_PHARMACY_POST094_DISPOSABLE_QA=1`) following the LOCAL_TEST_ONLY/docker pattern. No such disposable pharmacy QA DB/container was available in this environment, and the only visible local PG18 container (`scalius-local-postgres-18` on 55489) is not an Ozzyl disposable QA DB; touching it would violate "disposable PG18 DB only / must not touch production/shared data". Per prompt fallback, a focused pure contract test was added instead.
- No production touched, no DB written, no gates weakened, no posting enabled.

## Commands (targeted, pcare/worktree only)

```sh
# worktree
cd /data/pos/ozzyl-billing-saas
git worktree add -b task/a10-pharm-pg18-verify-20261211 /tmp/opencode/a10-pharm-a10pg18 origin/main
ln -s /data/pos/ozzyl-billing-saas/node_modules /tmp/opencode/a10-pharm-a10pg18/node_modules

# targeted QA (pcare, local only)
cd /tmp/opencode/a10-pharm-a10pg18
npx --no-install tsx --test tests/pharmacy-unit-aware-fefo.test.mjs
```

## Result

PASS (targeted).

```
TAP version 13
# tests 9
# suites 0
# pass 9
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

Covered cases (real module, no mocks):
- Checkout converts box/strip/tablet quantities to base pieces, aggregates per product, plans FEFO once, and splits allocations back to original sale lines preserving line order and batch identity.
- Different products planned independently (no batch blending).
- Missing policy evidence fails closed (`PHARMACY_POLICY_EVIDENCE_MISSING`); unapproved dispensing fails (`PHARMACY_NOT_APPROVED`).
- Unknown/inactive/cross-product selling unit rejected (`PHARMACY_UNIT_NOT_AUTHORIZED`).
- Fractional tablet / invalid quantity / empty lines rejected.
- Invalid/overflowing unit factor and piece overflow rejected.
- Return uses original sale factor and preserves original batch identity; inspected-approved return yields `SALEABLE` disposition.
- Return is fail-closed when original batch quarantine/recall flags are missing or inspection not approved (`QUARANTINE` disposition).

## Files changed

- `tests/pharmacy-unit-aware-fefo.test.mjs` (new)
- `docs/erp-evidence/PHARM-01/A10-unit-fefo-contract-20261211.md` (this evidence)

## Blockers / risks

- No disposable Ozzyl pharmacy PG18 QA DB (55559/pharmacy_post094_qa pattern) was provisioned in this environment; PG18 route integration for batches/trace read path not executed here. A follow-up can run `pharmacy-post094-pg18-qa.mjs` / a new read-only batches-endpoint PG18 QA on the canonical disposable DB.
- Existing dirty/unrelated worktree `/data/pos/ozzyl-billing-saas` (task/a00-erp-orchestrator-20261211) was not touched.

## Next

- Provision canonical disposable pharmacy PG18 QA DB and add/run a read-only HTTP PG18 QA for `GET /api/shops/:shopId/pharmacy/batches` + `GET /api/shops/:shopId/pharmacy/lots/:batchId/trace` asserting expiry/custody classification (GRN_PROVENANCED/EXPIRED/RECALLED/QUARANTINED/DEPLETED/near_expiry) on synthetic data.
- Consider adding `tests/pharmacy-unit-aware-fefo.test.mjs` to the pharmacy source test script in a separate scoped change (shared package.json; not modified here).
