# GL-05BD — Production Supplier Return Carrying-Cost Read-only Release

Date: 2026-12-09
Engineering Main: c4e51332510e527f590e69e97a66d2f35bd4f188
Healthy live parent: ozzyl-billing:gl05bc-grn-ap-recorded-adjustments-20261209
Target image: ozzyl-billing:gl05bd-supplier-return-carrying-cost-20261209
Schema baseline: 280, last 294_gl_grn_ap_adjustment_recorded_source_readonly.sql
Operator release workspace: /data/pos/pos-gl05bd-release-20261209

## Scope
SQL295 g17_grn_ap_supplier_return_cost_readback(shop,receipt) is Owner-authenticated, STABLE SECURITY DEFINER, tenant-scoped and read-only, capped at 100 supplier returns. It independently compares original supplier credit, matched physical return carrying cost and their signed variance. It verifies original purchase/opening COGS provenance; unknown, stale or missing cost/source details fail closed with NULL monetary totals. The cost-credit difference is NOT profit, bank payout, cash confirmation or a GL journal. No posting, settlement or financial row writer is permitted.

## Engineering acceptance
Real disposable PG18 canonical 281/281 fresh migrate + no-op checksum replay PASS. Synthetic original receipt and direct return showed a missing carrying-cost COGS source, and verifier correctly denied cost confirmation. This is NOT a positive canonical authenticated G16 supplier-return writer acceptance. Node safety 26/26 PASS, Supplier mobile+desktop Chromium 50/50 PASS, Chart Chromium 13/13 PASS, TypeScript/API/Web builds PASS. Positive financial source settlement and merchant UAT remain unavailable.

## Guarded release
- Preflight node scripts/gl05bd-live-preflight.mjs requires exact currently healthy GL05BC parent + PG, 85 existing Compose overlays and only app/migrate image diffs, SQL294 checksum and SQL295 image/source SHA, unchanged COM01/GL flags/Dealer settings, denied original restricted journal posting permissions, healthy ready HTTP200, genuine paired encrypted PostgreSQL + private-media R2 independent restore marker younger than 12 hours.
- Schema GL05BD_SCHEMA_RELEASE=YES node scripts/gl05bd-live-migrate.mjs reruns preflight, applies SQL295 forward-only exactly 280→281, proves checksum, read-only function grant only, original journal writer and generic journal INSERT remain denied, FORCE RLS intact, merchant financial source row counts and app/PG container identities unchanged.
- App GL05BD_APP_RELEASE=YES node scripts/gl05bd-live-app-deploy.mjs changes only app image, checks exact environment and inherited overlays, HTTP200 ready and anonymous Owner receipt GET HTTP401, public Dealer application remains OFF. On failed health rollback app-only to GL05BC; SQL295 is forward-only.
- Supplier AP GL05AW remains NO_GO: no independent bank disbursement, no authorized compensating return/payment journal contract, no approved mapping/settlement, no signed real merchant financial UAT.

## Initial real Production preflight
GL05BD_RETURN_COST_READONLY_PREFLIGHT_PASS; baseline 280; 85 overlays, both image-only diffs TRUE, SQL295 SHA256 24354df4aa4ff5b3d09c78d9c3a3dd7ddb6104e7a8117668049d78862dcf6e12, genuine independent encrypted DB+private-media restore proof current (2.3 hours), restricted writer denied. No Production change on preflight.

## Actual release receipt
Not yet executed when this initial document was prepared. Append ONLY real observed schema/app outcomes, including any rollback or failure.

## Actual Production release receipt — LIVE VERIFIED (2026-12-09 UTC)

- Engineering Main `c4e51332510e527f590e69e97a66d2f35bd4f188`; guarded release scripts rebased and merged Main `a2a1cda7cc68cefb5bf4a64aab926d03400cab7c`. Earlier concurrent COM01 tracker commit preserved.
- Exact current healthy base was `ozzyl-billing:gl05bc-grn-ap-recorded-adjustments-20261209` (canonical **280**, SQL294). Genuine encrypted PostgreSQL + private-media R2 paired offsite backup restored independently: latest marker `2026-12-09T03:25:01.284Z`, initial age about **2.37 hours**. Repeated `GL05BD_RETURN_COST_READONLY_PREFLIGHT_PASS`: 85 previous Compose overlays, app image-only and migrator image-only diffs, SQL295 image/source SHA256 `24354df4aa4ff5b3d09c78d9c3a3dd7ddb6104e7a8117668049d78862dcf6e12`, SQL294 original checksum preserved, restricted writer still denied.
- `GL05BD_SCHEMA_RELEASE=YES node scripts/gl05bd-live-migrate.mjs` → `GL05BD_SQL295_READONLY_SCHEMA_RELEASE_PASS`: exactly **280→281**, one new forward-only migration, SQL295 checksum matched, STABLE SECURITY DEFINER Owner read role granted only for source audit, original SQL287 GRN/AP journal posting function EXECUTE false, direct journal INSERT false, journal FORCE RLS true, actual merchant finance/source row counts unchanged, original COM01/GL05BC app+PG container IDs unchanged during migration; **zero journal posting calls**.
- `GL05BD_APP_RELEASE=YES node scripts/gl05bd-live-app-deploy.mjs` → `GL05BD_OWNER_RETURN_COST_APP_RELEASE_PASS`: new image `ozzyl-billing:gl05bd-supplier-return-carrying-cost-20261209` healthy, inherited 85 overlays, only app image changed, exact earlier environment and COM01/CP79/G07/G08/G12/G15/Dealer flags preserved, PostgreSQL container unchanged, rollback not required.
- Independent post-release checks: **app healthy, PG healthy**; 281 canonical migration receipts with last `295_gl_grn_ap_supplier_return_carrying_cost_readonly.sql`. `gl_journal_entries=0`, `gl_journal_source_audit=0`; app source-reader EXECUTE **true**, original financial posting EXECUTE **false**, generic journal INSERT **false**. `/api/ready` HTTP200, unauthenticated Owner original receipt GET HTTP401. Independent GL05AW live readiness still `NO_GO` (expected audit exit code 2): 0 original merchant receipts/payables/payments/returns/journals, 0 AP slot mapping revisions, no independently proven bank disbursement or compensating journal contract. This is a financial coverage blocker, not a failed safe-read app release.

**Final Production outcome:** **LIVE VERIFIED** for Owner read-only Supplier Return *carrying-cost source* audit. The source-tracked cost, credit and cost variance are NOT complete AP financial settlement, supplier bank payment or certified profit. For a direct synthetic supplier return with unknown COGS source, the API deliberately hides carrying cost instead of guessing it. A signed genuine G16 canonical supplier-return positive test and merchant UAT remain pending. Keep previous exact GL05BC image for app-only rollback; SQL295 stays forward-only.
