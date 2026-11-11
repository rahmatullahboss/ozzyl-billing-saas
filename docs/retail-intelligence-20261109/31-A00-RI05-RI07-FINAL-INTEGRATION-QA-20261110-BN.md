# A00 — RI-05 COGS + RI-07 Marketing Consent Integration QA (2026-11-10)

**Verdict: FEATURE INTEGRATION & LOCAL QA ACCEPTED; MAIN / PRODUCTION RELEASE HOLD pending merchant UAT and collision/release coordination.**

## Precise implementation identity
- Repository: `rahmatullahboss/ozzyl-billing-saas`.
- Original RI-05 implementer: `task/ri05-cogs-core-implementation-20261110`; RI-07 implementer: `task/ri07-marketing-consent-core-20261110`, both originally based on `ec30244a69794fbedfccc373ecf3734fb3487159`.
- A00 branch: `integration/a00-ri05-ri07-20261110`, containing source merges `117fa42`, `f5b8fa9`, A00 schema/API/UI integration `0960f98`, COGS forgery guard `de02e874b245ae4e5ac12b96471eab57762ab5e5`, final partial-return and append-only guard `26450babd5af8ad52fd55582967c04b6f5400671`.
- Full matrix exercised **exact source SHA `26450babd5af8ad52fd55582967c04b6f5400671`**. Subsequent latest-main merges at `937d202` and `51edf8c` are documentation-only versus this tested source; `git diff --name-only 26450bab..51edf8c` listed only main's G11/RI02 planning docs, no runtime/SQL changes.
- A00 owns all review, fixes, integration and independent QA; feature agents performed implementation only.

## Actual features integrated in software
**RI-07:** current Shop Owner-only authenticated API using the original `marketing-consent-core` contract; append-only `040_marketing_consent_events.sql`, per-shop/customer/channel/purpose revision and command idempotency; explicit affirmative Owner-recorded customer consent, separate SMS/Email, instant revocation and stale-replay denial, 401/403 and CSRF, active membership recheck, FORCE RLS + tenant composite FK, no inferred consent from saved customer mobile, archived customer OFF, Bangla `MarketingConsentPanel` in Customer Management. **No outbound SMS/email, no sender, no bulk contact export; verified-customer self-service consent remains separately gated**.

**RI-05:** `041_cogs_evidence_sidecar.sql` + existing Agent's deterministic exact-money moving-WAC domain; immutable opening evidence (Owner authorization, physical count + documented cost), verified goods-receipt provenance, non-blocking stock-movement event cost bookkeeping, sale-time physical COGS, verified VOID and inspected partial RETURN cost recovered cumulatively from original immutable SALE snapshots with exact half-up allocation. Historical missing cost stays UNKNOWN, never fabricated. Sidecar failure MUST NOT fail a valid bill: separately demonstrated by deliberately revoking cost-event INSERT during local full immediate sale, which posted stock successfully while COGS stayed incomplete. Read-only Owner-only inventory cost coverage, opening approval in Product/Stock UI, invoice original-exit versus recovered-return cost reconciliation. No false audited profit, no auto expense/AP/cash/bank posting. Supplier-paid-return asset write-off, damaged inventory expense attribution and RI-06 verified gross-margin calculation remain separate scope; uncertain events stay UNKNOWN.

**Security:** all new tenant tables FORCE RLS, app non-owner and never BYPASSRLS, append-only historical evidence, dedicated trigger guard to prevent forged app-role valuation UPDATE and direct synthetic COGS event INSERT. Authorized nested stock/opening triggers continue to work. Only A00-owned `040/041` candidate migrations are new; historical `001–039` not rewritten.

## Independent local PostgreSQL 18 / browser QA
- Clean 37 manifest migrations: `37 applied / 0 skipped`. Replay: `0 applied / 37 skipped`, checksum ledger intact.
- Combined RI-05/RI-07 core tests **35/35 PASS**; A00 real PostgreSQL 18 full HTTP fixture **1/1 PASS** including OWNER/CASHIER/other-shop, consent opt-in/revoke/replay/concurrent commands, immutable opening evidence, cost-unit balance, physical inspected RETURN and forged valuation/snapshot denial, nonblocking real stock sale.
- Full native regression on exact tested SHA: **92 distinct files, 409 cases: 401 PASS / 0 FAIL / 8 gated SKIP** across 12 batches. All 12 task-owned DBs and executor test logins cleaned.
- Full standard browser regression on same SHA: **47 distinct specs, 85 outcomes: 83 PASS / 0 FAIL / 2 intentional isolated-harness SKIP** across 10 batches. Both standalone RI-02 and RI-07 isolated components are run separately; RI-07 standalone Chrome 390px **1/1 PASS**. All 10 task-owned DBs and executor test logins cleaned.
- TypeScript typecheck and Fastify/Vite production builds PASS; Vite reported non-blocking >500KB output-chunk notice.
- Independently fresh `2026-11-10T10:37:07.738Z` encrypted PostgreSQL 18 backup uploaded to R2, downloaded with SHA256 MATCH and restored independently by official backup script, then a separate **read-only-to-production** full restored-copy preflight using this exact 040–041 source passed twice, preserving **20** historical fingerprints, **7/7** finance checks, **12** original invoices, **23** original FORCE RLS tables and **4/4 new FORCE RLS** tables, least-privilege/tenant probes. `productionDatabaseMutated=false`. This command is DATABASE-only and does NOT recertify real private media bytes in this run.

## Live and release gates
- Production PostgreSQL18 read-only: **35 applied migrations**, latest `039_supplier_paid_return_receivables.sql`; `040` and `041` are **NOT applied live**. Cash Refund executor role exists (unlike earlier stale UAT issue-body).
- GitHub hardware UAT **Issue #11 remains OPEN**. Actual POS58/POS80 + cutter, 38mm QR/Code128 + scanner, physical till/drawer payout/close and merchant sign-off are not certified by browser simulation.
- CP70/CP71 subscription branches have migration numbering competing with new `040/041`; those independent branches require audited non-destructive renumber/rebase before any shared integration. This local candidate did not modify their history.
- Distinguish release gates: **no main merge, no live migration 040/041, no production deploy** for this A00 wave until the above authorization/physical/collision gates are independently evidenced. Existing production billing remains on its current release.
- A00 must reconcile latest remote main at cutover, rerun exact merged SHA, secure a rollback/backup window, check live services and owner/cashier smoke; never rewrite an applied migration.

## Remaining feature gap
- RI-05 pure compensation planners exist, but the COGS sidecar only confirms original physical SALE/VOID and inspected physical RETURN evidence; supplier stock-return / damage loss/RI-06 net margin can be UNKNOWN. No false accounting entries or profit figures.
- RI-07 marketing consent does **not** send marketing content, and customer-authenticated self-service consent and provider/gateway consent enforcement require future verified implementation.
- Hardware UAT #11 is an operator task rather than agent implementation.

**Decision:** Keep this as a tested/frozen DEVELOPMENT release candidate. No unsafe production shortcut.
