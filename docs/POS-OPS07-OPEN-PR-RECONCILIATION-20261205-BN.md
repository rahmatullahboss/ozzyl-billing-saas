# OPS-07 — Eight Open Pull Requests: Exact Main Source Reconciliation

**Date:** 2026-12-05 (Asia/Dhaka) · **Base reviewed:** `46ecd8f8e529cd806c5ea6d1339a4385753c8ba6` (GL-05R live source / then-current Main) · **Scope:** issue/PR hygiene and archival documentation only. No application or SQL writer changes.

## Method and scope

- Enumerated **all 8 open GitHub PRs** via authenticated `gh pr list --state open` and verified each exact PR head via `git ls-remote origin refs/pull/N/head`.
- Fetched immutable PR heads into temporary local inspection refs `refs/ops07/prN`. Calculated each PR's changed path set relative to `git merge-base origin/main PR_HEAD` (not the enormous difference between two divergent branch tips).
- For every changed path, compared its **exact Git blob SHA** with current Main. `equal` means byte-for-byte identical, `different` means Main has its own content, `PR-only` means Main lacks that path. A non-ancestor PR head does not imply none of its files were integrated. Source equality is not runtime/security/merchant acceptance.
- No integration/A00 branch received a wholesale merge. No unnumbered SQL proposal became canonical. Current production was GL-05R `e774c3cbb5eefa1d4cfae2739763036b0a8c1ec3`, PostgreSQL **259** migration receipts, healthy. No runtime deployment or financial data change is authorized by this audit.

## PR findings at verified base Main

| PR | Head SHA (short) | Exact / differs / PR-only | Disposition | Reason and remaining action |
|---|---|---:|---|---|
| [#14](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/14) | `8bb4c474` | 17 / 11 / 1 of 29 | **RETAIN** | Old G11 Dealer 056–058 security/CP89 review; 11 scripts/config/tests have different current content and 1 historical doc is PR-only. Check negative ACL/source compatibility before any closure; no old SQL wholesale merge |
| [#34](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/34) | `069f5980` | 0 / 1 / 2 of 3 | **RETAIN** | Old A00/Auth086 release candidate, PR-only handoff/test and different release decision; candidate source cannot be treated as present-day live authorization |
| [#129](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/129) | `cea77987` | 15 / 8 / 0 of 23 | **RETAIN** | Original CASH correction/shift QA may have different finance/API/browser behavior; compare against current G16 canonical writer before closing or cherry-picking |
| [#130](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/130) | `5595b82d` | 0 / 5 / 3 of 8 | **CLOSED — superseded, archived** | POS-first/parallel ERP 2026-11-24 docs proposal; current [Master Roadmap](POS-MASTER-ROADMAP-BN.md) + [Master Tracker](POS-MASTER-TRACKER-BN.md) are canonical. Its 3 PR-only historical planning docs have been preserved below, exact blob content |
| [#131](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/131) | `a54f6f27` | 0 / 5 / 3 of 8 | **CLOSED — superseded, archived** | A00-targeted docs companion to #130; same 3 unique historical doc blobs. Do **not** merge its obsolete AGENTS/README/legacy-tracker versions over current Main |
| [#132](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/132) | `31da3f0b` | 4 / 7 / 0 of 11 | **RETAIN** | Independent QA evidence differs; no current funded-warranty PASS inference. Review dated QA negatives against modern implementations before closing |
| [#141](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/141) | `3359e4ea` | 3 / 2 / 1 of 6 | **RETAIN** | Original funded warranty refund source candidate with unnumbered SQL; missing identical source behavior not proven, never promote directly to live journal. Keep alongside [#138](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/138)/[#143](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/143) |
| [#142](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/142) | `e683a39b` | 3 / 0 / 0 of 3 | **CLOSED — exact Main blob parity** | All 3 original QA evidence/manifest-contract paths byte-identical to Main (even though branch commit is not a Main ancestor); closing stale QA-only PR does not resolve the underlying funded exchange dependency |

### 2026-11-24 historical docs preserved without duplication

Three PR-only files from #130 were **imported byte-for-byte**, checked with `git hash-object` and compared to both #130 and #131 original PR blobs. They reside under `docs/coordination/historical/2026-11-24/` so the one canonical live Roadmap/Tracker remains authoritative:

| Historical doc | Exact blob SHA |
|---|---|
| [POS commercial checklist](coordination/historical/2026-11-24/OZZYL-POS-COMMERCIAL-RELEASE-CHECKLIST-20261124-BN.md) | `dc1e60ed0699764c015c85b4c803e1862f616f19` |
| [POS/ERP release roadmap](coordination/historical/2026-11-24/OZZYL-POS-ERP-RELEASE-ROADMAP-20261124-BN.md) | `83047ec28ad678733f621dfa7d0b704024b2683a` |
| [Trading ERP gap tracker](coordination/historical/2026-11-24/OZZYL-TRADING-ERP-GAP-TRACKER-20261124-BN.md) | `90874e064f0e3bf7938db3e3094b4f752405893c` |

**These are historical planning evidence, not new live release blockers, approvals, final feature statuses or an alternative master tracker.** Their 2026-11-24 HOLD labels and pricing hypotheses remain historical context. Old README, AGENTS and architecture edits from these PRs were **not** imported because current owner policies are more recent.

## GitHub disposition and safeguards

On 2026-12-05, **#130, #131 and #142 were closed with source-specific explanatory comments** after audit/archive Main commit `b8e6bed23d7f7449911696cbf3b260cfe61cc70c`. GitHub state readback: #130 CLOSED at `2026-12-05T15:57:23Z`, #131 CLOSED at `2026-12-05T15:57:26Z`, #142 CLOSED at `2026-12-05T15:57:29Z`. Their source branches, original discussions, Git refs and links are preserved. **Open PR count: 8 → 5** (#14, #34, #129, #132, #141). Do **not** delete a branch merely because its PR is closed, especially if the branch is not a Main ancestor. The five remaining PRs have different/unique source paths and need targeted security/finance/QA reconciliation; no undocumented broad merge or fabricated acceptance.

This audit does not close any underlying open issue, especially funded warranty [#138](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/138)/[#143](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/143). **2026-12-06 successor:** all remaining #14/#34/#129/#132/#141 PRs were individually source-reconciled, their unique historical artifacts archived and then **closed as superseded** without deleting branches. **0 open PRs** after GitHub readback; **28 open issues** preserved. Canonical full source/Production/QA findings are in [five-PR final audit](POS-OPS07-FIVE-PR-FINAL-SOURCE-AUDIT-20261206-BN.md). Physical cash, ACTIVE funded warranty and merchant/finance acceptance are NOT silently marked complete.
