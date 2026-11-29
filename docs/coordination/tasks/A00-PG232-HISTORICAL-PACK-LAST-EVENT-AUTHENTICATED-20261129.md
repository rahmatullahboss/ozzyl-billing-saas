# A00 — Historical pack last-event provenance + authentic opened/repacked lifecycle

**Date:** 2026-11-29. **Base Main:** `00c6de58ad270a81f7d60563e7dcb1e2dd32314a`.
**Task:** `task/a00-historical-pack-event-chain-20261129`.
**Scope:** read-only SQL emitted by the existing `a2-historical-pack-admission-preflight.mjs`, its `pg_temp` synthetic oracle, production-derived clone fixed response shape and opt-in assertions within the **existing original authenticated** Fastify/PG18 pack fixture. No historical 87 SQL, pinned 145 proposals, runtime implementation, release flags, Production writes or external network use.

## New final-effective original provenance invariant

Pack container and persistent unit membership both store `last_event_id`; the existing full-schema `electronics_serial_pack_metadata_guard` validates same original shop/product and GRN receipt on INSERT, and requires a non-GRN new event on mutations. The former historical import scanner inspected quantities/product/receipt/location but did **not** inspect already-corrupted legacy `last_event_id`.

The shared PostgreSQL 18 read-only scan now checks **both** original pack containers and memberships against actual `electronics_serial_pack_events`:
- Missing linked event / mismatched original product.
- Any `GRN` event whose original receipt source is different from the current container/member source.
- An OPEN container still pointing at a GRN event instead of an actual opening event, or a SEALED container pointed at OPEN_BOX/OPEN_CARTON.
- This count is additive as `wrongPackLastEventProvenance`; it does not guess old missing event data or alter trusted source.

Synthetic `pg_temp` tables contain original `last_event_id`; two new explicit rollback cases link an authentic member to an unrelated same-tenant other-product OPEN_BOX event or a sealed original box to a different same-product original GRN. Along with opened-child stale-event detection, **eight original legacy pack corruption attack inputs** are detected, with clean snapshots after rollback. No public triggers disabled.

## Proof on original authenticated business lifecycle

Opt-in `A00_PACK_EVENT_LINK_QA=YES` adds original-source, source-owned checks after actual signed original 13-Serial GRN (one carton, two children, four independent boxes, one loose) and after genuine tracked paid mixed same-line damaged Nonstock box opening (original historical member detachment). The original harness requires explicit `A00_PACK_EVENT_LINK_REAL_ORIGINAL_GRN_PASS` and, where that business case is selected, `A00_PACK_EVENT_LINK_REAL_NONSTOCK_OPEN_PASS`. The outer 232 adapter also requires the explicit receipt, preventing a silent PASS when source verification did not run.

Actual commands, each **exit 0** with isolated PostgreSQL18 and disposable cleanup:
```sh
NODE_ENV=test A00_PACK_EVENT_LINK_QA=YES node scripts/a3-232-g16-business-qa.mjs sealed-transfer
NODE_ENV=test A00_PACK_EVENT_LINK_QA=YES node scripts/a3-232-g16-business-qa.mjs tracked-mixed
AGENT6_V1_DISPOSABLE_PG18=YES NODE_ENV=test node scripts/a2-independent-sql-232-pg18-qa.mjs
A00_REAL_PRODCOPY_QA=YES NODE_ENV=test bash scripts/a00-production-copy-offline-232.sh
```

Original authenticated sealed transfer **3/3** PASS (~27.235s) and tracked mixed paid Nonstock **3/3** PASS (~29.988s), both carrying `A00_PACK_EVENT_LINK_ORIGINAL_AUTHENTICATED_PASS`. Full 232 isolated schema/catalog/migration test PASS (~16.307s) with eight imported pack and eight Pharmacy/COGS synthetic anomalies, 87 historical SHA parity, two deferred partial triggers/two pack guards and rollback/replay. Actual read-only network-none real Production-derived 72→232 clone PASS after one test-only expected-category syntax correction (~11.327s), with **six pack + seven Pharmacy** categories zero, 103 original table row hashes preserved, original live ledger 72, clone cleaned.

## Separate agent worktree execution (exact task SHA)

Both existing clean isolated agent worktrees were detached to exact `78b59c64cd1eac7be885d61ec7f61fc730fd050d`; A00 coordinated independent-environment execution without treating it as an independent reviewer signature:

- **A2 checkout:** 232-schema effective seven-function owner/ACL / two deferred / two pack-guard tests PASS (~16.391s), eight imported pack and eight original Pharmacy/COGS synthetic anomalies, canonical rollback/replay/hash preservation. Original Production-derived 72→232 tmpfs clone PASS (~11.343s), 103 original data tables, 6 pack + 7 Pharmacy checks, original installed ledger unchanged at 72, clone removed.
- **A3 checkout:** original authenticated sealed-transfer 3/3 PASS (~26.724s), tracked mixed Nonstock 3/3 PASS (~30.423s), both with mandatory explicit `A00_PACK_EVENT_LINK_ORIGINAL_AUTHENTICATED_PASS` marker and isolated cleanup.

No separate A2 full seven-SQL semantic admission certificate or A6 final 12-area release certificate resulted from these executions.

**Coverage limitation:** current Production 72-schema has no original pack tables; new final-232 tables in the cloned 72→232 upgrade are empty. Zero counts there are not proof that future imported legacy pack data is clean, or a merchant's physical stock count/witness. Synthetic compromised event rows prove admission detection; actual original authenticated signed GRN/opened life cycles show nonfalse-positive checks on tested legal state. Full A2 seven-excluded-alternative semantic approval, R2 encrypted byte restore, A6 12-area GO and physical Android/printer merchant acceptance remain separately HOLD.
