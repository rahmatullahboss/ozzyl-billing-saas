# Ozzyl Billing SaaS — Finance event dates, exact aggregates & invoice counter hardening

**Date:** 2026-11-06 (Asia/Dhaka). **Base GitHub main:** `6ef2665292bf952bc88081dad7ee90c29400e691`.
**Branch:** `fix/billing-financial-reports-20261106`.
**Release state:** candidate isolated; no live mutation in this document's code QA. Do not infer a deployed SHA until confirmed after rollout.

## Changes
1. **F4:** Owner Sales Report preserves historical recorded payments even when an invoice is subsequently REFUNDED or VOIDED. Original issued-day net sales/status semantics remain unchanged; added `collectedMinor` (payment event date), `refundRecordedCount`, `refundRecordedMinor` and `byRefundMethod` using `refund_records.recorded_at`. The UI names each dimension separately. Recorded-only refund must never be described as settled bank/mobile payment reversal.
2. CSV now preserves original payment amount of refunded invoices and exports refund-record date/method at the end of the row. Historic original invoice records are not edited.
3. **F7 partial:** SQL aggregate strings are validated through `reportMinor` to reject unsafe amounts rather than converting rounded `Number` values. Other module aggregates need a separate acceptance audit before F7 can be closed globally.
4. **F8 partial:** Additive migration `024_invoice_counter_rls.sql` enables FORCE RLS on `invoice_sequences` with shop-local policy; grants SELECT, INSERT and UPDATE(last_number) only to the existing app role, no DELETE. Existing sequence numbers remain unchanged.
5. Preflight checks include invoice counter fingerprints, 20 required FORCE RLS tables, counter tenant-denial and preserved least-privilege app grant. The isolated local snapshot manifest includes the protected counter.

## Executed acceptance evidence
- TypeScript, production Vite/API build, operations tests 4/4, `npm audit --omit=dev --audit-level=high`: PASS, 0 high vulnerabilities.
- Disposable PostgreSQL `npx tsx scripts/verify-retail-qa.ts`: **100 tests: 96 PASS, 0 FAIL, 4 opt-in SKIP**; migrations twice; isolated export/restore verifies 22 tables and 17 forced-RLS entries in the local manifest.
- New regression: historical CASH collection remains on October 28 even when MANUAL_BANK refund is recorded on October 29; refund event appears on October 29 only. CSV preserves both original payment and recorded refund method/date.
- Counter test covers same-shop concurrent `ON CONFLICT`, foreign-shop SELECT/UPDATE/INSERT denial and absence of unscoped app-role rows.
- Browser: full prior main candidate had 44/44 PASS; this finance candidate ran the first 10 batches PASS, corrected one stale refund-label browser assertion (1/1 PASS), and **5/5 tracked-order Chrome PASS** using a **fresh disposable PostgreSQL database**. Shared QA database's advanced-order cases fail on stale schema/grants; that is not accepted as a production proof. Do not label a single 44-test run as PASS for this exact candidate.
- Current production source stayed healthy during tests. Fresh real encrypted R2 backup `ozzyl-billing-2026-11-06T16-34-10.003Z-3a7897cb.pgc.gcm` uploaded/downloaded with checksum MATCH; joint database+media restore PASS (production media has 0 files/0 active references). New candidate applied migration 024 twice to **disposable restored production copy**: **PASS, 17 before/after fingerprints identical, 20 FORCE RLS, app-role least privilege and two-tenant probe PASS**, 10 original invoices intact. No live data changed during preflight.

## Limitations / separate backlog
- Recorded refund is not proof of actual banking reversal; no payment gateway integration.
- Physical POS58/80/Bluetooth/A5 devices and Google-provider account acceptance require actual external device/user UAT.
- Actual production media archive is empty; nonempty object recovery has only synthetic encrypted R2 proof.
- F3 concurrent report race tests, F5 direct-write invariants, F6 pool/lock latency, F7 aggregates outside Owner Sales Report, F8 remaining control-plane boundaries, F9 modularization, PITR/RTO remain separately scoped. No claim of full-system certification.
- Do not change the already deployed migrations 021–023. Deploy 024 only after new encrypted R2 backup and independent restored-copy rehearsal, with saved previous Docker image and monitoring.
