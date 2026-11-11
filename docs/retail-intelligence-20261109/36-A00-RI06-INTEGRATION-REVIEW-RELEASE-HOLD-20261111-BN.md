# A00 — RI-06 Source Integration Review & Release HOLD (11 November 2026)

## Reuse-first integration decision

- Product: **Ozzyl Billing**, existing Fastify/PostgreSQL 18 + shared React/Vite/Capacitor codebase. No second POS or invoice engine.
- Initial reviewed main: `a1a78a9c5fd60661f0c3db245be6a2861fe75778`; RI-06 source integrated without force at `ad9a8ca2db2bd919ef332d6d46aae55cc01985e4`.
- Concurrent latest-main catalog/cash spacing fix `e04fcd37b685344bdcd0f5d72f3da3c6ecb0ba7a` was reconciled non-force into combined integration commit **`59ecea289f62b1195f7541ecc61a1f51dbc61749`**. Do not erase other agents' UI or Android updates.
- RI-06 reuses existing `src/retail/cogs-evidence-routes.ts` and the Owner Product/Stock page; uses `src/retail/ri06-verified-margin-service.ts`, `ri06-verified-gross-margin.ts`, and `web/retail/VerifiedGrossMarginPanel.tsx`. No new SQL migration or posting code.
- It reports **invoice-scoped, evidence-backed gross margin only**, never audited shop-wide net profit. Missing historical cost, untracked products, undelivered items, uncertain source version, returns without recovery evidence, or tax+credit allocation mismatch produce `grossMarginMinor=null`. Exact decimal-poisha arithmetic, 30/60/90-day scope, Owner-only auth, in-transaction role recheck, read-only REPEATABLE READ, per-shop RLS, and bounded pages are preserved. No stock, cash/bank, refund, invoice, settlement or customer-message write added.
- Separate Dealer, RI-07 Consent and RI-05 COGS migrations `040–055` are already present in canonical `main` source, **not** in the currently observed live 35-entry schema. Dealer finance/outbound channels remain default-OFF.

## Independent A00 checks

**Full combined runtime `ad9a8ca2`:**
- 126 discovered native files, 13 isolated PostgreSQL batches: **584 PASS, 8 SKIP, 0 FAIL**. All temporary databases and executor logins deleted.
- 52 discovered browser specs, 26 isolated batches: **88 PASS, 2 intentionally harness-specific SKIP, 0 FAIL**; cleanup all PASS.
- RI-06 focused: 11/11 PASS. TypeScript, Vite/Fastify build, operational suite (18/18), CP84 PostgreSQL18 (17/17), 51 migration apply + replay, 35 Consent/COGS core tests + one real PG18 test PASS.

**Newest runtime `59ecea28`, adding only reviewed CSS/UI and new browser spec after the full matrix:**
- TypeScript and production build PASS; `npm run mobile:android:sync` and Android package config preflight **PASS**, not physical printer or signed Play release.
- RI-06 focused 11/11 PASS.
- CP84 disposable PG18 migration/security/tenant tests: **17/17 PASS**, 51-migration replay unchanged, real Fastify Dealer default-OFF and two-dealer isolation.
- New last-mile dark, catalog/cash and UI spacing browser specs: **3/3 PASS** at latest SHA. Android runtime/emulator and actual physical printer are separate acceptance, not inferred from package config.
- Fresh encrypted production backup `ozzyl-billing-2026-11-11T08-39-46.541Z-1e32efa2.pgc.gcm`: R2 checksum MATCH, independent PostgreSQL RESTORE PASS, private-media RESTORE PASS (1 media object/1 active DB metadata reference). Its isolated PostgreSQL copy upgraded `039 → 055` with 16 new migrations; replay 0 applied/51 skipped; **20 historical metrics**, **12 historical invoices**, **7/7 finance invariants**, app least privilege, old 23+new 4 FORCE RLS and two-tenant probe PASS. **Production database was not mutated.**

## Gate distinction

- **SOURCE REVIEW:** accepted for GitHub-only non-force integration, preserving latest-main source.
- **PRODUCTION MIGRATION/DOCKER RELEASE: HOLD.** The explicit CP84/CP88 runner reports `productionGO:false`; the Owner's physical POS58/80, 38mm-label and cash-drawer UAT issue is still not fully signed, and independent Dealer legal/provider/finance activation gates remain disabled. Barcode scanning witnessed by Owner does not certify every other device. No 040–055 live migration, real commission, SMS/WhatsApp sending or public Android update may be claimed from source tests alone.
- Current live PostgreSQL observed **35 migrations through 039** and application ready endpoint healthy. The RI-06 page cannot use the new COGS tables until 055 is released; **do not deploy the GitHub-only candidate or expose RI-06 without the 040–055 release gate**.
- Runtime/UI changes for installed Android APKs require separate versioned app build, installation, and real-device acceptance. `main` merge alone does not deploy web or Android.
- For future GO: independently approve staged 040–055 release scope and merchant hardware witness; fresh exact-SHA release/rollback and paired R2 DB+media restore gate; controlled migration; production Owner/Cashier/session/tenant smoke; postrelease backup restore and rollback identity. Never force push or retroactively edit applied SQL.
