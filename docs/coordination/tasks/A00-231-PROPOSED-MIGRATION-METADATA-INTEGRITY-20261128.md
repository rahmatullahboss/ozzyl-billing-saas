# A00 — 231 review-only migration metadata integrity hardening

**Date:** 2026-11-28. **Base GitHub Main:** `ee8e9eab34efad36a793d5e5f5aeb618fbed43f6`. Scope: existing *offline only* 87 registered + 144 review-only migration proposal validation, no PostgreSQL writes, no registered SQL edits, no production deployment.

## Concrete validation hole

`scripts/a00-v1-231-reconcile-installations-offline.mjs` originally verified the raw source SHA-256 and proposed filename/order, but did not validate the **staged SQL checksum (`sha256`)**, staged byte length, Git blob identity, derived SQL transaction-stripping declaration, final overall order, original registered path/size/flag or per-proposal admission flag. A manifest with a changed staged checksum while the unmodified raw `sourceSha256` remained valid passed `validate231Proposal` with zero issues. A dishonest `admission:"APPROVED"` similarly went unchecked. This could give false source-integrity confidence before a separate admission review.

## Source change

The offline validator now:
- Verifies all **87 registered** SQL raw SHA, exact registered filename/path, byte length, registered flag, unique numeric namespace, and ordinal;
- Verifies all **144 proposed** entries' source SHA, *actual staged* SHA-256, staged byte length and SHA-1 Git blob, exact proposed total order / forward sequence / proposed number and review-only admission marker;
- Recomputes staged bytes by reproducing the source-owned top-level SQL BEGIN/COMMIT stripping logic; compares `strippedSourceTransaction` to actual transformation. This distinguishes the **six legitimate transformed source files** from non-transformed sources rather than incorrectly treating all raw and staged hashes as equal;
- Rejects invalid source directory traversal/backslash and malformed hash identities;
- Never changes the original 87 historical files, proposed 144 SQL bytes, active migration manifest, production state or any production permissions.

## TDD and regression evidence

- New `tests/a00-v1-231-proposal-metadata-integrity.test.mjs` was added **before** the implementation. Baseline result: **1 PASS, 6 FAIL**, including a mutated staged checksum and altered review marker which the prior validator accepted.
- After source correction, new focused test **8/8 PASS**, including both direct and transformed-source checks.
- Combined original + new admission and observed-estate tests **18/18 PASS**, zero skips.
- `node scripts/a00-g11-g16-231-review-package.mjs`: **PASS**, source-pinned `87 + 144 = 231`, proposed 245 source SHA unchanged, review **HOLD**.
- `npm run release:v1:admission:check` remains **exit 2** with only genuine `INSTALLATION_CENSUS_NOT_ATTESTED` and `NOT_ALL_INSTALLATIONS_INSPECTED` issues; known canonical 72-row checksum evidence is intact.
- `npm run typecheck`: **PASS**.

**Important:** This is stronger *metadata and byte-level integrity*, not semantic Finance/RLS or operational acceptance of all 144 forward proposals. The offline audit is not a production migrator, and synthetic successful technical validation does not authorize a live cutover.

## Release blocker ownership

Owner must confirm whether any deployed or offline Ozzyl Billing PostgreSQL installation exists outside the observed canonical Compose instance. All such installations require current authorized raw migration ledgers; 144 proposed migration dependencies and semantic review, complete independent whole-V1 acceptance, physical Android10 camera/scanner/receipt-printer tests, release signing and owner cutover are separate gates. Do not mark these PASS based on this metadata fix.

**Result:** Changes may be integrated into GitHub Main as safer default admission preflight. Production migration/deploy remain **HOLD**.
