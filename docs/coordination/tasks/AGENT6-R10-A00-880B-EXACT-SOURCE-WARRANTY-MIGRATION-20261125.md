# Agent 6 R10 — Exact A00 880b Warranty migration, positive business and missing-G10 proof

**Review date:** 25 November 2026 (Asia/Dhaka)  
**Canonical A00 tested source:** `integration/a00-final-complete-20261122@880b1356cc84faa90bc50b075269f4c8c0c03446`  
**Disposition:** **EXACT-SOURCE ZERO-PAID-BACKED WARRANTY QA PASS / 110+13 MIGRATION ADMISSION HOLD / FULL V1 NO-GO**  
**Owners:** A00 alone controls final SQL/role approvals, actual migration registration, main merge, flags, live cutover and release. Agent 6 owns read-only lineage and prospective admission evidence. Agent 5 independently owns exact-final-SHA release certification.

## 1. Source delta and integrated work

A00 advanced from `69dd9c38a58f0c61d811af28d75318cb5617e8bb` to `880b1356cc84faa90bc50b075269f4c8c0c03446` with:
- New internal (not public-enabled) original zero-paid-backed Warranty composer `src/commerce/exchange-g16-warranty-zero-backed-composer.ts` and underlying original physical return/replacement/warranty-resolution source.
- Three unnumbered Agent2 Warranty SQL now **inside A00 source**, **still QA_ONLY / NOT_ADMITTED**:
  `agent2_g16_warranty_exchange_source_locks_UNNUMBERED.sql`,
  `agent2_g16_warranty_return_commit_fence_UNNUMBERED.sql`,
  `agent2_g16_warranty_exchange_resolution_UNNUMBERED.sql`.
- Scoped Agent4 real React Pharmacy checkout test adoption; Agent5 v1.0 interim independent QA; Agent6 R9 documentation and selected tests.
- No changes to immutable **87 original registered migrations**, **110 pinned original QA candidates**, or **ten existing A00 successors**. The original A00 Pharmacy claim-provenance correction remains **one** existing unnumbered candidate. Do not revive the competing Agent6 role-isolation proposal.

The prior `qa/agent6-warranty-dependency-r9-20261124` source evidence applies to older cross-branch rehearsal; it does **not** independently certify this A00 composer source SHA. This R10 specifically tests the new A00 SHA.

## 2. Machine-readable actual A00 SQL inventory

Updated QA-only source inventory:
`docs/coordination/tasks/AGENT6-A00-880B-87-110-13-PROVISIONAL-20261125.json`  
Package SHA-256: `608fed647bffe46fbe688b9f682ad3b15dd5561608b03377d1491d2f35d4eea6`.

- Historical registered: **87/87**, byte-checked against the existing original source/hash lineage. **No original SQL changed**.
- Pinning: **110/110** original ordered QA candidate SQL byte-checked against `A00-G16-COMBINED-SCHEMA-MANIFEST-20261120.json` (SHA-256 `172e0467b0330018886209629897b8146c7dfed335b9b8244aea148780aab7ee`).
- Original A00 unnumbered successors: **10/10 exact byte hash/identity verified**, including only one A00 Pharmacy provenance correction.
- Newly integrated A00 Warranty proposals: **3/3 exact source hashes and Git blobs verified**:

| Added proposal, still NOT_ADMITTED | Source SHA-256 | Dependency |
| --- | --- | --- |
| `agent2_g16_warranty_exchange_source_locks_UNNUMBERED.sql` | `9e622a71182e1a2ada3961cc0f088c51b463bdfc5079da9213058922d8f4fb78` | Original G16 owner/serial/GRN/location/warranty and 110+10 base |
| `agent2_g16_warranty_return_commit_fence_UNNUMBERED.sql` | `d01f802d4dffd48377815f78c5a6d0a24746ef6a040ee437a5cfe3adb1f7c107` | Source locks, original protected partial return and G10 allocation source |
| `agent2_g16_warranty_exchange_resolution_UNNUMBERED.sql` | `c47ecd2dbe8efe966ae9e290be57d49b15e3894b55c676f9c545726a13d103d8` | Return fence and original signed EMI, original warranty claim/return/replacement receipts, G10 if funded |

**Crucial external prerequisite:** `sql/candidates/079_g10_non_cash_exchange_allocation.sql`, SHA-256 `dc0f0d48f002c349fba663bc4a9d7edc75e82dc907874bc6e68dab1f769e00dd`, Git blob `cf4fad56ff93ebaf06ea791448de531d13c15133`. This file is **not in the original 110-candidate manifest, not among the 13 A00 successors, and NOT admitted**; its source bytes also appear under a `102_` source name, which is **not** a production version reservation. A00 110+13 is **not** a standalone runnable migration admission package without this dependency.

A separate read-only verifier `scripts/agent6-a00-880b-migration-readonly-preflight.mjs` was executed at exact source SHA and produced:
`AGENT6_R10_87_110_13_QA_SOURCE_PASS`.
It reruns the original 87+110+10 source checker, verifies exactly the three appended SHA/blobs, external G10's exact bytes, source ancestry and all HOLD flags. It does not query, alter or enroll any database.

## 3. Independent exact A00 source PostgreSQL 18 execution

A new clean **detached** local worktree at exact `880b1356...` was created for this QA (`/data/pos/agent6-a00-880b-exactqa-20261125`); `node_modules` was reused read-only from an existing compatible clean `npm ci` checkout. No concurrent A00 working files touched.

### Executed original tests

`node --import tsx --test tests/g16-warranty-cross-authority-posting-guard.test.mjs tests/g16-warranty-exact-unit-preflight.test.ts tests/g16-warranty-financial-quote.test.ts tests/showroom-emi-reconcile.test.ts` → **38/38 PASS, 0 fail, 0 skip**.

`npm run typecheck` → **PASS, exit 0**.

### Actual real original Fastify/PG18 business test

Local strictly disposable runner:
`/data/pos/agent6-mig-review-20261124/agent6-a00-880b-exact-zero-funded-pg18.mjs`; SHA-256 `1414256e6d9e17f93e4596b4271e4f0301721ef3cf9efb5804bc2131d28370e0`.

Command:
`AGENT6_A00_880B_QA=YES NODE_ENV=test node agent6-a00-880b-exact-zero-funded-pg18.mjs`.

- Fresh labeled, randomized `postgres:18-alpine`, loopback `127.0.0.1:55690/g16qa`, no production DB environment, destroyed afterward.
- Original **87 registered** + **110 pinned** candidates applied successfully. Exact A00 ten and its three new Warranty SQL plus the **external not-admitted 079 G10 prerequisite** applied **only to disposable QA database**; baseline migration ledger retained 87 exact rows.
- Executed the **existing latest A00 Fastify/PG18 source script** `scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts`, with full original serial/branch/source/EMI boundary flags. **8/8 real source boundary groups PASS**, including original signed EMI return/cancellation, negative privilege checks, cross-branch/wrong-serial, sealed BOX, paid-backed advisory/quote and rollback.
- **Three genuine committed zero-paid-backed scenarios PASS**: equal, upgrade, downgrade. They use original owner `ozzyl_app` session and one transaction with original invoice/serial/custody/stock/COGS/EMI and claim-resolution writers. New replacement serial is actual delivered and warranted, old serial nonstock, no invented G10 internal credit or physical refund. One UPGRADE uses operator-recorded MANUAL_BANK additional collection in synthetic QA, **not bank-provider verified settlement**.
- A separate connection checked original actual committed claim and receipt sources; original 87-row checksum migration ledger unchanged; labeled disposable DB destroyed.
- This tests **internal composer** and original SQL path. The public ACTIVE endpoint still intentionally advertises `postingAllowed:false`; these positive QA results do **not** certify a live public release path or a real funded exchange.

### Negative admission dependency test — observed blocker

Using a separate fresh disposable PG18, attempted original 87+110+10 plus the three new A00 Warranty SQL **WITHOUT the separate G10 079 prerequisite**. This correctly failed with PostgreSQL `SQLSTATE 42P01`:
`relation "public.g10_exchange_allocations" does not exist`.
Runner `agent6-a00-880b-missing-g10-negative-pg18.mjs`, SHA-256 `64d5cf79ae76651e7da0e052118e0b1c3684fd141a2bd5575ef6df6427aa68b7`, exit 1 as expected. Disposable database **destroyed**. This is real source-dependency failure, not a failed business migration or live incident.

**Therefore 110+13 alone cannot be admitted as a self-contained ordered migration sequence.** A00 must qualify, authorize and order the original restricted G10 dependency (including separate original 103 split and funded extensions where applicable). Do not make a guessed 079/102/103 forward filename reservation.

## 4. Security, installed lineage, Agent5 and full V1 release holds

**Principal contract remains:** G16 original app/stock writes require `session_user='ozzyl_app'`; original G10 noncash exchange money requires a distinct restricted issuer `session_user<>'ozzyl_app'`. `SET ROLE` does not alter `session_user`; a second connection is not a single transaction. The three new A00 Warranty SQL protect zero-backed completion but do **not** implement a valid actual paid-backed same-transaction G16↔G10 credit and refund bridge.

**Funded positive cases not certified**: one fully returned original serial with actual prior paid money; equal-value paired G10 credit, upgrade collection/EMI, downgrade genuine physical payout/evidence; original source partial credit allocation, signed returned and new EMI, old/new serial/COGS, exact cash source, forced rollback at every stage, concurrency/idempotency. The separate Agent2 legacy G10 funded full/positive candidates and original 103 split contract remain unadmitted and cannot be silently inserted.

**Installed history**: prior bounded read-only check observed one recognized Compose DB with **72/87 installed, 15 pending 087–101, 0 unknown, 0 checksum mismatch**, not all installations. Alternative historical electronics 087–092 lineages need independent per-installation reconciliation; no collision-free forward production migration numbers assigned. Existing encrypted DB+private-media paired scheduled log receipt is metadata only; no fresh independently applicable real restore proof.

**Independent Agent5**: v0.9 independently certified exact `078202fa` Pharmacy claim security/legitimate original stock flows (32 and 19 cases) with no production admission. v1.0 is an **interim NO-GO** at `69dd9c38`, accurately reporting original A00 missing G10 schema. Agent4's actual React Pharmacy checkout form-to-Fastify/PG18 test has been incorporated into latest A00, but synthetic operator and device limitations persist. A new Agent5 exact **final completed frozen SHA**, populated migration/finance/serial/EMI/Pharmacy/POS browser/Capacitor Android and merchant/hardware/recovery acceptance must run when A00 actually freezes and all funded functionality is done; no final certificate now.

**R10 disposition:** `EXACT_SOURCE_880B_ZERO_BACKED_3_OF_3_PASS / ORIGINAL_BOUNDARY_8_OF_8_PASS / 87_110_13_HASH_PASS / G10_079_MISSING_42P01_PROVEN / FUNDED_G10_P0_HOLD / INSTALLATION_LINEAGE_HOLD / MIGRATION_ADMISSION_HOLD / V1_NO_GO`.

No production SQL, schema/role mutation, forward numbering, release flag, main merge, original stock/money source rewrite, or deployment by Agent6.
