# 43 — Ozzyl Size-Aware Print Profile Contract (BN)

**Frozen integration baseline:** `origin/main` `cfd2e7bba2f914637ef97757568ef9c3b7b46e8c` (2026-11-06). Runtime stays Fastify 5 + PostgreSQL + React/Vite.

## Product flow
Printer Type → Paper Size → Compatible Templates → Live Preview → explicit Save Default → Print.

- `THERMAL`: POS58, POS80. `PAGE`: A5, A4, LETTER.
- Exactly **19** catalog entries in `shared/print-profile-contract.ts`; each has ID, name, printerType, paperSize, description, inkMode, recommended and previewIdentity.
- Six legacy IDs remain accepted: `classic`, `minimal`, `modern`, `ledger`, `blue`, `emerald`. Their deterministic per-paper mapping is `LEGACY_PAPER_MAP`. Mappings cannot produce a template for another paper.
- `templatePreferences` is a shop-scoped map indexed by paper size. Changing paper only changes local preview; Save writes the selected paper entry and retains all other preferences.
- Settings UI must use draft state and compare the selected profile against the last saved profile. No mutation on preview, gallery selection or changing printer/paper.
- Print modal loads the shop's saved default paper and corresponding size-specific design. Temporary overrides are local to the current modal and never call PUT.
- PDF print uses CSS page size A4, A5, Letter; POS uses 58/80 mm roll widths and monochrome. Browser print settings must match the selected size. BLE ESC/POS remains raster-only, no change in money computation.

## API compatibility
`GET /api/shops/:shopId/receipt-settings` returns all prior branding fields plus:
```json
{"printerType":"THERMAL","defaultPaper":"POS80","defaultTemplate":"pos80_classic",
 "templatePreferences":{"POS58":"pos58_compact","POS80":"pos80_classic","A5":"a5_smart","A4":"a4_corporate","LETTER":"letter_executive"}}
```
Old database rows may return a legacy `defaultTemplate` value; clients call `resolvedTemplateForPaper()`. `PUT` accepts legacy request bodies and optional `printerType`, `templatePreferences`. It validates all supplied size-specific selections, normalizes any legacy values to the correct paper size and updates **only** the current paper preference plus explicitly supplied preference entries. The remaining values survive unchanged. Invalid type/paper or size/template pairs produce HTTP 422.

`GET /api/shops/:shopId/bills/:billId/receipt` retains legacy fields and adds `printerType` and `templatePreferences`. A cashier can access only bills allowed by existing visibility rules; only OWNER can update settings. `PUT` requires live OWNER authorization, tenant-scoped SQL, and an audit event. No changes to posted invoices, financial amounts or payments.

## Database
`sql/020_print_profile.sql` is additive, adds `default_printer_type` and `paper_template_preferences` to `shops`, replaces the 6-ID constraint with 6 legacy + 19 new IDs. No destructive backfill: existing defaults persist; maps are resolved lazily. PostgreSQL grants allow updating only these shop settings columns. This migration is idempotent and must be included in `src/migrate.ts`.

## Integration ownership
Master 00: contract, migration, settings API, shared integration, final QA/release. Agent 01 UI: filtering, draft state, explicit Save. Agent 02 renderer: 19 visually differentiated variants plus print CSS. No simultaneous edits to the same path. Master merges only tested commits.

## Mandatory release gates
TS + API/PostgreSQL/RLS tests; full 19-template render coverage; A4/A5/Letter PDF; POS58/POS80; 50-item Bengali receipt; Bluetooth regression; mobile visual evidence; checkout regression; dependency audit; isolated encrypted R2 backup-restore; post-deploy health and permission check. No main merge, push or deployment if any mandatory gate fails. Do not claim physical printer validation from a browser simulation.
