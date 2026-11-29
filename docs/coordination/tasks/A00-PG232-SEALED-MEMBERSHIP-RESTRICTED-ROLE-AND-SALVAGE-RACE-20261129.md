# A00 — PG232 SQL-level pack integrity, restricted partial writer and distinct-key Nonstock salvage

**Date:** 2026-11-29. **Base Main:** `f3bf2bac54d5bfbd96f297217151076a3dafd4c3`.
**Branch:** `task/a00-pg232-sealed-membership-sql-negatives-20261129`.
Changes: only the existing original authenticated test fixture `scripts/agent-a-sealed-sales-pg18-qa.ts` plus this handoff and the seven-row matrix; no change in application code, historical 87 registered SQL, pinned 145 proposal SQL, migration manifest, Docker image or Production.

## 1. Sealed membership corruption attempts at SQL level

Inside the real original authenticated Fastify/PG18 sealed-carton transfer case, against its actual genuine GRN/pack membership, use the disposable QA admin without disabling any trigger. Each transaction is rejected with SQLSTATE **23514**, specifically:

- `DELETE FROM electronics_serial_pack_memberships`: `SERIAL_PACK_DELETE_FORBIDDEN`.
- `UPDATE ... SET box_id=NULL` on one still-sealed carton member without a new event: `SERIAL_PACK_NEW_EVENT_REQUIRED`.
- `UPDATE ... SET receipt_line_id=<forged uuid>`: `SERIAL_PACK_PROVENANCE_IMMUTABLE`.

After every denial, exact original unit membership/custody, source/destination/transit balances, and counts of memberships, pack events, serial events, stock movements, COGS events, refunds, invoice payments, location events and audit events remain unchanged. The valid destination transfer, original destination sale/refund and reverse transit continue to succeed.

Command: `NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs sealed-transfer` — exit **0** (~28.087s), exact 232 isolated migration schema and original 3-case authenticated suite. These checks prove prevention of **new malformed/detached membership**, not rehabilitation or imported preexisting corrupt historical rows.

## 2. Partial return writer privilege and same-XID limitations

The original 14-case serial partial suite previously established a direct synthetic QA owner insert is denied **42501 / G16_PARTIAL_RETURN_WRITER_REQUIRED** by the existing `g16_partial_return_line_guard()`. This task additionally attempted `SET LOCAL ROLE ozzyl_g16_bill_poster` inside a throwaway PG18 transaction, then a raw partial return header+line insert. The attempted definer-role simulation cannot even INSERT the header: **42501 / permission denied for table invoice_order_partial_returns**. After rollback, all partial return, payment, refund, stock, Serial, COGS, location and idempotency counts and original physical balances are unchanged. No privileges were granted or triggers disabled.

Command: `NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs serial-partial` — exit **0** (~36.298s), original 14 authenticated cases.

**Important:** Neither denied raw INSERT establishes the approved application function's deliberately malformed same-XID deferred serial trigger rejection, because both are stopped earlier. This edge remains **HOLD**. A2 may inspect its actual role/grant graph and effective deferred trigger definition but must not treat this negative as a deferred-trigger PASS.

## 3. Original paid tracked mixed Nonstock salvage, two different idempotency keys

In the original genuine tracked paid partial mixed sale, damaged-return, inspected-nonstock and salvage-restoration case, race the same original serial's `POST .../nonstock-serials/restore` with **two distinct keys** (not merely same-key replay).

- Exact HTTP statuses `[200,409]`.
- Committed stock movement +1, COGS event +1, `NONSTOCK_SALVAGED` serial event +1, location event +1 and one persisted successful idempotency key, with no extra refund, invoice payment or partial credit.
- Existing exact `recoveredCogsMinor='100'`, original serial custody, physical stock conservation, source movement/COGS readback and second attempt denial remain intact.
- Audit count from the same original source ledger must remain as the winner produces it; no loser-only extra audit row.

Command: `NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs tracked-mixed` — exit **0** (~29.177s), original 3-case authenticated suite.

## A2 independent scoped read-only source review and correction

A2 separately reviewed exact initial task commit `26dd54e5` from its own checkout. Verdict: **HOLD for full release**, while confirming the three SQLSTATE+message membership denials, rollback snapshots, partial raw-write ACL denial, and 200/409 salvage race source assertions. A2 noted the original loser error body and stored idempotency identity were not pinned. The revised A00 fixture asserts **409 / `G16_NONSTOCK_SALVAGE_ORIGINAL_EVIDENCE_REQUIRED`** and reads exactly one of the two supplied key values from real `idempotency_keys` with the winning receipt's exact `eventId`. Directly changed original 232-schema `tracked-mixed` test rerun exit **0** (~31.977s). This strengthens once-only evidence; independent full A2 approval remains HOLD and a separate final re-review is still required.

## Independent A2 checkout verification and current full-admission verdict

The dedicated A2 checkout `/data/pos/a2-independent-final-a1-20261129` was detached at exact reviewed test SHA `fc9f764d65ca992bf0e9f1bc0ae6208e030e2cb7`. Three original authenticated local isolated PG18 test commands were run there, separate from A00's original development checkout:

- `NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs sealed-transfer` — exit **0**, ~29.276s, original 3 cases.
- `NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs serial-partial` — exit **0**, ~35.240s, original 14 cases.
- `NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs tracked-mixed` — exit **0**, ~29.826s, original 3 cases.

All three reported PG18 disposable cleanup PASS. These commands were orchestrated by A00 in the separate A2 checkout, **not** autonomous A2 source-agent execution; do not fabricate a signer. An independently invoked separate **A2 read-only source reviewer** then inspected final effective SQL, altered source assertions and legacy boundaries. Its verdict on exact `fc9f764d`: **scoped PASS** for pack SQLSTATE+message rollback, restricted partial writer, and exact dual-key salvage single-event/receipt; **overall A2 SQL admission HOLD** because preexisting/imported malformed rows, approved app-writer same-XID corruption, ambiguous historic GRN cost, cross-tenant genuine SQL forgery, postcommit restore and full seven alternatives remain insufficiently proven. No final independent release signature.

## Production scope and remaining review

Live read-only PostgreSQL 18 at historical schema ledger **72** has **no** `electronics_serial_pack_memberships`, `electronics_serial_units`, `pharmacy_batches` or `pharmacy_original_grn_cost_evidence` relation and **zero** original `purchase_receipt_lines`. This reduces current live historical-data incidence but does not certify the future full-232 behavior or the missing legacy-history synthetic adversarial cases. User-facing customer rows were not exposed. Existing verified DB+private-media backup was not duplicated.

Remaining **HOLD**: imported preexisting malformed pack evidence, signed approved application-writer same-XID wrong-original event tamper, ambiguous historical original GRN acquisition valuation and independently verified all-seven source-equivalence; final restored-app auth+media recovery; actual Android10 scanner/printer signing/merchant stock witness; independent A2 overall admission/A6 full 12-area V1 signoff. No production SQL/admission/deploy. Synthetic ACTIVE flags are QA only.
