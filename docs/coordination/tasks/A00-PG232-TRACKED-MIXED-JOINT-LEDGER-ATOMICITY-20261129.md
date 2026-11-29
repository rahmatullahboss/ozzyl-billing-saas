# A00 — Original paid mixed sealed-pack/Nonstock joint rollback, once-only and postcommit evidence

**Date:** 2026-11-29. **Base:** exact GitHub Main `d261ae0747f5c0c4e9ca3cc5a8fc945fecfdf3ec`.
**Task:** `task/a00-joint-mixed-full-ledger-atomicity-20261129`.
**Scope:** original source-owned `scripts/agent-a-sealed-sales-pg18-qa.ts` test ONLY; no edits to src/sql/web/shared/android/Dockerfile, registered 87 SQL, proposed pinned 145, migration receipts/checksums or live customer data.

## Genuine original paid tracked mixed-pack Fastify/PG18 transaction

Reuse the existing authenticated owner fixture: original sealed physical **3-box order**, two delivered intact packages, third still reserved; partially return two delivered boxes with one damaged/Nonstock member group and one intact group; release the remaining reservation. Original refund is 600 minor, original single-line partial return has exactly two restocked and two released physical units, two damaged Serial events, original COGS 200 minor, one original refund allocation and genuine signed session.

Instead of checking only global stock quantities, this change takes a deterministic shop-scoped **20-table count+row-content MD5 snapshot** of invoices/payments/partial headers+lines/refunds/refund allocation, stock movements/location stock/location events/catalog products/COGS events+valuations, Serial units/events, pack sale groups/memberships/events, Serial partial return unit evidence, idempotency and audit events. Every **seven original malformed mixed partition requests** (missing, duplicate, foreign, overinclusive damaged original membership, absent intact seal or swapped original box) returns 4xx and preserves the entire snapshot plus physical facts.

After an original authenticated successful concurrent same-key partial return pair 201/200 (one posted), a different idempotency key **409** duplicate leaves 20-table content unchanged. A **direct PostgreSQL `ozzyl_app` role SQL UPDATE** trying to erase the committed `damaged_unit_ids` partial partition is rejected by SQLSTATE **42501 or 23514**; transaction rollback and full 20-table snapshot equality follow. This is SQL-level protection, not inferred from HTTP 403.

Original damaged **Nonstock salvage**: four invalid signed requests (wrong Serial, wrong original RETURNED event, wrong destination and incorrect sibling state) deny with 20-table original Finance/Stock/Custody/COGS/Idempotency/Audit hash equality. Two *distinct-key* concurrent legitimate salvage restores yield exactly **200+409**, one stock movement, one COGS cost recovery 100 minor, one Serial event, one location event, one idempotency receipt, no duplicate refund or payment. Postcommit replay with a new key 409 preserves full 20-table snapshot.

## Actual focused source-owned test receipts

```sh
NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs tracked-mixed
NODE_ENV=test A00_G16_232_HISTORICAL_COST_TRANSITION_QA=YES node scripts/a3-232-g16-business-qa.mjs tracked-mixed
```

Both exited **0** (~29.607s and ~30.137s); original authenticated Fastify/PostgreSQL 18 **3/3 source cases** in each mode, private disposable cleanup PASS.

- Normal: `A00_G16_232_ORIGINAL_TRACKED_MIXED_NONSTOCK_PASS`, `A3_232_TRACKED_MIXED_ORIGINAL_AUTHENTICATED_PASS`.
- Original unknown-cost predecessor: `A00_G16_232_HISTORICAL_TRANSITION_ROLLBACK_PASS`, `A00_G16_232_TRACKED_NONSTOCK_HISTORICAL_TRANSITION_PASS`; original 189-era COGS predecessor temporarily installed/restored inside private PG18 only to create a real unknown-cost historical refund, final 232 writer refuses fabricated salvage and rolls back.
- No alternative omitted SQL appended. Nested adversarial checks are **not additional separate case counts**.

## Separate A3 exact-SHA execution and A2 review availability

Separate **clean A3 checkout** detached at task SHA `62f2d81e87c806639878360ab47b5b73eecbb403` executed the original authenticated 232-schema `tracked-mixed` test, **exit 0** (~29.055 seconds), three original Fastify/PG18 cases and disposable cleanup PASS. It checked the new full-ledger side-effect equality against the actual signed original business actions, not source grep alone.

Two independently invoked A2 OpenCode source-review attempts on that SHA timed out without a returned verdict; **no new independent A2 PASS** is claimed. A00 code/QA integration does not grant SQL semantic admission. Previous A2 exact Main `d261ae07` review remains **HOLD** for seven excluded alternatives. A2 can repeat a scoped source review once the reviewer service is responsive; final release must not promote based on A00-only test acceptance.

## Admission limits

Original paid mixed partition atomicity, direct app SQL mutation denial, one-time salvage and historical unknown-cost refusal are actual executable scope proofs for excluded alternatives `serial_p0_joint_partial_nonstock`, `serial_p0_joint_nonstock_disposition` and `agent_e_g16_joint_pharmacy_cost_salvage` (the latter only shared cost semantics, not physical Pharmacy supplier return). They are **not** full independent proof against a malicious database superuser or deliberately modified SECURITY DEFINER function creating a structurally valid yet false same-XID deferred partition; the authorized app role cannot directly mutate these rows. No imported historical data with genuine legacy malformed membership is proven by a newly empty post-232 table. A2 full semantic admission, independent DB+media R2 restore, A6 whole 12-area exact-SHA certification and physical merchant Android/printer UAT remain separately gated.
