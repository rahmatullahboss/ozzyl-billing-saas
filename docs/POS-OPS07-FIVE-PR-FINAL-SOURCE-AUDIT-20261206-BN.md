# OPS-07 — Final Five Legacy PR Source Disposition (2026-12-06)

**Reviewed Main:** `5b46c5d2de85338ad1bb19ed90cf2e5d1be8e1f3` (before this scoped task). **Production app during inspection:** GL-05R source `e774c3cbb5eefa1d4cfae2739763036b0a8c1ec3`, Docker health **healthy**, **259** installed SQL migration records. **Scope:** reconcile old PR proposal branches against modern canonical source and Production *read-only*, preserve evidence and correct stale source tests. **Do not interpret closing an obsolete PR as completing unresolved merchant, financed, or physical workflows.**

## Source review

The five open PR heads were fetched by their GitHub PR refs and matched against the authenticated GitHub PR list. Each PR's changed path set was calculated from its merge-base to its own head, and compared with canonical Main using Git blob hashes. No entire integration branch is eligible for blind merge.

| PR | Historical head | Main source overlap | Actual current finding | PR disposition / unresolved work |
|---|---|---|---|---|
| [#14](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/14), Dealer role/security | `8bb4c474` | 17 exact, 11 newer/different, 1 PR-only | All original numbered `056/057/058` security migrations are installed in current Production. DB role `ozzyl_dealer_platform` is NOLOGIN, not superuser/BYPASSRLS; ordinary app has no membership; current Dealer default-off/source tests pass. The old 051/054 CP89 release-gate contract is historical and conflicts with 259-file canonical source. | **SUPERSEDED CANDIDATE — no wholesale merge**; PR-only 2026-11-11 security report archived byte-exact. Dealer provider/finance activation remains distinct evidence-gated work; no financial certification claimed |
| [#34](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/34), Auth086 + 72-file release HOLD | `069f5980` | 0 exact, 1 newer/different, 2 PR-only | Canonical `086_auth_session_delete_lockdown.sql` is installed in Production. Actual generic `ozzyl_app`: `sessions INSERT=false`, `sessions DELETE=false`, Owner membership INSERT/active UPDATE=false, `sessions.token_hash INSERT=false`; no group membership for either auth session/control writer. Current manifest is 259, so a 72-file exact-count QA contract cannot be reintroduced as a runnable current test. | **SUPERSEDED HISTORICAL RELEASE CANDIDATE**; old 72-file handoff and exact old test archived (test as non-executable `.txt`); do not reapply 086 or undo current auth separation |
| [#129](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/129), original CASH correction QA | `cea77987` | 15 exact, 8 newer/different, 0 PR-only | Current Main retains original guarded Owner review + `/post-cash` and immediate-retail source route, present original correction functions and SQL211/213/214 installed. Older PR's 8 divergent cash/finance/route/UI files must not overwrite newer source. Functional test `cash-shift-event-presentation` 2/2 PASS; this does not prove a real counted cash drawer or supplier/customer settlement. | **SUPERSEDED QA CANDIDATE**; preserve its PR branch and all historical unit/PG evidence; actual merchant financial and drawer UAT continues in [#11](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/11) |
| [#132](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/132), historical 880b QA | `31da3f0b` | 4 exact, 7 newer/different, 0 PR-only | QA report at historical A00 880b / original 87+110 provisional candidates is not a final SHA claim against current Production 259. Its Nov-25 v1.1 evidence exists in Main; other historical versions remain retrievable by original PR head. Source contract still rejects unsafe ACTIVE warranty bypass. | **SUPERSEDED QA SNAPSHOT**, not a claim that funded merchant cash/physical Warranty now passes; see [#138](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/138), [#143](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/143), [#11](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/11) |
| [#141](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/141), funded G10 issuer early candidate | `3359e4ea` | 3 exact, 2 newer/different, 1 PR-only | Newer canonical source retains original payment source adapter and registers `230/231/232` plus downstream `233–236` financial hardening. Live original `g16_allocate_original_warranty_paid_source` and `g16_execute_funded_warranty_cash_split` functions both exist. Historical unnumbered allocator has different SHA and must **not** overwrite source-ledger migration history. Focused funded source 7/7 and funded exact conservation 3/3 tests PASS; **no live merchant funded equal/upgrade/downgrade COMMIT + real cash handout witnessed in this audit**. | **SUPERSEDED ORIGINAL CANDIDATE**; PR-only source boundary doc archived unchanged; maintain funded-business acceptance issues [#138](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/138) and [#143](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/143) |

These decisions retire *stale pull-request paths* only. They do not independently certify original G16/G10 funded positive 3/3 merchant transactions, original physical payout, verified provider settlement, completed printing/device acceptance or full POS release.

## Exact historical PR-only artifacts

Each file below was copied **byte-for-byte from its verified PR head** and `git hash-object` equality checked against the source Git object. Originals remain in GitHub PR history and source branches. Archived files are under `docs/coordination/historical/legacy-pr-disposition-20261206/`.

| PR | Archived file | Git blob SHA |
|---|---|---|
| #14 | `PR14-G11-SECURITY-CP89-QA-20261111-BN.md` | `13c5a2a6dc54aa3eecb2679be0233f24f8bea298` |
| #34 | `PR34-A00-72-MIGRATION-OPERATOR-HANDOFF-20261115-BN.md` | `5e1f43fde866ec3f6708b4016af678eb8b11c0e4` |
| #34 | `PR34-OLD-72-MIGRATION-AUTH086-CONTRACT.test.mjs.txt` (non-runnable historical source) | `e8b80292dc563a558455bd2c628d9943e02d1d5b` |
| #141 | `PR141-FUNDED-WARRANTY-SOURCE-BOUNDARY-20261124.md` | `252f8b3b83e9f16680d8d15966583f967cc74e06` |

#132 and #129 have no PR-only paths; their changed historical path versions and QA receipts remain available through their immutable head SHA/ref. Do not copy 7 outdated QA reports or 8 divergent financial code paths over current Main.

## Actual local QA and read-only security evidence

**Before source test repair:** 16/18 focused `.mjs` tests, with two stale assumptions failing: CP88 expected exactly 80 migrations though current Main correctly has 259; G11 test searched for fixed literal 231 markers although its wrapper derives 231/232 markers from a `target` variable. Neither was a Production app regression.

**After correcting only these two test files:** `node --test tests/g16-warranty-cross-authority-posting-guard.test.mjs tests/a00-g11-auth-231-readiness-contract.test.mjs tests/cp88-current-main-namespace.test.mjs tests/g11-forward-admission-gap.test.mjs`: **18/18 PASS**, no skips. The CP88 test still pins exact historical slots 054/055, 056–064 and exact 72–79 baseline; later forward migrations are allowed. The G11 source-contract test verifies actual dynamic SMTP/HTTP-ready and authenticated receipt strings, including both 231/232 modes.

**Further focused TS source tests:** `tests/agent3-g16-funded-source-issuer-boundary.test.ts` 4 PASS, `tests/agent3-g16-funded-downgrade-contract.test.ts` 3 PASS, `tests/cash-shift-event-presentation.test.ts` 2 PASS, `tests/g11-dealer-secure-main055.test.ts` 4 PASS (13 observed PASS). These ran against existing compatible installed dependencies, without Docker migration or deployment.

Read-only live PostgreSQL checks found `056/057/058/086` and finance `211/213/214/230–236` installed, all five noted original finance functions present, and `ozzyl_app` unable to insert arbitrary login sessions / owner memberships or inherit dedicated Auth/Dealer roles. **Important:** some original cash/funded SQL functions expose an app EXECUTE surface with internal security checks; do not misreport broad blanket EXECUTE denial for them. No actual payment or merchant financial data was inspected or modified. Current production source ledger checked against Git remains `259/259 SOURCE_LEDGER_MATCH` at the reviewed SHA.

The current secure paired DB+private-media recovery log returned `FRESH_DB_MEDIA_RESTORE_MARKER` for `2026-12-05T03:25:01.638Z`; role parity `BACKUP_RESTORE_ROLE_PARITY_PASS` with 28 live roles / 26 placeholders / 0 missing. This is previously recorded evidence, not a new recovery drill.

## Closure and remaining responsibilities

After this report and the two focused source-test corrections are on Main, each of the five legacy draft PRs can be **closed as superseded** with its specific rationale, retained original branch (no branch deletion), and explicit open business/security issue references. This is a workflow cleanup; GitHub source code is never automatically deployed by PR close. Existing unresolved issues retain their own scope. OPS-07 remains **PARTIAL overall** until remaining historical branch/worktree and issue reconciliation; the *eight legacy open PR reconciliation* subtask is independently completable without fabricating funded or merchant release proof.

Production app and schema should not be restarted or changed for this docs/tests-only contribution. No new commercial rule, finance role/grant, SQL or DB mutation.
