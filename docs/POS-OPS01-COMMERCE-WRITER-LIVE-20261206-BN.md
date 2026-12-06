# OPS-01 — restricted Commerce writer LIVE (2026-12-06)

**Status:** Owner Settings runtime and restricted writer connection LIVE. G07/G08 operator eligibility and persisted opt-in remain OFF; no pilot merchant chosen or activated. Source base `6b87c6bacdb49e0add809664f6fd7d5c1ffbb111`; ops script `7422784782161a709d2385b349aa1917728e8e3c`. Existing Production GL05AA image `a9bbc9a02f3c7d514a0566f809fb18321af572ab` retained, all 262 immutable migration checksums verified. Prior [SQL275 admission](POS-OPS01-SQL275-PRODUCTION-ADMISSION-20261206-BN.md) and [local Owner Settings QA](POS-OPS01-G07G08-OWNER-SETTINGS-SQL275-20261206-BN.md) reused.

| Verified on pcare | Result |
|---|---|
| Preflight, existing restricted group | PASS; no direct business-table privileges, exactly two restricted settings commands, ordinary app excluded |
| Separate login | `ozzyl_commerce_capability_login` provisioned; existing group only, INHERIT TRUE / SET FALSE / ADMIN FALSE; no privileged role flags |
| Credential custody | 0600 separate server-only file, unique random secret, SCRAM verifier; no secret output or source commit |
| Actual PostgreSQL login from app network | PASS; synthetic mismatched shop command rejected 42501 in read-only transaction |
| Restore-role coverage | Canonical and scheduled scripts updated with inert NOLOGIN placeholder; parity PASS (29 live roles, 27 placeholders, 0 missing), exact source match |
| Compose preflight | PASS, existing 60 overlays retained, only new writer environment connection |
| Guarded app-only rollout | `OPS01_COMMERCE_WRITER_LIVE_PASS`; same image, original PostgreSQL container, 262 receipts, storefront parity, G07/G08 OFF |
| Independent live verification | `OPS01_COMMERCE_WRITER_LIVE_VERIFY_PASS`; actual login through configured runtime environment, denied synthetic cross-shop command |
| Read-only OPS07 probe | `G07_G08_PRODUCTION_DISABLED_CONFIRMED`; health 200, anonymous catalog/settings denied 401, module routes 404, FORCE RLS true, flags unset |

The canonical overlay `ops/releases/ops01-commerce-writer.yml` refers to a persistent protected server-side env file. No raw URL/password is in GitHub or logs. Existing scheduled backup/restore evidence was reused; no new backup or restore triggered. The shared writer authorizes both existing Commerce and inventory settings commands, not stock, money, direct tenant table access or provider certification. No existing SQL was edited. No shop preference changed; positive authenticated merchant Settings/activation E2E not yet performed.

Repeatable read-only verification: `node --experimental-transform-types scripts/ops01-commerce-writer-live.mjs --verify` against the pinned live image. Do not repeat provisioning or rotate credentials silently. A later image may require a reviewed source pin update, not a duplicate login.

**Next:** choose verified pilot shop UUID(s), paired Vite and API switches, bounded allowlists, explicit Owner opt-in, authenticated Owner/Cashier/foreign-shop negative and positive G07/G08 E2E. Physical/native verification remains separate. [Issue #28](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/28) remains open.
