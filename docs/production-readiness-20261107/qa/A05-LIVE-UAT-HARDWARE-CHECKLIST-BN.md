# Agent 05 — Safe authenticated Live UAT and physical hardware acceptance checklist
**Project:** Ozzyl Billing SaaS  **Environment:** https://billing.ozzyl.com  **Owner:** Agent 05 + authorized shop operator  **Status:** NOT EXECUTED / EVIDENCE REQUIRED
**Safety:** No real merchant transaction, money, inventory, or record may be created/modified for QA. No direct DELETE or background live seed. Public read-only smoke is safe. The test-shop flow below requires prior explicit approval of a **dedicated isolated test shop** and operator credentials; do not place credentials in logs or repo.

## Preflight (read-only)
- Record current local/remote `main` SHA, running Docker image digest, UTC/Bangladesh timestamp, app/PG health, previous encrypted R2 backup/restore and host free space. Identify Cloudflare challenge vs app outage.
- Confirm test shop is synthetic, isolated, approved, with **zero production merchant data**, separate Owner and Cashier authorized accounts and independent permissions. Record the approval and shop ID privately, not this document.
- Capture before QA accounting invariants: invoice count, payments, refund event sum, customer dues, product on-hand/reserved/delivered, audit counts **in that approved test shop only**. Never read other merchant contents.

## Human/browser UAT (only on approved test shop)
1. Owner login, customer create/search with mandatory name/mobile, optional address; Cashier denied Owner finance/cost.
2. One normal fully-paid and immediately handed-over synthetic bill; save, print/reprint; one invoice/payment/stock effect. Record screen clicks, latency and idempotency retry. No real cash/card/bKash processing.
3. Synthetic tracked bill with zero/partial advance and later partial payment/delivery. Confirm received amount, due, reserved/on-hand/available/handed-over counts and timeline/receipt.
4. Synthetic normal refund; verify reason/audit/exact amount and once-only return. **Paid/partial tracked returns only once verified implemented**; ensure unsafe edges explicitly disabled in UI.
5. Owner Expense add/partial payment in test shop, report/CSV/dated cashflow reconciliation. Cashier must be denied all Owner summaries, cost, history and expense routes.
6. Session logout/revocation, foreign-shop ID probing without leakage. Before/after fingerprints and reconciliation across all events. No direct SQL deletion; synthetic financial records are immutable QA evidence.

## Physical device certification (human evidence required)
- POS58 and POS80 test print of Bengali name/line/total and cutter; test 58/80mm width and scanner barcode with physical device.
- Bluetooth (Android if supported), USB/network where used: pairing/reprint, duplicate-click safety, paper feed and cutter; capture device model/firmware, OS/browser/driver/paper size and **redacted photo** of printed receipt.
- A4 and A5 print margins, fit, wrapping, shop branding; reject truncated lines/totals, wrong cut, missing Bangla glyphs.
- Record PASS/FAIL per device and a signed operator date/time. A browser preview or simulated ESC/POS byte stream alone is NOT physical PASS.

## Operations/recovery
- Observe scheduled 03:25 UTC job run (do not equate manual run with cron), encrypted R2 DB+media object hashes and isolated re-download/decryption and database-role/RLS/financial fingerprint reconciliation.
- Verify alert-channel delivery (Test Only vs real incident); safe sandbox fault simulation only. Do not fake a shared-host outage or change live watchdog state.
- Measure real p50/p95 on representative shop/device/network from enough recorded samples; specify sample size and browser. Do not invent SLA.
- Complete signed evidence register: release SHA, run timestamp, test/shop isolation approval, test IDs, expected/actual, redacted screenshot references, hardware details, deviations and owner sign-off.

## Current agent 00 findings at initial inspection (not permanent)
- Local HTTP readiness PASS. Automated `curl` from host initially received Cloudflare challenge 403. Separate **read-only real Google Chrome (Playwright with `/usr/bin/google-chrome`)** navigation on 2026-11-07 returned public homepage **HTTP 200** (Ozzyl Billing title) and `https://billing.ozzyl.com/api/ready` **HTTP 200**, with no human verification challenge rendered. This establishes unauthenticated browser reachability, **not** authenticated owner/cashier UAT or proof on merchant devices.
- No approved dedicated live synthetic shop or authenticated Owner/Cashier UAT evidence supplied in this session.
- 2026-11-07 host read-only hardware probe: `lsusb` returned only Intel USB hubs and Dell iDRAC virtual NIC/hub; no POS58/POS80 printer or barcode scanner detected on the server. `lpstat -p` unavailable (`command not found`); `scanimage -L` timed out, so its result is **inconclusive**, not evidence of absence. A merchant device may be connected elsewhere. No connected real printer/scanner/operator evidence. These gates remain **BLOCKED**, not simulated PASS.
- Do not deploy tracked return code until fresh exact-release RC automated tests and encrypted production DB+media backup / isolated restore pass, with rollback preservation.
