# A00 — Exact Serial Partial Return: original source and frozen SHA PostgreSQL18 acceptance

**Date:** 2026-11-27 (Asia/Dhaka)
**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Exactly tested clean source SHA:** `5d92573fc30119317e339de86e5c98e2340e83aa`
**Scope:** Source-owned original authenticated serial partial returns against 87 original +144 proposed **231 review-only** migrations, native disposable PostgreSQL18.
**Release decision:** HOLD. Technical evidence does not authorize migrations or deployment.

## Original scenario coverage, no new SQL

New `scripts/a00-v1-231-g16-exact-serial-partial-qa.mjs` reuses the existing Agent6 full-231 adapter and the original `scripts/agent-a-sealed-sales-pg18-qa.ts` business assertions, without weakening any original assertion, amending the original serial writer, inserting candidate SQL or disabling constraints.

The selected 14 original cases contain **11 already-proven baseline cases** through mixed box-and-loose full return and **three additional original cases**:

1. Paid undelivered mixed cancellation, exact serial `RELEASED` history and source-backed MANUAL_BANK refunds, replay and invalid amount denial.
2. Repeated paid **PARTIAL_ITEMS** intact pack and loose serial return, exact separately received vs reserved release, wrong packed/loose serial rejection, idempotent concurrent replay, first `POSTED`, terminal `REFUNDED`, cumulative original 400-minor credit/refund, original serial `RELEASED/RESTOCKED/RETURNED` events and guarded immutable history.
3. Reserved entire box cancellation while a handed-over loose serial sale remains, original source partial cancellation with no artificial stock return, exact `RELEASED` history and no additional money.

The 11 old baseline scenarios are necessary original fixture state prerequisites, not 11 newly closed requirements. Original scenario selection and per-label source-owned assertions are unchanged. No G16 feature, Finance payment provider or real merchant device activated.

## Actual execution

Direct authentic source adapter on actual full proposed 231 disposable PostgreSQL18: **exit 0, 33.945 seconds**, `A00_G16_231_AUTHENTICATED_EXACT_SERIAL_PARTIAL_PASS`, **14/14** original source scenarios, `AGENT6_G16_230_DISPOSABLE_CLEANUP PASS` (old marker retained from source adapter; tested migration ledger was **231**).

Frozen case on same source family, separately run from exact clean SHA:

```bash
A00_FROZEN_231_QA=YES NODE_ENV=test \
node scripts/a00-v1-231-frozen-source-acceptance.mjs \
 --sha=5d92573fc30119317e339de86e5c98e2340e83aa \
 --phase=core --case=G16_EXACT_SERIAL_REPEATED_PARTIAL
```

**Exit 0, 38.468 seconds**, exact `A00_FROZEN_231_CASE_PASS`, inner original `A00_G16_231_ORIGINAL_EXACT_SERIAL_PARTIAL_REPEATED_REFUND_PASS`, `"originalAuthenticatedCases":14`, `"scopedOriginalAdditionalCases":3`, cleanup PASS. `phaseComplete:false` correctly denotes a **selected case**, not a complete core phase.

Contract `node --test tests/a00-g16-231-exact-serial-partial-contract.test.mjs tests/a00-v1-231-frozen-source-acceptance.test.mjs`: **7/7 PASS**. Wrapper `node --check`: PASS.

## Seven-alternative audit boundary

The old `sql/candidates/serial_p0_g16_exact_partial_return_UNNUMBERED.sql` remains **excluded**, original SHA-256 `27845e6383668b96a38042c77fa974a42083854c3e626bf9875c894818c8cdff`. The actual 231 catalog contains alternative combined partial constraints and source-owned original partial-return routines, while old `g16_serial_partial_line_complete` and `g16_serial_partial_return_history_guard` helpers/triggers are absent. The latter is **not proof** of missing protection, nor of complete semantic equivalence; exact original paid partial business paths and protected replay are newly exercised here. Never apply the old parallel SQL on top of active numbered guards.

**Open:** old-vs-current exceptional serial history equivalence, other six pending omitted custody/COGS semantics, remaining Finance/adversarial acceptance and owner signoff, complete owner-attested installation inventory and fresh per-installation migration lineage, approved SQL admission, full independent frozen-SHA release certification, physical Android10 scanner/USB/BT printer/signing and controlled cutover.

No production SQL, main merge, live DB, protected backup, external provider, signing operation or deployment was undertaken in these tests.
