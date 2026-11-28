# Ozzyl Billing — owner reconfirmation on materially edited Warranty Exchange inputs

Date: 2026-11-28. Baseline Main `585e5f5051c4928d4d50fa17d6c79fe82c55868c`. Narrow web-only correction in existing `web/WarrantyExchangePanel.tsx`. No new API, migration, stock/Finance executor, permission grant, or production release enablement.

## Original defect reproduced

The exact mounted React/Chromium QA first failed: after checking **I authorize this exact quote**, changing the original physical return reason left the authorization checked. The same original handler pattern was present for warranty resolution note, signed EMI terms/reason, actual collection method/reference/shift, actual collection acknowledgement, and physical cash-payout evidence. This allowed a local UI authorization to appear to cover terms edited after the owner checked it, although the server still validates its own financial and authorization rules.

## Fix

For each materially editable field, invalidate `confirmed` in its original onChange handler:
- Actual original return reason and resolution note
- Signed EMI adjustment reason, frequency, first due date and installment count
- Actual additional money amount, method, payment reference and cash shift
- Actual collection acknowledgement
- Physical cash disbursement shift, reason, reference and customer-handover acknowledgement

Changing amount/method/reference/shift also invalidates `collectionConfirmed`; changing a payout detail invalidates `refundAcknowledged`. Existing preview, financial quote change guard, server authority, and pending idempotency storage remain unchanged.

## Source-backed QA

- Original Chromium React test **failed first** with `Changing physical return reason must invalidate owner approval: true !== false`.
- Updated `scripts/a00-warranty-exchange-pending-browser-qa.mjs` includes genuine rendered 390px form interactions: edited return reason, edited resolution note, changed MANUAL_BANK to MANUAL_MOBILE, changed actual receipt reference, reduced collection to show EMI terms, changed installment count, and required new owner confirmation. PASS marker: `A00_WARRANTY_EXCHANGE_CHANGED_TERMS_REAUTHORIZATION_PASS`.
- Existing `A00_WARRANTY_EXCHANGE_STORAGE_DENIED_ZERO_POST_PASS` and `A00_WARRANTY_EXCHANGE_PERSIST_BEFORE_POST_UNCERTAIN_RELOAD_PASS` remain PASS, including zero POST when storage fails and same-key recovery after uncertain network and page reload.
- Source `npm run typecheck` PASS.

This is a UI-signoff safety fix, not a substitute for backend 231 admission, independent final V1 certification, complete G16 ACTIVE physical + Finance posting acceptance, merchant hardware acceptance, or a signed Production Android artifact. Production deployment stays HOLD unless separate release gates pass.
