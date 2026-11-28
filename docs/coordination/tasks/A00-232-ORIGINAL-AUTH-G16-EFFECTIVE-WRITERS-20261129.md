# A00 — Exact Main 232 reviewed-schema original G11 + G16 authenticated acceptance and effective-writer review

**Date:** 2026-11-29 Asia/Dhaka. **Source exact SHA tested before doc-only integration:** `a0c683b748f3ff657f1f13dbd665bc7f98659e51`. **Environment:** local isolated PostgreSQL 18, original authenticated Fastify + Mailpit / G16 synthetic business fixtures. **Live SQL:** NONE.

## Migration model / important dependency ordering

`A00-G11-OWNER-232-REVIEW-MANIFEST-20261129.json` contains 87 immutable registered + 145 **review-only** forward sources (last provisional 246). Current production has 72 original installed. Every 72→232 disposable upgrade, 160-step injected atomic rollback and selected history/restore fingerprint previously passed.

Two independent read-only automated reviewers were asked to examine the seven omitted Serial/Custody/COGS alternates and Finance/G11 source separately. These reviewers do not execute source or certify final V1; treat proposed findings as hypotheses to verify against the *last effective migration writer* and real business tests.

1. One apparent P0, derived from **step 134** `sql/candidates/serial_p0_combined_return_custody_UNNUMBERED.sql:506-519`, selects sealed-only when any pack group is present. However **step 138** `sql/candidates/serial_p0_canonical_mixed_returns_UNNUMBERED.sql:480-488` later **replaces the public original full-return function** with `g16_restore_original_mixed_full_return`. That successor selects sealed/loose serial evidence **per invoice line**, lines 363–405, including pack-group identity, exact serial count, actor/original sale evidence and conservation. It is therefore incorrect to interpret the intermediate step 134 dispatcher as the effective final behavior.
2. Reviewer noticed intermediate step 236 original partial-return selector `sql/candidates/agent6_g16_manual_partial_refund_select_successor_UNNUMBERED.sql:86-95` can select a cash/manual bank/mobile row before determining claim-bound method. This needs **whole transaction guard**, not a textual selector-only judgment. Final deferred `g16_tracked_refund_allocation_complete_guard()` from `agent6_g16_post_funding_refund_guard_forward_successor_UNNUMBERED.sql` plus step 235 guard role enforces same-XID warranty claim, rejects manual bank/mobile for claims, and requires G10 original-pair or actual funded physical cash evidence; previously executed 231 security suites include real cash-only tamper and deferred rejection. Original selector source was **not modified** solely to make its textual predicate resemble older alternative Agent3. Full independent original-security signoff remains pending.

## New exact-source authenticated 232 positive testing

Extended **test-only** wrappers of original authenticated suites with explicit `232` mode, keeping all original business assertions untouched and retaining existing `231` mode as compatibility regression.

- Initial `A00_G11_AUTH_232_QA=YES` was deliberately unsupported (exit 1) before wrapper change.
- Command:
  ```sh
  env A00_G11_AUTH_232_QA=YES NODE_ENV=test node scripts/a00-v1-231-g11-auth-qa.mjs
  ```
  **Exit 0**, `A00_G11_232_AUTHENTICATED_FASTIFY_PASS`: **27/27** actual original authenticated cases, Finance-compatible canonical invoices/payments/stock, coupon RBAC, forced RLS, local SMTP/HTTP Mailpit readiness, no external SMS provider and no production write. Disposable database and Mailpit cleanup PASS.
- Existing `A00_G11_AUTH_231_QA=YES` compatibility mode also re-tested **27/27 PASS**, no original fixture change.
- Initial `A00_G16_232_FULL_RETURN_QA=YES` deliberately unsupported (exit 1) before wrapper change.
- Command:
  ```sh
  env A00_G16_232_FULL_RETURN_QA=YES NODE_ENV=test node scripts/a00-v1-231-g16-full-returns-qa.mjs
  ```
  **Exit 0**, `A00_G16_FULL_232_AUTHENTICATED_SEALED_LOOSE_RETURNS_PASS`: **11/11 original authenticated business cases**, `sealedFullReturn:true`, `mixedSealedLooseFullReturn:true`, `originalMoneyStockAndSerialEvents:true`. Original same-XID finance/serial/stock safety, no provider or production mutation, disposable cleanup PASS.
- Original `A00_G16_231_FULL_RETURN_QA=YES` compatibility mode independently returned **11/11 PASS**.
- `env AGENT6_MIGRATOR_DISPOSABLE_QA=YES NODE_ENV=test node scripts/agent6-final-migrator-pg18-qa.mjs populated232` **exit 0**. New actual `pg_get_functiondef` readback asserts effective full-return dispatcher is the **later mixed-line writer**, with per-line sealed and loose original IDs/custody, and verifies final protected refund guard contains claim-bound MANUAL_BANK/MANUAL_MOBILE restrictions and G10 pairing. `A00_NUMBERED_232_EFFECTIVE_MIXED_RETURN_AND_REFUND_GUARD_PROVENANCE_PASS`. Still checks 160-step rollback, 72 original history, G11 scoped Owner positive/foreign denial, no changes on replay, exact restored 232 ledger and 9 historical groups. Disposable database destroyed.
- `node --check` for all three edited scripts and `git diff --check`: PASS.

**Limits:** The two independent code reviews are scoped, not an independent PostgreSQL end-to-end signing process. The full positive original 11 test covers combined sealed/loose return, but the seven other historical omitted alternates still require individual final semantic classification where their protections differ. Original full G16 warranty/Finance cash 6/6 and other 15 core cases previously passed on 231, not certified afresh as a complete final 232 V1. No feature was deferred to V2; outstanding review is explicitly a release hold. Merchant Android 10 physical scanner/BT/USB printer and signed release operator acceptance remain external prerequisites. No migration admitted, no Production deployment.
