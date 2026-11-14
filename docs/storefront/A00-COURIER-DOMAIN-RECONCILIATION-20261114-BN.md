# Ozzyl Billing — A00 Courier / Storefront Integration Handoff
**Date:** 2026-11-14 · **Status:** source implementation and isolated QA only; production release HOLD.

## Source provenance and ownership
- A00 reviewed base: `integration/a00-feature-followup-review-20261114`, `57e439169ef82353c3b51758bb65c5d62555f692`.
- Isolated task branch: `task/ozzyl-courier-domains-reconcile-20261114`.
- Reconciled upstream PR #26 (`feat/storefront-courier-domains-20261113`, `969d3c94107115e232fd9ef009d487f35a7ebd0d`) plus PR #27 (`review/pathao-merchant-store-verify-guard-20261113`, `9ffe5f945126ead6065c257d021f9f3841bf5d9e`).
- A00 alone owns shared-source integration, migration reservations, main push and production release authorization. No live provider, Cloudflare, production database, backup, cron or Docker mutation performed.

## Forward-only SQL proposal (UNAPPROVED namespace)
The original A00 migration manifest entries **001–081** remain unchanged, including 065 G11; 066 storefront request; 067 Warranty; 068 Cycle Count; 069 Variants; 080 Barcode; 081 Smart Pack. The old courier SQL filenames 067–070 MUST NOT be used and have been renamed in this branch only:

| Reviewed PR SQL (historical, incompatible) | Proposed new candidate |
|---|---|
| 067_storefront_courier.sql | 082_storefront_courier.sql |
| 068_storefront_custom_domains.sql | 083_storefront_custom_domains.sql |
| 069_merchant_pathao_courier.sql | 084_merchant_pathao_courier.sql |
| 070_courier_environment_evidence.sql | 085_courier_environment_evidence.sql |

**A00 must confirm that 082–085 are unreserved in all concurrent owners before accepting this manifest.** The experimental `069_storefront_merchant_pathao.sql` alternative remains prohibited. The migrator still authenticates checksums and guards the known production 065-then-080 history. A disposable PG18 migrated the 71-file manifest successfully; this does **not** certify the populated production upgrade or authorize live SQL.

## Integrated behavior and safety contract
- Reuses existing 066 `storefront_order_requests`, canonical tracked invoice/order writer, customer, product and stock reservations. Courier queue write stays inside canonical order acceptance transaction; provider HTTP runs only after COMMIT. Shipping status never posts payment, delivery handover, refund, or finance settlement.
- Merchant-owned encrypted Steadfast/Pathao keys with per-shop AES-256-GCM authenticated associated data and FORCE RLS; owner-only management, no global courier provider credentials, secrets or OAuth tokens returned to client.
- Pathao merchant Store ID active-account verification uses short-lived per-shop OAuth and read-only `GET /aladdin/api/v1/stores`; inactive, foreign and invalid IDs fail closed. Per-shop credential/provider rotation is denied with unresolved `READY`, `DISPATCHING`, or `RECONCILE_REQUIRED` shipments. Pathao live booking remains default OFF.
- Provider booking uses one shipment per shop/invoice and bounded attempt count. Unknown timeout/provider failure requires read-only or manual reconciliation; never blind retry. New defensive change: an unexpected adapter throw is also **ambiguous**, not a confirmed rejection; it cannot enable duplicate booking.
- New exact-money helper compares database BIGINT paid/total/quoted values before Number conversion, rejects paid or altered totals, unsafe inputs and amounts above courier COD range. No fabricated collection.
- Custom domain request uses strict hostname normalization and owner TXT proof, CNAME matching, Cloudflare-hostname ID and active edge TLS verification. Only verified active shop mapping can serve public routes on a custom host; management APIs, wrong-store access and unsupported mutations are denied. Unknown edge outcomes fail closed and require reconciliation.
- React/Vite UI remains shared with Capacitor Android; no new native billing/checkout/finance engine.

## Focused local QA completed
| Test / build command | Outcome |
|---|---|
| `node --import tsx --test tests/storefront-policy.test.ts tests/storefront-courier-domain-policy.test.ts tests/storefront-courier-money-safety.test.ts tests/pathao-courier-policy.test.ts tests/cp80-forward-only-migrations.test.ts tests/migration-manifest.test.ts` | 28 PASS / 0 FAIL / 0 SKIP |
| `node --import tsx scripts/verify-storefront-disposable-qa.ts` | 71/71 forward SQL applied to disposable PG18; checksum-authenticated replay applied 0/skipped 71 (zero new DDL), real Fastify + two-tenant storefront QA 5 PASS / 0 FAIL / 0 SKIP; disposable database destroyed |
| `node --import tsx --test tests/agent13-f6-pg18-runner-policy.test.ts tests/a00-055-release-readiness.test.mjs` | 14 PASS / 0 FAIL / 0 SKIP; old operator gates retained, not extended to 71 |
| `node --import tsx --test tests/g11-m4-webhook-routes.test.ts tests/agent13-f6-pg18-runner-policy.test.ts` | 5 PASS / 0 FAIL / 0 SKIP (2 previously counted runner tests); webhook CSRF exemption remains exact |
| `node scripts/verify-storefront-browser.mjs` | Mobile checkout smoke PASS |
| `npx playwright test -c browser-tests/storefront.mock.config.ts` | Desktop/mobile browser 2 PASS / 0 FAIL / 0 SKIP |
| `npm run typecheck` and `npm run build` | PASS (non-blocking existing large JS chunk warning) |

Focused negative coverage: cross-shop ownership, wrong host, inactive Pathao Store ID, invalid OAuth, rotation during unresolved bookings, money/weight validation, uncertain booking, idempotent request, encrypted credential isolation, carrier status without financial mutation. Existing unchanged 67-file A00 regression and recovery evidence is **not** falsely attributed to the new 71-file tree. Staged diff whitespace check reports one upstream PR-only extra blank line at EOF in `tests/storefront.integration.test.ts`; it does not affect TypeScript, tests or runtime. The original A00 Android QA runner and unrelated disposable QA helpers were intentionally left unchanged/not copied.

## A00 acceptance and HOLD gates
1. Explicitly reserve 082–085 (or assign other genuinely unused sequential forward-only identities before release), check concurrent branches and verify original 001–081 SQL byte/checksum parity.
2. Review changed shared `src/app.ts`, `src/migration-manifest.ts`, affected tests, public storefront routing and mobile compatibility. Run the smallest appropriate combined exact-SHA QA, including restored-populated migration / real app-role RLS.
3. Certify current encrypted production PostgreSQL **plus private media** independent recovery, auth role/ACL, source-matched migration history and safety controls before any live database or runtime mutation.
4. Merchant-owned real Steadfast/Pathao credential, Pathao active Store ID, actual packed weight, sandbox and authorized live UAT; actual Cloudflare DNS TXT+CNAME+hostname TLS edge UAT. Never activate production provider without A00 explicit GO.
5. Hardware/Capacitor signed app testing where relevant, separate from browser PASS; no Android package was produced by this branch.
6. The original PR #26/#27 and this task branch are NOT a production deployment certificate. No merge to main or provider activation is authorized by a green isolated test alone.
