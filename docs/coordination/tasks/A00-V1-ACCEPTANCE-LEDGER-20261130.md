# A00 Master Engineering — V1 exact-SHA acceptance ledger (2026-11-30)

## 1. Release identity and disposition

- Repository: `rahmatullahboss/ozzyl-billing-saas`.
- Product architecture remains Fastify + Node.js + React/Vite + PostgreSQL + Capacitor Android. Hono/Workers is not in scope.
- Main at last remote readback: `5e42f9ee353a39eb68c119e91d8b1381dfb44c38`.
- Parent application/SQL source SHA: `8dd0b64fdc204876148c8466e00ea195298057dc`. Subsequent QA-guard/ledger commits include `5f4f8b2bd57372e63cbe3ef41f1f17eff2e73249` and `6250644ed695bc34a8ab884ba188c1521fb715c0`; these and the follow-up ledger correction change only test-host guards and documentation, not application/SQL/manifest sources. The exact current branch HEAD is recorded in the final remote readback.
- Task branch: `task/a00-pg248-bodyhash-20261130`; remote readback confirms the pushed QA-guard/documentation commits. Main remains unchanged.
- The task branch contains the six source-candidate commits after Main plus QA-guard/documentation-only commits. The delta from parent `8dd0b64` does not change POS runtime source, registered SQL, the 87 historical SQL files, or the canonical 232 manifest.
- PR workflow is prohibited by repository `AGENTS.md`; no PR is created. The candidate is not merged to Main.
- Production migration/deployment is **NOT AUTHORIZED**. No live Finance/Stock writes were made.

**Overall release disposition: NO-GO / HOLD.** The parent application/SQL candidate `8dd0b64` received independent A2 HOLD and A6 NO-GO. The later branch changes are limited to QA-host guards and documentation; no final GO or Production authorization is inferred. No missing approval is fabricated.

## 2. Definitive migration inventory

| Item | Verified count | Meaning |
|---|---:|---|
| Historically registered migration sources | 87 | Immutable registered source set |
| Production installed migration ledger | 72 | Actual `ozzyl_billing.schema_migrations` rows |
| Installed baseline entries | 17 | Rows with `baselined=true` within the 72 installed rows |
| Installed non-baseline entries | 55 | Remaining rows within the same 72 |
| Proposed forward migrations | 145 | Review-only, not admitted |
| Canonical review package | 232 | 87 registered + 145 proposed |
| PG247/PG248 review-only additions | 2 | Additional unnumbered proposals; not admitted |
| Temporary rehearsal package | 234 | 87 + 145 + 2; not a migration admission |

Read-only Production ledger reconciliation:
- Rows: 72; baseline rows: 17; non-baseline rows: 55.
- First filename: `001_init.sql`; last filename: `086_auth_session_delete_lockdown.sql`.
- Raw ledger SHA-256: `926eb3ad6275f77aeb298df2f3e6bdd543aef68ad46eb55361f9860096515ca7`.
- Historical source checksums and the live ledger remain unchanged.
- Admission checker: `technicalReconciliationPassed=true`, `productionSqlAuthorized=false`, `ownerAuthorizationEstablished=false`, `releaseReady=false`.
- Live-lineage checker reports all listed installations attested/inspected, but retains four release blockers: `PROPOSED_145_MIGRATIONS_NOT_ADMITTED`, `INDEPENDENT_V1_FINAL_CERTIFICATION_MISSING`, `ANDROID_MERCHANT_HARDWARE_ACCEPTANCE_MISSING`, `QUALIFIED_EXACT_SHA_RELEASE_SIGNOFF_PENDING`.

### PG247 / PG248 source-level review

- PG247 source: `sql/review/a00_pg247_pharmacy_original_return_after_refund_236_UNNUMBERED.sql`; SHA-256 `efc33db06db5629bd97b5275d1d5e6316a0c303c5fe0254b4384047f7dcea58f`.
- PG248 source: `sql/review/a00_pg248_serial_partial_return_trusted_writer_UNNUMBERED.sql`; SHA-256 `d1483898ccb843c07482ade8a86c2f5372d480cf42578093db6ae663fa3ade15`.
- PG247 expected original #236 writer `pg_proc.prosrc` SHA-256: `2ca4ff9c92bc1cf62876b624e9c75f9c8c494061b8c0f9f5e8255356a116bfdf`.
- Static reconstruction found all four PG247 replacement needles exactly once and yields expected post-PG247 writer body SHA-256 `ff7b8b5be8a2b88853d3b97ed4bc755138b649a1504a7eeb69122d2384b2f79f`.
- PG248 expected complete trusted-writer body hashes: Warranty wrapper `0fd01078ea73e3b58c2f8765e124df2087d33606e046d1fa21bb15d4202c3ed5`; original partial-return writer `ff7b8b5be8a2b88853d3b97ed4bc755138b649a1504a7eeb69122d2384b2f79f`.
- Independent A2 source review accepted the `current_query()` allowlist shape within the intended partial-return unit-transition scope. The three parameterized call shapes are present at `src/order-partial-return-repository.ts:294`, `src/commerce/exchange-g16-warranty-original-return.ts:72-79`, and `scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts:582-586` (executed in that historical source-owned test at lines 608-614). No concrete bypass or legitimate caller mismatch was substantiated by that scoped review.
- These are source-level findings. Current-host PG18 rehearsal output is non-admissible under the CI policy; no new non-CI runtime catalog/ACL/body readback is certified here.

## 3. Seven excluded historical SQL alternatives — A2 disposition

All seven are under `sql/candidates/`. Independent A2 reviewed parent application/SQL candidate `8dd0b64fdc204876148c8466e00ea195298057dc` and classified every one as **semantic equivalence NOT PROVEN**. Subsequent commits change no SQL source or manifest, so these seven semantic gaps remain open:

| Excluded historical SQL | Reported effective successor / intent | Independent disposition |
|---|---|---|
| `a00_sealed_loose_return_compat_UNNUMBERED.sql` | #138 `serial_p0_canonical_mixed_returns`; original full refund and physical pack/member identity | NOT PROVEN — authentic imported malformed pack history and privileged complete event-chain proof absent |
| `agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql` | #202 `agent_c_g16_pharmacy_damaged_supplier_return`; GRN acquisition cost and COGS provenance | NOT PROVEN — authentic imported damaged supplier-return/GRN history and issuer parity absent |
| `serial_p0_g16_exact_partial_return_UNNUMBERED.sql` | #191 `agent_a_tracked_mixed_pack_return`; delivered serial/custody and exact partial quantity | NOT PROVEN — fully forged complete same-XID approved-writer graph not independently admitted |
| `serial_p0_g16_nonstock_disposition_UNNUMBERED.sql` | #142/#187/#191 serial Nonstock disposition | NOT PROVEN — authentic malformed imported origin and malicious privileged event-producer evidence absent |
| `serial_p0_joint_nonstock_disposition_UNNUMBERED.sql` | #191 `g16_restore_nonstock_tracked_serial`; one stock/COGS/Serial effect, no duplicate refund | NOT PROVEN — post-COMMIT replay observations are not admissible crash-boundary or historical-provenance proof |
| `serial_p0_joint_partial_nonstock_UNNUMBERED.sql` | #191 deferred mixed-partial and serial constraints | NOT PROVEN — full forged same-XID partition and admissible crash/restart evidence absent |
| `serial_p0_sealed_sale_custody_UNNUMBERED.sql` | #124 sealed transfer and #138/#191 pack metadata/custody guards | NOT PROVEN — authentic imported detached/partial/malformed pack history and merchant physical count absent |

A2 did not establish a new confirmed application/SQL defect in this review, but did not grant semantic admission. Catalog identity, function-name matching, synthetic anomaly fixtures, or a successful disposable manifest replay do not substitute for historical business equivalence.

### Why historical proof is blocked by current Production data

The latest read-only Production inventory shows:
- `purchase_receipt_lines`: 0 rows.
- `purchase_order_lines`: 0 rows.
- `cogs_stock_events`: 0 rows.
- `cogs_product_valuations`: 0 rows.
- No `pharmacy_batches` or `pharmacy_product_controls` tables.
- No `electronics_serial_units` or pack-membership tables.
- `stock_movements`: 5 rows; `PURCHASE` movements: 0.

This is an observed data-availability boundary, not proof of a candidate code defect. Authentic imported GRN/PO/COGS/serial/pack history cannot be validated against those absent/empty Production source tables. No synthetic fixture is represented as real imported history.

## 4. QA evidence admissibility correction

The current execution environment was explicitly read as `CI=1` (`GITHUB_ACTIONS` unset). Repository `AGENTS.md` forbids CI/Codespaces testing. Therefore all PG18/business QA commands run in this continuation are **NON-ADMISSIBLE technical observations**, regardless of exit 0 or PASS markers:

- `scripts/a00-234-pg18-forward-qa.mjs` 72→234 rehearsal.
- `scripts/a3-232-g16-business-qa.mjs`: tracked-mixed, serial-partial, paid-partial, immediate-mixed, nonstock-disposal, sealed-transfer.
- `scripts/a00-232-warranty-boundary-qa.mjs`: cash-role and cash-only.
- Disposable PG18 SIGKILL/WAL probe.
- Fastify precommit/post-ack SIGKILL receipts with no independently established non-CI provenance.

These are not acceptance evidence and are withdrawn from all PASS counts. The disposable 234 rehearsal does not admit migrations. The apparent Area 12 upgrade to PASS was withdrawn; Area 12 remains PARTIAL.

### CI-guard hardening

The following test-only entrypoints now explicitly reject `CI`, `CODESPACES`, and `GITHUB_ACTIONS` so the same host-policy mistake cannot silently recur:
- `scripts/a00-234-pg18-forward-qa.mjs`
- `scripts/a00-r04-analytics-local-pg18-qa.mjs`
- `scripts/a2-independent-sql-232-pg18-qa.mjs`
- `scripts/a3-232-g16-business-qa.mjs`
- `scripts/a00-232-warranty-boundary-qa.mjs`
- `scripts/agent6-final-migrator-pg18-qa.mjs`
- `scripts/a00-pg18-wal-crash-qa.mjs`
- `scripts/a00-g16-salvage-commit-ack-kill-worker.mjs`
- `scripts/a00-g16-salvage-commit-ack-runner.mjs`
- `scripts/a00-qa-app-poster-forged-mixed.ts`
- `scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts`

This is test-harness safety hardening only. No test was run after the guard edits because the available host remains `CI=1`. Static diffs were reviewed; a valid non-CI run is still required.

Prior source-identical evidence (including R04 1/1, historical Finance/Pharmacy suites, `npm test` 48/48, ops 18/18, typecheck/build and other recorded receipts) may be reused only where the original exact-source logs prove non-CI provenance and the relevant source/schema contract is unchanged. These scoped receipts are not whole-V1 certification.

## 5. Independent A2 and A6 certification

### A2 — SQL admission

- Parent source reviewed: `8dd0b64fdc204876148c8466e00ea195298057dc`; subsequent branch commits change only QA-host guards and documentation.
- Verdict: **HOLD / NOT ADMITTED**.
- PG247 precondition/body calculation, PG248 expected writer hashes, and the three `current_query()` caller shapes received scoped source-review PASS.
- All seven excluded historical SQL semantic equivalence rows remain NOT PROVEN.
- The 234 rehearsal and all newly invoked business PG18 runs were withdrawn as non-admissible because the host was `CI=1`.
- No A2 admission or Production SQL authorization was issued.
- Exact branch SHA `fd24376a13d16379211705d95956d1984213799c` received independent A2 re-review: **HOLD**. The exact diff from parent `8dd0b64` contains only QA-host guards and documentation; the seven semantic gaps and non-admissible CI test classification are unchanged.

### A6 — whole V1

- Parent source reviewed: `8dd0b64fdc204876148c8466e00ea195298057dc`; subsequent branch commits change only QA-host guards and documentation.
- Verdict: **NO-GO / HOLD**.
- Corrected 12-area status:

| ID | Area | Status |
|---|---|---|
| 01 | POS checkout, invoicing, customer, payments | PARTIAL |
| 02 | G10/G11/G16 MUS carton/box/piece, Serial/IMEI | BLOCKED |
| 03 | Branch/warehouse stock, transfer, physical/Serial custody | BLOCKED |
| 04 | Finance/GL, Cash Shift, correction, payment allocations | PARTIAL |
| 05 | Full/partial returns, original refunds, EMI | PARTIAL |
| 06 | Funded Warranty/Exchange | BLOCKED |
| 07 | Authenticated Cash Refund | PARTIAL |
| 08 | Pharmacy GRN/FEFO, original acquisition COGS, supplier return | BLOCKED |
| 09 | Backend/frontend functionality | PARTIAL |
| 10 | Android 10, scanner, POS58/POS80, owner signing | BLOCKED |
| 11 | Migration, encrypted DB+media restoration | BLOCKED |
| 12 | Concurrency, idempotency, rollback, duplicate prevention | PARTIAL |

Area 12 is PARTIAL because the true PostgreSQL crash-at-COMMIT/post-ack WAL test in this continuation ran on `CI=1`; its technical output is non-admissible. No admissible non-CI provenance is established for the earlier SIGKILL receipts in the reviewed record.

- Exact branch SHA `fd24376a13d16379211705d95956d1984213799c` received independent A6 re-review: **NO-GO / HOLD**. The reviewer confirmed no application/SQL/manifest/deployment changes after parent `8dd0b64`; no 12-area status changed.

## 6. CP88 backup/recovery

Read-only backup checker reports:
- 31 successful markers.
- Latest paired DB/private-media marker: `2026-11-29T03:25:02.072Z`.
- One media object and one active metadata reference.
- The checker reads the existing log only; it does not GET ciphertext, decrypt, restore, smoke the restored app, or verify failback.

CP88 remains **BLOCKED** until an authorized non-CI owner-controlled host performs actual paired encrypted DB + private-media retrieval, checksum verification, decryption, isolated PostgreSQL 18 restore, private-media byte parity, authenticated Fastify smoke, migration rehearsal, measured RPO/RTO and failback. The CI guard must not be suppressed. Both authorized Remote Desktop accounts currently report all devices offline.

## 7. Physical Android and merchant acceptance

Physical acceptance remains **BLOCKED**:
- No connected Android 10/API 29 device.
- No physical barcode scanner/IMEI scanner tested.
- No POS58/POS80 USB/OTG or Bluetooth printer output.
- No owner-controlled signed APK/AAB with certificate continuity and artifact hash.
- No merchant physical inventory count, Serial/pack custody witness or signed operator acceptance.

Emulator, debug APK, mock scanner/printer, synthetic stock or software test results are not physical acceptance.

## 8. Existing Production identity and unchanged state

Read-only Docker/DB inspection:
- Compose project: `ozzyl-billing`.
- Application container: `ozzyl-billing-app-1`, running/healthy.
- Config image: `ozzyl-billing:candidate-31d8e757`.
- Image ID/digest: `sha256:2a5e14a6d8f1d1b766ae900794d8147ad1eeec06ae978edccbdbcef1e7e413d1`.
- Database: `ozzyl_billing`; 72 migration rows, 17 baselined, 55 non-baselined; raw ledger hash above.
- No Production migration, container replacement, Finance/Stock writes, or application deployment was performed.

## 9. Remaining mandatory gates and permitted next actions

1. Provide an authorized non-CI local POS host with approved protected key custody and read-only R2 access. Run the guarded original PG18 migration/security/crash suite there; do not unset or falsify CI.
2. Obtain the authentic historical source data needed for the seven excluded SQLs (or a verified, authorized historical restore) and complete each original authenticated positive/negative, exactly-once Finance/Stock/Serial, rollback and provenance comparison. If data cannot be recovered, keep A2 HOLD.
3. Perform CP88 paired DB/private-media actual restore, byte parity, authenticated smoke, RPO/RTO and failback.
4. Provide Android 10, scanner, applicable POS58/POS80 printers, signed artifact/owner key ceremony and merchant witness; execute H01–H09.
5. Re-freeze an immutable exact candidate and obtain independent A2 PASS and A6 GO on that exact SHA.
6. Only then reserve/admit the proposed migration order, guarded non-force integrate to Main, verify remote Main, deploy the existing image architecture in place, verify image digest/ledger/checksums/live readback and record a rollback receipt.

Until every mandatory gate is genuinely PASS, Main integration as a production release, Production migration, Docker replacement and Production deployment remain prohibited.

## Continuation 2026-11-30 — rebased existing V1 source integration (NOT RELEASE ACCEPTANCE)

**Current integration branch:** `task/a00-pg248-android-ocr-rebased-20261130`  
**Source integration code SHA before the ledger snapshot:** `96dcfaa867b50332bc9202a9d005e3ce6b8f8c2f`  
**Main base:** `5e42f9ee353a39eb68c119e91d8b1381dfb44c38`  
**Branch ancestry:** 14 commits ahead / 0 behind Main; 51 changed paths in the current diff.

### Source integration dispositions

- **PG248 candidate** `bdfd6b89e25284b0c7a47f1a5141f0690297a0b6`: preserved as the original 10-commit, 24-file QA/migration-review candidate. It contains no application runtime, Android, or canonical migration-manifest change by itself.
- **PR #148 OCR**: source-only rebase integrated in `cec522b1a3747f7b0f082baba63740a668387fcd` (17 files). Rebased from the old integration base `d89f15894269f6150a31bde4734d1c349352ece7`; only `src/app.ts` overlapped Main. Current Main's application source was retained and the OCR route import/registration added.
- **PR #113 Android bill history + native Google**: source-only rebase integrated in `b5b240e65b71fe6dc95a0194bd55f656b5aa958e` (10 files). Rebased from old base `309d17871b4cb53abed16f3d2a13f59908afae0d`. Current Main's USB printer registration and Android source were preserved; native Credential Manager dependencies/plugin, path-aware nonce transport, authenticated cashier bill-history endpoint and UI were integrated.
- **Shared `src/app.ts` overlap** between OCR and Android was reconciled in `41031614c0eda1a02b64a99ac2c9e5e9b01e57b1`; both `registerDocumentAIRoutes` and `/api/shops/:shopId/my/bills` are present.
- **Security corrections** in `96dcfaa867b50332bc9202a9d005e3ce6b8f8c2f`: OCR upstream POST/GET use `redirect:'manual'`; Android native transport forwards only `ozzyl_session` and `ozzyl_google_nonce` cookies; added JUnit cookie allowlist tests and extended OCR/Android contract tests.
- **PR #147** was not separately merged; it remains duplicate OCR source relative to #148. **PR #148 and #113** source has been rebased into the integration branch, not merged to Main. **PR #142** remains historical QA-only evidence, not current exact-SHA acceptance. **PR #130** remains docs-only and is not treated as completion.
- **PR #146, #145 and #126** remain already merged; no repeat merge was performed.

### Source review — not authenticated execution

- OCR route source requires shop membership and active subscription, limits/rate-controls requests, accepts only bounded WebP, uses fixed private origins and server-held credentials, and returns `reviewRequired:true` / `authoritative:false` suggestions only.
- Google auth source uses the existing server nonce endpoint, HttpOnly/SameSite-Strict nonce cookie scoped to `/api/auth/google`, server-side audience/signature/nonce/email verification and one-time nonce consumption.
- Android API policy pins `https://billing.ozzyl.com`, allowlists methods/headers, rejects ambiguous paths, and the OkHttp client disables redirects and retries. Cookie forwarding is now restricted to the two required cookie names.
- These are source-level review observations only. No authenticated PostgreSQL 18 or physical Android execution was performed on this branch.

### Acceptance and release disposition — unchanged HOLD

- PG248 exact-SHA authenticated Fastify/PG18/React-Chromium acceptance: **NOT RUN on this combined branch**.
- Seven excluded SQL semantic equivalence: **NOT PROVEN**.
- A2: previous independent verdict **HOLD / NOT ADMITTED** on a different candidate; no A2 approval for `96dcfaa867b50332bc9202a9d005e3ce6b8f8c2f`.
- Eight security areas: source review only; exact-SHA positive/negative/adversarial runtime acceptance **NOT RUN**.
- A6: previous whole-V1 **NO-GO** on a different baseline; no A6 GO for `96dcfaa867b50332bc9202a9d005e3ce6b8f8c2f`.
- CP88: no R2 GET/decryption/restore/media parity/authenticated restored-app smoke/RPO/RTO/failback in this continuation.
- Android H01–H09: no Android 10 physical device, scanner, POS58/POS80 print output, owner-signed artifact, or merchant witness; physical acceptance remains BLOCKED.
- Production SQL authorization and Owner migration admission remain **FALSE**. No Production SQL, synthetic transaction, feature activation, backup/restore, Main merge or deployment was performed.

### Environment and preservation

- CodexPro host still reports `CI=1`; QA guard was not changed or bypassed. No ADB is configured on this host; available Remote Desktop devices remain Offline.
- Original local worktree's 150 modified files and 3 untracked QA scripts were not reset, cleaned, stashed, or overwritten.
- Existing preservation archive SHA-256 reverified: `d679f8102929cc56e3088545d6f0ce9f07eec84f2b5b773b91c988799603f715`; no duplicate archive created.
- Production baseline is not modified by this work. The combined branch is an integration candidate, not a release certificate.

**Final disposition:** Source rebase and scoped security corrections are INTEGRATED on this isolated branch. PG248/A2/A6/CP88/physical acceptance and Owner admission remain OPEN. Main and Production remain unchanged.

## 234-entry temporary rehearsal — provenance and scope reconciliation

- The current review packet `docs/coordination/tasks/A00-G11-OWNER-232-REVIEW-MANIFEST-20261129.json` was read from this branch: **87 registered + 145 proposed = 232**. Its `decision` is `ADMISSION_HOLD`, `productionSqlAuthorized=false`, and `a00NumberReservationApproved=false`.
- `src/migration-manifest.ts` remains the existing runtime registry; the 232 JSON is the A00 review packet, not a newly admitted 232-entry Production registry. No canonical migration manifest was changed by these source integrations.
- `scripts/a00-234-pg18-forward-qa.mjs` creates a **temporary** 234-entry disposable manifest: the 232 review packet plus the two unnumbered PG247/PG248 review-only SQL files as temporary orders 233/234 and proposed numbers 247/248. It uses the existing migration runner in a disposable Docker PostgreSQL 18 rehearsal, including populated-234 rollback and replay assertions. It does not modify the 232 packet, numbered historical SQL, runtime manifest, Production ledger or Production database.
- **Provenance classification:** the PG248 note records the prior 234 rehearsal as run while `CI=1` and explicitly classifies it **NON-ADMISSIBLE**. The current `scripts/a00-234-pg18-forward-qa.mjs` now asserts that `CI`, `CODESPACES` and `GITHUB_ACTIONS` are unset; therefore this guarded source cannot produce an admissible rehearsal on the available CI host. The prior technical output may predate the guard, but no exact script SHA or runner transcript binds it to a specific revision. Treat it as **NON-ADMISSIBLE / REVISION PROVENANCE UNBOUND**, not as acceptance. No new run was attempted here because the available host remains CI-guarded.
- The 234 rehearsal does not include or resolve the seven excluded historical SQL semantic alternatives. Their historical equivalence remains **NOT PROVEN**.

## Historical PR receipts — exact-source limitations

- PR #148 at old head `3c2fdc67c6bdadaeeb5dbd1efdd32817c84470e7` reports OCR backend 9/9, isolated Chromium 5/5, authenticated Fastify/Chromium 3/3 on an 87-migration disposable PostgreSQL 18 baseline, TypeScript and Vite/Fastify build PASS. These are retained as historical scoped evidence only; they are not a rerun on the combined 232-review/PG248 + Android + OCR source SHA.
- PR #113 at old head `1d9d58f6835bb84c4a5d3dd8450b7cb02c92a75d` reports TypeScript/Vite/Fastify build, Capacitor sync, static contract 3/3, Gradle Java compile and debug APK assembly PASS. Its debug APK hash was `cd832bd81a19d808f413b12fb94de091bcf78316a7864c5ad9419b9b8c662f3a`. This is not a production-signed artifact, not an install/upgrade on Android 10, and not physical scanner/printer/merchant acceptance. It is not a build receipt for the rebased combined branch.

## Existing PR cleanup — source preserved, no Main merge

- **PR #148:** closed as superseded after its 17-file OCR source was rebased onto the current candidate. Original PR, body and historical QA evidence remain available; not merged.
- **PR #147:** closed as duplicate OCR source; it was not separately merged.
- **PR #113:** closed as superseded after its 10-file Android bill-history/native Google source was rebased. Original PR, body and historical Gradle/debug-build evidence remain available; not merged.
- **PR #142:** remains historical QA-only; no current exact-SHA certification.
- **PR #130:** remains docs-only; not used as implementation or completion evidence.
- **PR #146, #145, #126:** remain already merged; no repeat merge.

## Additional Finance PR reconciliation — #127 / #128 / #129

- **PR #127** (old A00 base `b740d555d9bb59590420d12a2344160416065fb3`) introduces original CASH recorded-amount correction and CASH↔manual bank/mobile reclassification, including an unnumbered SQL writer candidate.
- **PR #128** is stacked on #127 and adds Cash Shift event presentation/unknown-event handling for that new correction event.
- **PR #129** is the A00-based combined source-first candidate for the same #127/#128 paths; it is not a current-Main rebase and remains a QA-only candidate.
- None is in the admitted 232 review packet or temporary 234 PG247/PG248 rehearsal; #127 adds a separate unnumbered SQL change beyond that packet. None was merged into the current V1 integration branch or Main.
- **Ruling: #127/#128/#129 are V2 DEFERRED for this V1 release** — they introduce an additional original-CASH correction/reclassification business workflow and a new unnumbered SQL writer beyond the existing 232/234 review scope, while the owner instruction for this assignment forbids adding new business functionality and the writer has no A2 admission. **Cost if wrong:** this specific cash-correction workflow remains unavailable in V1 until the owner explicitly includes it and separately authorizes migration admission. Their PRs and source evidence remain preserved and open.

## Final review — source integration only

**Final review: self-review (no subagent tool).** The available CodexPro server reports `codexSessions=off`; no reviewer/agent dispatch tool is available. This is weaker than a fresh independent reviewer and is not A2 or A6 certification.

Reviewed the integrated source slices at code SHA `96dcfaa867b50332bc9202a9d005e3ce6b8f8c2f` (current branch before ledger-only commits `82ccffaa1ae816d37cf527964359c14b08b3c50a)):

- OCR: shop/subscription guards, private-origin allowlist, server-held token, bounded WebP, response-field allowlist, rate limits, no-store responses, manual redirect policy, review-required/non-authoritative suggestions, and explicit user Apply step.
- Android identity/API: existing nonce issuance and one-time consume, HttpOnly/SameSite-Strict scoped nonce cookie, server-side ID-token verification, fixed HTTPS API host, restricted methods/headers, disabled OkHttp redirects/retries, path-aware cookie retrieval and explicit session/nonce cookie allowlist.
- Previous-bill history: authenticated shop membership, cashier-only SQL predicate, parameterized search, bounded date window, read-only repeatable-read transaction and 150-row cap.
- Integration: both OCR and bill-history routes are registered; existing USB printer plugin registration remains present.
- No Critical/Important source-level defect was identified in these reviewed integration slices. This is not a whole-V1 runtime/security verdict: the combined branch's TypeScript/build, Fastify/PG18 and Android tests were **not run** here. The new JUnit and OCR redirect assertions are committed but unexecuted on this exact SHA.
- Current environment diagnostics: `CI=1`; `adb devices -l` exits 127 (`adb: command not found`); Docker Engine is available, but no CI guard was bypassed; only one local workspace is registered; all Remote Desktop devices remain Offline.
- **No independent exact-SHA reviewer**, no PG18 authenticated execution, no physical Android/merchant acceptance, no CP88 byte restore, and no Owner SQL admission. Release remains **NO-GO / OPEN**.

**Ruling: Do not promote the source-integrated branch to Main or Production** — the exact-SHA A2/A6, CP88, physical and owner-admission gates are still unmet. **Cost if wrong:** unqualified SQL, financial, stock or device behavior could reach live merchant data.

## 12. A00 final acceptance integration — 2026-11-30

### Candidate reconciliation and QA consolidation
- Main remains `5e42f9ee353a39eb68c119e91d8b1381dfb44c38`. PR #146 is already merged at `e2117c424ed08e2ce26d4a071270ef9c266b4838`; GitHub confirms current Main is a descendant. No duplicate merge or new PR was created.
- Source parent `e111d867b845840ec41cf0c17cfd9c19cc445627` remains the Android/OCR/receipt candidate (20 ahead / 0 behind Main). A new non-production integration branch `task/a00-pg248-final-acceptance-20261130` was created from that exact parent.
- The checksum-preserved bdfd worktree's tracked patch was tested with `git apply --check` against the e111 worktree, excluding only the conflicting canonical ledger; it applied cleanly. The 150 tracked QA/script changes and 3 untracked QA scripts were then transferred without modifying or deleting the original dirty worktree. The ledger is updated separately on this branch.
- The A00 exact-SHA runner is now pinned to `task/a00-pg248-final-acceptance-20261130` and requires the matching `origin/` ref after branch publication. It retains mandatory `CI`/Codespaces/GitHub Actions rejection, external DB denial, clean-worktree requirement and exact SHA pin.
- The A00 runner now invokes the original PG247/PG248 business and migration suites, temporary 234 rehearsal, WAL crash/unknown-ack case, the 9-case one-sided serial custody QA, and the A01 full authenticated PostgreSQL 18 suite. The A01 full suite enumerates every `tests/*.test.ts`, including `tests/android-historical-receipt-pg18.test.ts`, then runs the existing retail restore verification. Its timeout is 15 minutes only in full-suite mode; the narrow A01 suite retains its 90-second timeout.
- The one-sided serial test is invoked from `agent6-final-migrator-pg18-qa.mjs` in the `populated232` mode against that mode's disposable PostgreSQL 18 `agent6qa` database, using that process's allocated `G16_QA_PORT`. The A00 runner asserts the 9/9 marker; no separate external database or canonical manifest mutation is used.
- These are QA harness integrations only; no new business feature, API, UI or production SQL was added. The candidate integration branch is not yet A2/A6-approved or runtime-qualified.

### Exact candidate source/build evidence
- Exact parent `e111d867` TypeScript/Vite/API/Capacitor build, Android package preflight, Gradle `assembleDebug` (156 tasks), Android unit/instrumentation source compilation (130 tasks; 62 executed), receipt/contract syntax checks and OCR redirect test syntax check passed. No JUnit, instrumentation, Fastify/PG18 or Chromium test was executed.
- Debug APK SHA-256 `083676eb1d5c06076e488c42890c541aad4da599152bc35b4ca922f8a1a24cbf`; owner release signing remains `OZZYL_RELEASE_SIGNING_INCOMPLETE`, so no release-signed APK/AAB exists.
- Android OCR policy is source-verified: native ordinary API requests 256 KiB; only exact POST `/api/shops/{uuid}/document-ai/jobs` has 1,500,000-byte request allowance; server WebP/base64 schema remains bounded. Native redirects are disabled and 3xx rejected; OCR upstream redirects are manual and source tests assert fail-closed 302/307 handling. These redirect tests remain unexecuted.
- Cashier history correction remains source-reviewed only: own historical receipt is read-only/private-no-store; other cashier, foreign tenant and unauthenticated access are denied; generic bill detail remains Today-fenced; historical cashier refund remains denied; owner refund behavior unchanged.

### Current host and release disposition
- Host remains `CI=1`. The new integrated runner, A01 full suite, PG248 PG18 suite, eight security runtime areas and browser acceptance were deliberately not executed. No CI flag or QA guard was bypassed.
- ADB exists at `/opt/android-sdk/platform-tools/adb`, but `adb devices -l` lists no device. The earlier `adb not found` note in section 11 is superseded. Both Remote Desktop accounts remain offline; no independent reviewer session is available (`codexSessions=off`).
- The original bdfd worktree and its 150 modified + 3 untracked files remain intact; the checksum-verified recovery snapshot is recorded in section 12 above. The e111 qualification worktree was separate.
- Seven excluded SQL originals and proposed successor mappings remain byte-preserved; all seven historical semantic-equivalence findings are **NOT PROVEN**. The 234 rehearsal remains temporary and cannot admit production SQL.
- A2 remains HOLD/NOT ADMITTED; A6 remains NO-GO/HOLD; eight security areas lack final exact-SHA authenticated runtime acceptance; CP88 actual R2 GET/decrypt/PG18 restore/media parity/Fastify smoke/RPO/RTO/failback is not executed.
- Production read-only backup freshness and 72-row canonical lineage remain PASS as recorded above. Production image `candidate-31d8e757` / `sha256:2a5e14a6d8f1d1b766ae900794d8147ad1eeec06ae978edccbdbcef1e7e413d1`, DB `ozzyl_billing`, 72 migrations, `/api/health` and `/api/ready` HTTP 200 remain unchanged. No Production SQL, deployment, authenticated financial mutation or synthetic transaction occurred.

**Disposition: A00 remains OPEN / NO-GO.** The integration branch consolidates the existing QA harness and exact receipt/OCR work; its published exact SHA must still be independently accepted on an authorized non-CI host. A2, A6, CP88, physical Android/merchant acceptance, owner signing material and explicit owner Production SQL authorization remain mandatory.

## 13. PG248 acceptance routing correction — 2026-11-30 (source-only)

- Starting candidate `c67e9689d1f45257f10e5660b27001295a3a1edb` was verified against GitHub and local clean HEAD; Main `5e42f9ee353a39eb68c119e91d8b1381dfb44c38` unchanged. This follow-up is confined to QA harnesses/tests and this ledger. No application, UI, native transport, original or numbered SQL, migration registry, or Production configuration change.
- Corrects Section 12 routing: `populated232` does NOT enter the business-only Warranty/COGS block and uses `agent6qa` with an arbitrary port. The original Warranty and one-sided custody fixtures require `g16qa` and a 55xxx port. The master now runs them under existing `business232` with exact PG247/PG248 disposable patches, restricted roles and opt-ins; the adapter only changes the expected 87-to-232 ledger assertion and its label, not original business assertions. Separate unpatched `populated232` rehearsal retains its synthetic 72-history rollback/replay/restore scope.
- Original same-XID complete forged graph occurs in tracked-mixed; the master requires the PG248 denial marker in that mode rather than the base 11-case mode. The child prints the marker only after matching actual original test output. Six G16 source-owned adapters now select the underlying runner's real 231/232 package/receipt/cleanup branch instead of obsolete hardcoded 230 manifest/count transformations; source anchor inspection confirms the fixture and summary anchors are unique. Original selected-case labels and assertions remain. Outer deadlines now allow inner suite/cleanup bounds.
- A01 standalone refuses CI/Codespaces/GitHub Actions; master requires an actual non-skipped named historical receipt TAP result. The same original receipt test is also invoked on the owned PG248-patched `g16qa` fixture with explicit local 55xxx mode, roles, 232 ledger and PG248 effective guard proof before test writes. Normal A01 disposable DB guard remains; no production route/permission change. Chromium Previous Bills real UI readback and all authenticated runtime tests remain unexecuted.
- Migration fixture destruction receipt now requires successful owned-container stop plus successful Docker list verification of absence. All 13 modified QA scripts/tests passed Node/tsx syntax checking; this is NOT runtime, migration admission or independent acceptance.
- Worktree preservation correction: 150 tracked modified paths including ledger; 149 transferred via patch, ledger reconciled separately, 3 untracked scripts copied. Fresh original worktree status still 150 modified + 3 untracked. Prior snapshot directory `/data/pos/.a00-preservation/20261130-bdfd6b89-3024424-1796034179679/`: archived 153 files with source/extracted SHA-256 parity at capture. Tar SHA-256 `d82b0bc1aef2ba138762dd68cf862ab34bf0d52cf3046274aa21bb765c0107a8`, patch `1b0003b7da9deeea343b48dd6ac6a993e80f7181bfa6330b4314286ed57ac65e`, manifest `2a2fdb5784f3c8c1a7fa95e4ea198de8bc860537efdbdbc295cbba8b07f34625`. Snapshot preceded its own ledger reference. Earlier pre-incident truncation reconstruction caveat remains.
- PR #147 exact last commit `9498f82283bbf5c563a94144b9282fc2839822ef` inspected: only OCR documentation/evidence added; no missing runtime delta in that commit. Current DocumentScanAssist retains abort/clear and shop-bound draft behavior. Historical PR evidence remains source-scoped, not fresh acceptance.
- Finance scope correction: the prior #127/#128/#129 V2 deferral is NOT owner-authorized closure. Fresh PR metadata describes previously started original tracked CASH recorded-amount correction/reclassification and signed drawer UI; combined #129 is QA-only, with separate unadmitted SQL. Immediate CASH_SALE correction explicitly remains absent there. Preserve branches; require existing-work scope reconciliation and independent separate SQL admission, not blind duplicate integration or silent V2 deferral. No additional SQL admitted in this change.
- Fresh read-only live lineage at 2026-11-30T14:05:17.665Z: LOCAL_CANONICAL_LINEAGE_MATCH, 72 rows, raw hash `926eb3ad6275f77aeb298df2f3e6bdd543aef68ad46eb55361f9860096515ca7`, proposals intact, all installations attested/inspected, SQL/deployment/owner-device acceptance false. Production image `candidate-31d8e757` / `sha256:2a5e14a6d8f1d1b766ae900794d8147ad1eeec06ae978edccbdbcef1e7e413d1` healthy; API health and ready HTTP 200. No live mutation.
- Fresh environment: CI=true, Codespaces/GitHub Actions=false; all three Remote Desktop devices offline, ADB lists no device, independent Codex sessions off. No guard bypass, no authenticated PG18/Chromium runtime executed. CP88, seven historical equivalence cases, A2, A6, owner signing/physical/merchant evidence, and actual owner SQL authorization are still open. Previous e111 app build evidence remains limited to unchanged source; latest QA changes are not a new APK build.

**A00 remains OPEN.** Publish the minimal QA corrections non-force on the owned final candidate branch; qualify the published exact SHA on a genuine authorized non-CI host. No Main merge, migration admission, Production deployment, or live financial/stock verification is permitted while the mandatory gates remain unmet.

## 14. Existing Finance source parity and CP88 recovery compatibility — 2026-11-30

- Verified starting candidate `5e2afb6f57e6522ae58c9c122873759ba42f86be`, Main `5e42f9ee353a39eb68c119e91d8b1381dfb44c38`: 24 ahead, zero behind, 197 changed paths. Original bdfd worktree still has 150 modified and three untracked paths. Section 13 archive references and pre-incident reconstruction limitation remain unchanged.
- **ALREADY COMPLETE / INTEGRATED (source, not acceptance):** PR #129 exact combined source head `cea779877eab61c3a9f3f4d5d97849dcffd88376` compared against its base `b740d555d9bb59590420d12a2344160416065fb3` and the starting candidate: all 23 changed paths present; 17 exact Git blobs; six differ only by subsequently integrated CI guards, immediate POS source correction compatibility, original EMI return integration and matching existing UI. No duplicate merge needed. Supersedes the incorrect Section 11/13 assumption that #127/#128/#129 cash correction was absent from the combined candidate or excluded from the 232 review packet. The actual tracked CASH correction is proposed #213 (order 199, source SHA256 `1857153f5f24a25a61111690b8c7d33dccf2a3579acfab73ecef06a7b8a7da32`); existing immediate POS method successor is proposed #214 (order 200, SHA256 `c3d8f579166b253d9838f78562d21f06324b916bda475ba9e81d144285fa5a36`). Both remain NOT ADMITTED, no new SQL or registry change. Immediate POS is method-only, not arbitrary amount correction of fulfilled retail sales. No V2 deferral asserted for this existing work. PR #147 last divergent commit remains documentation-only, as previously verified.
- **INTEGRATED (acceptance harness):** Existing original tracked CASH and immediate CASH method PG18 scripts now retain their legacy 87 guard by default and support explicit 232 disposable mode with both exact proposed SQL identities. The PG248 master invokes both under its existing owned patched business232 fixture; original business assertions (original cash amount/method, drawer, cross-tenant/cashier denial, replay, concurrent correction, rollback, inspected physical refund and WAC/COGS parity) remain. These markers are requirements, not executed PASS.
- **INTEGRATED (recovery engineering):** CP88's prior verifier only accepted the old 72-entry manifest. Explicit review232 mode now independently validates the pinned 87+145 packet, preserves the strict 72-entry archive checksum prefix, stages exact review SQL with source/staged hash parity only in a private temporary runtime, and invokes the original migrator twice on the owned loopback PG18 restore. Original authenticated receipt + private-media reference HTTP smoke uses only restored-copy sessions and actual restored media bytes. A separate fresh database restores the original archive and compares original ledger, financial/stock fingerprints and media references. Receipt records measured exercise durations and archive age if actually run; isolated data failback is not proof of live service failback. No live configuration, numbered SQL, business source or application permissions changed. The original legacy 72-mode guards remain. The full CP88 exercise still requires an authorized non-CI host with existing protected R2/backup access and independent operator acceptance.
- **ACCEPTED (source-only):** Nine changed/new executable QA/recovery files syntax checked; git diff whitespace check clean. New CP88 plan loader actually resolved 87 registered + 145 review-only = 232, original archive last 086, review last 246, admitted=false. These are not runtime test, historical equivalence, A2, A6 or CP88 acceptance.
- **EXTERNAL BLOCKER:** Fresh host remains CI=true; three Remote Desktop devices offline; independent sessions off; ADB lists no device. No authorized non-CI execution session established. Independent A2 branch remains `343e71d3d4b27e811c2e7c2cd4ae84710d53a262`, A6 branch `1dc4651dbdd2b4770d2eb41f884aa03f2703cf89`, neither certifies this candidate. Estate owner attestation says only this deployed VPS; no newly authenticated historical data/archive for seven originals recovered. All seven historical equivalence cases remain NOT PROVEN. No real R2 GET/decrypt/restore, RPO/RTO measurement, physical Android/merchant acceptance or owner signing completed. No CI bypass.
- **DEPLOYED (existing baseline only):** Fresh live read-only receipt at 2026-11-30T14:21:43.452Z confirms 72 installed entries with unchanged hash `926eb3ad6275f77aeb298df2f3e6bdd543aef68ad46eb55361f9860096515ca7`, original candidate-31d8e757 image digest `sha256:2a5e14a6d8f1d1b766ae900794d8147ad1eeec06ae978edccbdbcef1e7e413d1`, healthy, HTTP 200 health and ready. No production schema/money/stock/image write, no Main merge, no synthetic live transaction. Production SQL authorization remains false.
- **Next exact candidate acceptance:** on an independently verified allowed non-CI local host, use the published exact SHA and existing master runner, plus CP88 with `CP88_REVIEW_232_QA=YES`, `CP88_R2_QA_READONLY=YES` and `CP88_EXPECTED_SHA=<published exact SHA>` using the protected operator configuration. Do not treat 234 temporary review SQL as production admissions. A2/A6, all eight security categories, authentic historical evidence, CP88, physical H01–H09/merchant, signing and explicit owner SQL admission remain mandatory; no silent V2 deferral.

**A00 OPEN; final source-only changes are not release certification.**

## 15. Owner-authorized Linux local CI setup — 2026-12-01

- Owner instruction: complete Ozzyl Billing POS work on the Linux server, run tests locally, create a local CI entrypoint, keep all instructions/evidence in documentation, and leave GitHub CI disabled. This applies only to `rahmatullahboss/ozzyl-billing-saas`, not Scalius, multi-vendor or HMS.
- Verified host is Linux `pcare`; generic environment `CI=1` is inherited, while `GITHUB_ACTIONS` and `CODESPACES` are absent. Docker is available. The named local QA container is `ozzyl-billing-local-postgres-1`, image `postgres:18`, Compose project `ozzyl-billing-local`, bound only to `127.0.0.1:55492`.
- GitHub repository metadata confirms private `rahmatullahboss/ozzyl-billing-saas`, default branch `main`, admin/push permissions. No `.github/workflows` files were present on candidate or `origin/main`; candidate commit `4cc98c3b416b01d5d3398983d368c3fd467bc596` had no GitHub workflow runs or status checks. Existing README records Actions disabled via repository settings. No GitHub settings/workflow change was necessary or made.
- Added `scripts/local-ci.mjs` with preflight/start/status modes and package scripts `ci:local`, `ci:local:preflight`, `ci:local:status`. The launcher requires Linux host `pcare`, the exact package/repository identity, no remote runner markers, no explicit external DB overrides, a healthy Docker engine, and the named loopback-only PostgreSQL 18 QA container. It removes only the generic inherited `CI` flag from child processes after those checks; hosted-runner flags and existing production/database guards are not masked.
- Updated `scripts/require-local-qa-host.mjs` to accept the explicit `OZZYL_LOCAL_CI=1` marker only on Linux hostname `pcare`, while rejecting GitHub Actions, Codespaces and other hosted-runner markers. Existing individual scripts that reject `CI` continue to run with the child environment produced by the verified launcher; do not manually unset `CI`.
- Added `docs/LOCAL-CI-LINUX-SERVER-20261201-BN.md` and linked it from README, START-HERE and AGENTS. The runbook defines exact commands, phases, artifacts, safety checks and non-certifying skips.
- A00 PG247/PG248 exact-SHA runner now accepts an explicit expected branch and remote ref while retaining immutable SHA, clean-worktree, pushed-ref and Main-ancestry checks.
- Five uncommitted paths were already present at start and preserved: `browser-tests/agent-a-mixed-tracked.spec.ts`, `package-lock.json`, `scripts/agent6-final-migrator-pg18-qa.mjs`, `scripts/verify-browser.mjs`, `tests/android-historical-receipt-pg18.test.ts`. Current Local CI/docs changes are additional worktree modifications; none of these files has been discarded.
- Initial candidate: branch `task/a00-pg248-security-fix-20261201`, HEAD `4cc98c3b416b01d5d3398983d368c3fd467bc596`, 25 ahead/0 behind initial Main `5e42f9ee353a39eb68c119e91d8b1381dfb44c38`. Remote ref `origin/task/a00-pg248-final-acceptance-20261130` points to that initial HEAD, but there is no matching remote ref for the current local branch name. A00 exact-SHA suite must skip until changes are reviewed, committed and pushed to a matching branch ref.
- First Local CI attempt reached `qa:prepare` and failed at Migration 028 on the shared `ozzyl_billing` database. Read-only inspection found 100 duplicate groups/100 excess rows for normalized SKU `water`. No rows were deleted or changed. `src/migrate.ts` wraps the complete migration set in one transaction; post-failure readback still showed 23 ledger entries through `027_tracked_partial_return_events.sql`, confirming rollback and no partial migration mutation.
- A separate isolated rehearsal on `ozzyl_r08_qa_9e8d7c6b5a4f3210` applied all 87 migrations (`applied=87`, `skipped=0`, `ledgerEntries=87`), passed PostgreSQL grants/immutable expense-payment/10 forced-RLS checks, and dropped the test database. This is a fresh-schema migration/permissions PASS only, not full suite acceptance. The first raw `npm test` then produced five integration-harness failures: historical receipt QA opt-in, Order Credit local PG18 port, and restricted Auth Control writer setup in API, staff-restore and stock tests.
- Corrected the runner lifecycle: `scripts/local-ci.mjs` now creates one unique `ozzyl_r08_qa_<16 hex>` database before `verify:local`, passes its loopback app/owner URLs through schema, backend, build and browser E2E, and drops only that exact database in `finally`. It refuses an existing name, verifies PostgreSQL 18, records cleanup state and never targets shared `ozzyl_billing`. `verify:local` now begins with `qa:prepare` against this isolated DB.
- `scripts/verify-retail-qa.ts` recognizes/reuses that database only with Linux `pcare`, `OZZYL_LOCAL_CI=1`, host marker and run-ID attestation; it creates temporary restricted Cash Refund/Auth Control/Auth Session logins, reruns migrations for idempotency, runs all backend test files serially and isolated restore, then drops only those temporary logins. Its standalone mode still creates/drops its own disposable database. `AGENTS.md`, README, START-HERE, `docs/21-LOCAL-QA-RUNBOOK.md` and the Bengali Local CI runbook document this lifecycle.
- First corrected-harness run reached browser batch 6 and exposed the OCR spec's hard-coded `/ozzyl_billing` check. After changing the guard to accept only the exact disposable name, the next full run still failed at batch 6 because `OZZYL_OCR_AUTH_QA` was set only for the Fastify webServer, not the Playwright test worker. The config now sets that test-only marker in the Playwright runner after enforcing `NODE_ENV=test`; both browser spec and server still require loopback PostgreSQL 18, app/owner roles and exact `ozzyl_r08_qa_<16 hex>` path. A fresh-db targeted rerun through `verify-browser.mjs` passed all 3 OCR/auth browser tests (batch 6/72).
- The expense browser batch also had stale selectors (English radio label vs Bengali localized label; incorrect voucher paper label) and fixed port 5175 collided with a long-lived dev server. Updated selectors use the stable radio value and actual accessible paper label. `verify-browser.mjs` now allocates unique API/web ports for this dedicated config. Targeted runner batch 9 passed 7/7 expense UI tests.
- Full run `2026-12-01T09-12-18-084Z-892953` created `ozzyl_r08_qa_17fdecc08dba51b8`; fresh schema migration 87/87 and PostgreSQL permissions/10 forced-RLS checks PASS. Backend integration/restore completed: 1,698 tests, 1,663 PASS, 0 FAIL, 35 SKIP. Operations suite 18/18 PASS; Vite and API build PASS (Vite 18.09s; API bundles built). The full browser suite stopped at batch 6 due the missing Playwright worker marker; outer DB cleanup PASS. The corrected full suite is ready for another run; no full Local CI PASS is claimed.
- CP88 protected R2 recovery, independent A2/A6 acceptance, physical Android/printer/merchant UAT, owner signing, historical equivalence, SQL admission and Production release gates remain OPEN. No Main merge, Production SQL or deployment was performed.

## 16. Linux engineering continuation — 2026-12-02

- Remote Main readback `5e42f9ee353a39eb68c119e91d8b1381dfb44c38`; worktree HEAD `4cc98c3b416b01d5d3398983d368c3fd467bc596`, 25 ahead / 0 behind. Dirty mixed-owner worktree preserved; no final immutable candidate or matching pushed ref claimed. No Main merge or deployment.
- Full Local CI `2026-12-01T17-23-46-907Z-3519580`: 1663 PASS / 0 FAIL / 35 conditional SKIP backend, browser batches 1–52 succeeded before batch 53 failure, cleanup PASS. Subsequent targeted evidence: 53 7/7, 54 3/3, 55 3/3, 56 3/3, 57 3/3, 58 2/2, 59 4/4, 60 2/2, 61 4/4 PASS. These are cumulative diagnostic results across worktree changes, NOT a single immutable full-suite PASS.
- Browser corrections: A5 50-line print waits for actual complete print rows and fonts, PDF page count and content still asserted; 58mm print verifies actual canvas draw operations, 50 item identities, bounds and identical preview/print raster. Corrected stale localized selectors. G08 feature flags enabled only for isolated variant manager/pagination QA with disposable DB guard; production flags unchanged. G08 checks authorized receipt snapshot and actual print canvas. Product media browser test exercises mocked WebP upload, not protected R2 recovery.
- G13 default-off integration has separate authenticated disposable QA PASS. Historical 35 skips remain non-certifying: commerce/electronics capability, RI05/RI07/COGS, G01/G02/G07/G08 stock, G11 finance and scope, G13, ELEC-05, POS-SMS, R02/R06/R10 specialized harnesses, twelve EMI real-PG checks, Smart Pack, storefront and measured-order PG checks. Dedicated evidence must be mapped to exact candidate before release; do not count skips as passes.
- Real defect: fallback thermal renderer omitted refund and non-cash credit evidence. Shared adjustment rendering now preserves refund event amount, method, date, reason, notice, credit adjustment, net received and status in every thermal template; percent discounts and fallback coupon/tax/canonical due also rendered. New browser regression batch 35: 3/3 PASS including all 14 thermal profiles. Authenticated sale/refund/report test PASS against actual receipt response and preview/print bitmap. Fresh TypeScript typecheck PASS. Batch 62 still not fully passed; cost/staff/delivery work remains. Connector-limited invocations were terminated at 120s; cleanup for those timed-out runs has not been verified.
- New guarded local runner profile: `node scripts/local-ci.mjs migration-review`. Run `2026-12-02T01-14-30-905Z-1257640` PASS_WITH_SKIPS. Disposable PG234 72→234 upgrade with 162-entry atomic rollback, 234/234 replay skip, 9 groups/2 tenants preserved, restore and cleanup PASS. Manifest 87 registered + 147 forward (232 review + PG247/248). A2 technical diagnostic 87→231→failed246 rollback231→232 and replay/restore232, 87 checksums preserved, tamper rejection, 15 FORCE RLS tables, scoped ACL and cross-tenant negative checks PASS. Seven alternative effective function/catalog audit PASS, 10 synthetic pack and 18 synthetic GRN anomalies detected. This is engineering-only and is not seven-alternative real historical semantic equivalence, independent A2 admission or PG248 exact-SHA security approval.
- New guarded browser-review mode `node scripts/local-ci.mjs browser-review 62:72` starts one separate test step per batch, continues after individual failures, records failure and explicitly skips full release certification. Actual run `2026-12-02T01-27-44-216Z-1323776` RUNNING at last status readback, batch 62 refund passed, cost/staff test failed; no completion asserted. Inspect status and log before changing running candidate files.
- CP88 encrypted offsite R2 actual protected-media restore/failback and independent A6 whole-V1 GO remain unverified. Remote Desktop Commander pcare devices were offline. Physical Android 10, physical scanners and printers, merchant UAT/signing not supplied; no fabricated receipts. Local connector allows verification commands only, no safe local git stage/commit/push operation. Preserve mixed changes and perform ownership reconciliation before exact candidate publication. Production unchanged; release HOLD.

## 17. Browser and CP88 continuation — 2026-12-02

- Completed browser diagnostic run `2026-12-02T01-27-44-216Z-1323776`: 63/65/71/72 passed, 62/64/66/67/68/69/70 failed. Subsequent run `2026-12-02T03-03-56-988Z-1739328` completed: 63/67/70 PASS, 62/64/65/66/68/69 FAIL. Batch 65 regressed after prior pass; latest cumulative diagnostic coverage 66/72, not immutable candidate certification. G07 isolated stock-cycle, walk-in, advanced memo, refund/delivery and cashier API denial (403) subtests passed. Dark-theme batch 70 2/2 passed; dashboard/branding/settings advisory contrast findings remain.
- Corrected actual localized selectors, due radio and advance label, CSV success message, print-canvas evidence helper imports, supplier-payment wait for exact paid/AP amounts and next-memo control. No weakened financial assertions or production feature flags. New targeted run `2026-12-02T03-13-08-561Z-1784738` started for 62:69; result not yet certified.
- CP88 source extension: review-only 234 mode pins original 232 and exact PG247/248 checksums; protects historical 72-ledger prefix, checks 162 forward and 234 replay, requires actual authenticated private-media receipt and failback, rejects stale 232 evidence. Recovery source and receipt policy tests 13/13 PASS; TypeScript typecheck PASS. Source audit still HOLD solely for independent actual R2 private-media restore proof. No new live restore or runtime staging exercise performed.
- Read-only backup check PASS: fresh DB+media restore marker dated 2026-12-01T03:25:01.482Z, 33 success markers; marker not equivalent to independent current exact-SHA CP88 proof.
- Worktree remains mixed and uncommitted; preserve ownership. No candidate publication, Main merge, SQL admission or Production deploy. Independent A2/A6 and device/merchant UAT remain required.

## 18. Browser diagnostic completion and specialized PG18 execution — 2026-12-02

- Run 2026-12-02T03-13-08-561Z-1784738: batches 62, 63, 64, 67, 68, 69 PASS; 65 and 66 FAIL. Corrected supplier return panel selection to target the actual return form instead of the newly inserted payment-history details. Added missing trackedOrder and deliveryStage in the authenticated receipt API response; preserves authoritative dueMinor and original refund authorization. Added backend assertions and authenticated browser API + physical raster-content assertions (not physical printer UAT).
- Run 2026-12-02T03-21-51-990Z-1826228: 65 (2/2) and 66 (3/3) PASS; full immutable certification explicitly SKIP. All 72 browser batches have cumulative diagnostic PASS across multiple source changes, NOT one final exact-SHA suite. TypeScript typecheck PASS.
- Guarded local CI specialized-review profile added: 13 allowlisted PG18 harnesses on attested pcare, uniquely owned disposable databases only, no interruption of existing QA service, live SMS disabled, TAP/JSON evidence required with no test skips. Node syntax check PASS. Started run 2026-12-02T03-26-29-213Z-1853253. At readback Commerce capability 1/1 and Electronics migration/MUS 1/1 PASS, zero skips; ELEC05 running, others not yet verified.
- GitHub main 5e42f9ee353a39eb68c119e91d8b1381dfb44c38; HEAD 4cc98c3b416b01d5d3398983d368c3fd467bc596 remains 25 ahead/0 behind. Local mixed worktree changes remain uncommitted; no clean candidate publication, admission, Main merge or deployment. Separate remaining exact-SHA gates, G11/EMI/R10 specialized acceptance and physical/operator proof must not be inferred from diagnostic results.

## 19. Specialized PG18 receipts and durable CI evidence — 2026-12-02

- Readback of run 2026-12-02T03-26-29-213Z-1853253: 12/13 suites PASS; SMS HTTP positive assertion failed because the current production provider commissioning guard deliberately returns false. No live activation guard changed.
- SMS engineering now separately proves canonical sale/collection/EMI proceed without enqueue when provider is uncommissioned, and genuine repository enqueue/replay counts using actual persisted payment IDs, with explicit provider HOLD receipt. Direct PG18 test 1/1 PASS. Positive enabled HTTP mode is preserved as a distinct acceptance condition; no provider approval inferred.
- Run 2026-12-02T03-43-36-012Z-1934944 final status PASS_WITH_SKIPS: 14/14 specialized suites; 42 counted tests PASS, 0 FAIL, 0 test SKIP. Commerce 1, electronics/MUS 1, ELEC05 1, SMS engineering 1, EMI 12, RI05/07 1, G07/G08 4, G02 1, margin 1, Smart Pack 1, Storefront 5, measured/finance 5, audit 3, media 5. RI05/07 additionally ran 35 core tests (not counted again in the 42). EMI dedicated PG18 ephemeral Docker container cleanup confirmed; original 12 tests executed. Live SMS provider, G11 clean-SHA and independent certification explicitly remain HOLD.
- Typecheck PASS after SMS/EMI changes. GitHub main 5e42f9ee353a39eb68c119e91d8b1381dfb44c38 vs candidate 4cc98c3b416b01d5d3398983d368c3fd467bc596: 25 ahead, 0 behind at readback. No integration or deployment.
- Historical local-ci receipt path disappeared after R10 started (run 2026-12-02T03-46-57-702Z-1951543); observed `test-results/` empty and status command exit 2. Default nested Playwright output cleanup is the likely cause, supported by config and command source, not a recovered execution receipt. Prior observed results transcribed above; deleted raw logs were not recovered. No PASS inferred for R10.
- Corrected local CI receipt path to ignored `logs/local-ci/` outside Playwright outputDir, atomic state writes; each R10 Playwright child now has a unique output path. R10 aggregate timeout allows all three genuine browser processes. Fresh run 2026-12-02T04-11-00-809Z-2048996 started; final evidence pending. No test assertions removed; no production mutation.

## 20. R10 and PG234 G11 original test completion — 2026-12-02

- R10 run 2026-12-02T04-11-00-809Z-2048996 completed PASS_WITH_SKIPS: three original tests PASS, zero failures/skips; nested Chromium retail and both Bluetooth mock cases PASS; nested R02 5, R06 3, R09 11 PASS; local snapshot restore 31 tables, 25 FORCE RLS, 8 NOLOGIN roles, matching source/restored policies. ACL full restoration and media object bytes not verified; no offsite or production recovery evidence. CI receipt survived Playwright runs under logs/local-ci.
- PG234 G11 engineering run 2026-12-02T04-51-16-061Z-2221649 completed PASS_WITH_SKIPS: four unchanged original suites 14+6+9+3=32 PASS, zero fail/skip, 234 exact checksums and idempotent replay, disposable container cleanup PASS. Source fingerprint of 1443 files before and after execution matched ac0676e1d418702cbf25a35096a2d7575c7234ebc6d68414426d9fc78c9763cb at base HEAD 4cc98c3b416b01d5d3398983d368c3fd467bc596. This is dirty-tree engineering evidence; independent clean published exact-SHA acceptance, production SQL admission and release remain HOLD. Original independent G11 runner's clean-SHA guard unchanged.
- Remaining candidate integration: reconcile all mixed-owner paths and generated output; preserve local source, publish clean task SHA, run exact final checks and independent A2/A6; verify actual CP88 R2 recovery and physical/merchant acceptance. No Main merge or deployment claimed.

## 21. Final conditional engineering evidence and source reconciliation — 2026-12-02

- G13 run 2026-12-02T05-15-01-414Z-2336368 PASS_WITH_SKIPS; all 8 original focused tests PASS (0 fail/skip), including actual Fastify/PostgreSQL18 API tenant RLS, import, exact match/reversal, forged evidence, no ledger writes. 87 registered migrations + provisional 074 on a disposable database; replay 87/87, database dropped in finally. No production SQL admission.
- Scheduled production backup read-only freshness check PASS at 2026-12-02T03:25:01.296Z; 34 successful markers, encrypted DB and joined private-media restore marker, one media object/one active metadata reference; no additional backup or production write. Does not replace exact-candidate independent CP88 restore.
- Production dependency audit (npm audit --omit=dev --audit-level=high): 0 vulnerabilities, exit 0.
- Local attestation PASS, HEAD 4cc98c3b416b01d5d3398983d368c3fd467bc596, origin/main 5e42f9ee353a39eb68c119e91d8b1381dfb44c38. Five pre-existing mixed changes compared to pinned remote baseline: agent-a spec assertions tightened and selectors updated; package lock transitive registry version/integrity updates; migrator cleanup bounded poll; verify-browser discovers dedicated configs and all specs; Android historical fixture inserts immutable date and actual lines/payments without UPDATE of posted invoice. Runtime app and web diff reviewed. Generated PNG/PDF evidence must remain separate from the source candidate. No local changes reset or discarded.
- Previous GitHub checkpoint 752e7e26534080aa8095cde579bc965e1ca17dce is a 4-file source/doc review checkpoint, not final immutable acceptance. Remaining exact-candidate independent certification and all operator-dependent gates stay HOLD.

## 22. Secure evidence output and final review source snapshot — 2026-12-02

- OCR authenticated Playwright configuration: removed literal QA token from shell command, generated ephemeral test token using cryptographically random bytes passed only to disposable Fastify server environment. Never exported the redacted value. Targeted batch 6 run 2026-12-02T05-22-02-843Z-2368353 PASS, 3/3 original authenticated Chromium tests, including two-shop/actor/session denial and review-only form integration. No external OCR provider called.
- All 24 hard-coded generated screenshot/PDF writes in 8 browser specs moved from tracked docs/visual-evidence to Playwright test.info().outputPath; no business assertions removed. Historical tracked visual evidence preserved on remote base and untouched locally; newly generated images/PDFs remain local and are not committed as source. Scoped browser batches 32,33,35,46,48,55,59,64 started as run 2026-12-02T05-27-55-842Z-2399241, final receipt pending at this entry. Local CI supports bounded distinct batch lists in addition to the existing START:END ranges.
- Exact independent G11 runner now has mutually exclusive PG234 mode, validates pinned 234-entry plan and every staged/installed checksum, preserves original four suites, requires clean HEAD and matching published origin task/integration branch including fetched Main, and rechecks clean tree after tests. Local CI exact path invokes it after original A00 PG247/PG248 qualification. Both scripts Node syntax checks PASS. No independent PG234 approval claimed from dirty-tree diagnostic results.
- Candidate source preservation uses exact SHA256-verified file content from the isolated worktree, compared with the immutable 4cc98c3b base Git tree; excludes generated screenshots/PDFs, ignored logs, credentials and runtime DBs. Source-only snapshot is not a clean local checkout or final acceptance receipt. Existing Desktop Commander device pcare is offline; POS verification connector permits local tests and source edits, not local Git commit/fetch/checkout mutations. Clean published candidate must be checked out in a separate worktree through authorized local execution, followed by exact SHA qualification and independent A2/A6. No live SQL or production change.





