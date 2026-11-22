# Agent E — unified 56-candidate pack custody plus G10 rehearsal

**Migration QA PASS; production admission HOLD.** Pinned latest A00 at fetch: dae6ea19044584e57c6514b2a9a4890f93f89d2f. Agent E branch fast-forwarded to this source. Earlier A00 parallel heads 23bfef2df1a879a57d4ef13fa715b757e69e7f57 (opened loose) and 31ad479cb02d1172e1feb07a45bf2b36f5b074a3 (quarantine) shared 53 exact candidate files. Both originally replaced g16_serial_apply_exact_transfer and g16_serial_verify_original_transfer_event. Final A00 selects the original opened loose and quarantine SQL in order #54 and #55, followed by #56 a00_pack_quarantine_opened_loose_compat_UNNUMBERED.sql SHA256 5298e6c576ad715362279c1342b0f56c480dda8547de314dbb073bb7ba7ed44e. Both original byte histories preserved, compatibility successor replaces both shared function identities. Prior partial-return contradictions resolved by canonical compatibility #39 and #41, not duplicate competing writers. Original 87 registered files and previous effective candidates verified against pinned Git objects. Full exact ordered inventories and hashes in MIG-P0-UNIFIED56-DAE6EA19-20261121.json.

## Executed Agent E evidence, PostgreSQL 18

| Variant | SQL incl G10 | Temporary ledger | Named checkpoints |
|---|---:|---:|---:|
| Opened loose branch + G10 | 56 | 143 | 20/20 PASS |
| Quarantine branch + G10 | 56 | 143 | 20/20 PASS |
| Unified A00 56 + G10 | 58 | 145 | 20/20 PASS |

All three disposable rehearsals exited 0 and cleaned their task-owned containers and private temporary runner trees. The final 58-candidate run is one unified sequence (not a union of separate tests). Temporary numbered QA-only filenames are never source registration. Original G10 102 and exact 103 atomic derivative only: original 103 embedded transaction escape reproduced, original file preserved, approval false. 22/22 source and ledger tests PASS. Exact 72 to 87 to 145 populated and fresh runner replay, rollback on deliberately injected final-file failure, retry, original transaction lock, unsafe writer role and preexisting authority-reader business grant rejection, selected ACL/NOLOGIN/RLS, 4 authorization helpers moved to restricted reader and inert lock anchors unchanged, historical fixture customer/invoice/finance/stock/serial parity, database backup/restore/replay and checksum mismatch rejection PASS. Original historical divergent 78-row ledger refused unchanged. Full production data parity, external cluster restore and a divergent-site bridge not claimed. No production mutation.

## Evidence boundaries

A00 acceptance report A00-COMBINED-56-PACK-CUSTODY-ACCEPTANCE-20261121.md reports combined opened-loose and sealed-quarantine/individual disposition 3/3, sealed 18/18, loose 18/18, catalog 6/6 (50 protected functions, 18 RLS tables and 21 private triggers). These are A00 scoped tests, not Agent F independent certification. F remote remained d955f541c16b8394002a2f6d2e138e857b19e99b at last fetch; independent evidence only canonical 36, 107 groups. A00 least-privilege helper ownership correction is now present and migration QA verifies owners; independent review must still certify final function catalog/body/callers and allowlist. Finance latest explicit G16 ACTIVE G10 exchange remains unsupported, legacy and atomic SQL PASS only; exact derivative not approved. No broad execution grants or feature admission inferred.

Fresh read-only running production audit: 72 recorded exact checksum match, zero unknown/mismatch, prefix PASS; 15 source pending through 101. Other installations and immutable historical evidence still not available, stopped databases not started. Actual installation-specific bridge requires authorized evidence and review. Final numbered admission, operator approval, ACTIVE exchange/lifecycle business evidence, final F verification, and other operational gates (whole-pack loss/customer damage, pharmacy-location custody, split/cross-branch fulfillment, expiry worker provisioning and native device evidence) remain unresolved. No main merge, production migration, deploy or historical rewrite. Source cutoff at tested dae6ea19; newer changes require separate evidence.

Reproduce:
- MIG_P0_DISPOSABLE_QA=YES MIG_P0_QA_BATCH=opened54 node --import tsx scripts/mig-p0-populated-pg18-rehearsal.mjs
- MIG_P0_DISPOSABLE_QA=YES MIG_P0_QA_BATCH=quarantine54 node --import tsx scripts/mig-p0-populated-pg18-rehearsal.mjs
- MIG_P0_DISPOSABLE_QA=YES MIG_P0_QA_BATCH=unified56 node --import tsx scripts/mig-p0-populated-pg18-rehearsal.mjs
- node --import tsx --test tests/mig-p0-candidate-admission.test.mjs tests/mig-p0-readonly-installed-ledger.test.mjs tests/mig-p0-pending-agent-batches.test.mjs tests/mig-p0-canonical-expanded-inventory.test.mjs tests/mig-p0-final-extension-inventory.test.mjs tests/mig-p0-unified54-inventory.test.mjs
