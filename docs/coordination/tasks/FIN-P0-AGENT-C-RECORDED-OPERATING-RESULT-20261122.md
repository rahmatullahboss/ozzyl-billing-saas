# Agent C — original refund margin and recorded operating result
Date: 2026-11-22
Implementation: 8688dda1e408c2da852d5086d78c81106f9786b6
Branch: task/final-agent-c-g10-finance-20261122
A00 reference: combined-87 c86dbab9 (87/87 numbered migration baseline unchanged).

## Delivered
- Read-only immediate refund certification against original sale, refund, exact reversal or inspected nonstock retention, original validated cost evidence, and source-linked settlement allocation.
- Exact invoice-issue-date margin for original immediate sales and certified terminal full/mixed/damaged returns; no second revenue credit or cost deduction. Uncertified historical and tax-ambiguous cases remain unknown.
- Shop recorded operating result through existing G16 dated finance report and owner UI: original issued/voided/credited revenue, tax, physical COGS and reversals, active incurred expenses (payments separate), exact inventory disposal and transit loss, supplier return variance. Unknown source, partial tax-credit ambiguity, unsupported physical lines or bounded-scan limits block an exact result. Current expense records by spent_on; not immutable historical close or statutory audited P/L; no branch expense allocation or provider-settlement claim.
- No new posting ledger, migration number, permission expansion or production action.

## Actual evidence
- Fresh isolated PostgreSQL 18 baseline: 87/87. Prior Agent C candidate overlays staged only in disposable QA.
- Packed/refund/cost native 6/6, including source-verified posted sale, intact/damaged/mixed refunds, issue cohort gross margin -400 minor, and integrated shop operating result -1050 minor with accrued expense 150, disposal 100, transit 400 and supplier variance 0. Paid expense increases 50 to 150 without changing result. Same shop result across branches.
- Finance period native: 15 PASS groups including unknown disposal prevents exact operating result. Supplier native 6/6; refund allocation/payout 10/10.
- Focused regression: 82/82 PASS; typecheck and diff check PASS. Initial immediate sale fixture exposed legacy delivery flag; actual tracked-order flag now used. Expense payment test expected 201 but canonical endpoint returns 200; corrected and rerun. Sequential report queries remove concurrent-client deprecation. Disposable container stopped.
- Native API evidence only; browser/device test and production admission not claimed.

## Remaining dependency gates
Independent payment reversal requires canonical positive append-only payment/paid projection and all downstream consumers to adopt an authorized reversal contract. Existing correction review is not financial posting. ACTIVE exchange/warranty settlement requires original return/sale/internal credit authority integration; legacy exchange tests are not ACTIVE certification. Newer Agent E pharmacy lot disposition/reservation candidates await A00 baseline integration; do not equate lot acquisition cost with posted WAC. Statutory audited P/L and branch expense allocation remain outside the proven recorded result. A00 owns candidate admission, final integration and deployment. No live data changes.
