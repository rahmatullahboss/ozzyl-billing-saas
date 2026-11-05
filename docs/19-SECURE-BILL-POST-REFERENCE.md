# 19 — Secure invoice posting: implementation reference
This is architecture pseudocode for future code, NOT running source.

## Request validation
- zod/schema object: lines array min 1/max e.g. 50; description trimmed 1..200 Unicode chars; quantity decimal string >0 with max scale 3; unit price integer poisha >=0 within BIGINT safe bounds; allow only CASH/MANUAL_MOBILE/MANUAL_BANK; fully-paid sum exact.
- Never trust client total, cashier ID, invoice number, shop entitlement or current date. Those are server derived.
- Reject NaN, negative, empty content, quantities beyond safety bounds, overlong lines, duplicate payment references if business rules require.
- Set max request bytes and rate limits. Validate both structured content and semantic amount invariants. Avoid overflow by decimal/bigint arithmetic.

## Handler sequence
POST /api/v1/shops/:shopId/bills
1. Validate session & CSRF and canonical shopId.
2. Authorize ACTIVE shop membership with role OWNER/CASHIER.
3. Authorize shop plan; capture authoritative server time.
4. Parse and normalize line descriptions/quantities, compute totalMinor = sum(ROUND(qty*unitPriceMinor) - discounts) with exact decimal arithmetic; enforce required fully-paid tender sum.
5. Require Idempotency-Key; compute stable hash from canonical normalized request (not arbitrary JSON key ordering).
6. BEGIN with shop-scoped RLS context on DB connection and recheck sensitive entitlement/role to avoid race.
7. Claim unique idempotency row (shop_id,action,key); concurrent duplicate should serialize by unique constraint.
8. If existing completed key: compare hash, return stored response; if mismatch reject 409. Never wait forever; retry bounded deadlocks only.
9. Lock shop's invoice counter row and allocate next number transactionally.
10. INSERT invoice snapshot, all invoice line snapshots, fully-paid payment record(s), security/audit event, idempotency response. For zero payable total, define explicit valid zero-tender policy or reject.
11. COMMIT then return 201 and link to GET receipt.
12. Browser GET receipt + window.print. Printer errors are NOT sale errors.

## Pseudocode (illustrative)
async function postBill(request, session) {
  const actor = await verifySession(session);
  const input = parseBillRequest(request.body);
  const normalized = calculateOnServer(input); // Decimal/BigInt
  return db.transaction(async (tx) => {
    await tx.setLocalShop(actor.shopId);
    await tx.assertMembershipRole(actor.userId, ['OWNER','CASHIER']);
    await tx.assertSubscriptionActive(actor.shopId, tx.now());
    const dedupe = await tx.claimIdempotency(actor.shopId, request.key, normalized);
    if (dedupe.replayed) return dedupe.previousResponse;
    const invoiceNo = await tx.nextShopInvoiceNumber(actor.shopId);
    const bill = await tx.insertBillAndLines(actor, invoiceNo, normalized);
    await tx.insertTenderAndAudit(bill, normalized);
    return tx.finalizeIdempotency(bill);
  });
}
No external HTTP/email or printing inside the transaction. Define robust handling for duplicate contention, whole transaction retries and failed commit, not only happy-path pseudocode.

## Report query policy
getCashierToday(user, shop): validated membership, current shop-local day start/end UTC, WHERE shop_id=? AND cashier_user_id=? AND issued_at>=start AND issued_at<end. Endpoint returns only count/net/collected + limited own invoices.
getOwnerReports(user, shop, range): only OWNER, server-restricted date range, shop-scoped WHERE; paid/void calculations authoritative; no cashier fallback.

## Void design
POST /bills/:id/void requires owner, reason, Idempotency-Key, locks original invoice, checks already voided; records actor/time/void event and unique compensation. No physical deletion, no mutation of line amounts. Repeated request returns previous void result.

## Test vulnerabilities
Double submit, response lost after DB commit, direct forged role, tenant ID swap, previous-day report, all-staff report, cross-tenant invoice ID, null client total, discount overflow, expired plan, disabled employee, changed key body, printer failure, attempt to remove frontend restrictions.

Sources: https://www.postgresql.org/docs/current/transaction-iso.html ; https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
