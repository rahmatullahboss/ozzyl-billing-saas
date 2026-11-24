# Agent 4 — Actual authenticated React → Fastify → PG18 original Pharmacy return

**2026-11-24 · QA_ONLY / NOT_ADMITTED / NO PRODUCTION RELEASE**

Repository: `rahmatullahboss/ozzyl-billing-saas`
Source baseline: `origin/integration/a00-final-complete-20261122` at **`ce23d5ac8e71bb4dd02ced0e4c7d33fc68f165be`**. Task branch: `task/agent4-canonical-pharmacy-20261123-gpt6`. Prior task acceptance: `308b69b73a4d05cd7cdd5f9d93cc60c1ad680854`.

## Findings — source-first and red-to-green

The canonical original G16 tracked-order, pharmacy batch claim, handover, return, WAC/COGS and idempotency writers already exist and remain unchanged. This test revealed **two existing React integration failures**, not missing stock or refund engines:

1. `web/TrackedOrders.tsx`: After actual React handover, the original mutation receipt replaced the selected detailed order and omitted narrow owner-only `g16PartialReturnLocation` capabilities. The partial-return form consequently could not offer a receiving location. After successful authenticated original mutation, nonblocking authenticated `getTrackedOrder` refreshes full detail only for the same invoice and nonolder `updatedAt`. This read cannot turn an already committed write into a failed write, and it does not cause any second financial/physical operation.
2. `web/retail/PartialReturnDialog.tsx`: The form read `g16FullReturnLocation` for all paths, but for original Pharmacy partial-only custody the backend intentionally returns **`g16PartialReturnLocation` while `g16FullReturnLocation=null`**. It now uses the partial-only location as preferred source for dropdown and original receipt guard, without enabling unsupported FULL_RETURN.
3. New `scripts/agent4-pharmacy-real-browser-pg18-qa.ts` invoked through opt-in `AGENT4_PHARMACY_REAL_BROWSER_QA=YES` on existing `scripts/a00-g16-pharmacy-location-http-qa.ts`. Uses actual built React static frontend served by actual Fastify on 127.0.0.1, authenticated Chrome browser, original PostgreSQL 18 source, and strict production/localhost QA guards. No mocked or intercepted HTTP endpoints.

The first real browser run returned original 403 INVALID_ORIGIN until the synthetic local frontend's `APP_ORIGIN` matched the same-origin QA port; this was a **harness configuration**, not a production bypass. Original 409 PRODUCT_IDENTITY_INVALID until fixture line description matched canonical catalog identity; browser/customer phone had to be unique to avoid canonical previous-customer name reuse. Both are actual existing business safeguards preserved, not modified. Browser original tracked-order POST now executes under the exact authenticated browser session, and original owner login is respected.

## Actual new end-to-end evidence

Disposable local **PostgreSQL 18**, port **55870**, `g16qa`: original registered **87/87** migrations, previously pinned A00 **110 unnumbered QA candidates**, then five original Agent 4 proposals in exact order, all *only in disposable DB*. The current merged A00 also stages Agent 1 one-sided and Agent 3 CASH SQL candidates without admitting them.

`AGENT4_PHARMACY_REAL_BROWSER_QA=YES` runs from the real original source harness, with `AGENT4_PHARMACY_POSTING_QA=YES`, `AGENT_C_PHARMACY_LOSS_QA=YES`, `AGENT_C_PHARMACY_DISPOSAL_QA=YES`, and `A00_COMBINED_DISPOSABLE_QA=YES`.

- **11/11 PASS** original G16/Pharmacy Fastify-PG18 tests, including one complete new real browser scenario (no HTTP route mocks).
- Actual Chrome navigates the original **React Tracked Orders screen**; same-origin authenticated browser POST creates original delayed order for 2 of an identified 5-unit original GRN batch, exact original **2 units RESERVED**. **This checkout POST is issued from the browser using its authenticated API, not from the React checkout form.**
- Chrome searches/selects original order in real React UI and **clicks handover**; original PostgreSQL SALE movement 1 for 2 pieces, remaining claim 0, physical stock -2.
- On **the same mounted React screen**, Chrome clicks the actual `পণ্যভিত্তিক আংশিক রিটার্ন` button, inputs physically received 2, inspection checked, chooses newly working original Pharmacy-only partial return location, obtains the server quote (HTTP 200), confirms, **clicks original React return submit** (HTTP 201). Original invoice becomes REFUNDED, original lot **saleable 0, quarantine 5** (all 3 remaining unsold plus 2 returned), no unqualified resale.
- Original canonical financial events: **one SALE COGS, one RETURN COGS**, no unknown cost; original SALE cost and RETURN cost match exactly and are positive.
- Browser retries **the same exact original return body and idempotency key** against original Fastify API; replay HTTP **200**, same `returnId`, exactly one return record in PostgreSQL.
- Real Chromium console `pageerror`: **none**.
- `npm run typecheck`: PASS. `npm run build`: PASS (React/Vite+Fastify/esbuild; existing third-party comment and chunk size warnings only). `git diff --check`: PASS.

## Boundaries and remaining final gates

- This is a **real React UI handover and return**, and a **real same-origin browser API checkout**; it does **not** prove the separate full React checkout form and catalog-selection UI. That UI needs independent coverage at the exact final frozen combined A00 SHA.
- Actual CASH/manual-mobile/bank refund with real original recorded payments, especially CASH shift/drawer/Agent 3 mixed-source authority, remains separate; this specific browser case was unpaid with `refundAmountMinor=0`. Existing Agent 4 synthetic API `MANUAL_BANK` refund and COGS proof do not represent true bank settlement.
- Prior 30/30 G16 pharmacy posting, 17/17 stock custody, 49/49 source, and 1/1 fixture relocation evidence are prior runs and must **not** be represented as this new exact-SHA single browser run.
- A00 owns independent final same-SHA PG18, source/role/tenant/RLS, all-installation migration numbering/admission, approved recovery, and clean production gate. Operator/legal classification, physical medicine inspection, Android camera and printer hardware merchant tests remain explicitly external HOLD.
- The five original Agent 4 SQL proposals remain **UNNUMBERED / QA_ONLY / NOT_ADMITTED**. No new schema, stock, money, operator or deployment engine created. **Do not merge main, deploy, enable flags, claim licensed pharmacy signoff, or perform live DB writes.**
