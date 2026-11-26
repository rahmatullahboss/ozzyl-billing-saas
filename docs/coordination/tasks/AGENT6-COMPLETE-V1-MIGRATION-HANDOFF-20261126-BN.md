# Agent 6 — Whole V1 migration source coverage and A00 admission handoff

**Date:** 2026-11-26, Bangladesh
**Task branch:** `task/agent6-entire-v1-migrations-20261126`
**Source baseline:** `e8a0deda8f44abb9faefe0c75b08f53e63ae5836`
**Status:** **QA-ONLY SOURCE-COMPLETE PROPOSAL / ADMISSION HOLD**
**Forbidden:** production SQL, production deployment, SMS/WhatsApp/provider dispatch, canonical migration manifest mutation, historical checksum change, competing financial/custody writers.

## 1. Package identity

- **87/87 historical migrations preserved verbatim, SHA-256 verified.**
- **135/135 existing forward candidates, proposed 102–236, preserved byte-for-byte in the admission ledger and SHA identities.** Existing Agent 6 finance correction (proposed 236) remains the final finance predecessor, **subject to Agent3 semantic review**.
- **Eight additive QA-only forward entries proposed 237–244; 230 entries total**; these proposed numbers are **not A00 reservations**. No additions to `src/migration-manifest.ts` and no live installation DDL.
- The 26 distinct omitted source paths have been dispositioned individually with SHA-256, Git blob, size, SQL function declarations, overlap with earlier numbered candidate functions and owner-review status in [AGENT6-COMPLETE-V1-OMITTED-SQL-REVIEW-20261126.json](AGENT6-COMPLETE-V1-OMITTED-SQL-REVIEW-20261126.json).
- Machine-readable proposed ordered ledger: [AGENT6-COMPLETE-V1-FORWARD-MANIFEST-20261126.json](AGENT6-COMPLETE-V1-FORWARD-MANIFEST-20261126.json). The generator is `scripts/agent6-entire-v1-migration-package.mjs`; `--build` rewrites only these QA review JSON files, and `--stage=/tmp/ozzyl-agent6-...` writes only a disposable SQL tree for the unmodified canonical migrator.

| Provisional | Source | Purpose / dependency |
|---|---|---|
| 237 | `agent09l_rewards_unreserved.sql` | G11 immutable loyalty points/reversal; historical 065 still pinned |
| 238 | `agent09l_pricing_unreserved.sql` | G11 wholesale/membership, after 237 |
| 239 | `g11_coupon_eligibility_unreserved.sql` | G11 scoped coupons, after original 065 |
| 240 | `agent09m_g11_marketing_campaigns.sql` | Marketing *schema only*, no dispatch |
| 241 | `agent09m_g11_verified_marketing_m4.sql` | Marketing/provider evidence schema, after 240, default inactive |
| 242 | `agent09m_g11_campaign_completion_m5.sql` | Campaign queue/budget controls, after 240–241, default inactive |
| 243 | `070_g12_held_carts.sql` | G12 authenticated session-bound persistent nonfinancial drafts |
| 244 | `074_g13_manual_settlement_reconciliation.sql` | G13 manually imported **unverified** statements, no payment posting |

**Why 230 rather than 227:** five core G11/G12/G13 dependencies and three non-SMS marketing-schema dependencies were reviewed for a complete non-activation schema package. Even source presence does not certify any external provider or authorize a production rollout.

## 2. Individual disposition of the other 18 omitted SQL paths

| Excluded path (`sql/candidates/`) | Evidence or remaining review |
|---|---|
| `102_g10_non_cash_exchange_allocation.sql` | Exact-byte duplicate of proposed source `079_g10_non_cash_exchange_allocation.sql`; do not replay |
| `pos-elec05-electronics-serial.sql` | Exact-byte registered 097 duplicate |
| `pos_emi_01_forward_only_UNNUMBERED.sql` | Exact-byte registered 095 duplicate |
| `pos_invoice_03_customer_shares.sql` | Exact-byte registered 096 duplicate |
| `pos_sms_04_share_links_nonrevoking_UNNUMBERED.sql` | Exact-byte registered 098 duplicate |
| `pos_sms_04_forward_only_UNNUMBERED.sql` | Exact-byte registered 099 duplicate; SMS remains disabled |
| `UNNUMBERED_auth_p0_session_delete_lockdown.sql` | Registered 086 statements equal after removing comments/blanks; no second ACL mutation |
| `g12_held_carts_forward_only.sql` | Explicitly RETIRED, had insecure shop-only RLS; use 070 instead |
| `g16_original_manual_drawer_authority_UNNUMBERED.sql` | Obsolete alternate drawer writer excluded in favor of reviewed proposed 220 successor; no concurrent cash writer |
| `agent3_g16_partial_refund_method_repair_UNNUMBERED.sql` | **Semantic review HOLD** vs proposed 236; never both as parallel writers |
| `pos_sms_04_restricted_roles_UNNUMBERED.sql` | Divergent from registered 100; SMS owner-deferred, do not replay or activate |
| `a00_sealed_loose_return_compat_UNNUMBERED.sql` | **Serial/custody semantic review HOLD**; overlaps final custody and full-return functions, and declares one candidate-only sealed helper |
| `agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql` | **Pharmacy COGS semantic review HOLD**; overlaps numbered `cogs_record_stock_movement` |
| `serial_p0_g16_exact_partial_return_UNNUMBERED.sql` | **Serial partial-return semantic review HOLD**; overlaps numbered partial-return/custody writer; adds draft-only history/line triggers |
| `serial_p0_g16_nonstock_disposition_UNNUMBERED.sql` | **Nonstock/COGS semantic review HOLD**; overlaps numbered event guard and disposition writer |
| `serial_p0_joint_nonstock_disposition_UNNUMBERED.sql` | **Nonstock/COGS semantic review HOLD**; alternative to same numbered event guard and disposition writer |
| `serial_p0_joint_partial_nonstock_UNNUMBERED.sql` | **Partial return/nonstock semantic review HOLD**; overlaps numbered allocation and serial writers; contains draft-only deferred trigger |
| `serial_p0_sealed_sale_custody_UNNUMBERED.sql` | **Sealed pack/custody semantic review HOLD**; overlaps numbered sale/capacity/movement guards |

The **seven serial/custody/COGS** candidates in the final seven lines above are **not proven functionally identical** to their numbered successors. Their overlapping function names are code-review pointers, *not* equivalence certificates. No unreviewed `CREATE OR REPLACE FUNCTION`, trigger or ACL was appended just to increase migration count. Review candidate-only helpers/constraint triggers against effective final PostgreSQL definitions and real original sale/return/nonstock COGS acceptance with the G16 owner; if any invariant is genuinely absent, implement a single reviewed additive successor **after** the current packet and rerun the affected suite, without altering original/historical SQL. Do not classify those seven as permanently retired until verified.

## 3. Executed QA on isolated PostgreSQL 18

| Test / command | Real result | Boundary |
|---|---|---|
| `AGENT6_V1_DISPOSABLE_PG18=YES NODE_ENV=test node scripts/agent6-v1-230-pg18-qa.mjs` | **PASS**: canonical 87→229→230; forced 244 rollback retains 229; 230 replay 0 applies; 87 SHA stable, checksum tamper denied, pg_dump/pg_restore 230 | Full disposable numbered schema |
| `AGENT6_V1_AUTH_230_QA=YES NODE_ENV=test node scripts/agent6-v1-230-auth-g11-qa.mjs` | **27/27 PASS**: existing real authenticated Fastify G11 checkout/loyalty/coupon/stock/payments/two-shop/RLS | Full numbered 230; no provider |
| `AGENT6_V1_G13_AUTH_230_QA=YES NODE_ENV=test node scripts/agent6-v1-230-auth-g13-qa.mjs` | **PASS**: existing authenticated G13 Fastify integration suite, exact source payments/refunds unchanged; cross-tenant and idempotency/forged webhook denial | Full numbered 230; manual reconciliation never provider-verified |
| `AGENT6_G12_FOCUSED_QA=YES NODE_ENV=test node scripts/agent6-v1-g12-focused-qa.mjs` | **18/18 PASS**: G12 actual PG session bearer/cashier separation, two-shop RLS, concurrency, replay, retention and financial zero | Original 87+provisional 070 isolated fixture; *not* 230 combined G12 end-to-end |
| `node --import tsx --test tests/g12-retention-selling-unit.test.ts tests/a00-g12-expiry-purge.test.ts tests/g13-reconciliation.test.ts tests/g13-provider-adapters.test.ts` | **18/18 PASS** | Focused G12/G13 contracts and provider-off denial |
| `node --test tests/agent6-complete-v1-migration-coverage.test.mjs` | **5/5 PASS** | 26-path inventory, pinning, 8 extension order and admission hold |
| `node --test tests/g11-forward-admission-gap.test.mjs tests/agent6-finance-successor-222-contract.test.mjs` | **11/11 PASS** | Earlier immutable G11/finance governance preserved |

**Transparent G12 runner limitation:** Running the untouched original `scripts/agent06-g12-070-pg18.mjs` delivered **17 G12 checks PASS** but failed when it later entered an unrelated legacy G10 *synthetic writer stand-in* (`EXCHANGE_SETTLEMENT_POST_MISMATCH`). Replacing the stand-in collection receipt with a synthetic UUID moved the failure to `EMI_INVOICE_NOT_FOUND`: the stub does not create a real replacement invoice required by the newer G10 implementation. That experimental fixture edit was reverted. A scoped wrapper makes a **temporary in-memory-equivalent file** omitting only the unrelated G10 block, leaves the original file untouched and proves all **18 G12/financial-zero** checks. The G10 stand-in is **not G10 acceptance**; Agent3's actual original-invoice finance suite and final A00 combined acceptance are authoritative.

All Docker PostgreSQL/Mailpit containers used by these scripts were cleaned up. No existing database, remote production service, SMS, payment gateway, physical printer or production SQL was touched. This is **migration admission preparation**, not Version 1 release certification.

## 4. Ownership / coordination

**Agent3 — finance authority decision mandatory.** Compare:
- Proposed 236 `agent6_g16_manual_partial_refund_select_successor_UNNUMBERED.sql` prioritizes EXCHANGE_CREDIT via `ORDER BY CASE WHEN method='EXCHANGE_CREDIT' THEN 0 ELSE 1 END`.
- Alternate `agent3_g16_partial_refund_method_repair_UNNUMBERED.sql` selects by warranty-claim presence, distinguishing ordinary `CASH`, `MANUAL_BANK`, `MANUAL_MOBILE`.
- Decide actual original refund and warranty claim pairing; prove both allowed positive methods and negative mixed/duplicate/unauthorized cases **on the effective single numbered function**. If proposed 236 is insufficient, add one reviewed forward-only corrective successor; do not substitute historical 236 or register both alternatives.

**Agent09L — G11 consumer review mandatory.** Full numbered 230 + real authenticated suite is 27/27 PASS. Confirm six G11 SQL order, identity/consent role contract, campaign default-OFF data-only migration and loyalty/discount/refund accounting under 230; **no SMS/WhatsApp/provider activation**. Hand back any additional required schema-only non-SMS constraints to A00.

**G16 / serial / pharmacy owners — semantic signoff pending.** Review seven serial/custody/COGS candidate overlays vs numbered final active writer and trigger definitions; prove original physical stock, serial/pack conservation, full/partial returns, salvage COGS and rollback. Candidate-only function names/constraints must be proven irrelevant or implemented as a **single** approved successor.

**A00 — sole admission/integration coordinator.** Review package ledger and all 26 dispositions, reserve collision-free numbers against **actual complete installation roster**, prove authorized per-installation historical checksum lineage and operator/backup readiness, obtain Agent3/09L/G16 signoff, integrate this one task branch, then ask Agent5 to independently certify final exact frozen integration SHA. Do not silently change `src/migration-manifest.ts` or deploy.

**Final status: SOURCE COVERAGE ACCOUNTED 26/26; QA-ONLY NUMBERED SCHEMA PASS; FINANCE/CUSTODY/INSTALLATION RELEASE GOVERNANCE HOLD.**
