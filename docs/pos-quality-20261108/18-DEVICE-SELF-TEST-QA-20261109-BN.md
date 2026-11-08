# Ozzyl Billing — Merchant Printer/Scanner Self-Test: Local QA
Date: 2026-11-09 (Asia/Dhaka).
**Status at this checkpoint: SOURCE QA PASS, production deployment pending exact-source release gates.**

## Problem and smallest solution
Owner/operator needed a way to attempt physical scanner and printer acceptance without issuing an invoice, recording a payment, modifying stock, logging customer PII, or creating fake "hardware approved" states.

## Added UI (only inside existing Owner → Store and Bill Design)
- A lazy-loaded section `HardwareSelfTest` beneath invoice-design settings. No new dashboard, API, table, permission, migration or scheduled process.
- **Scanner:** focus a local text input and scan a dummy barcode with Enter suffix. Pressing Enter counts a received input, clears the raw input, and displays only its character length (not the actual barcode). It cannot independently identify a physical scanner: typing and pressing Enter behaves the same. Clear button resets the counter and input. Data stays in component memory and is not persisted.
- **Printer:** a button opens a separate blank window with a **static synthetic sample** receipt including Bengali, Latin letters and numbers. Paper size follows the currently selected POS58, POS80, A5, A4 or Letter setting. The sample is clearly marked NOT A SALE; it contains no merchant name, customer, invoice, stock or real amounts. Operator clicks a second button in that window to invoke the browser print dialog. Popup-blocked scenarios show Bengali guidance. No server fetch or POST for device tests.
- Operators must inspect printed paper width, Bangla glyphs, wrapping, paper feed and cutter themselves; code does not mark physical hardware PASS. No automatic print call on opening the sample window.
- Existing billing printer settings are unchanged and the device test itself does NOT save default printer/template settings. Paper is selected in the existing setting controls; only the existing Save button persists it.

## Security & limits
- Synthetic sample document uses DOM `textContent` and hardcoded data, not arbitrary HTML, injected merchant/customer data or untrusted URI. `about:blank` popup opener reference is cleared.
- Input never sends a scanned value to API or logs it. Incoming barcode could be sensitive, so UI displays only length and clears raw text on Enter.
- A keyboard wedge, paste or manual typing can mimic a scanner; test is an **input acceptance aid**, not a device-attestation protocol.
- Browser print dialog cannot prove paper printed or device pairing. Popup, print permissions, USB/BLE protocol, driver, cutter and real merchant workflow remain operator UAT.

## Source QA evidence
- `npm run build`: PASS (TypeScript, Vite and bundled API). UI self-test JS ~6.90 kB lazy chunk + ~1.02 kB CSS; checkout initial main bundle ~504.62 kB (unchanged).
- `npx tsx scripts/verify-retail-qa.ts`: **163 PASS / 0 FAIL / 4 environment-gated SKIP**, disposable local PostgreSQL, migration twice, role/RLS and synthetic snapshot restore PASS (28 tables/22 forced RLS).
- `POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts`: PASS permissions preflight, 7 stock tests, 18 operations tests, TS/build.
- New `browser-tests/hardware-self-test.spec.ts` exercises owner signup, input+Enter and clear, separate popup static sample on POS80/POS58/A5, and asserts **0 invoice POSTs**. Test initially had locator mistakes (multiple role=status and Playwright style textContent); these were corrected without relaxing functional assertions. Rerun PASS.
- Entire test discovery suite (now 33 spec files): **17/17 isolated Chrome batches PASS, 33/33 spec files PASS**, run as 1–2, 3–4, 5–6, 7–8, 9–10, 11–12, 13–14, 15–16, 17; each group starts a random local PostgreSQL with grant/RLS preflight. No GitHub Actions or remote CI.
- No real printer, hardware scanner or merchant purchase was tested.

## Release requirements
Recheck latest `main`, preserve other agents' uncommitted `docs/visual-evidence/*`. Source must pass exact-source review, independent local tests, production encrypted R2 DB+media backup and restored-copy integrity/RLS gate. Build exact-SHA Docker image, preserve prior image, verify existing migration ledger with no new SQL, app-only deploy, verify health/anonymous access/public signup and take postdeploy encrypted backup with independent restore. If any gate fails stop, do not report live.
