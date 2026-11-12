# Ozzyl Billing — G19 Bangladesh VAT / EFD / SDC Compliance Research

Reviewed: 2026-11-12 (Asia/Dhaka). A00/Agent15 research and current-source audit.
**Disposition: RESEARCH ONLY / fiscal feature OFF / NO-GO certification**.
This is an engineering research checklist, not legal, tax or regulator approval.

## Official sources and version risk

1. Bangladesh National Board of Revenue (NBR) VAT FAQ:
   https://nbr.gov.bd/faq/vat-faq
   - The official FAQ describes VAT-6.3 as a tax invoice and lists seller BIN,
     applicable buyer details/BIN, invoice number, goods/services, quantity,
     value and tax. Its document FAQ refers to five-year VAT document
     retention. Independently confirm applicable and updated law per merchant.
2. NBR General Order No. 09/VAT/2019 (historical instrument; original PDF,
   visually checked pages 1 and 3):
   https://nbr.gov.bd/uploads/general-orders/GO-091.pdf
   - The original instrument identifies categories/selected establishments
     and requirements for EFD/SDC/POS integration. It describes central EFDMS
     authorization, distinct fiscal code/number and QR on fiscal challans,
     event data integrity, periodic X/Z reporting and SDC behavior for
     businesses using an existing POS. It does **not** grant Ozzyl approval.
   - The historic categories, geographic and turnover scopes may have been
     amended since 2019. **Never turn that old list into a universal or current
     applicability rule.** Require an up-to-date local commissioner/regulatory
     determination for the specific merchant and location.
3. Current NBR VAT SRO register:
   https://nbr.gov.bd/regulations/sros/vat-sros
   - This register includes later amendments, among them 19 Nov 2025
     VAT Rules amendments and SRO 125-Ain/2026/330-Mushak dated 11 June 2026.
     A00 did not certify the full consolidated effect of those instruments.
4. NBR VAT FAQ English general:
   https://nbr.gov.bd/faq/vat-faq/eng
   - Questions distinguish VAT registration/enlistment and exemptions.
     Merchant category, actual turnover, taxable supply and applicable
     exemption must be checked, not inferred from a POS software install.

## Current software source-to-requirement gap map

| Authority / need | Existing Ozzyl source | Actual status / gap |
| --- | --- | --- |
| Merchant BIN, registration and applicability | shop settings, generic invoices, identity | No verified NBR merchant credential or regulatory classification authority; BIN presence alone cannot certify a fiscal sale |
| VAT 6.3 tax invoice identity | `web/InvoiceTemplates.tsx`, `web/thermal-receipt.ts` | Ordinary POS receipt templates, no approved VAT-6.3 formatting and NBR clearance certificate |
| VAT-exclusive calculation | `src/retail/tax-service.ts`, `src/retail/tax-schema.ts`, `web/retail/TaxSettings.tsx` | QA-only exact basic calculation; `taxQaActivationAvailable()` explicitly returns false in production; activation OFF |
| Fiscal authorization code, QR and real-time forwarding | no authenticated NBR/EFDMS/SDC integration in current source | NOT IMPLEMENTED; ordinary stock QR/product barcode is not fiscal clearance |
| Serial numbering / branch sequencing | existing shop invoice_no, draft/void/refund | Ordinary invoice numbers cannot be asserted as compliant financial-year, site-specific fiscal sequence |
| Credit/debit notes and refund adjustments | immutable original invoice, full/partial return, refunds, tax snapshots | Existing commercial return is not automatically an approved VAT credit-note or official tax adjustment |
| Reporting and retention | shop reports, encrypted DB and private-media backup | Cannot substitute generic CSV/snapshots for registered VAT 6.1/6.2/6.3 ledgers, EFD X/Z reports and legally approved retention |
| Customer / buyer details | customer directory, checkout | User-supplied fields, no merchant-specific purchaser BIN validation for prescribed cases |
| Platform / print hardware | POS58/POS80, A4/A5/Letter, Android PrintManager/Share | Printable ordinary receipts do not grant certified EFD, SDC or PKI device/software authority |

## Engineering acceptance before *considering* fiscal activation

1. Obtain counsel/NBR or qualified VAT practitioner's written applicability
   decision for each participating merchant type, location, turnover and
   exemption/registration status under the currently applicable consolidated
   rules; record exact primary-source versions and approved document templates.
2. Obtain direct NBR-authorized EFDMS/SDC/PKI integration and approved
   provider/equipment agreement, identity, certificate custody, test sandbox,
   vendor audit and regulator acceptance. No self-issued NBR-looking QR.
3. Design an immutable fiscal journal distinct from ordinary POS receipt
   presentation: certified external authorization code linked one-to-one to
   original commercial posting, site/fiscal-year sequence, failed/unknown
   authorization state, idempotency, reconciled X/Z returns and audit trail.
   **No offline fiscal SUCCESS on an unacknowledged authorization**.
4. Independent exact-money/tax/rate/mixed-rate/discount/refund/credit-note,
   tenant/BIN, multi-branch, clock/Asia-Dhaka and tamper/replay tests on
   disposable PG18, real approved device/sandbox and legal review.
5. Require separately approved forward-only migration, encrypted DB+private
   media independent restore, privacy and retention review, merchant training,
   rollback/failback and A00 release authority before activating fiscal UI.
6. Until then retain `config.production` tax activation hard-OFF, public
   ordinary-receipt disclaimers and no NBR certification or clearance claims.

**A00 result:** no fiscal route, production tax policy, invoice writer, refund
ledger, provider credential, government connection or printer driver changed.
