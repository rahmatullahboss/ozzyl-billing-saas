# GL-05BL — Supplier AP live mapping vs approval admission audit

**Date:** 2026-12-10 (Asia/Dhaka). **Scope:** read-only safety-gate correction, no schema, no app code, no journal or mapping writes. Parent Main `e554ee47e229ce57c15d1d451003c90b289115a9`.

## Fixed an admission ambiguity

The prior `scripts/gl05aw-supplier-ap-journal-gate-readonly.mjs` established `approvedApMappingSlot` merely from the migration version and whether `sql/286...` contained `SUPPLIER_AP_PAYABLE`. This can incorrectly imply a **merchant-approved mapping** even while **zero merchant mappings** exist. Schema capability is not configuration, and configuration is not accounting approval.

GL-05BL now checks, in one bounded PostgreSQL **REPEATABLE READ READ ONLY** query, the latest revision per shop and requires its Supplier AP Liability reference to point to a **current active Liability account** with exactly the saved account revision. UUID parsing is guarded with `pg_input_is_valid`. Older superseded revisions do not count. It reports `currentValidApMappingShops` separately from `mappingRevisionsWithApSlot` (historical). The independent merchant approval flag is explicitly **false** until a separate approved policy/evidence admission is available; not derived from DDL.

New distinct blockers: `NO_LIVE_VALID_SUPPLIER_AP_LIABILITY_MAPPING` when there is no current valid shop mapping, `NO_APPROVED_SUPPLIER_AP_LIABILITY_MAPPING` until real approval, and `CONFIGURED_MAPPING_IS_NOT_ACCOUNTING_APPROVAL` if there is a configured current shop mapping but no independent signoff. Neither a current mapping nor a bank-recorded payment means journal or external settlement verification.

## Executed acceptance

- `node --test tests/gl05aw-supplier-ap-journal-gate.test.mjs`: **9/9 PASS** (including historical-but-superseded mapping, configured-but-not-approved, invalid data fail-closed, FORCE RLS, runtime privileges and source absence).
- `node scripts/gl05aw-supplier-ap-journal-gate-readonly.mjs --live-readonly`: **expected exit 2 / NO_GO**, actual PostgreSQL count `286`, read-only, zero production writes. Bounded observation: receipts `0`, payables `0`, recorded payments `0`, returns `0`, all journals `0`, AP-named journals `0`, AP-named functions `11`, historical AP mapping revisions `0`, **latest valid AP mapping shops `0`**.
- Explicit reasons include no current valid AP mapping, no independent approval, no source-locked posting admission, private financial engines not granted to app, no actual merchant source to reconcile and no independent bank attestation.
- Existing GL05BK Production app `ozzyl-billing:gl05bk-owner-mapping-readiness-20261210` remains healthy. **No database migration or app redeployment required**: GL05BL changes an Owner/operator read-only audit script and its unit tests only.

## Financial activation

**NO_GO**. Live merchant source and approved accounting configuration are missing; independently verified bank/payment statements, gain/loss policy signoff, and a controlled posting approval are not established. Real verified source data cannot be fabricated, and publishing additional audit code does not independently attest finance or approve journal posting.
