# GL-05AT-ZA/ZB — PostgreSQL 18 VAT Return source lock + private atomic finance pair

**Date:** 2026-12-16 · **Source-only Main merge:** [PR #192](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/192), `04370288fc564bc25cecf07ce2423342940835fc` · **Roadmap:** GL-05 / TAX-01 · **Accountable integrator:** A00 Finance.
**Base Main:** `da4a59ab5b66aad7d1806a7930c3d3e8e72adcb5` · **Branch:** `task/gl05at-za-pg-vat-finance-source-20261216`.

**VERDICT: MERGED MAIN / VERIFIED LOCAL SYNTHETIC POSITIVE PostgreSQL18 / PRIVATE UNNUMBERED / DEFAULT-OFF / NOT PRODUCTION.** Code and test files are candidates; no statutory VAT correction policy adoption, no genuine merchant return, no independent Cash/Bank/Mobile refund settlement, no runtime finance API activation. No numbered migration or production role changes.

## Exact files and reuse

- `sql/candidates/gl05at_za_vat_finance_source_UNNUMBERED.sql` adds Owner-private `g17_lock_vat_partial_finance_source_candidate(shop,invoice,doc)` with explicit tenant GUC/session. Reuses the existing GL05AL original Invoice+COGS journal/physical return locks and replays R09 EXCLUSIVE original tax with ZX signed immutable G16 allocations. Bounded 100 invoice lines / 50 Return documents / 500 Return lines, original unpaid and refund-free only. Verifies the historical 3-line original journal: Dr AR, Cr Revenue, Cr Sales Tax Payable. Independently recalculates net+VAT per-line cumulative floor, last-line residual, exact signed document credit and physical COGS. Emits a SQL source digest but **never writes any ledger**.
- `sql/candidates/gl05at_zb_vat_finance_pair_UNNUMBERED.sql` adds a second, independent, **default-OFF** candidate VAT finance policy (FORCE-RLS, no normal-app access). Its private `g17_post_tracked_partial_vat_pair_candidate(shop,invoice,doc)` requires an explicitly enabled candidate correction policy *only in isolated QA*. It invokes ZA source verification in the same PostgreSQL transaction; checks original booked and current AR/Revenue/Tax account identities, mapping revisions, open fiscal period, previous signed/journal/audit history and exact replay. It REUSES the existing private GL05AM COGS restoration writer; only then posts **Dr Revenue 100 + Dr VAT Liability 10 / Cr Accounts Receivable 110** for the verified synthetic Return, with immutable audited receipts. GL05AM writes **Dr Inventory Asset 20 / Cr COGS 20**. A failing Revenue/VAT INSERT aborts the whole transaction, including COGS. No new ledger table or duplicate COGS engine.
- `tests/gl05at-zb-vat-journal-pg18-fixture.ts` extends the existing **real authenticated ZY G16** source path with approved COGS opening, real G16 SALE/RETURN automatic COGS events and booked tracked original Invoice+COGS journals. Exercises two Return documents, default-OFF Owner denial, synthetic isolated policy ON, replay, actual injected Revenue/VAT failure after COGS, no orphan journal, concurrent invoice-lock conflict, cross-tenant and invalid Owner session denial. It does not create fake direct COGS snapshots; it uses existing automatic events.
- `tests/gl05at-zy-vat-g16-positive-pg18-fixture.ts` conditionally wires the ZB finance fixture without affecting normal ZY tests.
- `scripts/gl05ai-partial-money-pg18-qa.mjs` loads ZA/ZB candidates only when the explicit `GL05AT_ZA_LOCAL_QA` and `GL05AT_ZB_LOCAL_QA` flags are set, verifies no app/Public EXECUTE, FORCE-RLS/default-OFF and autonomous negative calls, and checks six **isolated synthetic-only** journal rows. Existing production/QA target guards, Docker auto-remove and original regression remain.

## Verification actually executed via $pos on PKR host pcare

**Exact source:** isolated Git clone at `/data/pos/gl05at-za-qa-20261216` of this branch, not the shared A00 checkout. `postgres:18` disposable Docker instance bound to randomized loopback port; app and owner test credentials ephemeral, cleanup on completion. Command:

```sh
env -u CI GL05AT_ZA_LOCAL_QA=YES GL05AT_ZB_LOCAL_QA=YES \
 GL05AT_ZB_POSITIVE_QA=YES GL05AT_ZY_LOCAL_QA=YES \
 GL05AL_LOCAL_QA=YES GL05AT_ZX_LOCAL_QA=YES \
 node --import tsx scripts/gl05ai-partial-money-pg18-qa.mjs
```

**Exit 0 / PASS** at task head `5751b5fd3dc03d48b100d41fe2564e51f1d12757`:

- **336/336 canonical PostgreSQL18 migrations apply + 336/336 replay**; installed historical G16 SQL236 unmodified.
- ZA private SQL compile and authenticated Owner/tenant requirement, anonymous denial.
- ZB SQL compile, FORCE-RLS VAT policy, enabled default **false**, app/Public EXECUTE denied.
- Real authenticated app Owner G16 RESERVE/HANDOVER and two **signed VAT-bearing Partial Return** transactions + automatic COGS evidence.
- Original tracked Invoice actual Dr AR 220 / Cr Revenue 200 / Cr Tax Liability 20 and original COGS pairing, then two actual Return pairs. Physical stock 5→3→4→5; Returns net 100/VAT10/credit110 each; COGS restored 20 each.
- **Fault injection**: Revenue/VAT journal INSERT rejection after COGS writer, rollback to SAVEPOINT; no stranded COGS journal or signed audit.
- **Exact retry** returns original journal IDs, no duplicate. Competing Owner transaction holding invoice FOR UPDATE makes concurrent replay fail closed; later replay exact.
- Cross-tenant shop GUC and invalid Owner token rejected. No normal-app arbitrary GL INSERT/SELECT privileges.
- Previous GL05AI canonical role/tenant/immutable journal readback remains PASS.

**Last SQL hardening:** source-only ZB additionally recomputes immutable prior-journal SHA-256 receipt; the full disposable PostgreSQL18 command above was rerun on head `5751b5fd3dc03d48b100d41fe2564e51f1d12757` with exit 0. **Full TypeScript**: `./node_modules/.bin/tsc --noEmit` exit 0 on same isolated branch. No full Vite/browser build was claimed; no new UI/API is included.

## Release hold, even though positive synthetic journal QA passed

1. VAT correction/credit-note policy must be independently verified against applicable Bangladesh tax rules, versioned, and approved; current synthetic enabled row is not such approval.
2. Only **one tenant/one simple PCS original invoice line/two partial Return documents**, originally **unpaid** with **zero refunds**, was tested for actual financial posting. Multi-line signed G16, multiple tenants and other fiscal-period boundaries need their own positive/negative E2E tests.
3. Provider/cash/bank/mobile settlement, paid invoices, refunded or damaged/serial/pharmacy/mixed returns, actual merchant data, provider receipt reconciliation, and genuine business operations remain out of scope.
4. Source files stay **UNNUMBERED**, function/table not installed in production, no ordinary app EXECUTE, no HTTP finance posting endpoint or TAX activation. Any future numbered release requires reviewed policy, security/tenant/regression gates and explicit go/no-go decision.

**Production safety:** No Production DB connection or mutation executed. Source-only PR #192 is MERGED; no SQL candidate installed in Production and no financial posting or VAT correction permission enabled.
