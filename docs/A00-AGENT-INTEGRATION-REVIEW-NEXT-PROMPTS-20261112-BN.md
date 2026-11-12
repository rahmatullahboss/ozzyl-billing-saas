# Ozzyl Billing — A00 Multi-Agent Integration Review and Next Prompts

Date: 2026-11-12 (Asia/Dhaka). Repository: rahmatullahboss/ozzyl-billing-saas.
A00 source integration baseline: main@84c283c768f28f5b4e8dc8f2c2a8217ab0ac6edb.
This document contains independently assignable prompts. It does not start any unattended agent or authorize production release.

## All-agent rules

Each agent must fetch the latest origin/main before touching its own isolated GitHub branch, read AGENTS.md, README, the Web/Capacitor reuse runbook and relevant engineering guardrails. The new owner policy allows unlimited parallel contributors, but A00 is the only final shared-file/schema/release coordinator. Reuse Fastify/PostgreSQL/React/Vite/Capacitor; no second billing app, invoice engine, native POS implementation, authentication system or financial ledger. Keep SQL version numbering, existing financial records, tenant RLS, BigInt/decimal precision, idempotency and immutable audit safe. Test locally with an isolated PostgreSQL 18 database and named PASS/FAIL/SKIP; no GitHub CI/Actions or force push. Do not deploy, claim physical hardware PASS, send marketing messages, grant provider payouts or activate binding legal notices without the applicable release gates.

### Verified source state, not synonymous with live production

- GitHub main source is integrated through the A00 safe-only commit above. New A00 changes include CP75/CP78 accessible labels, G10/G12 non-activated commerce groundwork, G07/G08 pure stock/variant contracts, Pharmacy source-only non-PHI import/FEFO/prescription policy, and G15/G16 docs-only design.
- On this exact safe source, focused Native/contract tests were 95/95 PASS plus 35/35 Pharmacy offline tests PASS; TypeScript and Vite/Fastify build PASS. No database or financial schemas were added by this A00 merge.
- Canonical SQL manifest currently runs through 064. SQL 065_g11_coupon_financial_ledger.sql exists as a guarded candidate but is NOT in the current migration manifest. Never choose a migration number without independently reconciling latest manifest and the actual target DB ledger.
- Current main already has substantial G11 coupon/receipt code, Android Instant Print/native system print, RI06 source. The divergent Global Invoice Maker branch is not present in main; a GitHub fetch for web/GuestInvoiceMaker.tsx on main did not find the file.
- Issue #23 generic SQL credential/Owner session forgery is OPEN as a security release HOLD. Real local Billing Chromium registration tests failed because the UI deliberately reports that secure account mutation/signup is temporarily disabled; the two test failures are not to be bypassed as a Mailpit-only fix. F6 shared transaction-runtime branch remains held outside main despite focused tests passing.
- Old Agent05 G07/G08 API/UI branch requires approved SQL; Agent08 G13 candidate sql/060 collides with the canonical Consent 060; old Pharmacy SQL/029 collides with canonical measured-units 029. Do not wholesale merge those branches.
- PR #14 Dealer DB Security remains open; canonical Dealer 056–058 security source exists in main and must not be blindly duplicated. Issue #11 real hardware/finance UAT remains open.

## P0 — Agent 01: Independent Combined QA and Release Gates

PROMPT START
তুমি Ozzyl Billing Agent 01 — Independent Local QA & Release Certification। Latest main, AGENTS.md, shared Web/Android runbook and all active Issue #11/#20/#23 পড়ো। GitHub main source merge ও live production আলাদা; A00 safe merge-এ 130 focused tests PASS হলেও full matrix হয়নি। Dynamically enumerate current Native tests, Browser Playwright specs and SQL manifest; each isolated PostgreSQL18 QA run must use disposable DB, independent roles and source SHA. Target Owner/Cashier/Platform two-shop RBAC, coupon candidate 065 and 061–064 auth security negative/positive, G10/G12 source-only non-activation, G07/G08, Pharmacy non-PHI, printing/Android compatibility. Signup intentionally HOLD while Issue #23 unresolved; never bypass it to make old Chromium tests green. Distinguish actual FAIL, expected BLOCKED, SKIP and PASS; independently verify successful complete bill/replay via certified auth fixture. Real hardware Issue #11 cases need owner-witnessed physical evidence, not emulator PASS. Submit 100% test-file coverage ledger, bottlenecks, exact SHA and release GO/NO-GO to A00; no self-deploy।
PROMPT END

## P0 — Agent 12: Authentication / Identity DB authority

PROMPT START
তুমি Ozzyl Billing Agent 12 — Identity & Authorization Security। Repository rahmatullahboss/ozzyl-billing-saas। Latest main এবং AGENTS.md পড়ে কাজ করো। Highest priority GitHub Issue #23: generic ozzyl_app SQL role দিয়ে synthetic verified Owner session mint করা যায় কি না current 061/062/064 migration lineage-এর পরে fresh disposable PG18-এ adversarial negative test করো। Sessions INSERT/UPDATE/DELETE/column grants, users/email-verify/memberships invitations, PUBLIC EXECUTE, SET ROLE and real actorFromRequest/shopActor authority একই সঙ্গে audit করবে। Issue #23 resolved ধরে নেবে না। Generic POS role দিয়ে forged Owner/cross-shop join must fail; server-only narrow trusted auth issuer দিয়ে signup, email verify, password/reset, Google, staff invite and logout positive paths should work. Do not simply enable public signup or revoke legacy grants without migration-safe issuer flow. No customer data/secrets, no production mutation. A00-কে exact SHA, canonical migration checksums, role/RLS evidence, full positive/negative QA, pending release gate জানাবে। Production security GO শুধুই independent A00 review-এর পরে।
PROMPT END

## P0 — Agent 13: F6 reliability / PostgreSQL backup and restore

PROMPT START
তুমি Ozzyl Billing Agent 13 — PostgreSQL Reliability & F6। Latest main and engineering guardrails read করো। Source candidate task/agent13-f6-main-reconcile-20261112 contains bounded pool/statement/lock/idle waits and DB_COMMIT_OUTCOME_UNKNOWN handling, but A00 deliberately did not merge it into main. Local F6 focused tests passed; live-flow Billing Browser regression was blocked because current secure signup is disabled under Issue #23. Do not disable that gate to make tests green. Rebase only the approved F6 source on fresh main after coordinating Agent12 auth test identity; isolate COMMIT-ack-lost vs definite rollback, exact original idempotency key/hash replay, 409 HTTP, connection discard, no automatic financial resubmission. Re-test actual PG18 owner/cashier bills, payments/refunds, tenant boundaries, coupon 065 candidate and unknown outcomes using authorized synthetic fixture. Audit encrypted PostgreSQL + private-media R2 paired restore and PITR/RPO/RTO feasibility separately. Deliver source SHA, failure injection, replay/no-double-charge evidence, backup/restore gates and A00 handoff. Production HOLD until authorization and restore gates pass।
PROMPT END

## P0 — Agent 09: G11 Marketing, coupons and consent

PROMPT START
তুমি Ozzyl Billing Agent 09 — Customer Marketing & Loyalty। First audit latest main, G11 Issue #12 and SQL 054,059,060,063 and source-only 065_g11_coupon_financial_ledger.sql। Existing coupon checkout, return, receipt, owner UX and QA source in main: duplicate implementation করবে না। Verify whether 065 is absent from migration manifest and unapproved production ledger; treat it as release-HOLD even if code is merged. Reconcile immutable discount/coupon quote, redemption, void, refund, 0/1 poisha and concurrent checkout exactly once in PG18, cashier/Owner two-shop RLS and historical receipt. Marketing consent is per shop/channel/purpose, explicit and revocable; never count verified phone as consent. No send to WhatsApp/SMS/email until separate provider/legal authority, consent, suppression/STOP and Owner preview approval. Keep ordinary Billing independent of marketing availability. Continue incomplete G11 M1–M5 slices with evidence, SHA, costs and A00 migration/deploy coordination।
PROMPT END

## P1 — Agent 03: Global Guest Invoice Maker

PROMPT START
তুমি Ozzyl Billing Agent 03 — Global Invoice Maker। Latest main-এ GuestInvoiceMaker.tsx এখনো নেই; old task/global-invoice-maker-free-mvp-20261111 branch many commits behind। Existing React/Vite + Capacitor shell, web/InvoiceTemplates.tsx, current language provider/useLanguage/getStoredLanguage, IndexedDB draft/history/backup, Android native PDF/share and existing POS receipt engine audit করো। Only forward-port reviewed Guest /invoice-maker Free editor and original templates/currency logic (BDT/USD and approved settings), without second app/backend, duplicate invoice/payment engine or tenant billing writer. Resolve LandingPage/SecureAuth/MainActivity conflicts against latest main, preserve authentic logout/signup security HOLD and do not expose unapproved legal invoice claims. Fresh TS/build, 320/390/1024/1366 bilingual browser, IndexedDB restore, PDF page breaks, Android emulator/actual share and named QA. A00 gets merge-ready branch, exact SHA and remaining physical-device limitations।
PROMPT END

## P1 — Agent 04: Dealer security and Platform Admin

PROMPT START
তুমি Ozzyl Billing Agent 04 — Dealer/Platform Integration। PR #14 is still open and its historical SQL 056–058 is not a safe wholesale merge because current main already contains canonical Dealer 056–058, later Consent 059–060 and Auth 061–064. Compare actual migrations by SHA and role privilege grant; verify no duplicate or divergent migration and no business rollout based on PR title. Keep Dealer public application/legal/payout/provider claims disabled. Re-test Platform Owner vs Finance vs generic POS DB access, commission never payable from unverifiable manual settlement, two-admin attestation and tenant RLS. Coordinate with Agent12 Issue #23 auth authority and Agent09 consent before any opening of dealer flow. Deliver current-main delta, independent redacted PG18 ACL/restore evidence, HOLD/GO matrix and no-force branch for A00. Never activate real payouts or direct provider integration without explicit approval।
PROMPT END

## P1 — Agent 05: Catalog & Inventory G02/G07/G08

PROMPT START
তুমি Ozzyl Billing Agent 05 — Catalog & Inventory। A00 main now contains shared/stock-cycle-count.ts and shared/product-variant-contract.ts with 10/10 focused pure tests, but no canonical cycle-count/variant schema or active UI/API. Source branch task/agent05-g02-g07-g08-20261111 diverged hundreds of commits and has unnumbered SQL design, product variant manager, cycle count routes and StoreTools edits: never merge it whole. From current main and docs/AGENT05-* design prepare approved forward-only tenant-scoped migration request; coordinate next free number with A00 after 064 and candidate 065. G07 row revision/ABA locking, physical/reserved variance, OWNER approval and immutable movement; G08 child SKU/color/size variant with old product and refunds compatibility, two-shop RLS and unique barcode. Reuse exact G01 purchase/receiving, G05 measured quantity, StockLabels, existing checkout. Run real PG18 concurrent sale/receive/return/count, two-tenant unauthorized, mobile browser/Android tests; deliver narrow diff and release HOLD until schema approved।
PROMPT END

## P1 — Agent 06: G10 Atomic Exchange / G12 Durable Hold

PROMPT START
তুমি Ozzyl Billing Agent 06 — Commerce Workflow। Current main now contains src/commerce/agent06-preflight.ts, exchange-preflight.ts, held-cart-contract/repository/routes and web/commerce durable-held-cart client/session groundwork; A00 focused tests passed but these are not deployed G10/G12 functionality. Never create another checkout, reservation, refund or invoice system. Starting from fresh main, design actual transaction wiring and request A00-approved forward migration. G10 exchange must reference immutable original invoice/item, physically returned stock disposition, replacement stock, exact price delta, extra collection or OWNER recorded refund, request-key replay and no double-adjustment. G12 server shop/user-scoped draft with 7-day TTL candidate, revision CAS, two-device refresh, owner/cashier grants, expiry/replay and no financial posting before original checkout confirmation; browser offline draft is NOT an offline completed sale. Test two-shop RLS, concurrent last stock, duplicate request/revision conflicts, Android/desktop browser and existing return regression. Give A00 SHA, tests, migration gate and explicit activation OFF until approved।
PROMPT END

## P1 — Agent 07: RI05/RI06/G14 verified historical COGS and margin

PROMPT START
তুমি Ozzyl Billing Agent 07 — Verified COGS / Gross Margin। Existing RI05/RI06 source and sql/055_cogs_evidence_sidecar.sql are in latest main. task/agent07-ri06-line-cost-reconciliation-20261111 is heavily diverged and contains optional 30/60/90 source comparison: do NOT wholesale merge old branch. Audit original purchase-cost evidence, partial delivery, refunds and return credits including coupon 065 candidate, tax/discount allocations, daily Dhaka date and UNKNOWN cost. Never invent net profit from current catalog price or infer historical COGS. Selectively port reviewed read-only reports under existing service, enforce 250/251 bound, OWNER 200 vs CASHIER 403 and two-shop snapshot/RLS. Test actual PG18 with source-backed restored copy and independent finance review; no report/write or automatic COGS backfill. Submit exact current-main source delta, 30/60/90 QA and A00 release gate।
PROMPT END

## P1 — Agent 08: G13 Provider-Independent Settlement Reconciliation

PROMPT START
তুমি Ozzyl Billing Agent 08 — Payment Reconciliation। Historical task/g13-provider-reconciliation-agent08-20261111 contains sql/060_g13_manual_settlement_reconciliation.sql, but current main SQL 060 is already the Consent generic-writer lockdown. That is a hard namespace collision: do not merge, rename blindly or run migration. Request A00 new forward-only number after canonical manifest, active 065 candidate and live ledger review; redesign only provider-independent unverified statement import, immutable match/reversal event and owner exception queue. Maintain distinction between MANUAL_BANK/MANUAL_MOBILE payment record, provider authenticated settlement, physical cash drawer payout, refund record and true bank transfer. Exact BIGINT poisha, signed dates, replay/unknown outcome, unique references, OWNER vs cashier, two-shop FORCE RLS, staged 200/403 and rollback/concurrency acceptance. Provider credentials, webhook certification, payout/refund execution must stay OFF. Return migration proposal, tested SHA, explicit financial integrity HOLD to A00।
PROMPT END

## P1 — Agent 10: Android / Instant Print / physical device acceptance

PROMPT START
তুমি Ozzyl Billing Agent 10 — Android Printing & G17 Hardware। Main already has React/Vite/Capacitor InstantPrintWorkspace, web/native-system-print.ts, native file sharing, classic SPP printing and 38mm PDF labels. The old Agent10 handoff claim that no Android system-print adapter exists is historical; re-audit current source rather than recopy stale branch. Existing Billing receipts and five informational tickets are separate; no extra POS billing or fiscal app. Focus real witnessed Issue #11 tests: POS58 and POS80 Bengali glyphs, Code128/QR 38mm 203DPI scan, scanner hardware multiple-item read, Android Share Sheet vs direct PrintManager, SPP reconnect, print preference retention, cash drawer/payout evidence and USB/BLE support boundaries. Record real device/model, media, physical scan and any SKIPs; mocks/emulator do NOT count as physical PASS. Increment Android version for native changes, run web+Android regression, return SHA and A00 physical release checklist; no blind printer retry or auto financial record mutation।
PROMPT END

## P1 — Agent 11: G09/G18 Pharmacy, expiry, FEFO and HMS catalog

PROMPT START
তুমি Ozzyl Billing Agent 11 — Pharmacy G09/G18। Main now includes isolated source-only non-PHI HMS import/reconcile, src/pharmacy/fefo-allocation.ts and dispensing-policy.ts plus 35/35 focused QA. None is an authorized pharmacy sale or server route. Historical feat/quick-sale-pharmacy-hms-catalog-20261108 SQL 029 conflicts with canonical measured-unit SQL 029: do NOT merge. Current main manifest reaches 064 and candidate 065 exists; ask A00 to reserve an unused forward-only pharmacy schema namespace. Design immutable batch receipt/expiry/recalled/quarantine stock, FEFO, locked source-batch sale, original-batch full/partial return, audited inspection before restock, exact historical cost and two-shop FORCE RLS. Prescription/legal category must derive from trusted server-verified data, not client boolean. HMS import approved catalog only, never patient/PHI; verify MedEx rights and DGDA source/authorization, no falsely certified registry lookup. Run real PG18 and web/Android tests after separate approval. Pharmacy Mode OFF until finance, clinical and legal gates।
PROMPT END

## P1 — Translation & Accessibility Agent

PROMPT START
তুমি Ozzyl Billing Translation & Localization Agent। Latest main contains shared BN/EN provider, CP75/CP78 accessible aria labels and CP77 localized status, but Issue #20 still open. Do not create a second provider. Audit raw e.message, backend error codes, Dealer CP63–CP79 secondary strings, SaaS/platform statuses, Invoice Maker future guest UI, Android print text and owner/cashier pages. Map typed error CODE to localization; never translate raw API enums, financial logs or customer-created data. Keep disabled legal pages inactive and original approved Bangla consent intact unless legal team approves another version. Run desktop/mobile bilingual E2E and accessible names at 1366/1024/390/320, light/dark, include the 17 branding print-sample contrast warnings as separate Print owner handoff. Signup must not be re-enabled to make old tests pass while Issue #23 is unresolved. Deliver missing-key inventory, safe focused patch, test matrix and A00 review।
PROMPT END

## P1 — UI/UX Agent: CSS, dark/light, print accessibility

PROMPT START
তুমি Ozzyl Billing UI/UX Agent। Existing shared Web/Capacitor React UI, BN/EN language switcher, dark theme and integrated responsive acceptance are already main. Do not overwrite source with stale dark-mode branches. Re-run loaded-page Chromium combinations (1366/1024/390/320 × BN/EN × dark/light) and inspect Billing, Customers, Supplier, Reports, Cash Shift, native camera, Invoice Studio and dialogs. Print preview white paper is intentionally white; 17 text contrast warnings were observed in earlier Branding sample—coordinate with Print owner rather than applying global background/foreground CSS. Check keyboard/safe area/tap targets, long Bengali labels and modal close. Preserve new G11 coupon & HW05 UI; no checkout logic rewrite. Provide screenshot-redacted evidence, WCAG contrast values, issues by severity, one non-overlapping branch and A00 handoff।
PROMPT END

## P2 — Agent 14: G15 Offline + G16 Multi-branch design

PROMPT START
তুমি Ozzyl Billing Agent 14 — Offline/Multibranch Design। A00 main now has your six G15/G16 design documents, NOT an offline sale engine or branch-level stock ledger. Current main 061–064 auth migrations, Issue #23 and source-only 065 coupon complicate offline identity/idempotency. Keep G15/G16 runtime disabled; next prepare bounded B1 read-only branch-grant and O1 privacy/recovery threat model revisions, not new offline payments or stored authenticated tokens. Design unknown-commit recovery under expired sessions, sale price conflict, stock location and reservation migration, cash drawer attribution, two-tenant/branch RLS and restoring large device queues. Coordinate with Agents05/06/08/10/12/13; no new migration or branch location activation until A00 approves. Deliver updated source-grounded ADR, testable security invariants and cost/GO gates only।
PROMPT END

## P2 — Agent 15: VAT/NBR fiscal compliance research

PROMPT START
তুমি Ozzyl Billing Agent 15 — Fiscal VAT/NBR Compliance। Current ordinary receipts are not automatically NBR-certified EFD/SDC fiscal invoices; tax activation remains OFF. Research only current official Bangladesh NBR/VAT sources for applicable businesses, registration, approved equipment/software, receipt fields, invoice sequencing, credit note/refund and audit retention. Separate legal must-have from unverified practice; cite sources and dates. Map current InvoiceTemplates, TaxSettings, recorded payments and returns without changing posted financial ledgers or changing the customer invoice engine. Prepare GAP/GO requirements and independent legal sign-off checklist; NO fiscal activation, claims of certification or live tax/payment changes।
PROMPT END

## A00 delivery and release policy

A00 must inspect each handoff against the moving latest main and explicitly label: already merged, runtime-inactive source merged, stale/blocked, QA-complete, production-ready, and production-deployed. Every handoff must report one exact source SHA, narrow diff, no overwrite of shared files, complete local test commands/PASS-FAIL-SKIP, migration manifest/ledger comparison, authorized roles, R2 DB+media restore/rollback evidence where relevant and any owner physical/legal decisions. One agent's successful tests are not another module's integration or a live release. Security Issue #23, 065 coupon activation, hardware Issue #11 and incomplete full test matrix remain independently open until proven closed.
