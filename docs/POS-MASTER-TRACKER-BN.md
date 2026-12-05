# Ozzyl POS — Master Progress Tracker (বাংলা)

**Canonical status file — update this file after every meaningful task, before A00 integration and after deployment.**

Roadmap: [POS-MASTER-ROADMAP-BN.md](POS-MASTER-ROADMAP-BN.md) | Detailed historical evidence: [V1.1 Feature Inventory](POS-V1-FEATURE-GAP-PRIORITY-ROADMAP-20261204-BN.md).

**Snapshot: 2026-12-05; runtime source Main `be88a8daefbdc28c94dfd502c206ea763df0507b`.**

Latest Web runtime `be88a8daefbdc28c94dfd502c206ea763df0507b` (GL-04H read-only local document integrity audit + unchanged GL-05J eight-slot Owner settings), app healthy, migration receipts **253/253 SOURCE_LEDGER_MATCH**. Storefront parity/anonymous audit GET HTTP 401; PostgreSQL container unchanged. Android versionCode v35 source only, existing debug v34 not rebuilt or installed. [GL-04H live receipt](POS-GL04H-OPENING-EVIDENCE-AUDIT-20261205-BN.md). No independent external source truth, source eligibility or opening/journal posting.

## 1. Work now / next

| Order | ID | Status | Owner | Next exact action |
|---|---|---|---|---|
| 1 | GL-04 | PARTIAL / GL04I VERIFIED_LOCAL | A00 / accounting contributor | GL04I `task/gl04i-owner-source-reconciliation-20261205` from `178d9ce4`: GL268 signed, append-only Owner source amount+cutoff declaration linked to immutable original document, explicit withdrawal, read-only latest/history; original SHA/line/auth enforced, NOT third-party verified or posting eligible. Target PG/manifest 6/6, 390px Chromium 10/10, TypeScript PASS. NEXT guarded Main merge and deploy, independent bank/counterparty verification and live merchant recovery still pending. [GL04I](POS-GL04I-OWNER-DOCUMENT-SOURCE-AMOUNT-20261205-BN.md). |
| 2 | OPS-07 | PARTIAL | A00 | Reconcile retained worktrees with clean/active/evidence safety checks; inspect scheduled restore roles and A00 evidence-only branch versus current Main; reconcile old issues/PRs, no duplicate implementation. |
| 3 | OPS-04 | PARTIAL | A00 / QA | Actual merchant connected acceptance and uncovered branch/serial/expiry workflows; reuse existing tests. Owner may verify after deploy. |
| 4 | OPS-05/06 | PARTIAL | A00 / operator | Physical scanner/printer and actual Android install; standard signed APK/AAB if publication intended. |
| 5 | GL-05 | PARTIAL / LIVE_VERIFIED storage | A00 / finance | GL-05D GL257 live at `2e6019da`, 243/243 receipts, 6/6 PG/manifest and 15/15 GL contract tests; GL-05E immediate invoice proposal merged at `2311796c`, 22/22 unit + 1/1 isolated PG18 per evidence. [Storage](POS-GL05D-IMMUTABLE-JOURNAL-20261205-BN.md), [invoice](POS-GL05E-INVOICE-ISSUE-SOURCE-20261205-BN.md). GL-05F shared Revenue/Tax mapping (GL258) live at `f7106474`: 6/6 PG/manifest, 7/7 Chromium, 23/23 source contracts, TypeScript/build PASS, 244/244 receipts. [Evidence](POS-GL05F-REVENUE-TAX-MAPPING-20261205-BN.md). GL-05G restricted internal immediate-invoice journal engine GL262 **live** at `25ad698e`, 248/248 receipt, 25/25 combined PG/contract tests, TypeScript/Docker PASS; **no app role execution / no HTTP route / no automatic posting**. [Evidence](POS-GL05G-RESTRICTED-INVOICE-POST-20261205-BN.md). [GL-05H](POS-GL05H-RECORDED-PAYMENT-JOURNAL-20261205-BN.md) restricted recorded Payment→original AR/clearing engine GL263 **LIVE** at `f203f7a1` (249/249 ledger, 6/6 PG+manifest, 20/20 source/regression, Docker/TypeScript PASS); app execution still denied. [GL-05I](POS-GL05I-FULL-IMMEDIATE-REFUND-20261205-BN.md) restricted full immediate refund dual-journal/reversal engine GL264 **LIVE** at `700ced7c`, 250/250 receipts, 25/25 combined PG/regression, TypeScript/Docker PASS, no app EXECUTE; next partial/tracked returns, exchange/correction, source-verified COGS and actual source coverage before normal app posting. [GL-05J](POS-GL05J-INVENTORY-COGS-MAPPING-20261205-BN.md) eight-slot Inventory Asset/COGS Expense Owner mapping **LIVE** GL266 at `2d744e54`, **252/252** receipts, merged GL04G 6/6 PG/manifest, 8/8 mobile Chromium, TypeScript/Docker PASS, debug Android v34 assembled. Still no automatic posting. |
| 6 | GL-07 | PARTIAL / LIVE_VERIFIED | A00 / accounting | GL260 real Owner period OPEN/CLOSED and DB journal boundary live at `70d79b4d`, receipts 246/246; isolated PG/manifest 6/6, 3/3 browser, TypeScript/build PASS, debug Android v31. [Evidence](POS-GL07A-ACCOUNTING-PERIOD-20261205-BN.md). |
| 7 | GL-06 | PARTIAL / LIVE_VERIFIED JOURNAL_ONLY | A00 accounting; GL261 read-only posted-only GL/TB/P&L/BS preview live at `eb3f7d5f`, 247/247 receipts, 6/6 PG/manifest + 4/4 projection + 4/4 Chromium, Docker/TypeScript PASS, Android debug v32. [Evidence](POS-GL06A-JOURNAL-REPORTING-20261205-BN.md). Continue canonical GL05 writer and source coverage; not full statements. |
| 8 | OFF-01 | PARTIAL | A00 / offline | Approved permitted offline sale design; privacy, reconnect and idempotency. |

GL-04H feature source merged non-force to Main and deployed at `be88a8da`; retained worktree remains QA/release evidence, global cleanup under OPS-07.

## 2. Complete status matrix

| ID | Status | Done / source evidence | Remaining / next |
|---|---|---|---|
| OPS-01 | PARTIAL / LIVE_VERIFIED slices | Activation PG18 7/7, settings mobile 2/2, setup guide and server sync live; [activation](POS-V11-01-ACTIVATION-ACCEPTANCE-20261204-BN.md), [settings](POS-V11-01-SETTINGS-TENANT-SWITCH-LIVE-RELEASE-20261204-BN.md), [setup](POS-V11-04-SERVER-SYNC-LIVE-RELEASE-20261204-BN.md). | Actual merchant adoption and specialized preset checks. |
| OPS-02 | PARTIAL / LIVE_VERIFIED slices | Explicit publication, bulk selection/auto-publish controls; PG18 buyer/order/reservation 6/6. [Connected evidence](POS-V11-05-CONNECTED-ORDER-RETURN-PG18-ACCEPTANCE-20261204-BN.md). | Merchant-specific visibility and live order UAT; optional storefront V2 separate. |
| OPS-03 | PARTIAL / LIVE_VERIFIED slices | Non-billing UI V2, responsive desktop/mobile and shop-state isolation. [UI release](UI-V2-NON-BILLING-RELEASE-20261204-BN.md). | Focused actual device/user feedback; do not redo complete pages. |
| OPS-04 | PARTIAL / VERIFIED_LOCAL | Connected order suite 6/6; Cash Shift/GRN/refund/report suite 28/28. [Orders](POS-V11-05-CONNECTED-ORDER-RETURN-PG18-ACCEPTANCE-20261204-BN.md), [finance](POS-V11-05-FINANCE-GRN-CASH-REFUND-PG18-20261204-BN.md). | Real merchant end-to-end, specialized branch/serial/expiry scope, gaps only. |
| OPS-05 | PARTIAL / LIVE_VERIFIED slice | Operator checklist and Android USB discovery, unit 7/7, Chromium 3/3. [Hardware](POS-V11-06-HARDWARE-OPERATOR-QA-20261204-BN.md). | Physical devices, reconnect and installed native verification. Previously owner-accepted printing/scanning not reopened without defect. |
| OPS-06 | PARTIAL / VERIFIED_LOCAL | Android debug v34 assembled, Vite/Capacitor/package preflight PASS. [v34 receipt](POS-GL05J-INVENTORY-COGS-MAPPING-20261205-BN.md). | Production signing, update/install and public distribution if intended. |
| OPS-07 | PARTIAL | Role parity repair merged; [recovery evidence](POS-V11-BACKUP-RESTORE-ROLE-REPAIR-20261204-BN.md); cleanup below. | Scheduled restore branch, old PR/Issue reconciliation, safe retained worktree handling. |
| GL-01 | DONE (read-only slice) | G16 readiness 11 source kinds; source 25f5716 live, 6/6 unit and 2/2 browser. [Readiness](POS-V11-08-GL-SOURCE-READINESS-20261204-BN.md). | Historical unknowns continue into GL-04/05; not an audited GL. |
| GL-02 | DONE (configuration only) | COA GL252 (9df61ec), fiscal calendar GL253 (614c287); migration receipts 239/239; [chart](POS-V11-09-GL-OWNER-CHART-20261204-BN.md), [calendar](POS-V11-10-FISCAL-CALENDAR-20261204-BN.md). | Actual periods/posting tracked under GL-05/07. |
| GL-03 | DONE (nonposting preflight) | Evidence checklist 6290e06 and mapping draft f751f7aa live, targeted 16/16 and Chromium 3/3, Android QA v22. [Evidence](POS-V11-11-OPENING-BALANCE-EVIDENCE-20261204-BN.md), [draft](POS-V11-12-OPENING-DRAFT-PREFLIGHT-20261204-BN.md). | Persistent evidence and real opening posting tracked under GL-04/05. |
| GL-04 | PARTIAL / LIVE_AUDIT + GL04I VERIFIED_LOCAL | Draft, POS AR, inventory/AP, immutable reference review, GL-04E 5000-product scan live; [GL-04A](POS-GL04-PERSISTENT-OPENING-DRAFT-20261204-BN.md), [GL-04B](POS-GL04B-OPENING-SOURCE-COMPARISON-20261204-BN.md), [GL-04C](POS-GL04C-HISTORICAL-ASSETS-AP-20261204-BN.md), [GL-04D](POS-GL04D-OPENING-REFERENCE-REVIEW-20261204-BN.md), [GL-04E](POS-GL04E-LARGE-INVENTORY-20261204-BN.md). GL-04F GL259 metadata-only external fingerprint live at 6080d09b, 6/6 PG/manifest + 8/8 Chromium, TypeScript/build PASS, 245/245 ledger. [Evidence](POS-GL04F-EXTERNAL-DOCUMENT-FINGERPRINT-20261205-BN.md). | GL-04G real original custody live and GL-04H read-only current-revision integrity audit GL267 LIVE at `be88a8da`; 253/253 checksum, 8/8 PG/unit/manifest, 9/9 Chromium, synthetic pg_dump/restore PASS. Actual production document recovery and independently confirmed bank/supplier amounts remain outstanding; no opening posting. |
| GL-05 | PARTIAL / LIVE_VERIFIED storage, VERIFIED_LOCAL invoice proposal | [GL-05A](POS-GL05A-JOURNAL-PROPOSAL-20261204-BN.md), [GL-05B](POS-GL05B-PAYMENT-SOURCE-MAPPING-20261204-BN.md), [GL-05C](POS-GL05C-PAYMENT-MAPPING-SETTINGS-20261204-BN.md) GL256 live; [GL-05D](POS-GL05D-IMMUTABLE-JOURNAL-20261205-BN.md) GL257 storage live at `2e6019da`; 6/6 PG/manifest, 15/15 contracts, TypeScript/build PASS, 243/243 receipts. [GL-05E](POS-GL05E-INVOICE-ISSUE-SOURCE-20261205-BN.md) immediate invoice proposal merged `2311796c`; documented 22/22 unit, 1/1 PG18, TypeScript PASS. | GL-05F [shared Revenue/Tax mapping](POS-GL05F-REVENUE-TAX-MAPPING-20261205-BN.md) GL258 live at `f7106474`, 6/6 PG/manifest, 7/7 Chromium, 23/23 source tests, TypeScript/build PASS, 244/244 receipts. [GL-05G](POS-GL05G-RESTRICTED-INVOICE-POST-20261205-BN.md) GL262 restricted Owner-only DB engine live at `25ad698e` with 248/248 receipts, *no app EXECUTE*. [GL-05H](POS-GL05H-RECORDED-PAYMENT-JOURNAL-20261205-BN.md) GL263 recorded payment restricted engine live at `f203f7a1` with original AR reconciliation, 249/249 receipts, no generic app EXECUTE. [GL-05I](POS-GL05I-FULL-IMMEDIATE-REFUND-20261205-BN.md) restricted full immediate refund reversal + recorded outflow GL264 live at `700ced7c` with 250/250 receipts, generic app denied. [GL-05J](POS-GL05J-INVENTORY-COGS-MAPPING-20261205-BN.md) GL266 mapping LIVE at `2d744e54`, 252/252 receipts, 6/6 PG/manifest, 8/8 Chromium. Still missing verified stock-level COGS journal source, tracked/partial returns, exchange/cash corrections and normal app-safe writer; GL-04 source eligibility before opening posting. |
| GL-06 | PARTIAL / LIVE_VERIFIED (journal-only) | [GL-06A](POS-GL06A-JOURNAL-REPORTING-20261205-BN.md) GL261 read-only posted-Journal Trial Balance, P&L and BS preview live at `eb3f7d5f`, 247/247 receipt; period/cumulative exact money, bounded journal pagination. PG+manifest 6/6, projection 4/4, Chromium mobile 4/4, TypeScript/Docker PASS. | Full financial reports remain incomplete until canonical source-linked posting, verified opening and reconciliation; do not certify full statements. |
| GL-07 | PARTIAL / LIVE_VERIFIED | [GL-07A](POS-GL07A-ACCOUNTING-PERIOD-20261205-BN.md) GL260 Owner monthly period OPEN/CLOSED with immutable audit, CAS and DB insertion guard live `70d79b4d`; 246/246 migration receipts, 6/6 native PG+manifest, 3/3 Chromium, TypeScript/build and Android debug v31 PASS. | Accounting reconciliation and actual corrections remain after source-linked GL05/06. |
| OFF-01 | PARTIAL / LIVE_VERIFIED privacy | G15 draft-only, 41/41 unit, 2/2 IndexedDB browser; fresh quote acknowledgement, no cached prices. [Privacy](POS-V11-07-OFFLINE-PRICE-PRIVACY-20261204-BN.md). | Full offline sale design and secure financial sync not implemented. |
| PAY-01 | DISCOVERY | Manual recorded payment and operational reconciliation exist. | Provider contracts/credentials and sandbox, verified actual settlement. |
| TAX-01 | DISCOVERY | Existing VAT settings gated. | Applicable law and actual fiscal compliance, no unverified claim. |
| WEB-01 | PARTIAL | Basic storefront, domains and courier adapters in source. | Live provider checks, variants/units/theme/SEO and cross-channel workflows. |
| CRM-01 | PARTIAL | G11 and transactional SMS implementation evidence in historical docs; provider/consent controls gated. | Actual remaining combination matrix, verified send providers; reconcile old tasks before coding. |
| INV-01 | PARTIAL / LIVE_VERIFIED slices | Reorder scenario d54290f and manual draft handoff 139ffd1 deployed. [Scenario](POS-V11-15-REORDER-SCENARIO-WEB-ANDROID-20261204-BN.md), [purchase](POS-V11-15-REORDER-PURCHASE-MANUAL-HANDOFF-20261204-BN.md). | Real lead-time, supplier quote/cost and performance data. |
| HR-01 | DEFERRED | Staff/roles and staff sales exist. | Demand-backed attendance/payroll/commission scope. |
| EXT-01 | DEFERRED | Optional advanced verticals not commercial connected POS blockers. | Demand and separate design authorization. |

## 3. Branch and cleanup ledger

Cleanup executed 2026-12-04 against refreshed GitHub Main `b7dc5da2`. Ancestry only (not name/date or patch similarity), native Git worktree remove without force, exact-SHA lease on atomic remote deletion batches; no application/database/container changes.

| Asset | Before | Removed | After |
|---|---:|---:|---:|
| GitHub remote branches | 544 | 214 | 330 |
| Local branches | 516 | 253 | 263 |
| Registered worktrees | 255 | 9 | 246 |

Retained worktree reasons (246 total): 156 dirty/untracked/ignored evidence, 74 non-ancestor of Main, 7 active process/container or unavailable inspection, 3 production/release checkout, 4 outside authorized POS root, 2 primary/Main. Do not force-delete. Some ancestor remote refs retained because local worktree/unique work is protected. The current production Compose source is under the POS directory; do not remove it or any referenced deployment configuration. Local primary checkout is archived Hono; local Main is historical and must not be reset blindly. Cleanup report on pcare: `/data/pos/pos-merged-cleanup-report-20261204.json` (local operational evidence; not a second progress tracker). The temporary docs checkout is excluded from this snapshot and should be removed after merge.

Recent surviving branches to reconcile (not a complete list of every unmerged historical ref):
- `task/v11-20261204-scheduled-restore-roles`: 4 unique commits against previous Main, historical base; selectively compare current recovery scripts; do not reapply outdated SQL or repeat backup merely for cleanup.
- `task/a00-release-evidence-20261202`: 1 unique docs/evidence commit against previous Main; compare and preserve relevant receipts, no synthetic acceptance.
- `task/v11-opening-account-mapping-20261204`: now **merged and live** at f751f7aa; no remaining feature branch task for transient preflight. GL-04 is the next scope.
- Older remote refs without ancestry proof remain intact pending actual source/patch reconciliation.

Open issue/PR inventory prior to cleanup: 28 issues and 33 PRs. Reconcile current Main and linked evidence before closing or marking superseded. High-priority historical groups: #138/#143 warranty funded exchange, #36–41 MUS, #46–51 electronics/EMI/SMS, #23 identity security, #11 cash/return UAT, #12 G11 marketing; PR #102–123 G16/serial/migrations, #127–129 correction, #130–131 ERP plan. [Issues](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues) / [PRs](https://github.com/rahmatullahboss/ozzyl-billing-saas/pulls). Open historical issue is not proof of a current defect. Do not close unresolved work without evidence.

## 4. Agent handoff template (update this file, not a new tracker)

| Field | Required entry |
|---|---|
| Roadmap ID + owner | One accountable owner; contributor and distinct scope |
| Branch / base SHA / intended files | Exact current source and declared write boundary |
| Status | NEXT / IN_PROGRESS / VERIFIED_LOCAL / MERGED / LIVE_VERIFIED / PARTIAL / BLOCKED / DEFERRED / DONE / DISCOVERY |
| Source and evidence | Commit SHA, test command/count/FAIL/SKIP reason and receipt path |
| Production / native | Exact image/runtime SHA, migration receipt, live result; signed vs debug |
| Remaining / next | Concrete next action and dependency; no invented completion |
| Updated | Asia/Dhaka date/time; A00 reconciles conflicting edits |

### Operating rule
Each agent reads this tracker and roadmap before searching history or starting work; claims existing NEXT/PARTIAL row, records status after implementation/QA/merge/deployment, and updates existing row instead of duplicating task. A00 verifies exact state and ensures the Main tracker is current. Keep existing detailed receipts linked, not copied wholesale. Merged clean branch/worktree cleanup is routine, but protected state must be retained and reported. No new background work is claimed by a tracker entry.
