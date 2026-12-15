# GL-05AN — Partial Return recorded Tax / Receivable review (read-only)

**Development branch:** `task/gl05an-return-reconciliation-20261214`, base GitHub Main `75d343c427036608b82d2fbe543c8db13fb1b8e8`.

Owner's existing Return COGS Review now separately presents the *recorded remaining due candidate*:
- Original gross billed invoice `T` and original paid `P` must be reconciled with the invoice payments.
- All independently witnessed partial documents have recorded credit `C` and recorded refund `R` (not externally settled).
- Remaining recorded invoice = `T-C`, remaining recorded payment = `P-R`, candidate due = `T-C-(P-R)`. A negative result, forged credit, mismatched total/payment, over-refund or unknown lifecycle is BLOCKED.
- Original tax snapshot is restricted to privileged SQL sources. The normal app role does not have SELECT on `invoice_tax_snapshots`. This release **does not grant SELECT** or infer original tax, tax split, VAT compliance or journal authority. Status `SOURCE_REQUIRES_PRIVILEGED_READBACK`; original tax and return allocation remain unknown.
- Owner UI validates its API payload and checks arithmetic, related document credit/refund identity, `canPostJournal:false`, `taxAdjustmentPosted:false`, `receivableJournalVerified:false`, `independentRefundSettlementVerified:false`. The panel never writes GL, AR, stock or refund money.

**Verified pcare QA, December 14, 2026:** 6/6 targeted unit cases PASS; existing GL05AH real isolated PG18 integration PASS after removing an initially unauthorized direct tax-table reader; TypeScript PASS; Vite/Node production build PASS. Initial Chrome runs timed out because a previous QA Vite server referenced removed disposable dependencies. After starting Vite from the intact exact-Main checkout and correcting the GL05AN positive browser fixture's `inventoryAssetReconciled` field (plus using the real unverified tax status), the **regular** `npx --no-install playwright test --config browser-tests/gl05an-return-financial.config.ts` completed **8/8 PASS** on pcare. Also independently reproduced 8/8 with an isolated debug config. No browser PASS was claimed before this successful rerun. No canonical migrations, database grants, source-locked posting admission, auto settlement, live financial mutations, or new checkout API.

**Next work, distinct from this read-only slice:** privileged owner-scoped tax snapshot readback + original revenue/tax allocation under serializable source locks, signed receivable compensating journal, independently verified cash/bank/provider refund settlement, Inventory Asset source coverage and external trial-balance reconciliation. Do not infer any of these from recorded refund method/reference. GL05AL/AM remain Main candidate SQL only; REST-09 PR #156 reserves SQL343–348. 
