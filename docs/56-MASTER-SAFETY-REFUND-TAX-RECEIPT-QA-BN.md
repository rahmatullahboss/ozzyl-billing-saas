# Ozzyl Billing — Master RC Safety Patch and Independent Reproduction

**Date:** 2026-11-06
**Source reviewed:** `c9fc3ae` (ancestor of `origin/main` `347a69a`)
**Patch branch:** `fix/master-rc-refund-receipt-20261106`
**Deployment:** NOT performed by this branch. Production currently has Orders routes and schema 023; verify exact deployed image anew before hotfix rollout.

## Independently reproduced production-code release blockers

1. **Retail refund path did not check `tracked_order`.** Fully prepaid but not delivered tracked orders can have outstanding stock reservations; the generic Retail refund only reverses physical SALE movements. Added synthetic native PostgreSQL test for full-payment+pending pickup. On unpatched code the receipt erroneously returned `refundAllowed:true`; test failed. **Corrected**: the refund transaction under invoice lock fails with 409 `TRACKED_ORDER_REFUND_NOT_SUPPORTED`. The receipt API also hides the action. Test verifies invoice still POSTED, amount unchanged, original stock=2/reserved=1 and zero refund records.
2. **Tax-on special credit memo silently untaxed.** Added transaction-local `readTaxPolicy(tx,shop,true)` (default row materialization plus `FOR SHARE` lock) in order posting. Enabled policy now fails closed with 409 `TRACKED_ORDER_TAX_UNSUPPORTED` and no created invoice. QA test verifies this. Ordinary Retail tax-on QA and retail refund behavior remain as before.
3. **Canceled unpaid memos counted as dues/delivery pending.** `VOIDED` special memo now has `dueMinor:0`; active payment/delivery filters only return POSTED. Unfiltered order history and original historical gross invoice total remain available.
4. **Historical receipt safety.** Payment/handover print for unknown event ID is blocked instead of falling back to a normal invoice. Payment receipt calculates previous paid, this event paid, and due after *that event*. Partial handover challan includes remaining immediately after that handover (integer-thousandth quantity), not today's remaining. Canceled receipt explicitly labels cancellation. Event timestamps now use `clock_timestamp()` after row locks to preserve serialized transaction order.

## Verification of this patch (disposable PostgreSQL only)

- Real isolated PostgreSQL/API/unit: **98 PASS, 0 FAIL, 4 optional SKIP** (102 tests). New refund guard, pending reservation, tax-on rejection, canceled balances/filters, historical receipt four-case tests included.
- Chrome E2E: **6/6 PASS** (tracked advance, installments, historical print, two partial handovers, Owner/Cashier roles, Customer directory, 320/390 mobile and A5 print).
- `npm run typecheck` PASS, `npm run build` PASS, `npm run test:ops` **4/4 PASS**, `npm audit --omit=dev --audit-level=high` **0 vulnerabilities**.
- Existing production archive dated **2026-11-06T15:34:24Z** was downloaded from private R2 and independently verified at SHA256 `d914870d9528d57bd447dbbe12bbbb8847f1036483667fc596d4d9f69f52f50d`. The candidate's additive migrations were applied twice on an isolated restored DB copy, **16 baseline metrics unchanged**, **19 FORCE-RLS tables**, **two-tenant least-privilege probe PASS**. This is evidence for schema compatibility; no live database mutation.
- Read-only production observation before hotfix: app `/api/ready` 200; unauthenticated Orders/Customer routes return 401; `schema_migrations` and `invoice_handovers` exist; current active tracked orders counted **0**. Docker API compiled hash matches then-current master build. Compiled production bundle did not contain either new 409 guard string. **Live-code exposure was therefore confirmed**; do not claim this patch already deployed.

## Release boundaries

- This is a **security correction to the existing master release**, not a new accounting architecture or payment refund implementation. Fully/partially paid tracked returns/refunds still require a dedicated atomic financial/stock policy before being enabled.
- No background worker, DO, queue, duplicate ledger, or Hono migration.
- Hardware thermal/Bluetooth UAT, a nonempty production media restore, final release-copy backup/rollback and independent exact-hotfix SHA sign-off remain separate gates. The final running image must be re-inspected after deployment for the two guard codes.
- Do not alter other agents' worktrees; integrate this small patch onto the actual current main/production candidate by tested fast-forward/cherry-pick, review and deploy only with a verified rollback point.

**Current status:** safety patch validated in isolated QA; promotion to `main`/production pending current-HEAD check and release authorization.
