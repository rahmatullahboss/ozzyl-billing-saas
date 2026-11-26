# AGENT 5 — V1 final independent certification checkpoint
**Execution date:** 2026-11-26, Asia/Dhaka

**Exact A00 integrated *application* source tested:** `cbf4bb0a1f86c259b0f574e31e6f5ecf82fe5dae`.

**Branch:** `task/agent5-independent-cbf4-v1-final-check-20261126`. The task branch modifies **only the two previously integrated QA harnesses** to explicitly require this new source SHA, plus this evidence report. It does not modify any runtime/Android/application source, actual numbered schema, migration manifests, owner role grant, billing writer or production flags.

**Certification decision:** **NO-GO / RELEASE HOLD**. This is an actual independently executed exact-source checkpoint, **NOT** an independently certified *final frozen* release candidate, because A00 has not integrated all necessary forward core G11 schema dependencies or obtained a complete installed-lineage owner declaration and physical release gates. PR #146 remains DRAFT/HOLD, not merged into Main. Do not deploy.

## Independently executed current-candidate evidence

| Case / requirement | Exact executable command or source | Observed | Independent disposition |
| --- | --- | --- | --- |
| Four original G11 skipped cases | `AGENT5_G11_DISPOSABLE_QA=YES node scripts/agent5-g11-original-skips-independent-pg18.mjs` | **14 + 6 + 9 + 3 = 32/32**, 0 FAIL, 0 SKIP, original case names unchanged | PASS on cbf4 with original **87 + three unadmitted** G11 SQL QA-only setup |
| Genuine authenticated two-shop G11 Fastify/PG18 HTTP | `AGENT5_G11_AUTH_LOCAL_QA=YES node scripts/agent5-g11-authenticated-independent-pg18.mjs` | **27/27 PASS**, isolated verified login/owner, earn/redeem/expiry, exact stock/payment/refund, retry, RLS, coupon/bundle, original canonical writers | PASS on cbf4 with synthetic **87 + three unadmitted** G11 SQL QA-only setup |
| G11 forward-admission fail-closed contract | `node --test tests/g11-forward-admission-gap.test.mjs` | **6/6 PASS** | Guard PASS; **release schema admission FAIL/HOLD** |
| G11 read-only actual manifest checker | `node scripts/g11-forward-admission-gap.mjs` | **exit 2** `G11_CORE_FORWARD_ADMISSION_GAP_HOLD`, three mandatory missing + three provider-dependent marketing sources separately missing | Expected negative; not a successful forward admission |
| Finance successor 236 manifest and checksum | `node scripts/agent6-finance-successor-222-package.mjs` | 87 originals + 135 proposed = **222**, sole new proposal number 236, inherited source checksums preserved | Technical source PASS, admission remains HOLD |
| **Authenticated real PG18 Finance/stock/positive salvage on proposed 222** | `AGENT6_MIGRATOR_DISPOSABLE_QA=YES node scripts/agent6-final-migrator-pg18-qa.mjs business222` | Original 72 → +150 to 222; replay **0 apply / 222 skip**; CASH/zero-backed + six warranty cases + COGS classifier/restricted roles + **positive persisted RETURNED → NONSTOCK_SALVAGED physical COGS**; disposable destruction marker | **PASS on cbf4 using 222 proposed QA-only schema**, not live admission |
| **Atomic failed forward migration / rollback / retry** | `AGENT6_MIGRATOR_DISPOSABLE_QA=YES node scripts/agent6-final-migrator-pg18-qa.mjs rollback222` | Failed DDL left **87 unchanged**, then 135 applied to **222**, replay **0/222**, disposable destruction | PASS; recovery is synthetic migration transaction only, not production DB/private-media recovery |
| Installed migration scope/history contracts | `node --test tests/agent6-forward-manifest-contract.test.mjs tests/agent6-reconcile-installations.test.mjs` | **9/9 PASS** | Fail-closed governance PASS, **not** installation census approval |
| Actual installation roster | `node scripts/agent6-reconcile-installations-offline.mjs docs/coordination/tasks/AGENT6-FINANCE-222-INSTALLATION-ROSTER-20261126.json` | Expected **exit 2**: `INSTALLATION_CENSUS_NOT_ATTESTED`; `READ_ONLY_SNAPSHOT_UNAVAILABLE`; `A00_REVIEW_HOLD_NO_PRODUCTION_SQL` | **BLOCKED** — owner input and genuine authorized raw ledger required |
| **Actual 222 proposal mandatory G11 core presence** | Independent source check of `AGENT6-FINANCE-CORRECTED-FORWARD-MANIFEST-20261126.json` | All **three core** `agent09l_rewards`, `agent09l_pricing`, `g11_coupon_eligibility` SQL sources absent from 222 manifest; 236 added Finance only | **FAIL / release blocker**; 87+3 positive G11 QA is NOT equivalence to 222 numbered G11 |
| Android USB printer native/UI contracts | `node --import tsx --test tests/native-usb-printer.test.ts tests/native-usb-printer-ui.test.ts` | **5/5 PASS**, explicit device+invoice identity, bounded ESC/POS send/no uncertain automatic retry, Android USB Host, Bluetooth coexistence | Software-only PASS; Android10 real USB/OTG/POS58/POS80 hardware BLOCKED |
| TypeScript | `npm run typecheck` | PASS | PASS |

**Important boundaries:** G11's **87+3** stage and Finance's **222** proposed stage are **separate disposable databases**. They are both positive technical evidence, but the G11 three dependencies are absent from the actual 222 forward package. There is **NO** claim of a fully admitted **222+numbered-G11** end-to-end release, nor of live/physical printer testing. All disposable test-owned PostgreSQL/Mailpit resources were cleaned.

## Original native skip register: truthful disposition
- Prior six-shard broad native matrix: **1,636 PASS, 0 FAIL, 35 originally skipped** (historical source, not rerun on cbf4).
- Earlier Agent5 exact skip register documented **30** closed tests with individual provenance. A00 merged Agent09L, and independent Agent5 now reran its four original G11 missing cases **32/32 PASS** on cbf4.
- **34/34 non-SMS original skipped cases have positive source/baseline evidence**, with **four** independently reverified on cbf4. **1/35 original SMS case is explicitly OWNER-DEFERRED**. Never convert the deferred SMS case into a PASS.
- Other prior successes are reused without claiming they were all rerun against cbf4: R10 original authenticated Chromium, audit, retailer, discounted invoice, weighed stock, media, pharmacy and original finance/security matrix. A00's own Android API35 emulator 11/11 and USB+receipt 21/21 are reported **A00 task evidence**, not independently reproduced by this current Agent5 task.
- The current core-version Finance/MUS source changes were separately covered by independently rerun numbered 222 business and rollback modes; unrelated completed cases were not repeated.

## Final release PASS / FAIL / BLOCKED matrix

| Domain | Status | Grounded explanation |
| --- | --- | --- |
| G11 four original skipped case regression | **PASS** | 32/32 real isolated PG18 current-source tests |
| G11 authenticated actual Fastify API | **PASS** | 27/27 real synthetic login and original bill/refund/stock route on cbf4; schema **87+3 QA-only** |
| G16 corrected paid mixed partial return + positive physical salvage | **PASS in isolated 222 QA** | Authenticated six-scenario warrant/cash/COGS and persisted positive salvage checked; 236 not admitted |
| Proposed 222 schema rollback/replay | **PASS in isolated QA** | Full ledger integrity, forced failure retains original 87, replay no reapply |
| USB ESC/POS software | **PASS in software** | 5/5 focused Agent5 and A00 previous 21/21; no real printer certification |
| Original non-SMS broad skips | **PASS (composed evidence)** | 34/34 original named positive cases across prior exact sources, not whole 1,636-case frozen SHA rerun |
| Mandatory **G11 numbered core migration sources** | **FAIL** | Three required G11 SQL sources omitted from 222 forward manifest; release impossible until reviewed additive admission |
| Complete installed ledger/census/forward authority | **BLOCKED** | Actual offline roster exit 2, unknown installations, absent raw filename/checksum evidence and owner admission |
| Optional marketing/provider schema and external channel activation | **BLOCKED / REVIEW** | Three additional marketing candidates unadmitted. Do not activate outbound provider or infer consent |
| Android 10 physical USB host/BT printer, scanner, POS58/POS80 | **BLOCKED** | Actual physical equipment/run unavailable; software/emulator evidence is not sufficient |
| Merchant/operator/provider and settlement real acceptance | **BLOCKED** | No external merchant transaction or operator signoff |
| Signed Android APK and production distribution | **BLOCKED** | Emulator/debug builds do not prove signed release or device/pairing behavior |
| Installation-specific paired DB+private-media recovery, cutover, production authorization | **BLOCKED** | Existing read-only backup markers not a complete approved owner recovery/cutover attestation |
| Owner-deferred SMS | **DEFERRED** | One original skip intentionally untested/disabled, **not PASS** |
| Final **frozen SHA** independent certification | **BLOCKED** | A00 must integrate new G11 numbered schema + roster/authority review and issue a *new exact immutable candidate*; cbf4 is not final |
| Main merge / production deploy | **NOT DONE — NO-GO** | Explicitly prohibited for this task |

## Actionable A00 / Agent6 / Agent3 / Mobile handoff

1. **Agent6 and G11 owner:** Add the three already hash-pinned mandatory G11 SQL sources to a new reviewed, additive, dependency-ordered **forward proposal after 236**, preserving all original 87 and existing 135 forward names/identities/checksums. Review restricted coupon writer/RLS, original ledger 065 and source migration order; optional marketing SQL separate from provider activation. Do not silently amend 232 or 236. A00 alone reserves/admits after owner installation authorization.
2. **Agent3 and G16 finance/serial owners:** Independently approve 236's exact original CASH/MANUAL_BANK/MANUAL_MOBILE, restricted warranty EXCHANGE_CREDIT, damaged-unit custody and stock/COGS semantics; verify final effective function and 222+additional G11 numbered schema do not regress refund or invoice atomicity.
3. **Agent6 and owner:** Attest full installation census (including offline historical POSNEXT/Dealer/Electronics) and collect authorized fresh raw installed filename/checksum records for each; reconcile alternate history before permitting forward SQL on any installation. No invented census or production migration.
4. **Mobile Agent / owner:** Obtain physical Android10 USB OTG/POS58/POS80, Bluetooth and scanner printer tests with truthful signed-release evidence. Software tests/emulator alone cannot clear it.
5. **A00:** Once all integrated deliveries are reviewed, stage the **actual complete numbered schema** and execute full, authenticated original financial/stock/RLS/refund/coupon flows; verify current paired backup+private-media and rollback applicability and obtain owner authorizations. Publish one frozen immutable application SHA.
6. **Agent5:** On that **new** SHA, independently rerun *only affected* authenticated G11 + Finance/return/stock, migration rollback/forward/RLS and USB/smoke cases, revalidate all prior evidence lineages, and publish frozen-SHA PASS/FAIL/BLOCKED. Until then this checkpoint is **NO-GO**.

**No main merge, no production SQL, no deployment, no SMS activation.**
