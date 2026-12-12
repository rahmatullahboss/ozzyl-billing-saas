# GL-05CD — Independent Supplier AP Financial Posting Handoff

**Date:** 2026-12-12

**Classification:** Read-only Production financial admission evidence handoff / NO-GO. This is **not** independent authorization, accountant attestation, bank verification, payment receipt, or a journal-posting release.

## Why this handoff is needed

GL05BT, GL05BW, and GL05BZ are live Owner-only receipt/payable, large-cohort, and recorded-payment diagnostics. The Production Supplier AP books contain no actual recorded purchase receipts, payables, supplier payments or GL journals, and no valid current Supplier AP Liability mapping. The canonical schema is installed and verified; a technical checksum PASS cannot establish actual accounting evidence. Therefore, full Supplier AP Financial Posting is not ready.

## New mechanism

`scripts/gl05cd-supplier-ap-acceptance-handoff.mjs` reuses the independent existing `GL05AW` live read-only gate as its **sole** evidence input, with the original gate's explicit exit code **2** for mandatory NO-GO. It validates current bounded counts, source migration SHA256 proof, runtime safety, no Production writes, and every false posting/attestation flag. If the independent audit is unavailable, malformed or falsely optimistic, it fails closed. No source SQL, financial schema, live database rows, merchant names, bank identities or credentials are written or exposed.

Operator command:

```sh
node scripts/gl05cd-supplier-ap-acceptance-handoff.mjs --live-readonly
# JSON status BLOCKED_EXTERNAL_FINANCIAL_EVIDENCE, exit 2 expected.
```

The structured JSON output includes verified schema/aggregate-only evidence basis and six explicit categories with whether missing, present but unapproved, or security-denied: **schema, source, mapping, journal, settlement, security**. Even a later current mapping or recorded payment cannot set `allApprovalsCollected`, `independentBankSettlementVerified`, or `canPostJournal` to true. Every category's `alreadyApproved` remains false. This handoff itself cannot approve anything.

## Actual bounded read-only Production acceptance

Run on existing live image `ozzyl-billing:gl05cb-payment-evidence-20261212` from `654e5b81`. Health `healthy`; PostgreSQL `healthy`, `/api/ready` HTTP 200; live Source-to-GL gate remains NO_GO.

| Live source observation | Result |
|---|---:|
| Canonical PG migrations with SHA-256 source proof | **299/299 verified** |
| Recorded Supplier Purchase Receipts | **0** |
| Recorded Supplier Payables | **0** |
| Recorded Supplier Payments | **0** |
| Supplier Returns | **0** |
| GL Journal Entries | **0** |
| Latest valid AP Liability mapping shops | **0** |
| Generic app GL Journal INSERT | **DENIED** |
| Bank settlement & independent mapping approval | **NOT VERIFIED** |
| Financial Posting admission | **NO-GO** |

### Next owner/accounting actions required before a separate, explicitly reviewed journal release

1. **Real merchant receipt and payable**: create or identify legitimate purchase/physical GRN and immutable Payable with matching supplier, amount, inventory/cost provenance and genuine source documents. Do not fabricate Production transactions to pass an acceptance gate.
2. **Independent chart review**: Owner configures the correct **Supplier AP LIABILITY** account and its revision; independent accountant reviews/approves it with audit evidence. Saving mapping alone is not approval.
3. **Bank/cash/mobile payout proof**: independent statement/voucher with amount, transaction ID and counterparty/settlement identity must be reconciled. A manual `recorded_only` payment is not external proof.
4. **Source-locked journal proof**: after real source exists, independently approve the posting contract and verify exact receipt/AP source digest, balanced Inventory Asset/AP entries, immutable audit, duplicates/replay and return/refund compensation.
5. **Security/rollback acceptance**: recheck healthy exact runtime, FORCE RLS, revoked-session/tenant isolation, generic app journal write denial, current source migration SHA checks, paired DB+media backup/isolated restore and controlled release sign-off. Only then consider a separate restricted posting admission.

## Verified technical QA

- Existing schema and source gate regressions + handoff negatives: **22/22 PASS**.
- Production execution of the handoff returns one parseable JSON report, status `BLOCKED_EXTERNAL_FINANCIAL_EVIDENCE`, explicit expected nonzero exit 2, no Production mutation.
- No app image or DB migration is required for this script-only operational handoff.
- **Full Financial Posting remains NO-GO**. Only the owner/accountant/bank can supply independent authentic external evidence; no agent can lawfully or safely invent it.
