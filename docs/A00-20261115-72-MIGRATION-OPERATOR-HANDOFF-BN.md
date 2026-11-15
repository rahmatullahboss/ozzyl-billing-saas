# Ozzyl Billing — A00 72-file integrated source: operator release handoff (15 Nov 2026)

## Integration identity and change
- A00 reviewed local runtime after collision-free non-force reconciliation: `ba29f37d6b8429d68d43b21cecdbd7f0338c1d6b` (merge candidate, before final evidence/docs commit). Concurrent Auth Agent advanced the same integration branch to `e6ba1c0`; A00 preserved and merged its canonical forward-only Auth `086_auth_session_delete_lockdown.sql`. The temporary independent 086 candidate was dropped to avoid duplicate releases.
- **Registered source:** exactly 72 migrations. Immutable historical 001–085 filenames and checksums preserved; 086 is the last SQL. G12 070/G10 079 remain independently reserved/unregistered. No merge to main or live database write in this A00 turn.

## Exact-source tests newly run
- Auth 086 SQL executable parity/manifest uniqueness and safety: **2/2 PASS**.
- Auth PG18 actual effective-role matrix: **116/116 PASS** (11 positive, 105 negative) including revoked generic DELETE, dedicated Session/Control LOGIN separation and retained Control DELETE; *all in disposable PostgreSQL*.
- Auth authenticated Fastify/PG18 browser/login/logout cross-tenant, session/CSRF/security: `AGENT12_AUTH_P0_PROD_EQUIVALENT_PG18_PASS` on exact clean merge source `ba29f37d6b8429d68d43b21cecdbd7f0338c1d6b`, 72 canonical files. No live sessions changed.
- G20/CP88 new source/namespace, replay and privileged recovery policy **15/15 PASS** (includes 2 Auth 086 candidate tests).
- Real isolated two-shop Storefront/Courier/Custom Domain Fastify/PostgreSQL integration: **5/5 PASS**, 72 migrations applied and 0/72 applied on replay, test-only dedicated Domain Control login.
- TypeScript and production React/Vite/Fastify build PASS; preexisting nonblocking bundle size warning.
- Reused earlier exact `884c456` six-shard regression: 942 PASS / 0 FAIL / 16 SKIP, *not* rerun or presented as exact-current-SHA testing.

## Live metadata rechecked, NO mutations
- Production live read-only migration ledger at **2026-11-15 00:19:55 UTC**: **62** entries (Coupon 065 then already deployed Barcode 080), immutable SHA256 parity PASS. Source has 72 → **10 pending forward-only files** 066–069, 081–086; 080 is not re-applied.
- Production backup cron read-only: scheduled source `57645113c744ac5e1064f43050fcb74363224ccb` and recovery script hashes match the reviewed source; 14-Nov paired DB+media success receipt 15:02:34 UTC. The V2 metadata-only receipt checks matching exact R2 object IDs/digest fields, but this checkout has NOT independently performed new R2 GET/decrypt/physical-media restore against this 72-file candidate.
- **Auth credentials correction:** an authorized non-CI Agent12 report separately found distinct live `ozzyl_app`, `ozzyl_auth_session_login`, `ozzyl_auth_control_login` identities with proper group separation. Our current CI-labelled connector refused its protected effective live Auth ACL audit; we did not bypass the guard. The live generic `ozzyl_app` sessions DELETE is still allowed until 086 is actually applied.
- **Custom Domain**: code-level command-only SQL privileges pass, but production `DOMAIN_CONTROL_DATABASE_URL`, Cloudflare for SaaS zone/token and CNAME target remain unconfigured. Domain feature is **OFF/fail-closed**. Those provider prerequisites block **merchant custom domain activation**, not necessarily a separately approved core POS code-only release with Domain OFF.

## Exact production GO/HOLD gates
1. **Core POS schema/runtime (62→72)** — HOLD until authorized non-CI operator independently GET/decrypt/restore-certifies current encrypted database + private WebP archive with *this 72-file migration source*: original 62-row SHA256, 10 forward, 0/72 replay, retained sessions, refunds/finance/stock fingerprint parity, FORCE RLS, effective Owner/App/Auth/Domain privilege negatives, original WebP disk SHA256 and safe app-only rollback. This CI checkout must not fake the receipt or unset its protected guard.
2. **Auth 086** — integrated source/QA complete; live release requires actual Auth Control runtime verified as deployed, approved 72-source recovery, maintenance/pilot plan, post-migration generic DELETE deny and real login/logout/revocation/two-shop smoke. Never regrant generic DELETE on rollback.
3. **Custom Domain** — keep OFF until actual merchant-owned TXT/CNAME, Cloudflare for SaaS scoped authorized zone/token, TLS/hostname proof, dedicated DB LOGIN and live acceptance; **no additional VPS**.
4. **External integrations/hardware** — Pathao/Steadfast production owner accounts, signed Android physical printer/scanner test, Marketing sender, G10/G12, settlements/payouts are separate feature-specific release gates. Keep OFF unless individually certified; do not make them prerequisites for unrelated safe-off core POS QA.
5. **Cutover** — after the above relevant gates, approve exact SHA and production operator, apply transactional migrations only once, deploy healthy app, verify session/finance/stock/storefront public+owner routes, active existing cash drawer and backup cron, and record exact real live SHA with app-only failback. Do not infer main merge or Docker deploy from a GitHub push.

## Availability
Current CodexPro project tool reports `CI` for protected Auth audit, and two checked Remote Desktop Commander links have only OFFLINE devices. A00 cannot claim operator-only recovery or privileged prod migration through those connections. Hand off the exact source and required evidence to the already-authorized Agent13 non-CI operator, or connect an authorized operator session; do not bypass controls.

**Verdict:** A00 source integration/finishing PASS, 72-source live deployment **HOLD** due to exact-source independent recovery/privileged operator approval. No live migration, DB/R2/cron, credential, Docker, Cloudflare, courier booking, money or marketing action done by this turn.
