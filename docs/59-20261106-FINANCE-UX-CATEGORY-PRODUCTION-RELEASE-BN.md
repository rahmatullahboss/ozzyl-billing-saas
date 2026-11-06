# Ozzyl Billing SaaS — Finance + Customer/Staff/Delivery UX + Category Production Release

**Release date:** 2026-11-06 (Asia/Dhaka).

**Runtime application source:** `5e14863` (Fastify + React/Vite + PostgreSQL 18).

**Repository main at report preparation:** `a5c4adb` (subsequent documentation/browser-test-only changes; not a different runtime build).

**Previous running source:** `d0fe4ef` (safety & product cost; prior verification in [release 58](58-20261106-SAFETY-PRODUCT-COST-PRODUCTION-RELEASE-BN.md)).

**Public origin:** `https://billing.ozzyl.com` via existing Cloudflare Tunnel. No Hono/Worker, queue, second ledger, or database change beyond migration 024.

## Exact changes in this runtime image

1. Owner reports distinguish **invoice-issuance sales**, **payment-received-date collection**, and **refund-recorded-date outflow**. Recorded refunds are not a claim of payment-provider reversal. Exact aggregate conversion fails closed on unsafe JS integer values; accounting/COGS remains a separate task.
2. Additive forward-only `024_invoice_counter_rls.sql` applies shop-scoped FORCE RLS to `invoice_sequences` and limits app-role privileges. Previous migration 021–023 source and existing invoice numbers are untouched.
3. Customer search gains keyboard selection, already-existing-phone warning, customer detail summary and **new bill for this customer** shortcut. Owner Staff Management gains compact status filters; refund permission is under Settings.
4. Optional advanced orders gain server-filtered **All / Due / Delivery Pending / Overdue Delivery / Completed** views (before pagination), compact KPIs and money/delivery progress. Normal fully paid one-click checkout remains primary.
5. Owner Product Entry now accepts category, optional purchase cost, selling price and optional initial piece-stock in **one atomic product save**. Category must be active in the same shop; archived/foreign categories rejected, existing older PATCH requests preserve category and cost, and category mutation is audited.
6. Earlier tracked-refund/tax guards and historical installment receipts remain intact. No unsupported tracked-order refund or tax-on-credit enablement was introduced.

## Source acceptance on the exact candidate

- After isolated worktree merge and duplicate-cost reconciliation: disposable PostgreSQL **100 PASS, 0 FAIL, 4 environment-gated SKIP**; migration 024 applied and second run no-op; local isolated restore **22 tables, 17 FORCE-RLS** in synthetic fixture.
- Focused catalog PostgreSQL 1/1 PASS: category+cost atomic insert, tenant/archived-category denial, existing API compatibility, category audit, cashier cost privacy. Chrome **5/5 PASS** for Product/Customer/Staff/Due-Delivery/Refund/Print UX, including narrow mobile layout. Previously verified tracked-order Chrome/receipt flows retained.
- Typecheck + Vite/API production build PASS, operations tests **4/4 PASS**, local `npm run restore:qa` PASS, `npm audit --omit=dev --audit-level=high` **0 reported vulnerabilities**.
- The isolated environment previously encountered PostgreSQL **53100 ENOSPC** while shared `/data` was full. The full suite was rerun from a fresh disposable DB after freeing only re-installable dependencies from our own older QA worktree; fresh result **100 PASS / 4 SKIP / 0 FAIL**. Shared volume saturation remains an operations risk.

## Live backup and safe migration

1. Existing application and PostgreSQL both Healthy. Production source before switch matched rollback image ID `sha256:16b64b32d02d2326c377f4c203d90b5f1a7fa1a150cfd26fbfeaca8287ac01e7`. Tagged as `ozzyl-billing:rollback-pre-5e14863-20261106`, retained for app-only rollback.
2. **Fresh encrypted before-deploy production R2 DB archive:** `ozzyl-billing-2026-11-06T17-23-03.489Z-4a8342c5.pgc.gcm` (188,695 encrypted bytes); R2 download SHA-256 MATCH; independent PostgreSQL RESTORE PASS; private media encrypted R2 round trip + restore PASS (**0 objects, 0 active metadata references**).
3. The fresh archive was restored to a **loopback-only disposable PostgreSQL 18**, never migrated on live during preflight. Candidate migration 024 applied twice PASS. **17 financial fingerprints unchanged**, **20 forced-RLS tables**, app-role least privilege, two-tenant RLS probe, expense balance integrity, **10 original invoices** PASS. SHA-256 of encrypted before archive: `c5e2b9b3a15aa20f2c48bef888659d6ec53b420ce848a1e628b0eebea9610bbd`.
4. Built new Docker image from clean committed `5e14863` source, excluding local secrets, `node_modules`, test artifacts and docs. Tag `ozzyl-billing:release-5e14863-20261106`; resulting image `sha256:e5d3f5c0633e4109d45b72f882af1f94cb7825f57b70d6e980065a78aa550fb0`.
5. Retagged that image `ozzyl-billing:public`. Controlled Compose **migrate** completed: `MIGRATION_PASS`, **applied 1, skipped 19, ledger 20**, transactional/checksummed advisory lock. Then **app-only** Compose recreate; PostgreSQL and Tunnel were NOT recreated. No synthetic or real merchant sale was written by release QA.
6. Post-deploy Docker app & PostgreSQL are Healthy; locally `/api/ready` `{"ok":true}`; public-config shows signup enabled and 15-day trial; anonymous Orders API HTTP 401. Running app image matches `e5d3f5...`. Live read-only DB: **20 schema_migrations**, invoice_sequences `relrowsecurity=true` and `relforcerowsecurity=true`, **10 invoices**. The old image ID is still available as rollback.
7. Public Cloudflare HTTPS homepage, `/api/ready`, `/api/public-config`, and current JavaScript asset (`index-CwuWDfMv.js`) returned **HTTP 200 with browser-like user-agent**. A default automated `curl` user-agent receives **403 with `cf-mitigated: challenge`**; this is a Cloudflare security challenge, not evidence of a crashed Fastify origin. **Human authenticated browser testing was not performed**, so do not claim unconditional public automation access or real-user acceptance.
8. **Fresh encrypted after-deploy production R2 DB archive:** `ozzyl-billing-2026-11-06T17-30-22.116Z-53948834.pgc.gcm` (189,813 encrypted bytes); R2 checksum MATCH, isolated PostgreSQL RESTORE PASS and private media restore PASS (**still 0 objects/references**). Archive SHA-256 `657c6eb68af4dedd475ab81a097aa0c0a7039eb8ed42ed1337b1910d43ab473a`. A second independent production-copy preflight applied migration runner twice and again verified **17 unchanged fingerprints**, **20 FORCE-RLS**, least privilege, two-tenant RLS and expense reconciliation; **no mutation to live DB during this test**.

## Limits and follow-up (not release completion claims)

- Physical A5, POS58/POS80, cutter/Bluetooth printer and barcode scan UAT; real Owner/Cashier authenticated billing, collection, handover and refund UAT remain pending. Do not post synthetic financial transactions to live merely to improve test counts.
- Production product-image media directory is not proven durable/active; **0 real stored media objects** means nonempty recovery is NOT certified. Do not enable image uploads until persistent mount plus verified real nonempty backup/restore.
- Dedicated tracked-order return/refund and tax-on-credit remain unsupported by design. Real banking-provider refund settlement is NOT implemented. F3/F5–F9 and global precision/concurrency/PITR/RTO monitoring remain open per [guardrails](50-ENGINEERING-GUARDRAILS-BN.md).
- The shared `/data` host volume reached 100% and caused a disposable QA PostgreSQL ENOSPC; available space later fluctuated, with **about 49 GiB free (97% full)** at final post-deploy check. Production disk alerting, root-cause/capacity policy and safe cleanup are a separate important operations task; no application, shared Docker volume or another agent's data was deleted.
- Docker image rollback is available; a schema change to invoice counter RLS should **not** be destructively rolled back. Any emergency app rollback must verify compatibility with the additive migration 024.

**Verdict: DEPLOYED AND RECOVERY-VERIFIED for the application+024 migration scope.** Remaining device, authenticated human, nonempty-media and operational-capacity gates are explicitly open. This is not a claim that every SaaS backlog item has been completed.

## Addendum — concurrent same-code image refresh (17:38–17:40 UTC)

- At **2026-11-06T17:38:12Z**, a separate operator/agent application-only recreate changed the running Docker image ID to `sha256:3582d01d75d78269c632961e432ab3d045dd6e3404b69b4b96df3d102bfc33b9` (tag `ozzyl-billing:public`). This was **not** our original release image ID, so its occurrence was independently investigated rather than silently treated as the same container.
- The currently running compiled `/app/dist/server/server.js` SHA-256 is **`742a00f8884e15ed0a7f19f51e80d0d4e6d6b882cb8325d4a2f80d5943129329`**, exactly the same as the preserved `ozzyl-billing:release-5e14863-20261106` image. The frontend asset set includes the same `index-CwuWDfMv.js` and `index-DCiTuq8_.css`. This supports **compiled application code parity**, not bit-for-bit Docker-image identity. No additional SQL migration was observed: live ledger remains **20**.
- Current application and PostgreSQL are Healthy; browser-like public HTTPS `/api/ready` returns **200**. The original candidate image remains tagged as `ozzyl-billing:release-5e14863-20261106` and `ozzyl-billing:rollback-pre-a5c4adb-20261106`; the previous `d0fe4ef` image remains tagged `ozzyl-billing:rollback-pre-5e14863-20261106`.
- A fresh **after-refresh encrypted DB+media R2 backup** was taken at **2026-11-06T17:40:50.970Z**: `ozzyl-billing-2026-11-06T17-40-50.970Z-34d3dd25.pgc.gcm` (189,910 bytes), R2 downloaded checksum MATCH, independent DB RESTORE PASS, media RESTORE PASS (0 active objects/references). Encrypted archive SHA-256: `df68d6209a3e17d1172c3d9e961d042a18f93a175b3e767b76835fc34eed2628`.
- **Another restored-production-copy replay** against that new archive succeeded: migration runner twice, **17 unchanged fingerprints**, **20 FORCE-RLS tables**, least-privilege application role, two-tenant isolation and expense reconciliation PASS with **10 original invoices**. No queries mutated the live DB in this post-refresh verification.
- Final observed `/data` free space was about **68 GiB / 95% used**. This improves headroom but does not close the long-term disk-capacity alerting and cleanup work. **Real browser-authenticated user workflow, nonempty media and physical hardware remain unverified.**
