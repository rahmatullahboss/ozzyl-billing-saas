# Agent6 → A00 / Agent09L / Agent5 — V1-230 real G11/G16 integration defect

**Date:** 2026-11-27 (BD)
**Original task:** 4d08e777 (Agent6 full V1 migration packet).
**Status:** A real cross-module defect was reproduced on an unmodified provisional 230 schema. A least-privilege corrective SQL passed actual independent disposable G16 and G11 tests. **NOT ADMITTED**, not production SQL.

## 1. Real failure before proposed fix

Command:

    AGENT6_G16_230_FULL_RETURN_QA=YES NODE_ENV=test node scripts/agent6-v1-230-auth-g16-full-returns-qa.mjs

The canonical migrator applied exactly 230 numbered SQL entries in disposable PostgreSQL18. Original authenticated Agent A sealed/loose real business suite passed the first 7 checks. Then a paid original tracked order return attempted to mark the invoice REFUNDED. The INITIALLY DEFERRED G11 invoice-status trigger called g11_loyalty_closed_invoice_guard(), which read public.g11_points_events using the restricted G16 refund writer's permissions; PostgreSQL returned **42501 permission denied**. The real Fastify return endpoint failed **HTTP 500**. This is an integration bug, not an unrelated fixture failure. No production database was touched; Docker cleanup passed.

The original G11 source grants SELECT to generic ozzyl_app but does not make the trigger independent of the restricted G16 financial writer. It must not be repaired by broadly granting G16 or refund roles permission to read private loyalty events.

## 2. Review-only additive SQL source

File: docs/coordination/tasks/AGENT6-G11-CLOSED-INVOICE-LEAST-PRIVILEGE-REVIEW-20261127.sql

**SHA256:** 792a9a3451e8e67171bddf69063601a3e792fb2ed76f216695e60b35a583845e

- Creates dedicated NOLOGIN, NOINHERIT, NOSUPERUSER, NOBYPASSRLS role ozzyl_g11_invoice_close_guard with zero role memberships and no public schema CREATE.
- Grants only SELECT of shop_id, source_invoice_id, kind, id, customer_id and source_event_id in g11_points_events. No SELECT on the full table, event mutation, payout, or generic G16 privilege.
- Replaces only the G11 closed-invoice trigger FUNCTION with SECURITY DEFINER, fixed search_path and restricted owner; keeps original EARN/REFERRAL/REDEEM reversal proof, error G11_LOYALTY_CLOSED_WITHOUT_FULL_REVERSAL, and deferred trigger intact.
- Explicit tenant app.shop_id check prevents wrong-shop/absent settings from silently skipping immutable events under FORCE RLS.
- Source/role/RLS preflight, narrow ACL/definer postflight and generic app direct execution denial.
- Stored outside sql/candidates so that the *original exact 26-path whole-source inventory* does not silently become 27. A00 may review it as a single new forward successor. Proposed next number 245 is NOT reserved; do not change existing original 87 or provisional 237–244 source hashes.

## 3. After-fix genuine disposable acceptance

**G16 command:**

    AGENT6_G16_230_FULL_RETURN_QA=YES AGENT6_G11_G16_RESTRICTED_FIX_QA=YES NODE_ENV=test node scripts/agent6-v1-230-auth-g16-full-returns-qa.mjs

**Actual: AGENT6_G16_FULL_230_AUTHENTICATED_SEALED_LOOSE_RETURNS_PASS — 11/11.**

Original authenticated purchase GRN, serial custody, paid sealed full return, mixed sealed+loose full return, invalid physical evidence/pack denial, concurrent original sale, idempotency replay, original stock/return-linked serial event checks. Canonical 230 manifest used unchanged; the SQL was applied ONLY after the 230 local QA migrations. Database cleanup PASS.

**G11 command:**

    AGENT6_V1_AUTH_230_QA=YES AGENT6_G11_G16_RESTRICTED_FIX_QA=YES NODE_ENV=test node scripts/agent6-v1-230-auth-g11-qa.mjs

**Actual: AGENT6_V1_230_AUTHENTICATED_FASTIFY_G11_PASS — 27/27.**

Original G11 two-shop loyalty/coupon, refund/void exactly-once point reversal and its **negative** deferred-guard closure when the loyalty feature flag is OFF, plus canonical stock/payment, scoped permissions, consent. Disposable PostgreSQL/Mailpit cleaned. No actual provider/SMS.

**Contract command:**

    node --test tests/agent6-complete-v1-migration-coverage.test.mjs

**Actual: 7/7 PASS.** Original 87 historical and 143 QA forward; exact 26 omissions; new SQL pinned but not in 230 manifest.

Prior affected evidence: genuine G12 on full 230 authenticated suite 18/18 PASS; full PostgreSQL18 rollback/replay/restore PASS; seven custody/COGS alternatives require semantic owner signoff despite actual combined partial-line constraint trigger presence.

## 4. Required A00 / owner actions

Agent09L: independently review the new dedicated G11 guard role, FORCE RLS, least-privilege SELECT columns, tenant mismatch fail-close, original points compensation and potential admin/system invoice-close contexts. Confirm additional negative security testing before authorization.

A00: review the new SQL as an additive forward successor only if required, reserve a collision-free number based on every installation, integrate affected QA and source, and rerun G11 + G16 on exact combined SHA. Neither an unnumbered file nor local PASS authorizes production SQL.

Agent3: original finance successor 236 warranty claim/refund method ambiguity still requires the same positive+negative transaction tests, untouched by this cross-module fix.

G16/serial/pharmacy: original sealed/full/partial return and seven omitted custody/COGS alternatives still require complete semantic business signoff. Catalog guard presence alone is not equivalence certification.

Agent5: independently certify the exact final frozen candidate only after A00 integration. Real hardware/signing, full installation-history and recovery/operator approvals remain separate.

**No main merge, no live SQL, no deployment, no SMS activation.**
