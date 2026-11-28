# A00 — Seven overlapping Serial / Custody / COGS alternatives

**Date:** 2026-11-28. **Baseline Main:** `b7b23657c2a0bc257d68b4ec264fa4e6652502c7`.
**Decision:** Keep all seven unnumbered overlapping alternatives **EXCLUDED** from the currently reviewed `87 original + 144 proposed = 231` forward SQL manifest. Do not sequentially apply them after the numbered successors. This is a safe source-selection decision, **not a blanket certification of behavioral equivalence or authorization to run 231 on production**.

| Unnumbered overlapping source | Currently tested numbered-source behavior | Remaining semantic limitation |
|---|---|---|
| `a00_sealed_loose_return_compat_UNNUMBERED.sql` | Original sealed/loose full return 11-case, original sealed carton transfer/return 3-case on full 231 | The old `g16_restore_original_sealed_return_internal` routine is absent; newer sealed/loose dispatch is not proven byte/semantic identical |
| `agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql` | Original pharmacy GRN vs WAC / FEFO / COGS authenticated 8-case; latest historical cost transition and normal refund cost recovery separate PASS | Competing `cogs_record_stock_movement` implementation; no unrestricted replacement or blanket all-lot equivalence |
| `serial_p0_g16_exact_partial_return_UNNUMBERED.sql` | Current repeated exact serial partial 14 original + 3 scoped; installed combined deferred partial-line guard | Two historical routines and triggers not present under their former names; do not assert one-to-one equivalence |
| `serial_p0_g16_nonstock_disposition_UNNUMBERED.sql` | Original tracked nonstock disposal 14-case + 3 scoped; guard and current SQL writer present | Need no secondary writer; alternatives must remain excluded |
| `serial_p0_joint_nonstock_disposition_UNNUMBERED.sql` | Same original nonstock disposal / held-salvage outcomes and current guard | Overlaps previous sidecar and current numbered writer; not independently proven equivalent |
| `serial_p0_joint_partial_nonstock_UNNUMBERED.sql` | Original tracked paid mixed partial, damaged/intact, nonstock pack OPEN, salvage, Finance allocation and original authentic security suite; installed two deferred partial-line constraints | `g16_joint_serial_partial_complete` old routine/trigger absent; semantic replacement certification and physical merchant edge paths still need independent review |
| `serial_p0_sealed_sale_custody_UNNUMBERED.sql` | Original 231 sealed/loose pack full return/custody, sealed carton transfer and tracked mixed same-line operations | Individual old pack guard implementation is not certified identical to active numbered replacement |

The exact immutable SHA-256 source identities and installed effective schema facts are in `A00-G16-231-CUSTODY-EFFECTIVE-SCHEMA-AUDIT-20261127.json`. New focused source test enforces `manifest.forward.length=144`, all seven absent from `forward[].sourcePath`, unique forward source count, nonempty overlap, unchanged semantic-certification false and explicit Production HOLD. **5/5 PASS** for the affected custody audit tests.

**Release blockers unchanged:** owner complete-estate installation census / every actual installation checksum, 144 proposed SQL admission, final independent whole-V1 acceptance, signed Android 10 scanner + USB/BT/POS58/POS80 merchant UAT, then authorized controlled live cutover. This decision authorizes neither live schema change nor production release. No source SQL, runtime behavior or developer flags changed.
