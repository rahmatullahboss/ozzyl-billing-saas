# Issue #11 HW05 — HID Scanner Self-Test Diagnostic

**Date:** 12 November 2026 (Asia/Dhaka).
**Scope:** POS58/POS80 printer + barcode scanner hardware-test assistance, **not** a sale or device certification.

## Verified defect and fix

The previous `HardwareSelfTest` counted scans by retaining **only the last three input lengths**: `setCounts(prev=>[...prev.slice(-2),code.length])`. After a fourth or subsequent scan, its displayed scan total stopped increasing at 3. It also accepted only the **Enter** suffix even though the actual POS keyboard collector already supports **Enter or Tab** HID scanner suffixes.

The fix changes only the browser-based, non-financial diagnostic:

- Accept and consume Enter **or** Tab with non-empty input. Tab does not move focus away from scanner input.
- Keep a cumulative scan counter without the three-item cap and display the last scan length.
- Count **consecutive identical scans** for repeat-scanner diagnostics (not deduplicated sales). Keep only the prior code in transient React memory for comparison; never display, persist, log or transmit scanned content.
- Clear resets all diagnostic counters and previous-code memory.
- Update BN/EN help/labels consistently. Neither the global POS scan-to-cart logic nor product lookup, quantity, customer, stock, invoice, permission or financial state changed.
- The print-sample control remains NOT A SALE; no auto printing or receipt/cutter hardware PASS is inferred.

## Exact-source QA

`npx playwright test browser-tests/hardware-scanner-diagnostic.spec.ts --reporter=line`: **2/2 PASS** using a test-only React harness mounted onto a public local Vite page, without signup, app session, shop, API write, live device, card, bank, payment or product mutation.

Test 1 sends Enter, Tab, repeat same code, five total scans, validates the count continues beyond three, consecutive repeats and Tab focus, and resets all state. No mutating API requests observed. Test 2 opens the synthetic POS58 print window, validates its Bengali NOT-A-SALE specimen and 58 mm page CSS without printing real paper.

`node --import tsx --test tests/barcode-capture.test.ts tests/escpos-raster.test.ts tests/native-scanner-batch.test.ts`: **11/11 PASS**.
`npm run test:ops`: **18/18 PASS**.
`npm run typecheck`: PASS.
`npm run build`: PASS (React/Vite and Fastify server).

The existing signup-dependent `hardware-self-test.spec.ts` is retained unchanged and may remain gated by Auth064's public-signup containment. The new public synthetic test does **not** certify an authenticated merchant route, real hardware, actual printer cutter, 38 mm label, QR scan, physical duplicated bill, or full Issue #11 HW05 sign-off.

## Release boundary and owner testing

This is a web UI-only change. No SQL migration, Docker/compose, app server route, financial or Auth code has been modified. Source merge is not Docker deployment. If a new image is staged later, compare it against the running source, revalidate live schema, check encrypted DB+private media recovery, sign rollback window and verify image SHA before a non-destructive rollout.

**Owner HW05 test after approved live update:** Open `দোকান ও বিল ডিজাইন` → `প্রিন্টার ও বারকোড স্ক্যানার পরীক্ষা`; focus the input and scan the same synthetic barcode twice using the actual HID device (Enter or Tab suffix), then scan at least three distinct test barcodes. Expect total = 5, consecutive repeats = 1, last length correct, and clear resetting both values. Repeat scan on a real billing counter must still be tested **separately** against an approved test product to certify intended quantity/stock behavior. Document brand/model, connection mode, Bangladesh timestamp, expected/observed UI and witness. Do not use real customer QR or sensitive codes in evidence.

**Status:** Software QA PASS; real physical HW01–HW06 / CASH01–CASH04 / SUP01–SUP03 / SEC01 merchant witness remains OPEN.
