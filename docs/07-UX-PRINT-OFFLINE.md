# 07 — Fast cashier UX, owner dashboard, receipt printing
## Screen 1: Cashier Billing
One page, large input for description; enter quantity/price, Add Line; visible cart, subtotal/discount, select cash/manual-mobile/manual-bank, Paid amount, Confirm and Print. Keyboard-first Enter/Tab. Responsive desktop/tablet; no barcode or product search.
Support optional add repeated line; keep screen uncluttered. Focus on speed with 5–10 line sample invoice.

## Screen 2: Cashier 'Today'
Date strictly fixed to current shop-local date, no date picker, only OWN invoice count, own total, own collected and own bill reprints. Never expose date-range filters or store lifetime totals. Owner-granted TODAY shop aggregate is a clearly labeled opt-in independent permission and not displayed by default.

## Screen 3: Owner
Today total, yesterday/week/month/custom range, invoice list, by-employee breakdown, cash vs recorded manual-mobile/bank, void/refund-adjustment summary and CSV export. Use accurate labels: **Net sales after void**, **Recorded cash collected**, NOT 'profit'. Owner also manages cashier accounts and shop config.

## Screen 4: Platform admin
Tenant list, trial/subscription status, expiry/edit plan with reason and audit, high-level operational counts. No merchant invoice line detail by default.

## Printing
Receipt template 58mm/80mm thermal CSS plus browser A4. Show brand/store, unique invoice number, time Asia/Dhaka, cashier, description/qty/unit price/line amount, discounts/total, payment recorded, optional 'NOT VERIFIED EXTERNAL TRANSFER' if necessary. Browser window.print normally opens dialog; silent print not guaranteed, no native printer integration in V1. Reprint obtains committed receipt snapshot via GET only.
Check Bangla fonts, line breaks, printer margins/thermal width on actual hardware. PDF fallback via browser print. Never begin new sale on reprint.

## Failure states
Loss of connection, invalid price, disabled cashier, expired plan, already posted/duplicate request, printer offline, owner void, session expired. Draft preserved until state resolved; receipt state must distinguish saved from printed. Don't put credentials or customer PII in local storage.

## Offline
Online-only billing in V1. If disconnected, show read-only/temporary draft but DO NOT finalize bill, infer invoice sequence or promise offline sync. True offline is future dedicated architecture.

Sources: https://developer.mozilla.org/en-US/docs/Web/API/Window/print ; https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Media_queries/Printing
