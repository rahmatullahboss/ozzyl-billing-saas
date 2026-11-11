# RI-06 — Source Review / Production Gate Record
**Observed ১১ নভেম্বর ২০২৬ (Asia/Dhaka); source-only candidate, no deploy.**

## Candidate identity and existing tests

- Merge-parent runtime SHA: `d1e5747fe6048c16dbb3f144125d5bdc6e914844`; from remote main base `457d1dc4cf12e7a651cef2551956fc27fb694ea1`. GitHub candidate branch: `task/a00-ri06-merge-candidate-20261111`.
- Full task runtime matrix at `ee1e4322f6119f820580f689c912e6f3df1d6552`: native 125 files / 588 cases = 580 PASS / 8 SKIP / 0 FAIL. Browser 51 files / 89 cases = 87 PASS / 2 intentionally harness-specific SKIP / 0 FAIL; both skipped component cases passed 1/1 each under their dedicated configs.
- Same-source merged SHA focused: RI-06 exact-money 11/11, TypeScript, build, disposable PostgreSQL 18 51 migrations and 51 idempotent replay, core 35/35, real PG 1/1, Browser batch 17 2 spec PASS. Capacitor sync, package preflight, Android emulator and Android-to-Fastify isolated PG18 tests PASS. These are not merchant physical-device UAT.
- `npm audit --omit=dev --audit-level=high`: exit 0, **0 reported vulnerabilities** at inspection. This is not independent code review.

## Static code review — assertions verified from source (not external reviewer sign-off)

1. Route `GET /api/shops/:shopId/retail/cogs/verified-margin` in `src/retail/cogs-evidence-routes.ts` rejects unauthenticated/non-OWNER and expired subscriptions; inside `scopedTx` rechecks active OWNER membership with shop ID, `REPEATABLE READ` and `readOnly:true`. Existing SQL views all include tenant `shop_id`; 055 COGS tables enforce RLS. The React Product/Stock route itself is owner-gated in `web/main.tsx`.
2. `src/retail/ri06-verified-margin-service.ts` enumerates 30/60/90-day invoices in bounded pages, limits line+stock movement scans to 5,000 with fail-closed overflow, sources cost solely from COGS physical movement evidence, and rejects unknown/mismatched cost provenance. Immutable source `referenceId` and `sourceVersion` must be nonblank.
3. `src/retail/ri06-verified-gross-margin.ts` uses BigInt on integer minor strings; rejects impossible tax+credit+refund, over-return, missing sale/return COGS and untracked/pending invoices. Null `grossMarginMinor` on any unknown; never labels gross margin as audited net profit.
4. `web/retail/VerifiedGrossMarginPanel.tsx` displays only per-invoice source-proven margin and a clear “not net profit” note. This is an informational read-only report, not a cash/bank/stock/ledger posting path.
5. **Independent reviewer required:** manual source-level examination here is a preparatory analysis by the integration operator; it does not constitute a distinct independent finance/security reviewer sign-off. A separate reviewer should validate source-dated refund semantics, missing pre-055 historical cost, tax+partial credit allocation, quantity units, source immutable provenance and same-SHA runtime behavior before protected source promotion.

## Fresh production READ-ONLY observations

- `node --import tsx scripts/a00-inspect-deployed-ledger-readonly.mjs`: `READ_ONLY_RUNNING_PRODUCTION_LEDGER_PASS`. **35/51 source migrations applied**, 16 pending (040 Dealer through 055 COGS). 0 filename/checksum mismatch; historical prefix valid; inspected target 031/038/039 already applied and matching. `changedDatabase=false`.
- **RI-06 cannot serve its read-only query against current production**: required `055_cogs_evidence_sidecar.sql` is not yet applied. Do not cherry-pick 055 past 040–054 or force unrelated Dealer / legal marketing-consent migration activation.
- `node scripts/a00-audit-backup-freshness-readonly.mjs`: `FRESH_DB_MEDIA_RESTORE_MARKER`. Backup log latest `2026-11-11T03:25:01.845Z` UTC, 1 archived media object, 1 active DB reference; marker only, not fresh independent release restore.
- Dedicated clean local exact-SHA checkout attempted `CP88_R2_QA_READONLY=YES CP88_EXPECTED_SHA=d1e5747f... node --env-file=/data/pos/ozzyl-billing-production/.env.production scripts/cp88-r2-joined-media-restore-qa.mjs`, with and without `NODE_ENV=test`. Both **REFUSED at early safety guard** because actual connected QA shell has `CI=true` (and the script explicitly disallows CI). We did **not** unset `CI` or bypass the guard. No remote backup object was accessed and no restore attempted by those calls.
- Earlier independent CP88 read-only R2 DB+media restore results apply to their own 2026-11-10 paired archives and source SHA, **not** this new candidate. Do not substitute backup log markers for current exact-SHA independent restore.
- Product-image/Bank/Finance/marketing-provider/legal sign-offs and merchant physical UAT are separate from RI-06 and not implied by its passing regression.

## Current release decision

**BLOCKED / HOLD.** Leave production Docker, PostgreSQL, R2 media, balances, accounts, refunds and payment services unchanged. Keep candidate on isolated GitHub branch; do not push main without separate finance/security review and accepted source-governance gate. Source-level non-force ancestry was safe at the checked main base, but source integration is not production deployment.

### To unlock a future safe release

1. Distinct independent financial/security reviewer confirms RI-06 exact SHA with signed review evidence and no P0 report defects.
2. Coordinator plans and certifies production's **entire forward-only 040–055 migration wave** (with separate Dealer/Consent approvals) or an independently reviewed migration strategy retaining canonical order; never force unsafe migrations just to publish a margin screen.
3. Execute a fresh encrypted production DB+private-media R2 archive plus real independent restore on a deliberately authorized *non-CI* release host, matching exact candidate, restored-production-copy migration/replay, tenant RLS and historical financial fingerprints.
4. Only after safe source merge/production deployment, verify live health, owner-only report, cashier 403, tenant isolation, UNKNOWN suppression and previous Docker image rollback. Android UI update requires separately built/versioned tested APK/AAB; web deployment alone does not update installed Android clients.

**Scope maintained:** zero new SQL migration or financial write in RI-06; no production data changed during these QA/read-only inspections.
