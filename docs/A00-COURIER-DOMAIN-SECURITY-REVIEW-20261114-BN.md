# A00 Courier/Domain source integration review — 2026-11-14

**Status: CODE INTEGRATION CANDIDATE; PRODUCTION HOLD.** Original PR #33 source `221e823c6f9d362b67ba1db1f7c5f49b405ff7e9` was merged without force into the isolated A00 finishing worktree, based on `57e439169ef82353c3b51758bb65c5d62555f692`. Do not substitute this review tree for the previously approved original `92ce253...` G20 recovery operator checkout.

## A00 finishing completed
- Resolved stale 67→71 migration-source/recovery/CP88 lineage errors while maintaining an exact pinned 040–085 ordered namespace, all historical SQL bytes and original 62-row 065-then-080 checksum prerequisite. No arbitrary appended or substituted SQL accepted.
- Reconciled G20 policy exact 62→71 (9 missing) and replay 0/71; prior 62→67 guard was deliberately not bypassed but updated for this new reviewed source; no independent real archive was produced.
- Focused CP88/G20 safety: 25/25 PASS. Additional F6/Coupon/Smart Pack/manifest 20/20 PASS after fixture/runner reconciliation. Courier unit tests 22/22 PASS; independent isolated PostgreSQL 18 storefront API 5/5 PASS with 71 apply + 0 replay; actual observed-order synthetic 62→71 9 apply + 0 replay PASS; TypeScript and React/Fastify build PASS. Existing 67-file A00 full six-shard 929 PASS / 16 SKIP evidence is for the earlier runtime, **not** a fresh 71-file full regression.
- The production app, live SQL, R2, cron and external providers were not changed.

## P0 security finding — return to Courier implementation owner

Migration `083_storefront_custom_domains.sql` currently executes:
1. `GRANT UPDATE(storefront_active_hostname) ON shops TO ozzyl_app`; `shops` is global and this mirror is used by the public host router.
2. `GRANT UPDATE(status,cloudflare_hostname_id,ssl_status,verified_at,activated_at,...) ON storefront_custom_domains TO ozzyl_app`; although the table uses FORCE RLS, ordinary app SQL can forge verification/edge status inside an allowed shop.

A compromised/overprivileged generic app credential could publish or forge a hostname without authoritative Cloudflare/DNS/TLS evidence. **Do not ship this authorization model.** A00 adds `scripts/a00-audit-custom-domain-privilege.mjs` to surface a fail-closed source review result, not a fix for actual privileges.

**Required agent implementation:** use dedicated least-privileged, separately authenticated domain-control writer or equivalently secure trusted command interface; generic `ozzyl_app` must be unable to UPDATE the public hostname mirror or domain-control evidence. Separate domain activation from ordinary tenant SQL and recheck authenticated Owner, tenant, current membership/subscription and exact DNS/TLS/Cloudflare proof with locked state transitions. Prevent forge by direct SQL, altered session tenant variables, stale replay and cross-shop domain takeover. Use existing Auth writer and Finance patterns for authority, without a parallel billing ledger. Add real PostgreSQL privilege positive/negative tests demonstrating `ozzyl_app` denied direct updates and trusted domain writer permitted only validated scoped commands. Preserve historical 001–081 SQL checksums. 082–085 remain proposed/unapplied and may be reviewed forward-only; never rewrite any already-applied production migration. No real provider/edge calls until approved.

## Other operational HOLD
- Current backup cron still points to old Auth064 release checkout per most recent available read-only evidence; no new independently verified encrypted production DB + private-WebP R2 recovery receipt from an authorized clean non-CI operator.
- Auth ACL actual effective production role/session DELETE revocation signoff still pending.
- Physical merchant Pathao/Steadfast, Cloudflare DNS/TLS and Android/scanner/printer UAT not certified.
- No production merge/migration/deploy or G10/G12/payment/provider activation until actual A00 GO. Reuse previous valid QA for unchanged code; use targeted tests on changed surfaces.
