# Agent 1 — Original tracked sealed BOX / loose serial return PG18 acceptance

**Date:** 2026-11-23
**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Task branch:** `task/agent1-g16-mus-physical-final-20261123`
**Last A00 candidate checkpoint compared:** `4bc3a5cfc1c6bab08db1870962e630827858719f`
**Previous Agent 1 patch:** `55c2d377875e8d88626bebad56447501301d0a0f`

## Source-first disposition

Reviewed `AGENTS.md`, Master Completion Tracker, A00 Divergent Branch Reconciliation, the predecessor Agent A historical combined sealed+loose return, current A00 candidates **#37** `serial_p0_canonical_mixed_returns_UNNUMBERED.sql` and **#90** `agent_a_tracked_mixed_pack_return_UNNUMBERED.sql`, canonical `src/order-partial-return-repository.ts`, `src/order-partial-return-preview.ts`, `src/order-delivery-schema.ts`, and existing real tests.

**No duplicate writer or ledger is necessary for the verified scenario.** The original tracked pack/loose path already exists under the canonical `g16_apply_original_partial_return` and serial return helper. Earlier audits had *not* verified actual 110-candidate Fastify/PostgreSQL behavior for combined sealed+loose original tracked invoices; this continuation adds those regression fixtures and evidence rather than importing older divergent SQL.

| Scenario | Source classification | Latest disposable PostgreSQL 18 / Fastify observation |
|---|---|---|
| Unpaid tracked two-BOX order; one handed-over original intact BOX received, one reserved BOX released | `ALREADY_IMPLEMENTED_AND_INTEGRATED / QA_PROVED_FOR_CASE` | Returned 2 physical serial pieces only, released 2 reserved serials, preserved original stock/valuation, concurrent replay 200/201; malformed same pack for release rejected 409 |
| Fully paid tracked two-BOX cancellation without any handover | `ALREADY_IMPLEMENTED_AND_INTEGRATED / QA_PROVED_FOR_CASE` | Released 4 reserved serials, actual original 400 minor collected refund recorded exactly once, 0 physical RETURN events, 0 restocked pieces, physical/COGS unchanged; duplicate release IDs rejected 409 |
| Fully paid tracked 2-BOX mixed intact+damaged original handed-over receipt | `ALREADY_IMPLEMENTED_AND_INTEGRATED / QA_PROVED_FOR_CASE` | Original 4 physical pieces sold; inspected intact BOX restores exactly 2, damaged BOX 2 remain `RETURN_NONSTOCK`; original known asset delta exactly -200, missing/different original damaged group 409, concurrent replay 200/201 |
| One fully paid tracked invoice with both an intact sealed BOX and loose original serial | `ALREADY_IMPLEMENTED_AND_INTEGRATED / QA_PROVED_FOR_CASE` | Both lines handed over; one atomic `PARTIAL_ITEMS` original refund 300 minor, intact BOX restores exactly 2 serials, loose item exactly 1, wrong serial 409 with zero stock mutation, replay 200/201 |
| Preexisting immediate mixed pack refund / whole carton loss and exact original WAC | `ALREADY_IMPLEMENTED_AND_INTEGRATED / QA_PROVED_FOR_CASE` | Existing 5 positive groups on same clean 110-candidate install PASS; separate prior whole-carton loss + one-sided QA 6/6 PASS |

## Exact change

Only `scripts/agent-c-g16-packed-refund-cost-http-qa.ts` was extended behind opt-in flag `AGENT1_TRACKED_MIXED_PACK_QA=YES`. This adds **four** real authenticated original HTTP + SQL assertion groups; existing default test runs unchanged. No feature SQL, `src` writer, finance authority, existing migration, 110-candidate manifest, `main`, live shop settings or production deployment was touched.

The test uses authentic original sealed+loose GRN, original `/orders` issuance, physical serial/pack handover, canonical `/orders/:id/returns` and original immutable serial return and movement tables; it checks invalid identities fail without stock changes, original received-versus-release counts, exact valuation, damaged nonstock, actual refund source, and replay. Synthetic events only.

## Disposable verification

**Fresh, newly created** local `postgres:18` `127.0.0.1:55688/g16qa` (container `ozzyl-agent1-tracked-final-55688`). No production or merchant DB credentials. Clear `DATABASE_URL`, `DATABASE_OWNER_URL`, `G16_DATABASE_URL`, `CASH_REFUND_DATABASE_URL`, `PGHOST`, `PGPORT`, `PGDATABASE` for every invocation; the scripts reject ambiguous databases and require loopback `g16qa`.

| Command (after clearing connection env) | Result |
|---|---|
| `A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=55688 node --import tsx scripts/a00-combined-candidate-fresh-pg18-qa.ts` | **110/110 candidate installs PASS**, canonical 87-entry migration ledger unchanged, QA-only |
| `A00_COMBINED_DISPOSABLE_QA=YES AGENT1_TRACKED_MIXED_PACK_QA=YES G16_QA_PORT=55688 node --import tsx scripts/agent-c-g16-packed-refund-cost-http-qa.ts` | **9/9 PASS** incl. four new tracked physical/financial acceptance groups |
| `A00_COMBINED_DISPOSABLE_QA=YES A00_FINAL_COMBINED_QA=YES G16_QA_PORT=55688 node --import tsx scripts/a00-g16-paid-unhanded-return-http-qa.ts` | **6/6 PASS** original paid/unhanded cash, noncash, cross-tenant, concurrency |
| `node --import tsx --test tests/tracked-mixed-pack-return.test.ts tests/serial-physical-pack-plan.test.ts` | **12/12 PASS** |
| `npm run typecheck` | **PASS** |

## Continued canonical FULL_RETURN evidence (same day)

Beyond the four new `PARTIAL_ITEMS` cases above, review of
`src/order-full-return-repository.ts` distinguished the direct `FULL_RETURN`
endpoint from a `PARTIAL_ITEMS` operation whose `allReturned` flag is true.
The existing canonical return writer already supports both; no new SQL was added.
The same test script now accepts another opt-in
`AGENT1_FULL_MIXED_PACK_QA=YES` flag and adds two authenticated cases:

1. **Entire original paid BOX + loose serial handed over**: exact physical
   receipt for both lines, 3 original serial units restocked (2 sealed + 1 loose),
   original stock/WAC fully restored, original refund 300 recorded once,
   wrong loose serial rejected with no physical changes, replay 200/201.
2. **Partially handed-over original paid mixed invoice**: BOX originally
   handed over and physically returned, loose item still reserved. The direct
   full-return request includes only the truly handed-over BOX. Original BOX
   restores 2 physical pieces, loose item releases 1 original reservation,
   *never* invents a received serial or extra stock. Forged receipt for the
   unhanded loose line rejects with `PHANTOM_PHYSICAL_RETURN` (HTTP 409),
   and replay is idempotent.

**Final clean-disposable checkpoint:** newly created private PostgreSQL 18
`127.0.0.1:55690/g16qa` container (`ozzyl-agent1-full-final-55690`).
The canonical **110/110** combined QA-only SQL candidates installed
successfully; original registered **87** migrations remained unchanged.
The command below then passed **11/11 groups**:

```bash
env -u DATABASE_URL -u DATABASE_OWNER_URL -u G16_DATABASE_URL \
  -u CASH_REFUND_DATABASE_URL -u PGHOST -u PGPORT -u PGDATABASE \
  A00_COMBINED_DISPOSABLE_QA=YES AGENT1_TRACKED_MIXED_PACK_QA=YES \
  AGENT1_FULL_MIXED_PACK_QA=YES G16_QA_PORT=55690 \
  node --import tsx scripts/agent-c-g16-packed-refund-cost-http-qa.ts
```

Both historical source branches remain *semantic-review* lineage, not required
source merges for these observed positive and negative canonical paths.
**Do not mark all old-versus-new SQL functions byte-for-byte or behaviorally
identical**: edge cases outside this matrix still require A00 review.

## Follow-up 2026-11-24 — Sequential return on the same sealed invoice line

**Source audit:** the effective #90 `g16_apply_original_partial_return`
already includes cumulative `prior_qty`, `prior_received`,
`prior_credit`, original reservation/stock conservation checks, and immutable
exact pack receipt history. The Fastify repository also fences
`expectedCreditBeforeMinor` and distinct-key stale requests. Rather than
create another writer, Agent 1 added two real original transaction tests under
the independent `AGENT1_SEQUENTIAL_PACK_RETURN_QA=YES` flag in
`scripts/agent-c-g16-packed-refund-cost-http-qa.ts`.

1. Two original sealed BOXes are handed over from one tracked invoice. The
   first inspected BOX returns 2 physical pieces and credits/refunds exactly
   200 minor; the *second distinct return event* restores its other original
   BOX and credits/refunds another 200. Stale previous-credit version
   (`expectedCreditBeforeMinor=0`), an already-returned pack ID, and a
   different idempotency key after closure are each rejected with HTTP 409.
   Concurrent same-key submission replays with 200/201. Two immutable return
   headers, 400 minor total credit, 400 minor actual recorded refund, four
   exact serial return units, and WAC fully restored are verified.
2. A separate paid tracked invoice receives a **damaged first BOX** and an
   **intact second BOX** through two separate original physical return events.
   Previously damaged serial ID cannot be reused; two damaged pieces stay
   `RETURN_NONSTOCK`, only the two intact pieces restore physical stock and
   known asset cost, and total recorded credit/refund is exactly 400 minor.

**Important fixture isolation:** combined opt-in testing initially exposed a
*test-data collision*, **not** a production defect: a prior mixed-return test
had legitimately made one shared BOX permanently nonstock. Sequential QA now
creates its **own independently numbered original purchase order**, posts a
real authenticated 8-piece GRN as four newly serialized sealed BOXes, and
tests two disjoint pairs. This makes all opt-in cases runnable together and
preserves the original canonical stock/COGS writers.

**Final clean-source verification:** fresh disposable PostgreSQL 18
`127.0.0.1:55693/g16qa`; baseline registered 87 migrations untouched;
the existing canonical 110 QA-only SQL candidates installed from the original
A00 source, without registering, promoting, or deploying them. With the three
opt-in flags below, **13/13 authenticated original Fastify/PG18 scenario groups
PASS**, including the four earlier tracked partial cases, the two direct
full-return cases, and these two repeated-return cases:

```bash
env -u DATABASE_URL -u DATABASE_OWNER_URL -u G16_DATABASE_URL \
  -u CASH_REFUND_DATABASE_URL -u PGHOST -u PGPORT -u PGDATABASE \
  A00_COMBINED_DISPOSABLE_QA=YES \
  AGENT1_TRACKED_MIXED_PACK_QA=YES \
  AGENT1_FULL_MIXED_PACK_QA=YES \
  AGENT1_SEQUENTIAL_PACK_RETURN_QA=YES \
  G16_QA_PORT=55693 \
  node --import tsx scripts/agent-c-g16-packed-refund-cost-http-qa.ts
```

Classification: `ALREADY_IMPLEMENTED_AND_INTEGRATED / QA_PROVED_FOR_CASE`.
No feature writer, registered migration, manifest or production schema changes.
Uncovered installation-specific and historical variant parity remain release
holds; **this is not an exhaustive historical equivalence certificate**.

## Governance and remaining release holds

1. This proves the *current* 110-candidate implementation's observable behavior for the listed cases. It does **not** establish exhaustive function-by-function equivalence against every old Agent A divergent historical SQL definition. Keep historical wide parity review **QA_PENDING**, not CLOSED.
2. Do not remerge legacy Agent A branch or infer that any proposed SQL is registered production migration. Original registered 87 migrations unchanged.
3. Agent 1's separate **one-sided serial permission** successor from `55c2d377` remains QA-only and unadmitted; this test suite intentionally verified the canonical 110 candidates without installing the additional successor.
4. Real merchant physical count, original GRN witness, installation activation/stock cutover, actual branch permission signoff, final signed Android scanner/USB/BT device acceptance, original merchant data reconciliation and final SHA security/restore proof remain **RELEASE_HOLD**.
5. Agent 2 (serial/warranty), Agent 3 (money and COGS), Agent 4 (pharmacy batch/FEFO) and A00 integration need independent final combined evidence; **do not defer ongoing V1 functionality into V2**.

**Disposition:** add focused QA acceptance evidence for A00; no unreviewed feature implementation, `main` merge, migration admission or deployment.
