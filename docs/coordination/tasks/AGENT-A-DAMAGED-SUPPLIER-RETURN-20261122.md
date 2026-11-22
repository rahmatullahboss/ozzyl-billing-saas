# Agent A — damaged stocked pack supplier return from quarantine

Integrated A00 77 at fd46b173eb6f21e3833d9a99e296bfb36cec40ad with Agent A shortage b0bce82db674b2077240dc47671236df393fc827; retained #1–77 and appended unchanged shortage as #78. New #79 sql/candidates/agent_a_damaged_supplier_return_UNNUMBERED.sql SHA-256 ac35ef0c11e4701f2b4e7de7e734c6613b20acadf41be75d717de7e01b7c0279, NOT_ADMITTED. All 87 numbered migrations untouched.

## Delivery
Original owner-only purchase-payable return now optionally carries damagedQuarantineLocationId and damageInspectionEvidence as immutable fields. Exact original GRN remains cost/credit authority. Current quarantine physical custody separately proven by original transfer RECEIVE, exact unit TRANSFER_QUARANTINED, original location event and matching membership/serial location. Whole sealed top-level Box/Carton exact members or inspected opened loose members allowed; wrong branch/location, saleable stock, unavailable, wrong GRN, partial sealed group and cross-tenant references fail closed. No new stock/finance authority; original restricted g16_post_canonical_supplier_return writes stock/location/serial history and original AP allocation. Source location and evidence verified on reply and replay. Normal GRN return path preserved. No actual money received on credit. Older schema rejects explicit damaged return. Payables read exposes eligible quarantine locations per original receipt line; existing supplier purchase form supports BN/EN location selection and physical handover evidence, original package ID/loose serial fields, frozen retry.

## Evidence
- Fresh PostgreSQL 18 combined 79/79, 87 registered migrations unchanged.
- AGENT_A_DAMAGED_SUPPLIER_RETURN_QA=YES A00_SEALED_TRANSFER_QA=YES A00_SEALED_TRANSFER_ONLY_QA=YES: 3/3 scenario groups, exact whole damaged carton (4 PCS, original credit 400 minor) plus inspected loose member (1 PCS, original credit 100 minor), retained held sibling, invalid inputs and cashier denial, concurrent replay, original normal loose receipt return unaffected, no supplier payments/refund receipts, stock and AP exact. Payables read confirmed current quarantine option.
- AGENT_A_SEALED_SHORTAGE_QA=YES same transfer flags: 3/3, prior shortage behavior on 79.
- tests/g16-supplier-return-evidence.test.ts: 6/6 (strict quarantine/evidence receipt validation).
- TypeScript PASS. New browser UI/hardware not directly exercised; full independent security/release and financial valuation not certified.
- QA disposable DB only. Preserve Agent C original AP credit/settlement behavior; A00 owns admission and reconciliation with newer parallel agent candidates.

## Remaining
Nonstock customer-return salvage (not stocked quarantine release), tracked-order mixed-condition same-line return, pack exchange integration and wider independent crash/cross-tenant/UAT/hardware/financial certification. This change does not authorize supplier return of previously lost/disposed or nonstock customer returns; those require separate original evidence/valuation handling. No main or production change.
