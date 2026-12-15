# REST-09G — বাস্তব PostgreSQL18 / Fastify Merchant Workflow QA (15 Dec 2026)

**VERDICT: ISOLATED PG18 + AUTHENTICATED HTTP QA PASS.** This closes the specific REST-09F *synthetic* owner Catalog → Ticket → Kitchen KOT → Recipe evidence test previously blocked by Docker readiness. **It does not represent real Production merchant UAT**, nor a new Production deployment.

## What was tested

- Approved `pcare` host, exclusively with the **`$pos` connector** and the permitted `OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare` guard.
- Disposable official **PostgreSQL 18.6** (image `postgres:18-alpine`), bound only to `127.0.0.1` through Docker random loopback port, no Production DB credentials, no host data mount and no real POS merchant data. All **335 numbered SQL migrations** applied successfully in the disposable DB. Test fixture uses synthetic Owner/Cashier/foreign Owner sessions and original KOT, prepared food, payment, GL and invoice data.
- The real Fastify app was loaded against the disposable PostgreSQL DB and tested through **actual HTTP route handlers** with authenticated session cookies, not mocks.
- **REST09F Catalog/KOT lineage:** authenticated Owner GET `/restaurant/menu-catalog` returns only the active non-stock-tracked cooked Menu and its correct published Recipe state. Raw Stock ingredient excluded. Anonymous and foreign Shop requests denied; oversized search rejected.
- New Ticket POST accepts the canonical Menu Product ID, corresponding item POST preserves that ID, Ticket GET returns the same ID, and Kitchen Dispatch POST persists a **complete KOT-time Recipe Evidence plan** for the same Menu ID.
- The KOT's **persisted PostgreSQL JSON snapshot** and SHA-256 source receipt match the returned dispatch. A second Kitchen Dispatch POST with the **exact same idempotency key** returns the existing KOT and creates no duplicate. The test also checks Recipe SHA-256 from the actual immutable published Recipe; the old synthetic fixture's placeholder SHA was not incorrectly treated as verified.
- **REST09D Owner financial activation:** default OFF, verified Owner-only toggles, two-Shop isolation, Cashier denial, duplicate request exact replay, same-version competing POST conflict, immutable audit, direct app-role write denied, and out-of-band authority drift fail-closed. Disabled toggles remain OFF when returned to default.
- **Recorded-only Refund:** original invoice/payment/GL evidence is present in the synthetic PG18 fixture. Two concurrent identical Owner Refund requests result in exactly **one Refund, one financial journal, one receipt**; retry returns the same identity, alternative request key rejected. No raw ingredient stock restoration or external bank/cash transfer is asserted. Financial release OFF denies new posting.
- **QA data cleanup:** temporary `rest09f-probe-pg18-20261215` auto-removable Docker PostgreSQL container was removed after the final successful test. Docker version/image and loopback binding independently verified. No Production monetary or Stock data was modified.

## Why earlier attempts failed and what changed

1. An overloaded Docker host caused automatic startup timeouts; independent official PostgreSQL18.6 probe and direct `psql` verified it can start normally.
2. The local QA script now accepts a strictly named, isolated, previously initialized ephemeral PG18 container through `REST09_LOCAL_QA_PG_CONTAINER=rest09f-probe-pg18-20261215`. It validates Docker image, bridge network, AutoRemove, and only the official anonymous PostgreSQL volume; requires an **empty** database before use; cleans up the probe container after completion.
3. The previous new-KOT test omitted `OZZYL_RESTAURANT_KOT_RECIPE_EVIDENCE_ENABLED=true`. It is explicitly enabled **in the disposable test process only**, not by mutating Production settings.
4. The historical synthetic Recipe fixture used `repeat('b',64)` as a placeholder hash. The QA script replaces that fixture-only placeholder with a hash calculated from the exact Menu Product, Recipe version and ingredient quantity. The live application Recipe validation is unchanged.
5. The test additionally verifies the persisted KOT data and duplicate replay, not only the API response.

## Reproducible isolated QA invocation

After provisioning a **fresh auto-removable PostgreSQL18 Docker container** named exactly `rest09f-probe-pg18-20261215`, bound to a loopback-only random port and verified empty:

```sh
env OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare REST09_LOCAL_QA_PG_CONTAINER=rest09f-probe-pg18-20261215 node --import tsx scripts/qa/rest09d-owner-activation-pg18-http.mjs
```

**Observed exit code 0**, with 18 printed QA milestones (15 explicit PASS markers plus 3 verified setup/seed milestones), including `REST09F_REAL_OWNER_MENU_PRODUCT_TICKET_KOT_RECIPE_LINEAGE_PASS`, `REST09F_SAVED_KOT_PRODUCT_ID_PERSISTENCE_AND_REPLAY_PASS`, `REST09_HTTP_CONCURRENT_SAME_KEY_ONE_POST_ONE_REPLAY_PASS`, `REST09_HTTP_FINAL_EXACT_ONCE_GL_AND_NO_RAW_RESTOCK_PASS`, and Owner/ACL/audit/authority-drift protections.

Earlier REST09F: 3/3 read-only menu contract tests, 5/5 real Chromium mobile UI tests, full TypeScript + Web/API build **PASS** and Production app-only rollout already verified. Current independent Production readback remains **Healthy, SQL 335/335, 0 opted-in Restaurant Shops, 0 Restaurant Tickets, 0 financial activation events, 0 Shop Prepared Authorities, 0 Shop Refund Authorities**.

## Final separation of release vs UAT

**Product code, Database migration, Browser UX, Owner permissions, KOT/Recipe proof and synthetic finance integration: verified.** Actual **merchant-operated Production UAT remains contingent** on a real Shop Owner enabling Restaurant/Cafe and G16, publishing a genuine Menu/Ingredient Recipe, acquiring source-verified ingredient stock and transacting a real order. No synthetic Production transactions, fabricated settlement, bank payout, or false completion claims. Recorded-only Refund never transfers external money.

See [REST-09F Production Report](POS-REST09F-MENU-TICKET-PRODUCT-LINK-20261215-BN.md) and [Master Tracker](POS-MASTER-TRACKER-BN.md).
