# A00 — Sealed-custody supersession, original transfer/return PostgreSQL18 acceptance

**Date:** 2026-11-27. **Source SHA tested:** `297b8a348cfd3eeab3a19d07b165e63b9aad4c6c`.
**Scope:** One of seven omitted Serial/COGS alternatives: `serial_p0_sealed_sale_custody_UNNUMBERED.sql`.

## Source lineage review

- The original old sealed custody candidate is excluded, SHA-256 `203c5c57fbaaf4706dae44bcd2e302b20f75df4cd47979ba3d095092b337d315`.
- The owner-documented successor is `serial_p0_sealed_sale_transfer_compat_UNNUMBERED.sql`, SHA-256 `3eebdcd08b108e3d61cfcad64fa99656dd573534869e1423123f31088d976417`. The successor's header explicitly says it **supersedes** the old custody candidate after exact branch transfer integration.
- A00's full **87 original +144 proposed** 231 review manifest selects exactly the successor at **proposed number 124**, and does **not** register the old candidate. Both are source-pinned; no historical SQL overwritten or alternative sidecar installed. This is not evidence of authorized production admission.

## Original source, actual business proof

The new `scripts/a00-v1-231-g16-sealed-transfer-qa.mjs` uses the original `scripts/agent-a-sealed-sales-pg18-qa.ts` and the same Agent6 QA-only full proposed-231 PostgreSQL18 stage. Original source-owned case selection is exactly:

1. Metadata FORCE RLS, app DML denial, restricted definer.
2. Authentic original sealed carton, four boxes and loose serial GRN.
3. Original intact carton **dispatch → destination receipt → sale/refund at destination → reverse transit and return receipt**, with partial dispatch/split denial, intact pack identity and serial custody conservation verified by the original assertions, not solely by an invented marker.

The *same original source* explicitly verifies each selected case passed. No production SQL or new finance/stock writer is used.

Actual command on clean exact source:

```bash
A00_FROZEN_231_QA=YES NODE_ENV=test \
node scripts/a00-v1-231-frozen-source-acceptance.mjs \
 --sha=297b8a348cfd3eeab3a19d07b165e63b9aad4c6c \
 --phase=core --case=G16_SEALED_CARTON_TRANSFER
```

**Exit 0, 31.1 seconds**, actual disposable PostgreSQL18 complete proposed 231. Receipts `A00_FROZEN_231_CASE_PASS`, `A00_G16_231_ORIGINAL_SEALED_CARTON_TRANSFER_AND_RETURN_PASS`, original authenticated business cases **3/3 PASS**, `AGENT6_G16_230_DISPOSABLE_CLEANUP PASS`. Contract `node --test tests/a00-g16-231-sealed-transfer-source.test.mjs` **2/2 PASS**. Prior direct wrapper run also exited 0, but is not counted as 3 additional unique cases. Final frozen single-case receipt correctly reports `phaseComplete:false`.

An earlier wrapper version incorrectly searched for per-case stdout despite the upstream original wrapper suppressing successful inner output. Source-owned label assertions were never removed; wrapper was corrected to assert their presence and then re-tested. No discovered original business defect from that wrapper failure.

## Exact conclusion

**SUPERSESSION PATH CONFIRMED; SCOPED AUTHENTICATED BUSINESS QA PASS; FINAL EQUIVALENCE / RELEASE ADMISSION HOLD.** This provides fresh real original carton's sale/transfer/return proof and the precise selected SQL path for the *old sealed custody alternative*. It does **not** prove byte-for-byte semantic equivalence for every exceptional original sealed-custody state, signed real merchant devices, or any of the other six omitted SQL alternatives; do not automatically mark all seven PASS.

Owner's full installation census and raw PG18 histories, independent final full-SHA certification, Finance/warranty and provider/security signoff, live migration authorization, real Android10/USB/BT/printer/scanner and signed APK acceptance remain required. **No Main, SQL, production data, Docker service or deployment changed.**
