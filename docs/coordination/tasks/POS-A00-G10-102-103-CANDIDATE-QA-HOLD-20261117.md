# A00 — G10 forward-only 102/103 migration candidate certification

Date: 2026-11-17
Repository: `rahmatullahboss/ozzyl-billing-saas`
Branch: `integration/a00-g10-migration-certification-20261117`
Source parents: latest combined A00 `105c50da` (PR #88) and Android-real Fastify QA `d53f4995` (PR #92).

## Verdict — SOURCE CANDIDATES CERTIFIED, PRODUCTION HOLD

The proposal to stage G10's two independently reviewed financial/evidence SQL
scripts as additive **102** and **103** is collision-free relative to the
87 currently registered canonical migrations ending **101**. Neither candidate
is registered in `src/migration-manifest.ts`, so ordinary migration execution
CANNOT apply it. No prior SQL filename, checksum, content or recorded ledger
history was modified.

### Provenance: byte-for-byte unchanged

1. `sql/candidates/102_g10_non_cash_exchange_allocation.sql` copies the
   original unregistered `sql/candidates/079_g10_non_cash_exchange_allocation.sql`.
   SHA256 `dc0f0d48f002c349fba663bc4a9d7edc75e82dc907874bc6e68dab1f769e00dd`.
2. `sql/candidates/103_g10_physical_cash_split_evidence.sql` copies
   `docs/commerce/UNNUMBERED_G10_REAL_CASH_SPLIT_A00_PROPOSAL.sql`.
   SHA256 `1e35d976c1379519cdb36a88bd56009572d07339253d3ac4f7b310ba5f662a96`.

SQL comment text referring to provisional `079` or unnumbered status was
intentionally preserved as original evidence; the new filename is not an
assertion of authorized production application.

### Read-only, fail-closed candidate gate

`node --import tsx --test tests/a00-g10-candidate-namespace.test.mjs`:
**3 PASS, 0 FAIL, 0 SKIP**. Checks:
- Canonical registered list has 87 migrations and last number 101.
- New 102/103 candidate names and both complete hashes match original sources.
- Candidate 102 or 103 collision with any previously registered number = HARD FAIL.
- Accidentally adding candidate 102/103 to the canonical manifest = HARD FAIL.

`node --import tsx scripts/a00-g10-candidate-namespace-check.mjs`
outputs only hashes, filenames and namespace verdict. No database read or write.

### Real PostgreSQL 18 evidence

The G10 real canonical writer QA runner was updated to reference exact
staged candidate paths and verify source byte equality before applying
SQL exclusively to a random labeled disposable PG18 18-alpine database.

`node --import tsx scripts/agent06-g10-079-real-pg18.mjs
 --isolated-only <exact full review SHA>`: **PASS** on candidate code
commit `cfbbeb0c2fd0a63368b62ece45e2615ca15ba5f6`:
- 43 structured PASS records including final synthetic G10 COMPLETE receipt.
- 4,000 physical drawer cash refund, 6,000 noncash replacement credit,
  immutable receipt and exact split reporting.
- Same-key replay and two-client distinct-key collision prevent duplicate
  cash disbursement/stock movements; shopper/owner/cashier tenant controls.
- Wrong shop, missing OPEN shift, insufficient stock, original coupon and
  tax liabilities, forged refund injection and rollback are refused.
- No production DB modified and temporary PG18 container was removed.

**Other verification on this exact branch runtime:**
- `npm run typecheck` PASS.
- `npm run build` PASS (nonblocking bundle-size advisory).
- Canonical PG18 87/87 migration fresh apply, ledger/checksum replay, RLS PASS.
  One initial attempt returned `QA_PORT_55492_OCCUPIED` without touching
  another QA process; rerun when the port cleared PASS.
- Restricted shop capability `101` owner/RLS/concurrency/revocation PG18 PASS.
- Serial/IMEI physical sale/receipt/release PG18 PASS.
- G10/MUS/G11/commerce-capability focused **24/24 PASS**.
- Latest combined Android emulator `android-real` PASS: **2/2** actual
  Fastify/HTTPS/PG18 instrumentations, three synthetic invoices, two shops,
  three users, cross-tenant and cashier denial; random PG18 cleanup PASS.
- Additional real-source G10/RI06 margin, daily/monthly, physical COGS
  source proof, historical revenue and CSV reports: **94 PASS / 0 FAIL /
  0 SKIP** across thirteen focused test files.
- **Full six-shard native QA repeated on this exact tested source:**
  **1,313 PASS / 0 FAIL / 30 SKIP** across eight deterministic,
  non-overlapping executions (native-1, -2, -3, -4, -5a, -5b, -6a,
  -6b). Individual `PASS/FAIL/SKIP` results:
  `239/0/6`, `247/0/6`, `198/0/3`, `193/0/2`,
  `149/0/1`, `91/0/2`, `88/0/2`, `108/0/8`.
  Each execution **PASS** included independent synthetic PG18 source/
  restored database fingerprint, restricted grant checks, Mailpit
  cleanup and labeled temporary Docker cleanup. Two initial
  invocations refused to start while another A00 QA container held
  the fixed guarded `127.0.0.1:55492` port. No running agent DB was
  interrupted; both affected shards were retried and subsequently
  passed. **30 specialist skips remain skips, never passes.**
  No production application runtime source changed in this branch;
  only SQL source candidates, pure namespace gate, QA runner and docs.

### Release HOLD — cannot be approved from this branch

1. All relevant real POS installations, pilots and backups must provide
   **read-only applied-ledger filename, SHA256 and environment identity**
   certification. Independent earlier A00 evidence covered ONE running POS
   installation (72/72 original records matched, zero 087+), not all.
2. Restricted real G10 writer + cash-refund executor credentials/grants,
   production-compatible backup/restore, 102/103 *authorized* manifest
   admission and real historical data upgrade need independent review.
   Staging a numbered SQL file is not equivalent to registering a migration.
3. G10 downgrade external cash requires owner-approved physical drawer shift
   audit, device handover proof and Finance signoff. The UI continues to
   fail closed for unapproved posting and manual cash payout.
4. Box/Carton serialized physical piece allocation and refund remains
   unsupported; after an unsafe pack change, serial movement must remain
   fail-closed. Other G16/warehouse and pharmacy runtime extensions separate.
5. Real Android hardware scanners, USB/Bluetooth printer/autocut, live
   SMS/sender consent and signed Android release cannot be certified from
   this synthetic, controlled QA environment. Previous six native shards
   passed 1,313 / 0 / 30 (PASS/FAIL/SKIP) on parent runtime; do NOT count
   skipped tests as passes or claim physical certification.
6. No production migration, main merge, live finance payout or deployment
   has been performed.

**Disposition:** Source-only financial SQL numbering proposal with real PG18
invariant evidence. Keep draft; release NO-GO pending external approvals.
