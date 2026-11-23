# Agent B — ACTIVE exact warranty replacement preflight, 2026-11-23

Repository rahmatullahboss/ozzyl-billing-saas; branch task/final-agent-b-serial-warranty-20261122. Integrated latest A00 622999a2 (combined **105 QA-only** SQL candidates; original **87** registered unchanged), no production/main mutations. Runtime implementation exact SHA `1d364abe9cda0b6eb6da729904e9fe75dadc7103`.

## Actual new functionality

- `src/commerce/exchange-g16-warranty-preflight.ts`: **read-only, owner-scoped** ACTIVE original-sale / original-serial / original-warranty / approved-claim / exact replacement-serial / branch-location eligibility proof, with existing G16 session/branch-principal guard. Requires original immutable physical delivery, sale still POSTED, approved event, original entitlement active at claim creation, no returned original line, replacement AVAILABLE loose serial in proven SALEABLE source location with available physical stock. For alternate product, requires explicit customer agreement and NEW_SALE_TERMS; remaining-original carryover also requires same product and unexpired immutable original warranty.
- GET `/api/shops/:shopId/warranty/claims/:claimId/replacement-preflight?replacementSerialNumber=...&sourceLocationId=...&coveragePolicy=...` owner-only, private/no-store. **Always** returns `advisoryOnly:true,postingAllowed:false`; no money, invoice, stock, return, claim status, or receipt mutation. The actual ACTIVE canonical G10 writer remains blocked.
- `web/commerce/G10ExchangeWorkspace.tsx`: shared React/Capacitor read-only preview action for an approved claim and selected replacement serial when the original quotation is blocked by ACTIVE location writer; verifies server response, stale form invalidation, no automatic POST or control flag activation. All previous legacy receipt recovery and owner review retained.

## Tests (synthetic, isolated)

- Fresh disposable PostgreSQL 18, 105/105 ordered QA-only candidate installation **PASS** (87 registered unchanged); exact original ACTIVE G16 API/stock/transfer/partial return/warranty 18/18 **PASS**. New actual owner authenticated route 200 for approved exact serial; pre-approval and post-rejection 409, same-as-original serial 409, wrong branch/source 409, cashier 403. Original receipt/claim/return history unchanged. Database container removed.
- Browser Chromium 390px real component against mocked transport PASS: old receipt recovery remains; ACTIVE GET-only preflight with exact claim, source and policy, stale serial selection invalidation and **zero ACTIVE exchange POST**. This is not physical device or real browser transport to PostgreSQL.
- Focused tests 29/29 **PASS**, `npm run typecheck` PASS and git diff whitespace check PASS. No performance/real Android physical scanner claim.

## Remaining critical dependency

A00/C/D/B coordinated protected **ACTIVE cross-branch atomic exchange/approved warranty replacement posting** and final G10 Finance settlement/invoice/location writer remains unimplemented. This advisory endpoint cannot be used as authority to bypass any original G16 principal, stock, return, finance, warranty or migration gate. A00 also owns numbered migration admission, independent browser+hardware certification, main merge and production deployment. A00 combined 105 remains QA-only HOLD. Other remaining scope: disabled-runtime delayed handover/cancellation HTTP matrix and physical scanner/printer proof.
