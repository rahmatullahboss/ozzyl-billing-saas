# A00 combined candidate — 2026-11-20
Decision: NO-GO for production, usable integration checkpoint only.
Source: 4d129891c19d73996a63809a687e280ca0123db2. Main ancestor bf792fff7ca4bcc079bc652b1770ef7f2d347340. A/B/C/D/E/F merged without conflict from 80dae369 / cf52bde9 / 276442be / dca007a2 / aaeecb8a / 82823123. No main merge, no production migration or flag change.
## Verification matrix
Disposable PG18 on localhost 55972/g16qa, 87 registered historical migrations. Staged candidate deployment in same DB; later stages add schemas, so earlier passing results are not a claim of post-final-schema full regression. G10 102/103 excluded, not admitted.
| Evidence | A00 result | Independent final |
|---|---|---|
| g16-pg18-runtime-qa.ts | 36/36 | pending |
| g16-tracked-order-pg18-qa.ts | 13/13 | pending |
| g16-original-grn-pg18-qa.ts | 11/11 | pending |
| serial-loose-grn-pg18-qa.ts | 8/8 | pending |
| serial-sealed-grn-pg18-qa.ts | 9/9 | pending |
| agent-b-g16-serial-loose-sale-pg18-qa.ts | 10/10 | pending |
| agent-d-opening-http-pg18-qa.ts combined mode | 10/10 | pending |
| sec-p0-pack-dml-pg18-qa.mjs after all 13 schemas | PASS (3 denied direct mutations, FORCE RLS) | pending |
| agent-f-independent-pg18-qa.ts after all schemas (A00 run) | FAIL line 67: three new definer functions not inventoried; preceding ledger, roles, 16 table checks pass | NOT CERTIFIED |
| tracked-checkout-state / mus-a00-held-unit | 8/8 | pending |
| npm run build (typecheck/web/API) | PASS | pending |
| Android device / physical label and barcode hardware / full browser end-to-end | NOT RUN | pending |
Web checkout now supplies explicit source location for G16 serial selection and immediate/tracked order, preserves cash collection branch and shift, and clears serial selection on active source change. Flag-OFF request remains legacy. Build warnings: zod annotation, large bundles. No hardware claims.
## Migration
See A00-G16-COMBINED-SCHEMA-MANIFEST-20261120.json for exact 13 candidate hashes and staged order. None numbered/admitted. Agent E found 72 live entries matching, 15 further baseline entries, six collision aliases, divergent historical fixture rejected. 103 embedded BEGIN/COMMIT escaped migration-runner transaction in PG18; QA derivative not approved. Reconcile every installation/backup lineage and operator approval before numbering. Do not rewrite historical migration bytes or bypass ledger checks.
## Exclusive next ownership (branch from candidate, no shared-file concurrent writers)
A: own pack persistence/pack routes and pack SQL. Implement exact sealed sale / physical pack selection and reclassification with B's custody contract. Existing B suite intentionally rejects unsupported transfer. Preserve restricted receipt provenance; no direct app DML. Deliver real original transaction tests, rollback/replay and concurrency.
B: own serial lifecycle and canonical serial integration. Implement exact selected IDs across location transfer dispatch/receipt, return/quarantine, adjustment, warranty exchange. Reconcile same unit current custody with immutable receipt origin; use original movement evidence, not separate ledger. B 10/10 only loose supported flows; negative unsupported transfer is not a completed transfer. Coordinate shared order/refund mutations through A00/C/D.
C: own original money posting, paid cancellation/partial and full returns/refund, supplier settlement/exchange, drawer handover and report/COGS. Current paid original checkout/collection 13/13 is not all settlement completion. Keep original writer, atomic stock counterpart, actual event branch/shift, idempotency and concurrent shift closure; A00 owns shared checkout UI.
D: own opening and physical stock mutations. Implement historical reservation reconciliation, original adjustment/cycle counts, quarantine/expiry, supplier/customer returns and multi-location allocation. Opening 10/10 proves clean PCS only. Coordinate exact movement contract with B/C; no second stock writer.
E: own migration proposal and installation classification. Review SHA manifest and 103 transaction boundary. Obtain real approval on any derivative; test pristine/upgrade/rollback/divergent ledgers, all candidate schemas plus approved 102/103. No production admission or changing history.
F: independent audit branch, no runtime edits. On 4d129891c19d73996a63809a687e280ca0123db2 (or next exact A00 final SHA), reproduce script line 67 and review electronics_pack_apply_operation, electronics_pack_post_original_sealed_grn, g16_serial_verify_location_event signatures, ownership, ACL, fixed search_path, caller scope/tenant/source, forgery and original event evidence before explicit allowlist change. Existing loose-only GRN reconciliation must be adapted to independently assert sealed membership/repack provenance as well, not removed. Independently test all supported business flows with every approved schema together; report exact SHA, SQL hashes and evidence. Do not certify based on A00's run.
A00: exclusively integrate shared checkout/purchase/order/refund/stock files; sequence agent changes; finish branch/shift selectors and operational UI acceptance; collect F exact final SHA and real hardware/operator evidence. No deployment until all gates satisfied.
