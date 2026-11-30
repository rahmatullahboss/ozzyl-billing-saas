# A00 — PG248 trusted-writer complete-body integrity pin (2026-11-30)

## Scope and exact source identities

This is an A00 engineering follow-up on the 2026-11-30 PG248 review-only candidate. It does not admit a migration, change the canonical 232 manifest, or authorize Production SQL.

- Base task candidate: `7c494c20925c26474c4e125b1adecb0111f46a1c`.
- PG247 review-only source: `sql/review/a00_pg247_pharmacy_original_return_after_refund_236_UNNUMBERED.sql`
  - SHA-256 after full-body precondition pin: `efc33db06db5629bd97b5275d1d5e6316a0c303c5fe0254b4384047f7dcea58f`.
- PG248 review-only source: `sql/review/a00_pg248_serial_partial_return_trusted_writer_UNNUMBERED.sql`
  - SHA-256: `d1483898ccb843c07482ade8a86c2f5372d480cf42578093db6ae663fa3ade15`.

## PG247 precondition hardening

PG247 now pins the complete pre-PG247 `pg_proc.prosrc` body of the original #236 `g16_apply_original_partial_return` writer before applying its Pharmacy refund-selector correction.

- Expected pre-PG247 body SHA-256: `2ca4ff9c92bc1cf62876b624e9c75f9c8c494061b8c0f9f5e8255356a116bfdf`.
- The exact #236 source body was extracted from `sql/candidates/agent6_g16_manual_partial_refund_select_successor_UNNUMBERED.sql`; all four PG247 exact replacement needles were present exactly once.
- Replaying those four PG247 replacements against that source body yields `ff7b8b5be8a2b88853d3b97ed4bc755138b649a1504a7eeb69122d2384b2f79f`, which is the post-PG247 body hash required by PG248.
- Disposable PG18 72→234 rehearsal with the new PG247 SQL SHA passed, proving the original precondition matches the actual staged database and PG248's postcondition.

## PG248 security correction

The previous PG248 preflight checked selected marker substrings in the effective Warranty wrapper. That was not a complete function-body integrity check: a replacement body could preserve those marker strings in comments or dead code while changing the actual behavior.

The preflight now pins the complete stored `pg_proc.prosrc` bodies of both trusted SECURITY DEFINER writers, after PG247 has been applied, in addition to the existing owner, SECURITY DEFINER, app EXECUTE, `search_path`, membership and marker checks.

Disposable PostgreSQL 18 readback after applying the ordered PG247 then PG248 review SQL:

| Trusted writer | Owner | SECDEF | search_path | app EXECUTE | SHA-256 of complete `prosrc` |
|---|---|---:|---|---:|---|
| `g16_apply_approved_warranty_nonstock_return` | `ozzyl_g16_bill_poster` | true | `pg_catalog, public` | true | `0fd01078ea73e3b58c2f8765e124df2087d33606e046d1fa21bb15d4202c3ed5` |
| `g16_apply_original_partial_return` | `ozzyl_g16_bill_poster` | true | `pg_catalog, public` | true | `ff7b8b5be8a2b88853d3b97ed4bc755138b649a1504a7eeb69122d2384b2f79f` |

The independent A2 reviewer rechecked the `current_query()` allowlist against the actual parameterized Node `pg` callers: direct partial return `AS result` at `src/order-partial-return-repository.ts:294`, Warranty wrapper `AS receipt` at `src/commerce/exchange-g16-warranty-original-return.ts:72-79`, and the original PG18 serial-partial 14/14 plus Warranty/cash-role 6/6 receipts. The reviewer corrected that scoped finding to **PASS within intended partial-return unit-transition scope**; no concrete caller mismatch or bypass was substantiated. This does not close the seven excluded SQL alternatives or the overall A2 admission HOLD.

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

- The seven excluded historical SQL alternatives still require the full A2 historical-intent-to-effective-successor semantic matrix and independent admission. Catalog identity and the above original cases do not by themselves certify all seven. The independent A2 reviewer identified missing authentic imported malformed pack/GRN history, complete historical source-to-successor proof, and exhaustive original negative/rollback evidence; overall verdict remains **HOLD**.
- Independent A2 review on prior exact candidate `03c1535069596158dc1cd3a569ea76eaa0c21f1f`: **HOLD**. Its scoped `current_query()` finding was corrected to **PASS within intended partial-return unit-transition scope** after matching the exact parameterized Node `pg` callers and original 14/14 + 6/6 receipts. The PG247 full-body precondition changes the SQL SHA, so the resulting frozen candidate still requires A2 re-review.
- Independent A6 whole-V1 review on prior exact candidate `03c1535069596158dc1cd3a569ea76eaa0c21f1f`: **NO-GO / HOLD**. Areas 02, 03, 06, 08, 10 and 11 remain BLOCKED; other areas remain PARTIAL. Missing CP88 actual restore/failback, Android 10/scanner/POS58/POS80/signing and merchant witness prevent GO. A6 must re-read the final frozen candidate SHA.
- Actual CP88 paired encrypted DB/private-media retrieval, decryption, isolated restore, byte parity and failback are not newly qualified by this disposable migration rehearsal.
- Android 10, physical barcode scanner, POS58/POS80 printer and merchant physical-count/signing acceptance remain unverified.
- No Main merge, Production migration, Production deployment or live Finance/Stock write is authorized by this document.
