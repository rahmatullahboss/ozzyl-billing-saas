# A00 — PG248 trusted-writer complete-body integrity pin (2026-11-30)

## Scope and exact source identities

This is an A00 engineering follow-up on the 2026-11-30 PG248 review-only candidate. It does not admit a migration, change the canonical 232 manifest, or authorize Production SQL.

- Base task candidate: `7c494c20925c26474c4e125b1adecb0111f46a1c`.
- PG247 review-only source: `sql/review/a00_pg247_pharmacy_original_return_after_refund_236_UNNUMBERED.sql`
  - SHA-256: `547089654dafa083b204f774cf5cb883479dfa4b1795852e2fa3be37a707091d`.
- PG248 review-only source after this correction: `sql/review/a00_pg248_serial_partial_return_trusted_writer_UNNUMBERED.sql`
  - SHA-256: `d1483898ccb843c07482ade8a86c2f5372d480cf42578093db6ae663fa3ade15`.

## Security correction

The previous PG248 preflight checked selected marker substrings in the effective Warranty wrapper. That was not a complete function-body integrity check: a replacement body could preserve those marker strings in comments or dead code while changing the actual behavior.

The preflight now pins the complete stored `pg_proc.prosrc` bodies of both trusted SECURITY DEFINER writers, after PG247 has been applied, in addition to the existing owner, SECURITY DEFINER, app EXECUTE, `search_path`, membership and marker checks.

Disposable PostgreSQL 18 readback after applying the ordered PG247 then PG248 review SQL:

| Trusted writer | Owner | SECDEF | search_path | app EXECUTE | SHA-256 of complete `prosrc` |
|---|---|---:|---|---:|---|
| `g16_apply_approved_warranty_nonstock_return` | `ozzyl_g16_bill_poster` | true | `pg_catalog, public` | true | `0fd01078ea73e3b58c2f8765e124df2087d33606e046d1fa21bb15d4202c3ed5` |
| `g16_apply_original_partial_return` | `ozzyl_g16_bill_poster` | true | `pg_catalog, public` | true | `ff7b8b5be8a2b88853d3b97ed4bc755138b649a1504a7eeb69122d2384b2f79f` |

These hashes identify the effective bodies in the disposable PG18 package after PG247. The hash pin is not an independent security certification. A2 must still test marker-preserving wrapper substitution, the `current_query()` allowlist threat, direct-writer authorization and the complete same-XID graph boundary.

## 234-entry disposable migration rehearsal

The untracked-at-start A00 QA harness `scripts/a00-234-pg18-forward-qa.mjs` creates a temporary manifest only. It does not modify `src/migration-manifest.ts`, the canonical 232 review manifest, any historical SQL/checksum, or Production.

- Historical registered source entries: 87.
- Canonical 232 review packet forward proposals: 145.
- PG247 and PG248 review-only additions: 2.
- Temporary package: 87 + 147 = 234 entries.
- Temporary order 233 / proposed number 247: PG247, SHA-256 above.
- Temporary order 234 / proposed number 248: PG248, SHA-256 above.
- Existing Production ledger observed read-only: 72 entries.
- Disposable baseline: 72 applied / 72 ledger rows.
- Disposable upgrade: 162 applied / 72 skipped / 234 ledger rows.
- Deliberate final-step failure: atomic rollback of the 162-step upgrade.
- Replay: 0 applied / 234 skipped / 234 ledger rows.
- Historical 72-entry ledger and 9-group synthetic historical fixture fingerprints were retained; disposable dump/restore readback passed.
- Canonical 232 manifest remained unchanged; `productionSqlAuthorized=false`; admission remains HOLD.

## Original authenticated business regression after the body-hash correction

All commands below used disposable PostgreSQL 18 and explicitly unset inherited external database targets. Production was not touched.

| Original source-owned scenario | Result |
|---|---|
| Complete forged approved-writer same-XID graph and app-poster graph | PASS; forged app graph rejected with SQLSTATE 23514; legitimate tracked mixed 3/3 |
| Serial partial return | 14/14 PASS |
| Paid mixed partial return | 3/3 PASS |
| Immediate mixed Nonstock salvage | 3/3 PASS |
| Nonstock disposal, including foreign-owner and wrong-original event negatives | 14/14 PASS |
| Sealed carton transfer and return | 3/3 PASS |
| Warranty/Cash role boundary | PASS; Warranty/exchange 6/6; original cash-role boundary |
| Cash-only privileged tamper boundary | PASS |
| Fastify worker SIGKILL before COMMIT | PASS; uncommitted work rolled back |
| Fastify worker SIGKILL after PostgreSQL COMMIT acknowledgement | PASS; committed state retained |
| Postcommit new-worker restart/replay | PASS; same durable idempotency receipt and no duplicate Finance/Stock/Serial/COGS effects |
| Historical unknown-cost salvage transition | PASS; no fabricated cost; full rollback |

Earlier exact-candidate Pharmacy original React/Chromium, Pharmacy original-cost, Supplier Finance and other unaffected evidence is retained; it was not repeated solely for this preflight-only correction.

## Remaining admission and release boundaries

- The seven excluded historical SQL alternatives still require the full A2 historical-intent-to-effective-successor semantic matrix and independent admission. Catalog identity and the above original cases do not by themselves certify all seven.
- A2 independent overall PASS for this new exact candidate: **NOT RECEIVED**.
- A6 independent 12-area GO for this new exact candidate: **NOT RECEIVED**.
- Actual CP88 paired encrypted DB/private-media retrieval, decryption, isolated restore, byte parity and failback are not newly qualified by this disposable migration rehearsal.
- Android 10, physical barcode scanner, POS58/POS80 printer and merchant physical-count/signing acceptance remain unverified.
- No Main merge, Production migration, Production deployment or live Finance/Stock write is authorized by this document.
