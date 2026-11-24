# Agent 4 — Real React Pharmacy Checkout Form to Original G16 PG18 Acceptance

**2026-11-24 (Asia/Dhaka). Agent4 scoped QA PASS / no business-source changes / V1 production NO-GO.**

- Repository: `rahmatullahboss/ozzyl-billing-saas`.
- **Exact executed immutable A00 base:** `69dd9c38a58f0c61d811af28d75318cb5617e8bb`; subsequent A00 `4b84fda3714194fe373c1cd09ffb9956f7d29ac3` changed *only docs* in the baseline-to-head source comparison. Test-code change only: `scripts/agent4-pharmacy-real-browser-pg18-qa.ts` commit `fc02b1c7e067249e6c1ba032119b6e52e2d124a7`.
- **Purpose:** prior real Chromium acceptance created its buyer order via authenticated `page.evaluate(fetch('/api/shops/.../orders'))`, not the actual React `TrackedCheckout` form. Do not count that old acceptance as buyer checkout UI proof. This change adds a strictly optional `AGENT4_PHARMACY_CHECKOUT_FORM_QA=YES` mode to the **existing** real-browser test; the prior API-created fallback remains the default and is untouched.

## New actual user-facing path

With `AGENT4_PHARMACY_REAL_BROWSER_QA=YES`, the new mode navigates as a logged-in OWNER to original `/app/billing`, waits for existing G16 source, selects the exact original authorized sale location, chooses the original persisted pharmacy catalog product and **2 PCS** in Billing Counter, clicks the existing **Credit/Delivery** action, fills actual `TrackedCheckout` `CustomerPicker` (name + phone), selects **Due** (no payment), **Pickup Later**, and a real expected date, and presses its original React form Submit button. Chromium intercepts the real `POST /api/shops/:shop/orders`; exact body assertions verify:
- Original product ID, quantity 2, original location, original customer snapshot.
- `handoverMethod: 'PICKUP_LATER'`, expected date and `initialPayments: []` (no fabricated collection).
- Original API returned HTTP 201 and React success confirmation appeared.

Browser then visits original React Orders worklist, searches buyer, opens actual original order, clicks actual UI **handover**, verifies signed exact original pharmacy batch claim 2 → 0, stock -2, one original SALE movement; opens original partial-return dialog, chooses original return location, requires synthetic inspection, previews/executes original return and checks original Quarantine 5, saleable 0, SALE/RETURN COGS parity, historical invoice `REFUNDED`, same-idempotency-key replay and single original return row.

This is **actual React Billing Counter → React TrackedCheckout → authenticated original Fastify → PostgreSQL 18 → React handover → React return**, not a mock UI and not a new product implementation.

## Executed evidence

A clean detached worktree `/data/pos/ozzyl-agent4-69dd-checkout-browser-20261124` was created at tested A00 `69dd9c38...`, with `npm ci --no-audit --no-fund`. Disposable isolated Docker `postgres:18-alpine` on `127.0.0.1:55888/g16qa`; nothing on production, shared QA DB or real merchants.

- `env VITE_G16_BRANCH_UI_ENABLED=true npm run build` → **PASS**, Web/Vite and Fastify/API. Build had non-fatal third-party annotation/bundle-size warnings.
- `AGENT4_PHARMACY_DISPOSABLE_QA=YES AGENT4_PHARMACY_POSTING_QA=YES G16_QA_PORT=55888 node --import tsx scripts/agent4-pharmacy-reservation-compat-pg18-qa.mjs` → **PASS**: **87 original registered migrations** + original SHA-pinned **110 QA-only** candidates + original existing **five** Agent4 Pharmacy successors; ledger stayed 87.
- Applied **only original A00's** next four already staged successors, including `a00_agent3_cash_drawer_acl_successor_UNNUMBERED.sql`, and the **single** canonical `a00_pharmacy_claim_provenance_writer_successor_UNNUMBERED.sql` tenth successor (not a competing SQL). Effective original definer owned by `ozzyl_g16_pharmacy_claim_attr_writer`. **110+10 QA-only overlay PASS**, historical ledger unchanged.
- First focused actual React form + Pharmacy G16 original Fastify/PG18 `A00_COMBINED_DISPOSABLE_QA=YES AGENT_C_PHARMACY_LOSS_QA=YES AGENT_C_PHARMACY_DISPOSAL_QA=YES AGENT4_PHARMACY_POSTING_QA=YES AGENT4_PHARMACY_RETURN_QA=YES AGENT4_PHARMACY_REAL_BROWSER_QA=YES AGENT4_PHARMACY_CHECKOUT_FORM_QA=YES G16_QA_PORT=55888 node --import tsx scripts/a00-g16-pharmacy-location-http-qa.ts` → **15/15 PASS**, actual submitted React checkout and signed source handover/return.
- Full matching 32-case original Pharmacy flag group (supplier, recalled, expiry, whole-batch, FEFO, multi-unit, claim and concurrency, same actual React form) **32/32 PASS**, exit 0. Three real concurrent RESERVE-first wins and fourth *ordered* DISPATCH-first denial remain labeled accurately. This single broad suite was executed once for the new end-to-end UI risk.
- Additional body assertions for original customer, product, exact location, quantity, delivery date, Due/no money did not weaken business checks; focused retest **15/15 PASS**, prints `AGENT4_REAL_REACT_CHECKOUT_FORM_PASS`.
- `npm run typecheck` **PASS** on the final browser assertions. Published GitHub task file matched locally tested source byte-for-byte.

## Limits and release boundary

- **UI checkout is now actually exercised**, but the customer, pharmacy lot, operator approval and inspection are synthetic. It is not physical pharmacist inspection, real collection/refund/bank payout, or Android/scanner/printer device acceptance. Source-backed MANUAL_BANK refund **record** is separate from real external settlement.
- This opt-in test mode uses a local QA-only Vite build with `VITE_G16_BRANCH_UI_ENABLED=true`. No production flag was changed or activated. The old browser API-created order mode remains default, and this test does not attempt to certify both modes as current merchant production.
- It is an Agent4 **scoped test-only handoff**; not Agent5's independent final frozen-SHA certificate. A00 alone integrates the script after reviewing exact diff, runs affected last combined-SHA tests and coordinates Agent5 independent final acceptance. Do not blindly import old/divergent Pharmacy SQL or alter original 87/110 manifest.
- Pharmacy claim-forgery P0 is independently accepted at a QA-only source level in Agent5 v0.9 against exact A00 `078202fa...`, but the single canonical unnumbered successor remains **NOT_ADMITTED**. Other V1 GO blockers: ACTIVE G16 warranty physical/serial + original restricted G10 refund/credit/COGS + signed EMI in one atomic POST, installation-specific forward migration/role provenance, merchant/operator/physical devices/Android and current joined DB+private-media restore evidence.

**Disposition: actual tracked buyer React checkout gap closed in scoped synthetic Chromium/PostgreSQL 18 QA. V1 production release remains NO-GO.**
