# A00 — Unique migration source identity and final review handoff

Base Main `026d116b88a282d2c20d773ec0c246e0bc1a7c32`.

## Actual release preflight defect fixed

The 231-entry offline admission validator checked unique migration filenames and individual staged checksums but accepted two different migration numbers referencing the same SQL source, or distinct source paths containing byte-identical staged SQL. Both adversarial metadata cases passed the old validator without issues. The real reviewed packet has 231 distinct source paths and 231 distinct staged hashes; its 87 historical entries end at numeric namespace 101.

- Added regression tests: baseline **8 pass, 2 fail**; after fix combined metadata, reconciliation and observed estate tests **20/20 PASS**.
- Detect duplicate source paths, identical actual staged SHA-256 across distinct migration names and historical entry numbers colliding with the proposed namespace.
- The original 87 and proposed 144 source SQL and all live DB state are unchanged. The admission check remains exit 2 for the genuine installation census and inspection holds. No proposal is admitted.

## Reuse exact product-source evidence for remaining independent owner review

`git diff --stat a1898ffb75558569fa6545298c119de0c28334e7..026d116b88a282d2c20d773ec0c246e0bc1a7c32 -- src sql web shared android` and the same command from `c7d4a10f7ec3ec827ab8b6d094e3970214ddb6d8` both produced no output. Product source and SQL are unchanged from the scoped security/core QA. This is evidence reuse, not a new full run or independent certification.

Review the seven omitted serial/custody/COGS alternatives against existing numbered effective writers; do not replay old alternate files or conflate a missing function name with a missing business flow. The following is a coverage crosswalk, not a declaration of semantic equivalence:

| Omitted SQL basename | Existing evidence to review | Remaining semantic review |
|---|---|---|
| a00_sealed_loose_return_compat_UNNUMBERED.sql | G16_ORIGINAL_FULL_11, G16_SEALED_CARTON_TRANSFER | Original sealed receipt and location events, same-transaction conservation/authorization |
| agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql | G16_PHARMACY_ORIGINAL_COST_FEFO, G16_HISTORICAL_SALVAGE_COST_TRANSITION | Effective COGS source selection and no fabricated historical cost |
| serial_p0_g16_exact_partial_return_UNNUMBERED.sql | G16_EXACT_SERIAL_REPEATED_PARTIAL, G16_ORIGINAL_PAID_PARTIAL_3 | Exact original return/release event identity and completeness |
| serial_p0_g16_nonstock_disposition_UNNUMBERED.sql | G16_TRACKED_NONSTOCK_DISPOSAL, G16_IMMEDIATE_NONSTOCK_DISPOSAL | Original custody, allowed disposition, once-only movement |
| serial_p0_joint_nonstock_disposition_UNNUMBERED.sql | G16_IMMEDIATE_MIXED_SALVAGE, G16_HISTORICAL_SALVAGE_COST_TRANSITION | Joint stock and cost provenance; repeat/rollback |
| serial_p0_joint_partial_nonstock_UNNUMBERED.sql | G16_TRACKED_PAID_MIXED_NONSTOCK_OPEN_RESTORE, G16_EXACT_SERIAL_REPEATED_PARTIAL | Combined serial evidence and mixed-return deferred guard |
| serial_p0_sealed_sale_custody_UNNUMBERED.sql | G16_ORIGINAL_FULL_11, G16_SEALED_CARTON_TRANSFER, G16_TRACKED_PAID_MIXED_NONSTOCK_OPEN_RESTORE | Whole pack and member identity conservation |

The exact earlier effective-schema audit is `AGENT6-V1-230-CUSTODY-EFFECTIVE-SCHEMA-AUDIT-20261127.json`. Actual candidate `agent_a_tracked_mixed_pack_return_UNNUMBERED.sql` replaces `g16_serial_combined_partial_line_complete` with same-transaction linked partial-return-unit and serial-event counts, selling-factor accounting and ACTIVE tenant scope checks, plus a separate deferred mixed-return guard. This is concrete successor evidence, not proof that every omitted alternate is equivalent.

Existing Finance 236 claim-bound tampering negative evidence and real funded Warranty positive evidence are in `A00-231-WARRANTY-SECURITY-AND-G11-INDEPENDENT-20261128.md`. Legacy G10 and ordinary return fail-closed guards are intentional: the newer dedicated original Warranty transaction path has prior 6/6 real PG18 positive evidence; the old path's denial is not itself proof that that dedicated path is unimplemented.

Remaining independent reviewer must verify actual effective writer/trigger behavior and sign exact candidate evidence, identify only truly unresolved business/authorization gaps, and retain the distinct G11/Finance ACL and disabled-provider review. Do not claim Agent 5 final independence based on A00's own tests.

## Release boundary

The user's repeated request explicitly authorizes a qualified production deployment; it does not establish the factual completeness of every remote/offline database installation or a physical device test. No production SQL may run before the independently reviewed and approved migration package. Existing canonical checksum evidence covers 72 installed rows. The stopped local dev PostgreSQL and other possible off-host installations still require scope classification. Android physical merchant equipment and final independent V1 acceptance remain unverified. No live mutation, deployment, signing, or new backup performed.
