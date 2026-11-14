# Ozzyl Billing — A00 71-migration integration finishing QA and release HOLD
**Date:** 2026-11-14 (Asia/Dhaka). **Scope:** isolated source QA only; production remains unchanged.

## Exact reviewed source and ancestry
- A00 integrated runtime/source: `884c456e1ac5448440fd8509a5ca2b5585af023f`, branch `integration/a00-feature-followup-review-20261114`.
- A00 source includes non-force integration of Courier PR #33 at `221e823c6f9d362b67ba1db1f7c5f49b405ff7e9`, Smart Pack 081, existing canonical historical ledger and exact proposed Courier 082–085 namespace.
- Canonical reviewed source now contains 71 SQL migration filenames. Current live history last *independently observed by previous read-only audit*: 62 records (original 001–065 through Coupon 065, then out-of-order Barcode 080). Proposed catch-up is 9 SQL (066–069 and 081–085), never applied live.
- Original G20 approved non-CI operator checkout is separately pinned to `92ce2539626fcca596b761c3defd4221152a73d0`. This 71-source is NOT an approved substitute.

## Newly executed full six-shard regression on exact 884c456 runtime source
Disposable loopback PostgreSQL 18 per shard, independently created and removed by the canonical retail QA runner. Each shard applied 71 migrations and verified an idempotent zero-apply replay, plus a local repeatable-read snapshot with 31 tables and 25 FORCE-RLS definitions. **These local snapshots explicitly do NOT verify privileged production ACL restoration or physical private R2 bytes.**

| Shard | Total | PASS | FAIL | SKIP |
|---|---:|---:|---:|---:|
| 1 | 200 | 196 | 0 | 4 |
| 2 | 175 | 174 | 0 | 1 |
| 3 | 121 | 120 | 0 | 1 |
| 4 | 153 | 150 | 0 | 3 |
| 5 | 135 | 132 | 0 | 3 |
| 6 | 174 | 170 | 0 | 4 |
| **Total** | **958** | **942** | **0** | **16** |

No claim that conditional SKIP tests passed. Earlier exact 67-source full regression 929 PASS / 16 SKIP remains historical evidence, not substituted for this new 71-source run.

## Additional source-matched focused evidence
- A00 CP88/G20 recovery/lineage: 25/25 PASS; F6/Coupon/Smart Pack source tests: 20/20 PASS; Courier policy/manifest: PASS.
- Genuine disposable local PG18 storefront/Fastify: 71 apply, 0 apply/71 skip replay, authenticated two-shop storefront 5/5 PASS.
- Independently simulated live migration order 62→71: original checksum/date preserved, forged 080 SHA-256 refused before DDL, 9 applied, 0 replay, stock and FORCE RLS preserved. This uses synthetic initial data, **not a restored production archive**.
- Isolated Agent 12 session ACL/auth browser and actual restricted PostgreSQL login test on exact source: `AGENT12_AUTH_P0_PROD_EQUIVALENT_PG18_PASS`; 52 cases (20 positive, 32 negative), 9 generic-role escalation attempts denied, existing committed sessions preserved, replay 0/71. QA-only unnumbered Auth SQL executed ONLY on ephemeral Docker PG18; NOT applied to live database. `realGoogleTokenCertified=false`, `liveRoleGrantsCertified=false`.
- Public Storefront mobile browser smoke PASS and Playwright desktop/mobile 2/2 PASS. Physical courier account, Cloudflare edge TLS, Android printer/scanner and signed package NOT tested.
- TypeScript typecheck and React/Vite/Fastify builds PASS on 884c456. Source does have a nonblocking large web JS chunk warning.
- Existing A13 true physical TCP COMMIT-ACK loss QA NOT run: it intentionally prohibits this CI environment. Earlier ACK-loss simulation is not physical socket-loss proof.

## Release-critical HOLD
1. **P0**: SQL 083 directly grants generic `ozzyl_app` write authority to globally routed `shops.storefront_active_hostname` and tenant domain verification/edge/TLS fields. Local read-only A00 audit deliberately yields `A00_CUSTOM_DOMAIN_PRIVILEGE_HOLD`/exit 2 (2/2 policy tests PASS). Assigned to Courier Domain Control implementation agent. Keep proposed 082–085 SQL unapproved until least-privileged restricted writer + effective SQL deny proof is integrated.
2. **G20 backup**: last observed paired encrypted DB + private media successful marker `2026-11-13T03:25:01.465Z`; freshness audit `STALE_OR_NOT_PROVEN`. No new authorized non-CI operator independently restored real private R2 archives; no verified cron cutover, actual recovery RPO/RTO or safe failback. Never unset CI or fake operator approval.
3. **Auth production**: local 52-case certification PASS is not live production effective-privilege approval; generic live session DELETE revocation remains pending. Agent 12's authorized effective-role proof and forward-only ACL approval required.
4. **Merchant live/UAT**: no live Pathao/Steadfast credentials, Cloudflare DNS/TLS, signed Android/hardware printer/label/scanner confirmation. No provider activation.
5. **Financing/gated features**: G10/G12, Marketing sending, Loyalty posting and live courier auto-book remain OFF. Only separately approved scope may be enabled after genuine proofs.

## A00 handoff boundary
- A00 owns combined source integration, minimal relevant regression, code review, bug fixes, source SHA/SQL namespace checks and final GO/HOLD decision.
- Courier implementation agent owns P0 Domain Control least-privilege design and two-shop effective role tests. No blind PR merging.
- Authorized non-CI Agent13 operator owns genuine encrypted production DB + private media R2 recovery, fresh moving-time receipt, real socket fault/RPO/RTO and single scheduled cron cutover on approved original source.
- Agent12 owns independently certified production-equivalent / authorized effective privileges and Auth ACL change approval.
- **Current verdict:** source QA PASS; production release **HOLD**. No production DB, backup, cron, R2, messaging, provider, money or application deployment write executed as part of this certificate.
