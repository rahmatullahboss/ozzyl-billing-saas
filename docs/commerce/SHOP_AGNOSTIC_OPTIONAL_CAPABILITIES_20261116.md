# Reusable Shop Commerce Capabilities — A00 Architecture / Release Contract

Date: 2026-11-16
Repository: `rahmatullahboss/ozzyl-billing-saas`
Scope: shared POS and Capacitor Android, not a separate electronics application.

## Outcome and boundaries

Installments, serial/IMEI tracking, warranties, secure digital invoices and
transactional SMS are **generic optional commerce capabilities**. A grocery,
hardware, mobile, appliance, electronics, furniture, bicycle, machinery or
other merchant may use any subset. A shop sector is never a permission rule.

`shared/commerce-capability-policy.ts` is the single public capability catalog.
The registry documents canonical invoice/payment/stock/delivery/refund authority.
Neither the registry nor a capability is a new financial writer.

| Capability | Opt-in granularity | Original writer | Legacy deployment switch |
| --- | --- | --- | --- |
| Installments | shop deployment + individual invoice agreement | existing invoice and collection | `OZZYL_SHOWROOM_EMI_ENABLED=true` |
| Serial / IMEI | shop deployment + per-product serial profile | existing supplier GRN, invoice, delivery, refund | `OZZYL_ELECTRONICS_SERIAL_ENABLED=1` |
| Warranty / claims | per-product terms, verified original unit where available | existing invoice, delivery and claim audit | existing warranty permissions |
| Digital invoice | shop deployment + explicitly issued individual invoice capability | original invoice and payment history (read-only public view) | `OZZYL_CUSTOMER_INVOICE_ENABLED=true` |
| Transactional SMS | shop deployment + owner account settings, verified recipient consent and provider | existing checkout / collection outbox, not G11 marketing | `OZZYL_POS_SMS_OUTBOX_ENABLED=true` |

The old environment variable names, route paths, SQL table names and historic
invoice snapshots are **intentionally stable**. Do not rename them for branding.
Presentation labels must remain neutral (e.g. Store warranty, not Showroom).

## Four independent gates — never confuse them

1. **Deployment available:** legacy server/Web flags are exact, OFF by default.
   `SERIAL_TRACKING` uses literal `1`, not `true`; other live flags use
   literal `true`. Web flags never authorize a server mutation.
2. **Shop/product opted in:** owner/member authorization and active subscription;
   per-invoice installment creation; per-product serial/warranty selection;
   per-invoice invoice-link issuance; SMS shop settings and consent. A
   global env flag never proves authorization for an arbitrary shop.
3. **Infrastructure certified:** additive schema checksum/migration ledger,
   FORCE RLS, restricted writer credentials, source/audit proof, actual
   idempotency and backup/restore.
4. **External provider/device certified when applicable:** approved SMS sender,
   verified signed callbacks, Unicode price/segment caps; real Android scanner,
   printer and sharing tests. Absent evidence must fail closed.

`commerceCapabilityReady()` is a testable pure gate requiring positive
shopOptedIn, deployment, schema and authorization evidence, plus independent
providerCertified for SMS. **It is not yet a per-shop entitlement database
service.** Existing routes retain their domain-specific owner/product/account
checks; A00 must review each actual writer and UI before activating a module.
Do NOT imply that the registry alone grants or enforces per-shop entitlements.

## Canonical authority and lifecycle

- One invoice and stock ledger, one source purchase GRN; a serial record is a
  sidecar attached to the same purchase/sale/handover/return transaction.
- Installments reconcile the original/current posted invoice and immutable
  schedule/revision history. No second receivable and no fabricated deposit.
- Digital invoice is token-hash based, read-only, no-store and no-referrer.
  Issuing another legitimate link must not silently revoke already sent valid
  links; revocation/expiry are explicit and audited.
- SMS is durable outbox-only after canonical commit. A transport timeout is
  UNKNOWN_ACCEPTANCE rather than proof of failure. Never re-send blindly.
  Transactional consent must not be inferred from G11 marketing consent.
- Per-shop isolation: every read/write, audit, public token, serial, plan,
  warranty and notification must be bound to the same shop_id and current role.
- Historical sale/return/receipt data and numbered SQL checksums are immutable.

## Existing release-candidate evidence and remaining gates

The independent release worktree's source `3e277c3b` staged EMI full-shop
aggregation, serial/IMEI, invoice shares, transactional SMS and E06 QA.
A separate operator worktree has uncommitted additions numbered 089–091;
**this capability branch does not copy, overwrite, register or deploy them.**
Its new shared policy and generic labels are additive, opt-in and source-only.

Prior release evidence noted: isolated PG18 migrated and replayed 77 scripts;
real Chromium/PG18 E06 11/11 scenarios incl. 1,002 plans; full suite reported
953 PASS / 5 FAIL / 54 SKIP. Those are **agent handoff results**, not
re-certified by the present branch. The five failing tests, Android hardware,
actual SMS gateway/sender/callback cost verification, production backup and
restore, serial G10 exchange, and end-to-end tenant/browser acceptance remain
release gates. A00 cannot declare GO until tested on one final exact SHA.

## Mandatory future A00 work

1. Review any actively edited release worktree first; preserve all unpublished
   changes. Reconcile the cross-shop branch with the *committed* release head.
2. Implement/persist a first-class per-shop capability enrollment policy only
   with a separately reviewed forward-only schema, transaction-local owner
   authorization, audit, cross-shop FORCE RLS and denial tests. Do not invent
   a shop-type discriminator or auto-enable all modules merely because an env
   flag is set. The existing per-product/per-invoice opt-in semantics remain.
3. Check no collision among Electronics 087–091, MUS 087–094, G12 070,
   G11 Campaign M3/M4/M5, Pharmacy post-094, G10 and G13 candidate
   migrations. Some number ranges overlap across *unmerged* branches.
4. Run the full PostgreSQL 18 migration replay, financial reconciliation and
   full 1,000–2,000+ plan report on the final integrated SHA.
5. Validate real Web/Android workflows, scanner/printer/Unicode receipt,
   signed delivery callback and per-merchant feature enablement under both
   OWNER and CASHIER permissions.
6. Production rollout requires recent backups, independently tested restore,
   rollback, operator approval and explicit release authorization. Keep all
   new financial/provider flags disabled until then.

## Follow-up exact-source regression (A00 review)

- New capability registry and associated EMI, serial, SMS, invoice focused tests:
  50/50 PASS; Chromium Serial 3/3, EMI Customer 3/3, Digital Invoice 3/3 PASS.
- Three obsolete migration-count failures were corrected without altering SQL:
  source tests now pin the historical 72-file prefix, accept ONLY a named
  reviewable 087–091 suffix, and reject any unknown/reordered migration.
  F6 QA runner policy 2/2 PASS, real isolated RI03 PG18 1/1 PASS and
  real isolated G11 M2 PG18 1/1 PASS. Old historical SQL stayed unchanged.
- The default local full test suite still reports five environment/security
  failures: Auth Control restricted writer not provisioned for 3 signup/
  membership suites, a customer QA fixture lacks migration 034
  `walk_in_full_paid_enabled`, and a legacy Order Credit suite assumes a
  PostgreSQL process on localhost port 55502. **No security guard was
  weakened and no test was converted to a false PASS**.
- The existing isolated restricted-role QA runner completed native shard 1/6
  on a fresh database: 236 PASS, 0 FAIL, 4 SKIP, migration replay and
  read-only restore checks PASS. A second shard attempt ended with a tool
  execution timeout; its PASS/FAIL and cleanup could not be independently
  certified, so it is **UNVERIFIED**, not a GO claim. Rerun in a reliable
  operator environment before release.

**Current disposition: architecture source candidate only; NOT an
authorization to deploy or turn on a provider.**
