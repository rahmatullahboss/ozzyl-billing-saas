# A00 — Seven excluded alternatives, final installed PG18 catalog evidence

**Date:** 2026-11-29. **Base remote Main:** `be5cf00c948f74a0b6c2705e2e06336e3f7bee18`.
**Task branch:** `task/a00-pg232-seven-effective-sql-catalog-20261129`.
**Scope:** QA-only reusable helper `scripts/a2-seven-effective-sql-catalog.mjs`, invoked from existing `scripts/a2-independent-sql-232-pg18-qa.mjs`; never app/runtime/source SQL, historical migration hashes or Production. Only isolate PG18 232.

## Executed source-to-installed-catalog matrix

| Omitted alternative | Effective installed PostgreSQL function | Verified effective role / protection | Status |
|---|---|---|---|
| `a00_sealed_loose_return_compat_UNNUMBERED.sql` | `g16_restore_original_full_tracked_return` #138 | SECURITY DEFINER, owner `ozzyl_g16_bill_poster`, forwards to final mixed dispatcher; app EXECUTE only | Catalog PASS / business semantics PARTIAL |
| `agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql` | `cogs_record_stock_movement` #202 | Effective function still has `MISSING_RECEIPT_PROVENANCE` and `NON_SALE_PURCHASE_ASSET` safeguards, old alternative is not appended | Catalog PASS / historical cost PARTIAL |
| `serial_p0_g16_exact_partial_return_UNNUMBERED.sql` | `g16_serial_combined_partial_line_complete` #191 | SECURITY DEFINER `ozzyl_g16_bill_poster`; app EXECUTE **false**; `SERIAL_PARTIAL_EXACT_EVIDENCE_REQUIRED` + same-XID check, real deferred trigger | Catalog PASS / approved-writer forged XID PARTIAL |
| `serial_p0_g16_nonstock_disposition_UNNUMBERED.sql` | `g16_serial_nonstock_disposition` #191 | SECURITY DEFINER owner bill-poster, original receipt+unit guards, app EXECUTE true | Catalog PASS / imported historical row PARTIAL |
| `serial_p0_joint_nonstock_disposition_UNNUMBERED.sql` | `g16_restore_nonstock_tracked_serial` (final tracked salvage writer) | SECURITY DEFINER owner bill-poster, original evidence/pending guards, app EXECUTE true | Catalog PASS / joint recovery PARTIAL |
| `serial_p0_joint_partial_nonstock_UNNUMBERED.sql` | `g16_partial_mixed_return_complete` #191 | INVOKER, direct app EXECUTE **false**, original XID/mixed count guard and active deferred trigger | Catalog PASS / approved-XID forged partition PARTIAL |
| `serial_p0_sealed_sale_custody_UNNUMBERED.sql` | `electronics_pack_metadata_guard` (latest historical-release successor) | INVOKER, app EXECUTE false; original GRN metadata immutability, DELETE/new-event guards; attached and enabled to **both** physical container and membership tables | Catalog PASS / imported malformed row PARTIAL |

**Actual catalog:** 7 effective functions, 2 enabled initially-deferred exact partial-return constraint triggers, 2 enabled pack metadata guard triggers. Canonical A2 isolated PostgreSQL18 rehearsal also passed **87→231→232**, failed last step rolling back to 231, exact 232 replay skip, preserved 87 historical checksums, FORCE RLS 15 and narrow Marketing-owner ACL/negative column grants.

### A2 independent source-review refinement

The first independent A2 source reviewer returned **scoped catalog PASS / binding PARTIAL**, pointing out that printed function owners, app EXECUTE permissions and overloaded function counts were not actually asserted, and pack trigger names were checked only by attachment table. A00 strengthened the disposable catalog oracle to require exactly **seven function signatures**, exact expected `proowner`, SECURITY DEFINER/INVOKER and app EXECUTE values for every function, **two exact named** container/membership metadata triggers, and before-row INSERT+UPDATE+DELETE (`tgtype & 31 === 31`). An app's catalog-level EXECUTE on the COGS trigger function is recorded as-is, **not** equated to ability to invoke a trigger without its firing table.

The directly changed A2 isolated PostgreSQL 18 command rerun exited **0** (~17.619 seconds), with seven functions and four exact triggers as before. This hardens installation/ACL drift detection only; no assertion claims equivalence of all business paths. Independent re-review of the hardened exact SHA is required; overall A2 admission remains HOLD.

### Independent A2 final scoped catalog review

The dedicated A2 checkout was detached at exact `7cbff6bdce91bacf51fdd74841d848b7e96fd6cc`. A00 coordinated the original PostgreSQL18 disposable 232 migration/catalog command there, exit **0** (~16.390 seconds). A separately invoked A2 read-only source reviewer checked the hardened assertions and returned **scoped PASS**: no overloads, seven precise owner/SECURITY DEFINER/app EXECUTE invariants, the two exact enabled initially deferred partial triggers, and both named BEFORE ROW INSERT/UPDATE/DELETE pack guards. Its full seven-alternative **semantic admission verdict remains HOLD**; marker substring tests are drift checks, not proof of imported malformed-pack or approved-writer forged-XID business behavior. No release signature or Production SQL admission was issued.

### Test-first correction

Initial run failed because the new test incorrectly assumed the second original pack relation was `electronics_serial_packs`. Registered physical-membership SQL defines **`electronics_serial_pack_containers`** (and `electronics_serial_pack_memberships`). Fixed the QA expectation only, reran original A2 232 migration QA with **exit 0** (~17.250 seconds). The mismatched test assumption was not a source SQL defect; no migration was changed.

### Explicit admission limitation

This is live `pg_catalog` evidence for the final **disposable** PG18 target, not source semantic equivalence for all 7 excluded alternative inputs. Imported already-malformed packs, genuine approved-writer same-XID partition corruption, ambiguous original GRN legacy cost and exact restored-app media/authenticated acceptance remain unproven. Independent A2 full SQL admission is **HOLD**, A6 whole-V1 **NO-GO**, 145 review-only migrations not admitted. No Production SQL, image swap, customer transaction, R2 upload/download or physical device acceptance.
