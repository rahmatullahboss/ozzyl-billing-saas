# REST-09J — Production Restaurant Merchant UAT: বাস্তব GO/NO-GO Audit (16 December 2026)

## সিদ্ধান্ত — **HOLD (প্রকৃত Merchant UAT অসম্পন্ন)**

REST-09A–I-এর source, PG18 335 migrations, Owner Setup UX এবং isolated PG18 authenticated end-to-end tests সম্পন্ন। এর পরও বাস্তব Merchant-operated Production UAT **PASS নয়**। আগের প্রতিবেদনে এটিকে শুধু “Shop নেই” বলা হয়েছিল; ১৬ ডিসেম্বরের নতুন independent audit আরও একটি গুরুত্বপূর্ণ বাধা নিশ্চিত করেছে: **Production `OZZYL_G16_RUNTIME_ENABLED` চালু নেই**। এটি Shop-specific Restaurant finance switches থেকে স্বাধীন, Global G16 inventory/finance release gate।

### Verified Production audit (2026-12-16 05:56:06 UTC / 11:56:06 Asia/Dhaka)

Read-only runner: `REST09J_READ_ONLY_AUDIT=YES node scripts/qa/rest09j-production-merchant-audit-readonly.mjs`. Command successfully completed and returned structured **`REST09_MERCHANT_UAT_HOLD`** with `productionMutationCount=0`.

| Source / gate | Verified |
| --- | --- |
| Production image | `ozzyl-billing:rest09i-web-79a168-20261216`, Healthy |
| Production backend source | `2fddbcab728ac48705555223c2e921aea6a9e79b` (REST-09F; Web releases deliberately did not deploy concurrent GL source) |
| Direct API readiness | HTTP 200 / `ok=true` |
| PostgreSQL 18 canonical numbered migrations | **335** |
| Paired encrypted R2 DB + private media restore evidence | **Fresh PASS**, last marker `2026-12-16T03:25:02.094Z` |
| Global G16 runtime | **OFF** (`OZZYL_G16_RUNTIME_ENABLED` is not `true`) |
| Existing Production Shops | **8** |
| Enabled Restaurant Shops | **0** |
| G16 `ACTIVE` Shop Authorities | **0** |
| Published Restaurant Recipes | **0** |
| Active SALEABLE locations | **0** |
| Canonical GL chart accounts | **0** |
| Restaurant Tickets | **0** |
| Restaurant Finance Activation events | **0** |
| Enabled Prepared / Recorded Refund Shop authorities | **0 / 0** |

**The actual blockers are:**

1. **G16_RUNTIME_RELEASE_DISABLED** — Production global G16 runtime OFF. The existing backend’s `g16RuntimeEnabled()` strictly tests `process.env.OZZYL_G16_RUNTIME_ENABLED === 'true'`; leaving it unset means OFF.
2. **NO_OWNER_ENABLED_RESTAURANT_SHOP** — a legitimate Owner has not enabled any real Restaurant/Cafe Shop.
3. **NO_G16_ACTIVE_SHOP** — no Shop is ACTIVE for independent source-location Stock authority.
4. **NO_PUBLISHED_RESTAURANT_RECIPE** and **NO_ACTIVE_SALEABLE_LOCATION** — missing real Menu Ingredient recipe and source stock.
5. **NO_CANONICAL_GL_CHART** — no actual original GL chart account setup.
6. **NO_GENUINE_RESTAURANT_TICKET_EVIDENCE** — no real merchant-operated KOT/Invoice/Payment trail.

### Why not “just set the global flag to ON”?

Earlier G16 A00 handoff documentation explicitly carried a **P0 release HOLD** until single-writer location stock cutover, opening stock/reservation provenance, branch-aware original checkout/collection/refund attribution, full cross-module PostgreSQL QA, signed migration provenance and restored-production rollback/failback acceptance. Those are distinct from REST-09's now-passing synthetic KOT, SQL and Owner-activation tests. Older hold documentation may not reflect every subsequent G16 implementation; it is **not proof that all current G16 blockers remain unresolved**, but it is positive evidence that a separate independent G16 release acceptance is mandatory.

Therefore this audit **does not** enable `OZZYL_G16_RUNTIME_ENABLED`, `VITE_G16_BRANCH_UI_ENABLED` or any Shop authority. Such a Global change could affect existing non-Restaurant Shops, Stock/GL sources and money calculations. Do not assume the Owner's generic instruction “complete” waives that release gate. Do not create artificial real Production financial transactions or modify existing Shop business focus to masquerade as a Restaurant.

### Completed now — reusable, read-only release evidence

- `scripts/qa/rest09j-merchant-gate-core.mjs`: a pure, fail-closed assessment of actual Product, Shop, Source Stock, GL, application, runtime and Backup gates. No I/O or mutation.
- `scripts/qa/rest09j-production-merchant-audit-readonly.mjs`: explicit host/operator guard, fixed named Docker health checks, bounded read-only SQL counts, direct `/api/ready` and pre-existing paired restore-freshness audit. No credentials, patient/customer/member identity or raw account data printed. No Production changes.
- `tests/rest09j-merchant-gate-readonly.test.mjs`: **6/6 PASS**, including current HOLD, future positive aggregate counts never auto-PASS, independent backup/health/SQL stops and adversarial invalid counts/flags.
- Live audit exit **0** means the **audit ran successfully**, not UAT GO. The structured `status` field remains **HOLD**. Even with future positive counts it becomes only `REST09_MERCHANT_UAT_EVIDENCE_REVIEW_REQUIRED` and `merchantUatComplete=false`, because aggregate evidence does not show all sources belong to one Shop.

### Conditions for final real Merchant acceptance

1. Review latest G16 A00 global source/migration/finance compatibility, identify whether the documented HOLD requirements are now satisfied, and obtain an independently approved, backed-up, staged **G16 Production release**. Do not flip a global feature flag without this.
2. A real authorized Owner enables their own Restaurant/Cafe Shop, validates active G16 Branch/Source Location, physically substantiates opening ingredient stock and original cost/provenance, sets up canonical GL chart, and publishes a real Menu-to-Recipe mapping.
3. That Owner creates a bona fide Table/Ticket, dispatches signed KOT, verifies actual Ingredient Posting, COGS/GL and canonical bill/payment once. If a genuine commercial refund applies, separately verify Recorded-only Refund against original evidence; do **not** claim external bank/cash transfer or restock cooked inputs.
4. Cross-check a single Shop's canonical source IDs and financial/stock totals for isolation, idempotent replay and real transactions. Only then certify merchant-operated Production UAT separately. The reusable aggregate audit cannot certify it.

**Current scope completed:** G16/Restaurant gate discovery, read-only evidence tool, adversarial tests and explicit decision. **Current Production status remains HOLD for real merchant-operated UAT.** No new app release, data migration, credential change, financial posting or permission activation was needed or performed.
