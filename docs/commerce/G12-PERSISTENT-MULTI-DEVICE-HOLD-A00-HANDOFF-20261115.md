# G12 persistent cross-device Hold — A00 integration handoff (2026-11-15)

## Ownership and baseline

- Repo: `rahmatullahboss/ozzyl-billing-saas`
- Isolated task branch: `task/g12-persistent-cart-final-20261115`
- Audited origin/main base: `31d8e757a5f545039977db9cd517b646f4298dfc`.
- Reused canonical G12 Fastify / PostgreSQL `src/commerce/held-cart-*` and shared React/Capacitor `web/commerce/durable-held-cart-*`. No independent checkout, invoice, refund, payment or stock writer.
- Imported **only** G12-specific selling-unit / bundle draft fields and read-only review from concurrent A00 branch `integration/a00-mus-release-review-20261115`. Do not merge the unrelated MUS integration commits from this task.
- Contested `src/app.ts`, `web/main.tsx`, `web/BillingWorkspace.tsx`, `src/migration-manifest.ts` and numbered `sql/*.sql` left unchanged; A00 coordinates those files.

## Task-specific changes

1. The strict draft editor now retains product ID, selected selling-unit ID, selling price mode, bundle identity/version/quantity and scale barcode alongside quantity, entered price, customer and discount intent, all as **untrusted draft input**. These fields are never authoritative checkout prices or stock allocations. Validation continues to reject any invoice, paid, refunded or stock state supplied in a draft.
2. The existing restore review checks current product identity, active state, catalog prices, available tracked stock, seller unit activation and bundle recipe existence/version where the corresponding MUS tables exist. It always returns `postingAllowed:false` / `requiresFreshCheckoutQuote:true`. The one canonical checkout transaction remains the sole financial/stock authority.
3. Expiration can be configured **by the server**, `OZZYL_G12_DRAFT_TTL_HOURS=1..168` (whole hours, default 168 / seven days). Invalid configuration fails closed with 503. The candidate 070 SQL CHECK maximum seven days + one minute accommodates all allowed values. Creation sets one immutable server-calculated expiry; existing drafts are not silently extended.
4. An authorized expired draft GET returns 410 `DRAFT_EXPIRED` (rather than an indistinguishable 404). A foreign shop/cashier still gets 404. Existing revision CAS protects two-device edits; expiry, stale version, forbidden user and revoked session are distinct client statuses with clearer Bangla messages.
5. The unified Web + Capacitor client accepts `UNIT_UNAVAILABLE` / `BUNDLE_UNAVAILABLE` review codes, while keeping HTTP `no-store`, same-origin auth, account/shop scope fencing and ambiguous-save retry using the same draft UUID. A submitted draft never implies a completed sale.
6. Existing tab-only Hold stays separate from server-persisted Hold. Offline/unknown saves remain unconfirmed and are not represented as sales.

## A00 required before production activation

- Resolve and approve **provisional** `sql/candidates/070_g12_held_carts.sql`, reserve an unoccupied numbered migration and independently verify checksum, transaction-local bearer-based FORCE RLS, effective `ozzyl_app` grants and cross-shop/cross-cashier isolation. **This task does not register or deploy 070.**
- Close Auth security issue #23 correctly: generic application role must not mint or delete active sessions; verify trusted session issuer/control role separation, actual logout/revocation and post-migration SQL privileges. Existing synthetic proof alone is not live security certification.
- Confirm MUS catalog/selling-unit/bundle tables are present before activating selling-unit and bundle review; the current main has no canonical MUS rollout. Reconcile latest A00 `web/main.tsx` selected-unit/editor mapping and presentation, and checkout's final locked quote/stock/discount/permission validation. This task owns no shared checkout or UI root file.
- Decide the desired retention purge schedule/operator: `src/commerce/held-cart-expiry-route.ts` remains unmounted and its bounded owner-only purge requires A00 registration/policy approval. Expired rows are hidden and blocked even without purge, but PII physical deletion is separately gated.
- Run final **combined SHA** local disposable PG18 migrations, real session/RLS, signed-in two-shop/two-device browser + Capacitor Android restart/resume, negative logout/revoked-role/expiry, and verify final checkout still posts exactly once. A generic browser client test does not prove native hardware.
- Keep `OZZYL_G12_HOLD_ENABLED` OFF until these gates PASS. **No independent deployment, production DML, checkout extraction, migration number assignment or main merge from this task.**

## Focused QA

- Relevant G12 TypeScript tests include contract, repository, Fastify mock, HTTP client and retention/selling-unit tests; expected 46 tests.
- Run real PG18 scripts with `--isolated-only` and exact git HEAD only on disposable loopback Docker; no production DB or GitHub Actions.
- Browser client parity: `node scripts/agent06-g12-two-device-browser.mjs`; simulation must not be reported as a signed-in live Android UAT.
- Final exact commit SHA and PASS/FAIL/SKIP evidence should be appended by A00 after integration. Historical Agent06 tests are not equivalent to final-source certification.
