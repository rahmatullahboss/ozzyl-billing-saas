# A00 — Non-Electronics Combined Integration and Release HOLD

**Date:** 2026-11-17 (Asia/Dhaka)  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**A00 isolated branch:** `integration/a00-non-electronics-final-20261116`  
**Canonical main verified:** `58977612f274a9f42e10a4d84e90714545a99ad2`  
**Exact code tree verified before this documentation-only commit:** `109531ee6ba986af5f3be7b2cd16cb7f15f7ab40`

> **Status: source-integrated review candidate; production MAIN MERGE / MIGRATION / ACTIVATION / DEPLOYMENT = NO-GO.** Electronics Showroom, EMI, SMS, serial, customer digital invoice links and their migration files are owned by the separate Electronics agent and were NOT merged here.

## Integrated source and origin

| Module | Input branch / verified GitHub SHA | A00 result |
| --- | --- | --- |
| G16 | `task/g16-branch-warehouse-runtime-20261116@45dc353e16bc9624d636c853de6a32f935b9a800` | Non-force source-only contract/test merge; **no runtime** |
| Invoice Maker | `task/global-invoice-maker-final-reconcile-20261116@15704e0254df4885283cd4c85a484fa225b70257` | Non-force existing shared React/Capacitor guest invoice integration |
| WAVE-02 | `task/wave02-final-integration-20261116@8e80c75335fe8d6fe9458f8c0f650c22bb28c998` | Non-force G11/G12/G13/RI source integration |
| WAVE-03 | `task/wave03-final-integration-20261116@d672d9337e44818839a2a111442cf46b0637a279` | Non-force G11 campaign/G15/RI source integration |
| MUS-FINAL | `task/mus-final-canonical-integration-20261116@32a5608aa399f556b62f314195d966e22a777bc4` | Non-force merge; four shared-file conflicts reconciled, preserved W3 G15/G12 fail-closed review |
| G10-FINAL | `task/g10-exchange-financial-completion-20261116@a169bc3e71d126b1756ea5018a8b7f5561193899` | Non-force source merge; **financial exchange route remains OFF** |
| Pharmacy-FINAL | `task/pharmacy-final-custody-integration-20261116@6da0d20d39110b7a303011d28ff3f700a38cab56` | Diverged parent not blindly merged; cherry-picked exact safety commits `499e8e93`, `f3010bd9`, `6da0d20d`; **regulated dispensing remains OFF** |
| POS-QA | No independent review of this exact A00 combined SHA was identified | **NOT CERTIFIED** |

After WAVE-03's intentional removal of the stacked G13 provisional module, A00 restored the exact WAVE-02 G13 source and re-mounted API/Owner UI only behind default-OFF `OZZYL_G13_EVIDENCE_ENABLED` / `VITE_G13_RECONCILIATION_ENABLED`. A00 corrective commit `3ff536c2`. No second finance, checkout, or stock writer was introduced.

## Single forward-only migration authority — release-blocking collision

The canonical **main** manifest registers 72 SQL filenames through `086_auth_session_delete_lockdown.sql`. The **isolated candidate**, not main, proposes 8 additional numbered SQL files:

- `087_product_selling_unit_profiles.sql`
- `088_invoice_selling_unit_snapshots.sql`
- `089_physical_pack_allocations.sql`
- `090_mixed_bundle_invoice_snapshots.sql`
- `091_scale_plu_weight_checkout.sql`
- `092_pharmacy_batch_custody.sql`
- `093_pharmacy_supplier_grn_custody.sql`
- `094_pharmacy_partial_original_return.sql`

**Six unresolved collisions:** the independent Electronics candidate also proposes `087_showroom_emi.sql`, `088_customer_invoice_shares.sql`, `089_electronics_serial.sql`, `090_customer_invoice_nonrevoking_links.sql`, `091_pos_transactional_sms.sql`, and `092_pos_sms_restricted_roles.sql`. See the separate Electronics owner's **read-only** `docs/coordination/tasks/A00-ELECTRONICS-MUS-MIGRATION-LINEAGE-AUDIT-20261117.md` on `integration/a00-electronics-mus-lineage-audit-20261117`. That audit conditionally suggests Electronics **095–100** only **if every relevant installed ledger proves no 087+ was ever applied**. A00 has NOT approved, implemented or applied that renumbering. No historical SQL rename/overwrite was performed.

G12 provisional 070, G13 provisional 074, G10 provisional 079, G11 campaign M3/M4/M5, coupon/loyalty candidates and Pharmacy post-094 `UNNUMBERED_PHARMACY_POST094_CUSTODY_SAFETY.sql` remain **unregistered/unauthorized** on this A00 branch. The isolated G13 QA only applied its 074 candidate inside its disposable database. Do not mistake successful isolated SQL execution for migration reservation.

**Before a global registry decision:** read-only audit the applied filename+SHA256 and order in *every* live, pilot and QA lineage; require Electronics coordination and independent reviewer approval; preserve exact applied names, file bytes and checksums. Reserve new forward-only identities in one shared authority and certify upgrades, populated replay, app role, FORCE RLS and rollback. Never auto-register older provisional 070/074/079 out of order or overwrite a historical number.

## Exact combined-source QA

Tested on the combined source tree `109531ee6ba986af5f3be7b2cd16cb7f15f7ab40` unless explicitly noted:

| Gate | Result | Limit |
| --- | --- | --- |
| `npm run typecheck` | **PASS** | Combined TypeScript |
| `npm run build` | **PASS** | React/Vite + Fastify; third-party Rollup annotation/chunk-size warnings remain |
| G16 source contracts + Guest Invoice minor-unit unit | **56 PASS / 0 FAIL / 0 SKIP** | No G16 runtime PG |
| G10 exchange preflight/MUS snapshot/receipt recovery/client | **29 PASS / 0 FAIL / 0 SKIP** | No certified downgrade payout |
| Pharmacy source tests | **49 PASS / 0 FAIL / 0 SKIP** | Not regulated approval |
| Pharmacy post-094 source contract | **7 PASS / 0 FAIL / 0 SKIP** | Candidate unregistered |
| CP80/CP88 migration contracts | **9 PASS / 0 FAIL / 0 SKIP** | Static source; not a cross-agent namespace signoff |
| G13/G12/G11 focused test group | **23 PASS / 0 FAIL / 1 SKIP** | Skipped G13 real PG in generic runner was **rerun with full QA opt-in below** |
| Real Chromium Guest Invoice | **9 PASS** | Genuine browser; no physical Android PrintManager |
| Real Chromium G10 | **10 PASS** | Mock-API isolated UI, NOT authenticated exchange settlement |
| Real Chromium MUS | **2 PASS** | Isolated scanner/receipt UI |
| **Disposable PostgreSQL 18** canonical candidate migration | **80 applied / 0 fail** | Fresh synthetic DB, NO production/pilot DB |
| **Disposable PostgreSQL 18** second canonical replay | **0 applied / 80 skipped / 0 fail** | Separate G13 isolated runner, same exact A00 source |
| **Disposable PostgreSQL 18** MUS actual Fastify checkout | **11 PASS / 0 FAIL** | Two-shop authorization; immutable unit snapshots; concurrency; stock reservation, handover, return, void, replay |
| **Disposable PostgreSQL 18** G13 provisional 074 + authenticated API | **8 PASS / 0 FAIL / 0 SKIP** | Only manual matching evidence, never provider-verified funds |
| **Real Chromium** G13 Owner/Cashier integration | **1 PASS** | Browser + disposable Fastify/PG18 |
| Restricted PG role / FORCE RLS census | **PASS:** `ozzyl_app` nonsuper, `NOBYPASSRLS`, 88 FORCE-RLS tables | Census is not a complete all-route RLS proof |
| Pharmacy post-094 PG18 on **this** combined SHA | **NOT RUN / HOLD** | Separate labeled disposable container created, but migration command was blocked by tool safety; candidate not applied |
| Independent POS-QA on exact combined SHA | **NOT RUN / HOLD** | Required third-party review unavailable |
| Full combined financial/stock regression, real Android emulator/hardware, populated-prod-copy upgrade | **NOT RUN / HOLD** | High-risk mandatory release gates pending |
| Production backup/restored media/rollback at live cutover | **NOT CHECKED** | No live change authorized or attempted |
| Production deploy/merchant health | **NOT RUN** | No main merge, no live cutover |

Earlier branch-specific MUS, G10, WAVE2/3, Pharmacy QA may inform review but is **not** represented as newly executed exact combined-SHA certification. All local A00 QA containers had unique labels, loopback-only ports, synthetic databases and were removed after tests; no live data or providers were touched.

## Activation states and NO-GO decisions

| Module | Source integration | Production feature status | Decision |
| --- | --- | --- | --- |
| MUS-FINAL | Integrated, actual PG18 sale/stock proof | OFF; migration namespace and combined transaction/Android audit missing | **NO-GO** |
| WAVE-02 G11 coupon/loyalty + G12 hold | Integrated candidate | New unregistered schema/opt-ins OFF | **NO-GO** |
| WAVE-02 G13 manual reconciliation | Integrated and actual PG18+Chrome proof | OFF; cannot call manual evidence provider-paid | **NO-GO activation** |
| WAVE-03 RI cost, G11 Campaign, G15 | Integrated source | Partial COGS UNKNOWN; 1000+ result bound; outbound campaign and offline drafts OFF | **NO-GO new activation** |
| G10-FINAL | Integrated source | OFF; downgrade real payout, due/credit flows and canonical final writer unresolved | **NO-GO** |
| PHARMACY-FINAL | Integrated post-094 candidate and safety source | Dispensing OFF; operator/legal/DGDA and custody SQL approval absent | **NO-GO** |
| G16-FINAL | Pure contracts/tests only | No branch/warehouse runtime, cutover, ledger or UI | **NO-GO** |
| INVOICE-MAKER-FINAL | Integrated public guest draft/print/WebView source | No production deploy; native emulator, physical Bangla PDF/share/printer UAT pending | **NO-GO live release** |
| POS-QA | Independent exact-SHA acceptance absent | Not certified | **NO-GO** |

Existing canonical single-shop billing, inventory and Android were left untouched in **main**, because no main merge/deployment occurred. Successful isolated regression cannot certify a deployed device or every old flow.

## External dependencies and required finishing gates

1. **Migration authority:** reconcile six Electronics/MUS collisions with **all** installed applied ledgers and independent checksum proof; sequence the unregistered G10/G11/G12/G13/Pharmacy schemas. Electronics source remains strictly out of this branch.
2. **Finance/stock completion:** G10 genuine split downgrade payout, bounded full-size RI original-cost reconciliation, supplier return physical COGS, MUS combined discount/coupon/loyalty, stock cutover and fault/concurrency negative cases. Fail closed until proven.
3. **Regulated/external capability:** licensed pharmacy operator and actual legal-product/batch approvals; authentic bank/gateway settlement; consent and approved outbound marketing provider/templates; physical barcode/scale/receipt/Android merchant UAT. No synthetic evidence upgrades provider or regulatory authority.
4. **Independent combined QA:** reviewer must test the **final** merged content SHA, effective restricted principals and FORCE RLS, merchant scope, native Android/real Chromium, overlapping APIs/finance, migration replay on a real restored production-copy lineage (without mutating production).
5. **Live GO only after qualified merge:** inspect most recent existing **automatic encrypted DB + private-media** backup and current independent restore in read-only mode, verify applied migration names/checksums and rollback plan, then deploy only approved scopes and capture genuine production health, ordinary single-shop POS and affected merchant workflow evidence.

**Release call:** A00 source consolidation is materially advanced; **main remains unchanged, production features are NOT activated and live deployment is NO-GO**. This handoff is not a substitute for security, finance, regulatory or human UAT certification.
