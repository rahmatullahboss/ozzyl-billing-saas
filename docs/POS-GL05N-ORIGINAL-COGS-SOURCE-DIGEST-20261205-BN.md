# GL-05N — Read-only Original COGS Source Digest Recalculation

**Date:** 2026-12-05. **Repo:** `rahmatullahboss/ozzyl-billing-saas`. **Branch:** `task/gl05n-cogs-source-digest-readonly-20261205`. Feature scope: **exact original COGS source digest only, no journal posting**.

## Purpose
GL05M already compared booked COGS amount, two balanced accounts, stored journal and source audit, but explicitly could not prove that the **current physical COGS source's canonical SHA256** still matched the originally posted immutable digest. Same amount can conceal altered valuation version/source references. GL05N closes that narrow gap.

## Implemented
- SQL271 `g17_recompute_cogs_source_digest(uuid,uuid)` is a bounded, **STABLE SECURITY DEFINER read-only** source reconstruction using GL269's original invoice line and exact SALE stock-movement enumeration, opening or Purchase Order→GRN cost provenance checks, physical units, source version, asset/minor-unit cost and byte-identical SHA256 JSONB construction. Historical GL269 migration remains immutable. SQL271 does NOT call GL262 invoice posting/replay or GL269 COGS writer; does NOT acquire advisory/row locks or insert journals; invalid source is returned as `source_verified=false` with NO fabricated zero cost.
- SQL function inherits signed Owner and shop isolation with explicit `ozzyl_app` grant only on this read-only function. GL269 posting permission and immutable financial table access remain **DENIED**.
- Existing Owner `GET /api/shops/:shopId/accounting/cogs-reconciliation/:invoiceId` and mobile UI reuse GL05K current source proof and GL05M posted amount/audit before invoking SQL271. They only label `POSTED_COGS_SOURCE_DIGEST_MATCHED` if amount, audit, original source proof, canonical recomputed digest, source event count and posted journal all agree. Same cost but changed source digest produces `BOOKED_SOURCE_DIGEST_MISMATCH`, never a fake match.
- Explicit disclaimers `originalInvoiceSourceReplayed=false`, `originalJournalDigestRecomputed=false` (original Invoice source, not COGS), `inventoryAssetBalanceReconciled=false`, `returnsCovered=false`, `financialStatementsCertified=false`, `canPostJournal=false`. This does not establish accounting balance parity or historic invoice source replay.
- UI simply improves the existing Owner COGS Journal & Audit component, without creating new approval/certification, activation or extra posting controls.

## Acceptance evidence
- Isolated PostgreSQL18 GL252–271 chain with GL269 real restricted writer: **byte-exact recomputed SHA matches source_digest of posted journal**, including normal replay. Same source cost with only valuation version changed still recomputes a different digest (detected); restore makes it match; missing opening proof and altered cost fail closed. Ordinary app can call only the read-only function, not GL269 writer.
- Native PG auth/manifest/unit combined **16/16 PASS**, Owner API no invoice/cross-shop/cashier/anonymous proof, GL05N pure contract **3/3 PASS**, TypeScript PASS.
- Mobile Chromium Fiscal+Owner tests **6/6 PASS**, scoped shop lookup and digest status, mobile no horizontal overflow.
- Web Vite & Capacitor sync PASS; Android v39 `1.2.36-cogs-source-digest-qa.20261205` offline debug Gradle PASS. APK SHA256 `db6555d2611b5af03317ba6c64ad4443f2534d59902a4fad13a5d76ffed65a84`; this is **not** a physically installed/production-signed release.

## Follow-on work
Actual Inventory Asset opening and current balance reconciliation across all products; complete original Invoice GL262 independent replay in a verified read-only helper; tracked/partial returns, exchanges and COGS reversal; exactly-once operational app journaling only after complete source coverage. Do not certify P&L or enable automatic posting based solely on this digest verification.
