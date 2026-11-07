# Agent 07 — Independent FORCE RLS / Authorization Security Acceptance
**Date:** 2026-11-07 (Asia/Dhaka)
**Scope:** Ozzyl Billing SaaS candidate security only; no production mutation.
**Candidate BASE_SHA:** `816afcd5124b7e63dfc08993df8a8a21c49ffd5d`
**Agent worktree:** `/data/pos/ozzyl-billing-golive-a07-20261107`
**Branch:** `qa/lean-golive-agent07-security-20261107`
**Candidate origin:** `/data/pos/ozzyl-billing-golive-rc-20261107`, not the archived Hono root.
**Final integrated RC SHA:** NOT FROZEN BY A00 YET; mandatory future recheck.

## Scope and isolation
- Read `AGENTS.md`, `README.md`, `docs/50-ENGINEERING-GUARDRAILS-BN.md`, `docs/02-ARCHITECTURE-ADR.md`, `docs/03-DATABASE-TENANCY.md`, production-readiness Master, Agent 07, quick dispatch, Agent 00, and `qa/A04-INDEPENDENT-RC-REVIEW-BN.md`.
- Worktree branch created explicitly at `816afcd`. Only A07-owned independent test and this evidence document changed. A01/A02 implementation and migration files **not edited**.
- All mutating test writes were synthetic in a **random disposable** localhost PostgreSQL database named `ozzyl_r08_qa_<random-hex>`, created and dropped by `scripts/verify-retail-qa.ts`; no shared writable QA database or merchant DB touched.
- Test runner explicitly rejects any target other than `127.0.0.1:55492`, role `ozzyl_app`/`ozzyl_owner`, expected base DB and production mode. The QA name never appears in a production connection string.
- This evidence is a *local candidate security review*, not authenticated real-merchant UAT or final integrated deployment approval.

## Executed commands (worktree cwd)
| Command | Outcome |
| --- | --- |
| `npm ci --no-audit --no-fund` | PASS, 258 packages installed in isolated worktree |
| `npm run typecheck` | PASS, TypeScript 0 errors after final fixture repair; build rechecks typecheck |
| `npx tsx scripts/verify-retail-qa.ts` | **PASS: 137 PASS / 0 FAIL / 4 SKIP / 141 tests** |
| runner-invoked `npm run db:migrate` | PASS: 21 applied, ledger entries 21 |
| runner-invoked second `npm run db:migrate` | PASS: 0 applied, 21 skipped, ledger unchanged |
| runner-invoked `npm test` | PASS: 137 PASS / 0 FAIL / 4 SKIP |
| runner-invoked `npx tsx scripts/verify-retail-restore.ts` | PASS; 28 tables, 22 FORCE-RLS, local synthetic snapshot only |
| `npm run build` | PASS (API+Vite, 0 TypeScript errors); nonblocking >500 kB JS chunk warning |
| `npm audit --omit=dev --audit-level=high` | PASS: found 0 production dependency vulnerabilities |

### Independently added A07 native PG/Fastify tests
File: `tests/agent07-security-rls.test.ts`. **6/6 nested security subtests PASS** on the candidate with actual PostgreSQL + Fastify `app.inject()`, not mocks:
1. App DB role is not superuser, cannot bypass RLS, create roles or databases. FORCE RLS enabled and forced on ten financial/tenant tables, including both new 025 tables. Runtime role can only SELECT/INSERT append-only `refund_records`, `invoice_order_returns` and `invoice_order_return_lines`, not UPDATE/DELETE. Unscoped app role reads no tenant invoices/returns; migration ledger access denied with SQLSTATE 42501.
2. Created two synthetic shops with separate Owners and a Cashier. A legitimate tracked order and B's ordinary bill exist. Shop B RLS cannot read A's invoice, customer, payment, stock, movement, audit, refund or return evidence. Cross-shop order/receipt/owner report/export API returns 403/404; unauthenticated request 401; cashier owner reports/export 403; authorized Owner A reports 200.
3. Cashier cannot issue tracked returns even with credentials; Owner B cannot return invoice A through either A or B URLs; overrefund attempt returns 409 and creates zero refund records.
4. Concurrent exact-key tracked return receives 201 plus replay 200. Altered payload under same key and new-key second return return 409; post-return void 409. Exactly one return and refund; original physical stock unchanged and reservation released once.
5. Forged B invoice line on A's return rejected by composite FK `23503`. Scoped A attempt to insert B return row rejected by FORCE RLS `42501`; runtime attempts to UPDATE return or DELETE return-line rejected `42501`. B sees zero A return/return-line rows.
6. Previously issued Owner A session loses access immediately on membership deactivation; subscribed write denied on expiration; unaffected Owner B maintains own receipt access.

Existing full suite also exercises customer API, refunds/void races, verified 2×10¹² poisha prepayment+return, cashier controls, duplicate payments and stock bounds. Coverage must **not** be confused with an exhaustive browser journey or full merchant security penetration test.

## Four genuine SKIPs (not PASS)
1. R06 real-DB audit opt-in requires `R06_REAL_DB=1` and specifically isolated app/owner DB configuration.
2. R02 native private-media opt-in needs `R02_QA_OWNER_URL` and `R02_QA_APP_URL`.
3. R10 integrated Chrome opt-in requires `R10_BROWSER_QA=1`, outside this security-only run.
4. R10 specialized R02/R06/R09 opt-in requires `R10_SPECIALIZED_QA=1`, outside this run.

## Findings and release gate
- **P0 reproduced:** 0. **P1 reproduced:** 0. **P2 new confirmed:** 0 within the tested API+DB scope.
- A07 fixture's first assertion had `send(...,undefined)` unexpectedly invoke the test helper's default authenticated cookie (200 rather than expected 401). Fixed to pass explicit empty cookie, test-only. No application security issue; last full run 137/0/4 PASS/FAIL/SKIP.
- Known **F5/P2** remaining: alternate direct-writer cross-row event invariants (outside the API) not fully enforced/verified; forced RLS and composite FKs do not independently prove every payment/refund/credit/stock sum.
- Known **F8/P2** remaining: broader identity/control-plane privileges and all global roles are not covered by checking 025 and selected tenant relations.
- Known **F6/P2** remaining: broader DB lock/unknown-commit recovery across all financial actions lacks a final operational acceptance. Here concurrent return same-key and void-after-return were tested; existing void revocation-lock regression passed.
- **Final RC SHA:** A00 must freeze after A01/A02/A06 integration and request a fresh A07 test on that exact SHA; this run certifies `816afcd`, not a hypothetical future merge.
- **Production R2 encrypted DB+media restored-copy migration025**, live role/config, real authenticated UAT and physical device UAT were **not** executed by A07 (A05/A00 gates). No live deployment, git merge, push, or real-merchant records touched.
- Narrow current migration025 supports full-paid, wholly-undelivered tangible tracked returns only. Partial-paid, partial-delivered/physical returns are intentionally fail-closed and remain a separate A01/A00 product P0 scope, not an authorization regression.

**A07 scoped verdict: PASS for the audited local candidate `816afcd`; final production security/release verdict: HOLD / NO-GO pending frozen integrated SHA and mandatory A00/A05 release gates.** A00 should cherry-pick or otherwise reuse this A07 test file after reviewing ownership, rerun the disposable native PG suite against frozen RC, and only then request Agent 07 final signoff.
