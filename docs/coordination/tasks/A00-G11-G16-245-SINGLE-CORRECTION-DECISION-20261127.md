# A00 — G11/G16 V1 single ACL correction (technical selection)

**Date:** 2026-11-27. **Integration:** dfd117f9025cb1d5c868abca0cbc56c8e1b2d48c.
**Decision:** Choose the existing reviewed **A00 six-column GRANT** as the **single proposed 245 QA candidate**. This is a source engineering decision only; no production migration reservation, approval or rollout.

## Selection

Use exactly `sql/review/a00_g11_g16_loyalty_trigger_read_boundary_UNNUMBERED.sql` (SHA-256 `dbc210708937d08da49cc50241c7d039ae1a0f34c6eecb3987d23684cfa9b96e`), already SHA-pinned in the 87+144 review manifest. It grants immutable link-field SELECT on the existing `g11_points_events` table to **only** restricted NOLOGIN `ozzyl_g16_bill_poster` for the original G11 invoice-close deferred trigger. No role membership change, no full table SELECT, no event amounts or timestamps, no DML, no `SECURITY DEFINER` replacement or function owner change, no weakened `FORCE RLS`, no change to G11 compensation invariant.

The Agent6 independently proposed `AGENT6-G11-CLOSED-INVOICE-LEAST-PRIVILEGE-REVIEW-20261127.sql` is **not selected** for current candidate 245. It introduces a new NOLOGIN function owner and replaces the original invoice-close trigger body and its execution context. Although bounded and potentially defensible, this increases owner/security-context migration changes and its semantic equivalence requires separate dedicated tests. **Never combine both changes in the same migration or sequentially apply both.** Preserve the unselected proposal as review evidence, not a second migration.

## Concrete acceptance

- Original complete 230 G11/G16 Finance flow reproducibly failed PostgreSQL 42501; tested original authenticated cash/warranty refund HTTP 500.
- Complete guarded 231 with this single candidate: original real authenticated G11 **27/27**, six original funded warranty scenarios, protected original CASH 500 + G10 1500 settlement, serial/stock/COGS positive salvage and rollback PASS.
- Actual 231 PostgreSQL `pg_proc`, `pg_policies` and `pg_trigger` verify unchanged G11 closed-invoice compensation and tenant scope, `FORCE RLS`, exactly six identity columns for existing poster, no sensitive column read, no new event DML, app cannot inherit poster role.
- Original Finance deferred refund guard additionally rejects a protected G16 refund split without original G10 and physical payout (23514), leaving all money/stock/serial/claim state unchanged.
- Existing manifest and source hash/candidate guards preserve first 87 and proposed 102–244 unchanged. Proposed 245 remains **NOT_ADMITTED** and should be registered only after completed owner per-installation admission, recovery and independent frozen-SHA QA.

**Remaining before production:** exact-Finance method/claim adversarial signoff, seven serial/COGS semantic alternatives, independent release review, complete installation ledger census, approved paired backup/restore, Android hardware/signed package acceptance. SMS/provider stays OFF. No Main merge or production SQL.
