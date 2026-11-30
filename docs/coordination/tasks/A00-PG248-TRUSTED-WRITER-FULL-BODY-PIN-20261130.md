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
- Static reconstruction confirms the four PG247 replacement needles occur exactly once and produce the expected PG248 precondition body hash. The 72→234 disposable PostgreSQL rehearsal was executed on a host with `CI=1`; despite technical exit 0, `AGENTS.md` forbids CI/Codespaces testing. It is **NON-ADMISSIBLE** and does not prove staged-database pre/postconditions or migration admission.

## PG248 security correction

The previous PG248 preflight checked selected marker substrings in the effective Warranty wrapper. That was not a complete function-body integrity check: a replacement body could preserve those marker strings in comments or dead code while changing the actual behavior.

The preflight now pins the complete stored `pg_proc.prosrc` bodies of both trusted SECURITY DEFINER writers, after PG247 has been applied, in addition to the existing owner, SECURITY DEFINER, app EXECUTE, `search_path`, membership and marker checks.

Expected effective-writer identity and complete-body hashes (source-derived values; **not** a new admissible PostgreSQL catalog readback for this candidate because the available execution host has `CI=1`):

| Trusted writer | Expected owner | Expected SECDEF | Expected search_path | Expected app EXECUTE | Expected SHA-256 of complete `prosrc` |
|---|---|---:|---|---:|---|
| `g16_apply_approved_warranty_nonstock_return` | `ozzyl_g16_bill_poster` | true | `pg_catalog, public` | true | `0fd01078ea73e3b58c2f8765e124df2087d33606e046d1fa21bb15d4202c3ed5` |
| `g16_apply_original_partial_return` | `ozzyl_g16_bill_poster` | true | `pg_catalog, public` | true | `ff7b8b5be8a2b88853d3b97ed4bc755138b649a1504a7eeb69122d2384b2f79f` |

These expected hashes and the static SQL source are reviewable, but the new PG18 rehearsal output is non-admissible under the repository's CI policy. Runtime owner/ACL/search_path/body readback must be repeated on an authorized non-CI host before SQL admission.

The independent A2 reviewer rechecked the `current_query()` allowlist against two application Node `pg` callers and one authenticated PG18 regression-harness caller: direct partial return `AS result` at `src/order-partial-return-repository.ts:294`; Warranty wrapper `AS receipt` at `src/commerce/exchange-g16-warranty-original-return.ts:72-79`; and the positive Warranty boundary harness `AS result` at `scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts:584-588`, executed through `scopedTx` using the test process's `DATABASE_URL=postgres://ozzyl_app@...` (not its separate setup/readback `DATABASE_OWNER_URL=postgres://postgres@...`). All three are parameterized exact statement shapes after whitespace normalization, not a SQL-prefix allowlist. The reviewer corrected that scoped finding to **PASS within intended partial-return unit-transition scope**; no concrete caller mismatch or bypass was substantiated. This does not close the seven excluded SQL alternatives or the overall A2 admission HOLD.

## 234-entry disposable migration rehearsal — technical observation only

The A00 harness `scripts/a00-234-pg18-forward-qa.mjs` creates a temporary manifest only. It does not modify `src/migration-manifest.ts`, the canonical 232 review manifest, any historical SQL/checksum, or Production.

- Historical registered source entries: 87.
- Canonical 232 review packet forward proposals: 145.
- PG247 and PG248 review-only additions: 2.
- Temporary package shape: 87 + 145 + 2 = 234 entries.
- Temporary order 233 / proposed number 247: PG247, SHA-256 above.
- Temporary order 234 / proposed number 248: PG248, SHA-256 above.
- Existing Production ledger was read-only observed as 72 entries.
- Technical output reported 72 applied / 72 rows at baseline, 162 applied / 72 skipped / 234 rows after upgrade, atomic rollback of the 162-step attempt, and replay 0 applied / 234 skipped.
- The canonical 232 manifest remained unchanged and `productionSqlAuthorized=false`.

**Evidence classification:** this rehearsal ran while `CI=1`. It is **NON-ADMISSIBLE** under `AGENTS.md`, regardless of its technical exit code/output. Do not count it as migration acceptance, admission, production-copy parity, or rollback certification. Repeat only on an authorized non-CI local host after the CI guards in this candidate are integrated.

## Business QA commands executed during this continuation — non-admissible

The following disposable PostgreSQL 18/business harnesses were also invoked while `CI=1`: `tracked-mixed`, `serial-partial`, `paid-partial`, `immediate-mixed`, `nonstock-disposal`, `sealed-transfer`, Warranty `cash-role` and `cash-only`, plus the PG18 SIGKILL/WAL probe. Their exit-0/marker output is retained only as technical/development observation and **must not be represented as acceptance PASS**. The prior Fastify worker precommit/post-ack SIGKILL receipts have no proven non-CI provenance in the reviewed record and are likewise not admissible here.

The independent A2 source reviewer did verify that the `current_query()` allowlist matches all three parameterized caller shapes: direct partial return `AS result` at `src/order-partial-return-repository.ts:294`, Warranty wrapper `AS receipt` at `src/commerce/exchange-g16-warranty-original-return.ts:72-79`, and the original boundary test `AS result` at `scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts:582-586` executed at `:608-614`. This is a scoped source-review finding only, not whole A2 admission.

Earlier Pharmacy React/Chromium, Pharmacy original-cost, Supplier Finance and other exact-source receipts may be reused only where their original logs prove non-CI provenance and the relevant source dependency is unchanged; otherwise they remain unverified technical history.

## Remaining admission and release boundaries

- The seven excluded historical SQL alternatives remain **NOT PROVEN** semantically; all seven are individually listed in `A00-V1-ACCEPTANCE-LEDGER-20261130.md`. Authentic imported malformed pack/GRN/Serial history is absent from the current Production source tables, so the historical intent-to-effective-successor proof cannot be completed from current live data.
- Parent application/SQL source SHA `8dd0b64fdc204876148c8466e00ea195298057dc` received independent A2 **HOLD / NOT ADMITTED**. Subsequent branch commits `5f4f8b2b` and `6250644e` change only QA-host guards and documentation, not application/SQL/manifest sources. Exact current-HEAD A2 confirmation remains required; PG247/PG248 source hashes and the `current_query()` callsite shapes passed scoped parent source review, while the seven SQL semantics remain open.
- Parent application/SQL source SHA `8dd0b64fdc204876148c8466e00ea195298057dc` received independent A6 **NO-GO / HOLD**. The subsequent branch commits change only QA-host guards and documentation. Exact current-HEAD A6 confirmation remains required. Areas 02, 03, 06, 08, 10 and 11 are BLOCKED; areas 01, 04, 05, 07, 09 and 12 are PARTIAL. Area 12's apparent upgrade to PASS was withdrawn because the supporting crash/WAL test ran under `CI=1`.
- The latest backup log contains 31 successful markers and a paired DB/private-media restore marker, but the checker reads marker metadata only. Actual CP88 R2 ciphertext GET, decryption, isolated restore, byte parity, authenticated app smoke, RPO/RTO and failback remain unverified.
- Android 10, physical barcode scanner, POS58/POS80 printer, signed APK/AAB and merchant physical-count/witness acceptance remain unverified; both authorized Remote Desktop accounts report devices offline.
- The task branch remains pushed and unmerged from remote Main `5e42f9ee`. No PR is opened (repository policy forbids PR workflow). No Main merge, Production migration, Production deployment or live Finance/Stock write is authorized.
