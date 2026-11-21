# Agent F — independent canonical 36-candidate acceptance: scoped PASS / release HOLD

Exact A00 checkpoint `e845609e6830de98d1ed33ac5bb9bbb88dfd6a43`; runtime preserved from canonical `fe67867b256b69d0b425abf2c6dc5581d46d4037`. The alternate 37-candidate variant is historical; never stage its conflicting successor writers together with the selected 36. Independently created fresh PG18 on loopback 55948/g16qa (`agent-f-final36-20261121`). All 36 manifest candidate hashes installed atomically, original 87 filename/checksum ledger unchanged. No production access, no numbered migration admission, no runtime code change. Final fetch still showed this exact A00 head.

## Independent executed acceptance (all listed scripts exit 0)

| Script / scope | Assertion groups |
|---|---:|
| agent-a-sealed-sales-pg18-qa | 10 |
| agent-b-g16-exact-return-pg18-qa | 13 |
| agent-d-opening-http-pg18-qa | 14 |
| a00-g16-shift-handover-http-qa | 6 |
| agent-c-g16-partial-return-http-qa | 4 |
| agent-c-g16-supplier-cash-http-qa | 4 |
| agent-c-g16-finance-period-http-qa | 3 |
| a00-g16-full-tracked-return-http-qa (multi-location and expiry enabled) | 8 |
| agent-f-shift-origin-adversarial-pg18-qa | 1 |
| agent-f-drawer-source-adversarial-pg18-qa | 1 |
| a00-combined-return-drawer-authority-pg18-qa | 4 |
| a00-g16-cash-http-qa | 6 |
| a00-g16-cycle-count-http-qa | 5 |
| a00-g16-order-evidence-http-qa | 5 |
| agent-b-g16-serial-loose-sale-pg18-qa | 11 |
| a00-g16-paid-unhanded-return-http-qa | 6 |
| a00-g16-supplier-return-http-qa | 6 |
| Total (17 suites, exact same schema/runtime) | 107 |

Additional direct application-role pack regression exit 0: ACL and three attempted forgeries denied. Original SEC-P0-F-20261121-01 fabricated CLOSED drawer/offer denied 42501 G16_SHIFT_ORIGINAL_WRITER_REQUIRED; SEC-P0-F-20261121-02 unauthenticated manual cash event denied 42501. Both original independent attack reproductions pass unmodified. Restricted return inner writers not callable by app even with session; manual adjustment invalid-session / cross-tenant / replay mismatch denied, identical replay yields a single immutable event. All adversarial mutations rollback. Actual HTTP and DB evidence covers ordinary partial/full physical returns, payout separate from original obligation, original receiving branch including COGS, exact active serial and sealed-pack custody, supplier settlement, opening/quarantine, explicit expiration and legacy cash path. Positive scoped scenarios are not all product modes.

New `agent-f-combined36-catalog-pg18-qa.ts`: 35 exact G16/electronics SECURITY DEFINER signatures, individual owner, exact explicit execution ACL (no PUBLIC, grant option or unexpected grantor), fixed search_path, three isolated NOLOGIN/NOINHERIT/no membership writer roles, 13 protected pack/authority metadata tables FORCE RLS and app no column/table DML, schema CREATE denied, eight installed non-callable private triggers. All three catalog groups exit 0. Source review of the additional pinned sealed invoice and deferred whole-pack proofs, combined custody dispatcher/private writers, partial return/supplier cash/expiry/multilocation and manual adjustment confirms tenant, principal/session and branch or original transaction/stock-event guards in corresponding paths; behavioral evidence above, not merely function names. Four pre-existing SECURITY DEFINER helper functions remain postgres-owned; least-privilege owner review is outstanding. Original strict 10-function inventory script still exits 1 on the expanded catalog (its prior first three isolation/16-table groups pass); neither original assertion nor installed schema modified. The new exact contract is independent catalog evidence, not permission to waive old gate or grant release approval.

Focused Node regression 144/144, zero skips/failures; TypeScript exit 0. Chromium 8/8 G16 diagnostics/branch/quarantine plus 19/19 mocked desktop/mobile return/shift/serial/pack Playwright cases, all exit 0. Total 27 browser tests; mock transport, not full operational user browser E2E. ADB SDK exists but no device attached; native Android and physical scanner/thermal printer remain SKIP, no hardware assertion. Full previous sealed open/repack direct SQL suite and all legacy workflows not rerun, since earlier staged harness installs obsolete DDL; sealed sale suite does exercise open/repack in current HTTP custody.

Independent rerun of `MIG_P0_DISPOSABLE_QA=YES MIG_P0_QA_BATCH=combined node --import tsx scripts/mig-p0-populated-pg18-rehearsal.mjs` exit 0: 15 named groups, populated 72→87 upgrade, backup/restore, conflicting prior 087–092 history fail-closed, rollbacks/forward retry, G10 103 transaction escape reproduced (HOLD), exact 36 candidate DDL rollback/advisory locks, unsafe preexisting role denial, QA-only numbered 87→123 install/replay, populated invoice/money/stock/original serial parity and fresh 123 replay. Test-owned migration rehearsal container cleaned. The G10 102/103 lineage/approval remains excluded, no original installed migration mutated. QA-only pass is not production admission.

## Latest unintegrated owner delivery at final source fetch

- A canonical-pack-return `667c9ca9260570c2c9354e8d8299ca22208f3114`: exact sealed/loose partial return.
- A sealed-pack-sales `06c4ba35`: mixed sealed/loose return/cancellation variant. A00 must select/reconcile equivalents, not install duplicate writers.
- B `1aa90b8781f483ed446d0e64b825fa960fdcfbc2`: exact serial partial returns, repair custody, historical presentation.
- C `3d1c88f9b370cfe58d6c9dfcfc0a3f3965e1daa1`: finance continuation/evidence.
- D `050ddb72`: lossless historical PCS transfer certification.
- E `9522a34d`: G10 and pending serial variant certification proposal.

None of the above new heads was an ancestor of e845609e at fetch. They require A00 integration/owner reconciliation and exact post-merge certification; do not transfer pass evidence to a different source or silently enroll candidates. Remaining software modes include same-line split shelf/cross-branch fulfillment, special-custody partial/mixed stock returns, full warranty exchange/replacement and repair lifecycle, pharmacy/pack supplier custody, permanent disposal/valuation, bank statement verification and unattended expiry policy, where not covered by the newer yet-unintegrated work. Production installed lineage, genuine owner/operator approval, final migration numbering, native Android/physical-device and complete actual BN/EN operational E2E remain distinct release blockers. No production activation or final project release signoff.

Evidence logs `/tmp/agent-f-36-*.log` (server), report and read-only test only. Disposable database is synthetic; no live data, no main merge, no deploy.
