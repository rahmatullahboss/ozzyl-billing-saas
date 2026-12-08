# GL-05AX — Supplier AP Liability Mapping (Owner Settings, 9th Slot)

**Date:** 2026-12-08  
**Current status:** **LIVE VERIFIED / CONFIGURATION ONLY**. Engineering Main SHA `1503e7693c62c6520d5ef11046ef5ee19ff68578`; verified [release receipt](POS-GL05AX-CONFIG-ONLY-PRODUCTION-RELEASE-20261208-BN.md).  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**QA workspace:** `/data/pos/pos-gl05ax-mapping-qa-20261208`.

## Purpose and strict limits

Continue GL-05AU/AV and GL-05AW **without** creating a Supplier AP journal/posting writer. Add an optional **`SUPPLIER_AP_PAYABLE`** account to the existing Owner Account Mapping Settings. It must reference a current, active, revision-matched Chart of Accounts row of kind **LIABILITY**, independent of `INVENTORY_ASSET` (ASSET), `COGS_EXPENSE` (EXPENSE), `SALES_TAX_PAYABLE` (LIABILITY) and all payment clearing accounts. No automatic account default or zero/payable journal assumption.

## Code changes

- `sql/286_gl_supplier_ap_liability_mapping_config_only.sql`: forward-only replacement of existing G17 configuration functions. Reuses immutable `gl_payment_mapping_revisions`, Owner-cookie cryptographic authentication, tenant FORCE RLS, shop advisory lock, deterministic account locks, revision CAS, request ID replay, unique account mapping and restrictive function GRANT. **No new table, column, financial journal function, posted balance, cash/bank operation or migration-owner financial write.**
- Nine-slot `g17_all_account_mapping_put`: optional `SUPPLIER_AP_PAYABLE` requires kind `LIABILITY`. Legacy 4- and 6-slot PUT functions preserve the existing AP slot. A previous eight-slot `all-account-mapping` client omits AP: the database also preserves existing AP. Only a deliberate **`SUPPLIER_AP_PAYABLE: null`** from the new API means clear/unassign; normalization happens before CAS and replay. A rollback to an older eight-slot application cannot silently erase AP, although its old strict input schema may reject an edit while AP is present (fail-closed; do not claim full old-client edit compatibility).
- `src/retail/gl-chart-routes.ts`: nine-slot Owner strict request schema, optional/null AP clear, stale LIABILITY revision tracking; 4/6-slot GET response hides AP. Existing Owner-only security and read-only GET responses retained.
- `web/retail/GLPaymentMapping.tsx`: compact additional Supplier AP (Liability) dropdown; only active Liability candidates, unique-account constraint, reload/revision notice, explicit unmapping null. All account categories remain settings-driven. UI clearly warns that mapping **does not** book Supplier AP, settle cash, credit bank or post a journal.
- `src/migration-manifest.ts`: canonical SQL286 added at end, 271→272 expected on a newly migrated deployment. Existing checksum receipts 1–271 remain unchanged.
- `scripts/gl05aw-supplier-ap-journal-gate-readonly.mjs`: explicit audited SHA-256 approval logic for **both** live schema 271/SQL285 and future 272/SQL286; AP slot is only considered configured in schema 272. Its `approvedApPostingContract` remains **false**, so the independent GL-05AW audit retains **NO-GO**. An account mapping is not journal certification.

## Actual isolated QA evidence

1. `CI= node --import tsx scripts/gl05ax-owner-mapping-pg18-qa.mjs`: real disposable **PostgreSQL 18**, all **272** canonical migrations fresh/apply and second no-op replay PASS. Owner HTTP maps Liability account, rejects Asset-for-AP, alias duplication and stale revision; exact request replay; anonymous 401, Cashier/foreign shop 403, revoked Owner 403. 4-, 6- and omitted-field 8-slot client update retains AP. Explicit null clears AP and replays idempotently; adding it back is a fresh revision. Replaced Chart account revision becomes stale. No GL journal/financial payment writer and generic journal app role still denied.
2. `node node_modules/playwright/cli.js test --config browser-tests/gl-chart.config.ts`: **13/13 Chromium PASS**, including responsive 390px/mobile 1280px/desktop AP slot, filtered active Liability accounts, no duplicate account selection, Settings save/reload/clear, no invented journal/bank payment and all prior Chart/Opening configuration cases.
3. Focused `tsc --noEmit`: **PASS** with only a temporary isolated TS config and existing Fastify cookie augmentation.
4. API esbuild and Vite production Web build with G07/G08 true: **PASS**.
5. Existing `tests/gl05aw-supplier-ap-journal-gate.test.mjs`: **6/6 PASS**. Production read-only legacy 271 audit **NO-GO as intended**, because the new migration and actual AP journal contract are not deployed.

## Release/admission rules

- **Source permission:** mapping is configuration only. Owner may save it, but Supplier AP GRN→Inventory Asset debit/AP credit financial writer must pass its **own source-locked immutable journal** design, tenant/RLS, audit receipt, cost proof and rollback acceptance before release.
- **No live migration by QA.** As of verification Production remains healthy on the independent COM02/CP79 image with **271** receipts; SQL286 and new frontend are **not** live until guarded release.
- Before any production SQL286 apply, verify all newer concurrently integrated Main changes and migrations, independently recoverable DB/media backup, fresh and replayed isolated PG18 with the exact migration manifest, no app-RLS bypass, the OFF01/G12/G15 and CP79/COM02 flags, full Compose overlay lineage, and owner-specific UX acceptance.
- Legacy 8-slot old application may be unable to edit after the new ninth slot is set (strict old JSON schema rejects extra AP on round-trip). Database prevents silent loss, not all stale-edit UI failures; coordinate image rollback with Owner Support.
- **No financial authorization:** `canPostJournal=false`; no AP post function, no supplier-bank settlement proof, no financial statement or booked Inventory Asset reconciliation.

**Next slice after release:** GL-05AY source-locked GRN/AP journal design and separate finance approval. Until then GL-05AW readiness stays **NO-GO**.

## Live reconciliation — 2026-12-08

Production SQL286 applied as 272nd canonical migration, exact checksum verified, and `ozzyl-billing:gl05ax-owner-ap-config-only-20261208` is healthy. Same PostgreSQL container, existing G07/G08/G12/G15/CP79 flags and older GL-05AU/AV source readers retained; no financial writer added. Independent GL-05AW audit stays **NO-GO** for AP journals/independent bank payments. Real merchant Owner UAT is the remaining business acceptance, not a demonstrated pass.
