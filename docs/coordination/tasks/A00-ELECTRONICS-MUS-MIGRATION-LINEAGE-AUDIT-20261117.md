# A00 — Electronics + MUS Migration Namespace Audit (read-only)

Date: 2026-11-17. Repo: `rahmatullahboss/ozzyl-billing-saas`.

## Verified source and scope

- Canonical `origin/main`: `58977612f274a9f42e10a4d84e90714545a99ad2`.
- Electronics PR #64: `4239a025faa9e9e6818e90a3f25969558723cbcf`.
- MUS-FINAL: `32a5608aa399f556b62f314195d966e22a777bc4`.
- G10-FINAL: `a169bc3e71d126b1756ea5018a8b7f5561193899`.
- This tool reads only Git source objects and never reads or writes a database.
  **Applied migration history for every installation is NOT certified here.**

`node scripts/a00-audit-electronics-mus-namespace.mjs` inventories the actual
source manifests and computes SHA256 for each of the fourteen candidate SQL
files, refusing a divergent `001–086` historical filename prefix.

`node scripts/a00-audit-electronics-mus-namespace.mjs --strict`
**must exit nonzero** (currently exit 2) while number collisions remain.
`node --test tests/a00-electronics-mus-namespace-audit.test.mjs` runs
read-only parser, collision, fail-closed prefix, source-SHA regression tests.

## Exact current collision

| Number | Electronics #64 | MUS-FINAL |
| --- | --- | --- |
| 087 | showroom EMI | selling-unit profiles |
| 088 | customer invoice shares | selling-unit snapshots |
| 089 | electronics serial | physical pack allocations |
| 090 | nonrevoking invoice links | mixed-bundle snapshots |
| 091 | transactional SMS | scale PLU weight checkout |
| 092 | restricted SMS roles | pharmacy batch custody |

MUS also proposes 093 supplier-GRN custody and 094 partial-original-return.

## CONDITIONAL allocation, not approved, built or deployed

**Only if all relevant installed ledgers independently prove no 087+ was ever
applied:** retain immutable canonical 001–086, reserve MUS 087–094,
and make **new, byte-identical candidate copies** of Electronics SQL:

| Existing candidate | Possible new source filename |
| --- | --- |
| 087_showroom_emi.sql | 095_showroom_emi.sql |
| 088_customer_invoice_shares.sql | 096_customer_invoice_shares.sql |
| 089_electronics_serial.sql | 097_electronics_serial.sql |
| 090_customer_invoice_nonrevoking_links.sql | 098_customer_invoice_nonrevoking_links.sql |
| 091_pos_transactional_sms.sql | 099_pos_transactional_sms.sql |
| 092_pos_sms_restricted_roles.sql | 100_pos_sms_restricted_roles.sql |

The audit prints SHA256/byte count for each original. **It does not copy SQL,
rename historical files, alter the registry or grant any feature entitlement.**
Reserve 101 for separately authorized per-shop opt-in only after its actual
schema review; reserve G10 102+ only after correct restricted cash refund and
stock writer review. Additional queued module numbers must also be reconciled
in the *single* global migration registry.

If any installation has even one applied 087+, the above mapping is **NOT
VALID**. Stop and design a reconciliation bridge that preserves those exact
recorded filenames, SQL bytes and checksums. A successful production ledger
with only 72 historical entries does NOT prove the same for QA/pilot tenants.

## Release acceptance after A00 implements a compatible lineage

1. Read-only audit every relevant installed ledger (`filename`, `checksum`,
   original applied order), not just main production; obtain independent
   operator signoff of the allocation.
2. Apply the proposed *new* numbering on an isolated branch, retaining original
   source candidates unmodified as historical reference. Reject duplicate
   numeric versions, altered bytes, unknown recorded names and history gaps.
3. Certify full 86–100 fresh/upgrade/replay on disposable PostgreSQL 18 with
   committed canonical stock, payment, refund, pharmacy, RLS and concurrency.
   No unverified data backfill or table-wide destructive rewrite.
4. Implement separate, audited per-shop capability enable/disable with FORCE
   RLS and owner/admin protections. The pure registry alone is not authorization.
5. G10 actual downgrade physical payout and unique refund allocation must
   remain blocked until canonical writer/financial audit certification.
6. Run all six native shards and authenticated Browser/Android QA on the
   *same final integrated exact SHA*. Validate real SMS provider and device
   dependencies separately before release activation.

## Current gate

**FAIL / NO-GO** — six collisions, allocation unapproved, no combined SQL
migration implementation, no 6-shard QA, no production deployment.
The output of this audit is evidence for independent reviewers only.
