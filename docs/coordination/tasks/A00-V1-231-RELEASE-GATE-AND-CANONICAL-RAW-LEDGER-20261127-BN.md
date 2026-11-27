# A00 — Ozzyl Billing V1 release decision and real migration evidence

**Date:** 2026-11-27 (Asia/Dhaka)
**Base integration SHA:** 2209a8b8c9afe111f8ee58bdd9d6eac79a053eee
**Decision:** **RELEASE HOLD — NO MAIN MERGE OR PRODUCTION DEPLOYMENT**

## Newly executed engineering evidence

| Check | Real result |
| --- | --- |
| G12 full proposed 231-schema actual PostgreSQL18 | 18/18 original Held Cart/session/tenant/CAS/expiry/financial-zero checks PASS; no G10 stub certified |
| G13 full proposed 231-schema authenticated reconciliation | PASS, real original Fastify routes and cross-shop authorization, external provider OFF |
| npm run typecheck | PASS |
| npm run build | PASS, Vite large-chunk warnings only |
| npx cap sync android, followed by npm run mobile:android:release:preflight | PACKAGE_CONFIG_PASS, not signed hardware release |
| Read-only canonical Compose migration capture | 72 real filenames/checksums, captured 2026-11-27, no business/PII records |
| Offline installation reconciliation | Exit 2 / HOLD: canonical_billing_compose verified TRUE, only unclosed issue INSTALLATION_CENSUS_NOT_ATTESTED |

G11 27/27, Finance authorized real cash/warranty with paid physical refunds, G16 11/11 Full Return and 3/3 paid mixed partial physical return have already passed the previously reported scoped tests on the proposed 231-schema. Those results are not counted again as new test cases here.

## Installed database evidence

Source: authorized read-only exporter scripts/agent6-export-lineage-readonly.mjs on local Docker Compose project ozzyl-billing, container ozzyl-billing-postgres-1. Executed in a PostgreSQL READ ONLY transaction. The raw migration row file is docs/coordination/tasks/AGENT6-RAW-CANONICAL-LEDGER-OWNER-REQUIRED.json.

Known canonical installation: **72 of 87 historical migrations**. The other 15 are pending legitimate canonical upgrade (not 15 historical checksum errors). No unknown migration filenames, installed numerical collision or SHA mismatch was found in this installation. The existing offline authority gate now independently reports its raw evidence VERIFIED, but deliberately blocks with **INSTALLATION_CENSUS_NOT_ATTESTED** because independently installed/archived/offline POSNEXT/Dealer/Electronics databases are not covered by an owner-attested complete inventory. This host's container list alone cannot prove completeness of the total estate.

The full source proposal is **87 registered + 144 unadmitted provisional forward = 231**, including proposed 245 G11/G16 ACL correction. The source manifest remains productionSqlAuthorized FALSE and a00NumberReservationApproved FALSE. Preserve 87 existing hashes, including original historical alternate upgrade rules, and never turn those flags on without authorized admission.

## Full 231-version admission preflight — fail-closed

A00 additionally implemented `scripts/a00-v1-231-reconcile-installations-offline.mjs` and `npm run release:v1:admission:check`. This explicitly validates the **current 87 historical + 144 forward** SHA-pinned sources (102–245), instead of relying on the older Agent6 offline gate, which was written for 134/135 proposed forward sources. The new gate uses only offline manifest/roster/read-only raw checksum files: **no DB access, Docker call, migrations, private customer data or file mutation**.

On the genuine current local roster, it returned **exit code 2**, with one known canonical installation **verified 72 historical rows** and three remaining concrete owner-census issues: `INSTALLATION_CENSUS_NOT_ATTESTED`, `NOT_ALL_INSTALLATIONS_INSPECTED`, `UNENUMERATED_INSTALLATIONS_REMAIN`. All 231 file identities matched the pinned source hashes. Seven executable unit cases PASS: source hash drift, unadmitted installed step, stale or forged snapshot, duplicate installation and missing complete inventory all fail closed. A purely in-memory synthetic complete roster can pass technical identity validation, but its result *still* sets `ownerAuthorizationEstablished:false`, `productionSqlAuthorized:false`, and `admission:A00_OWNER_AND_EXACT_SHA_REVIEW_HOLD`. Never use synthetic fixtures to satisfy live owner authorization.

When the owner provides the complete deployment census and fresh allowed raw histories, run this exact command again. The result is a required *technical prerequisite*, not permission to merge/deploy or run SQL.

```sh
npm run release:v1:admission:check
node --test tests/a00-v1-231-reconcile-installations.test.mjs
```

## Required unsatisfied release gates

1. **All installation owners:** signed complete inventory, authorized read-only raw checksum history per installation, alternate 087–092 collision/lineage reconciliation and a reviewed migration plan for each deployment.
2. **Agent3 Finance:** genuine adversarial malformed claim-linked CASH-only row reaching and rejected by the deferred refund_records commit guard, zero persisted money/stock/serial/drawer effects; additional bank/mobile, cross-shop, actor/branch/epoch, double/partial pairing attacks. Current no-payout HTTP 422 and forged app 42501 are real but narrower.
3. **G16/serial/custody/COGS:** settle seven excluded SQL alternatives using effective actual PostgreSQL functions and protected original physical transaction semantics, or one reviewed additive successor on a proven defect; no blind parallel writers.
4. **Agent09L + Finance:** choose one of the A00 six-column GRANT vs Agent6 dedicated role G11/G16 guard strategies; review marketing default OFF and role RLS. Do not register both alternatives.
5. **Release authority + independent QA:** backup/private-media restore of every approved production estate, source/migration signoff, final frozen candidate exact-SHA independent Agent5 release matrix and owner cutover approval.
6. **Physical merchant Android:** real Android10 OTG, USB and Bluetooth printers, POS58/POS80, actual paper/QR/scanner, no-automatic-retry verification, owner-controlled production-signed APK/AAB and clean upgrade. The Capacitor PACKAGE_CONFIG_PASS does not satisfy these conditions.

The existing PR #146 is still Draft. Its mergeable/clean GitHub state means no apparent Git conflict, not that outstanding release gates have passed. In particular this is a >1,000-commit integration with a materially different schema; running the new bundle on 72-entry live SQL without approved migration would be unsafe.

**No production SQL, main merge, live Docker restart/deploy, SMS/provider activation or signing-key operation was performed in this checkpoint.**
