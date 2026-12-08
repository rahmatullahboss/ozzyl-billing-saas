# GL-05BB — Production Owner-only GRN/AP Journal Receipt Verification Release

**Date:** 2026-12-08  
**Target:** `ozzyl-billing:gl05bb-journal-receipt-digest-20261208`  
**Healthy parent:** `ozzyl-billing:gl05ba-original-grn-source-digest-20261208`  
**Current baseline before release:** canonical **277** migrations / last SQL291.  
**Purpose:** new read-only SQL292 journal receipt SHA256/audit validation, not financial writer.

## Why release is strictly read-only

SQL292 is a tenant-scoped Owner proof under the existing authenticated `GET /api/shops/:shopId/accounting/grn-ap-journal/:receiptId` endpoint. It independently recomputes GL257 original journal `receipt_digest` from the persisted immutable original GRN/AP journal header + account line snapshots. It tests positive balanced debit/credit, exact original account kinds and identity, immutable journal audit identity (one matched), and SHA256 equality. SQL291 purchase-source digest remains separately verified. It NEVER posts journals, never pays a supplier, never certifies bank/cash or returns, never imports opening balances. The restricted SQL287 `g17_post_verified_purchase_ap_engine(uuid,uuid)` must remain NO EXECUTE for `ozzyl_app`; direct journal table DML remains denied and FORCE RLS unchanged.

## Engineering acceptance

Isolated real PostgreSQL18 canonical **278/278 fresh apply and no-op replay PASS**, signed in-process Owner HTTP auth and source proof; independently recomputed V1 journal receipt SHA256 equals GL257 posted original; deliberate receipt hash and account line snapshot tampering is recognized in rollback-only disposable PG18 transactions. Cashier, anonymous and foreign Owner denied. **20/20** combined source/safety, **40/40** Chromium Supplier 390px and desktop 1280px, **13/13** Chart Chromium, full TypeScript and API/Web production builds PASS. Real merchant receipt/journal UAT cannot be performed on Production when the data source contains zero original journals.

## Paired encrypted offsite backup / restore fence

Previous daily joined R2 restore marker aged beyond 12h. Read-only role parity found missing `ozzyl_dealer_commission_runtime` and `ozzyl_dealer_public_ingress` in the **disposable** restore role list. Both were added as NOLOGIN/NOINHERIT/NOBYPASSRLS placeholders to the existing canonical and scheduled backup restore-check, without changing any live Production roles/permissions. Role-parity check PASS, current production roles 31, disposable placeholder roles 29, missing 0; backup/cron targeted tests 9/9 PASS. Existing scheduled authorized backup workflow generated new real encrypted DB+private-media R2 snapshots, verified remote download/checksum and independently restored both, `PAIRED_DB_MEDIA_R2_BACKUP_PASS`. New canonical log receipt **2026-12-08T17:11:39.237Z**; 41 genuine joined receipts, media objects 1 active references 1; read-only freshness reports `FRESH_DB_MEDIA_RESTORE_MARKER`. No live DB row or financial writer altered. Main recovery role fix commit `159948ebb2f5eb4458f62eaf2d34df83f50f3df7`.

## Guarded execution protocol

- Compile API and Web from Main revision `159948ebb2f5eb4458f62eaf2d34df83f50f3df7` (GL05BB engineering merged `88b6464de223e40fd70e0f4f14b51f50d884810f`), using the **exact current GL05BA live Docker parent**, preserving COM01, CP79, G07/G08/G12/G15, full Docker Compose overlays and prior app environment.
- Preflight `node scripts/gl05bb-live-preflight.mjs`: read-only; demands exact healthy original image, production schema **277** ending immutable SQL291 checksum, candidate SQL292 not applied and SHA256 identical to image, no app journal-writer permission, all existing Compose overlays with **app image-only or migrator image-only diff**, fresh paired DB+media genuine restore marker **under 12h**, app/PG healthy and `/api/ready` 200. Initial preflight result `GL05BB_JOURNAL_RECEIPT_READONLY_PREFLIGHT_PASS`; 82 overlays, SQL292 SHA `41c179d07b56319481248e9a3cb4398d7e94892e192ab189b18344e70b665f34`, paired backup age **0.05h**.
- `GL05BB_SCHEMA_RELEASE=YES node scripts/gl05bb-live-migrate.mjs`: fresh preflight again, existing canonical migrator app image override only, **277→278** SQL292 schema receipt, checksum, cryptographic Owner-only read EXECUTE, restricted original writer and journal DML still denied; all merchant finance/stock source row counts, app/DB container identities unchanged.
- `GL05BB_APP_RELEASE=YES node scripts/gl05bb-live-app-deploy.mjs`: requires schema278 exact receipt/Owner read grant, app-only image cutover; verify previous environment preserved, unchanged PostgreSQL container and COM01 flags, healthy `/api/ready` and anonymous Owner routes 401. On failure app-only rollback to exact GL05BA image; schema278 remains forward-only.
- Independent GL05AW `NO_GO` readiness audit remains NO_GO after schema change until approved real merchant signed source UAT, compensating payment/return journals, independent bank payout evidence and full GL financial close.

## Actual Production release receipt

The final schema and app deployment result will be appended only after verified execution. No success is assumed in advance.
