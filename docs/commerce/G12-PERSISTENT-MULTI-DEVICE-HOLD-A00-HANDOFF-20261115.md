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

## Local task-branch QA evidence (not A00 combined-source release certification)

- Focused G12 contract, repository, Fastify mock, HTTP client, session and retention/selling-unit suites: **61/61 PASS**.
- G12 actual PostgreSQL 18 with disposable loopback Docker, canonical migrations and provisional 070 in QA only: **16/16 PASS**, including real FORCE RLS, two-shop/cashier access, concurrent CAS, bounded expiry purge and zero invoice/stock/payment writes.
- Existing synthetic G12 two-device Chromium client acceptance: **1/1 PASS** at 390x844, zero checkout HTTP calls. This suite mocks the HTTP server and is not signed-in UAT.
- Extended **actual signed-in React / Fastify / PostgreSQL 18 Chromium** acceptance using `scripts/agent12-a00-g12-effective-role-pg18.mjs`: **52/52 G12 authorization assertions PASS**, 20 positive / 32 negative; **9/9** SQL privilege-escalation denials. Holds shown in actual React BillingWorkspace survive `page.reload()` and fresh browser context with persisted authenticated cookie. A separately created manual-line Hold can be resumed from the recreated context: its saved description loads into the real billing editor, while the original PostgreSQL draft remains `DRAFT_ONLY` and no checkout is posted. Cookie revocation, login/logout and cross-shop rejection PASS. The script's account SMTP is loopback-only; Google verifier uses a synthetic signed-in QA proof. No production provider communication.
- Task-branch `npm run typecheck` and `npm run build`: **PASS**.
- Physical Android restart: **NOT RUN** — connected local workspace has no `adb` executable, no device/emulator certification; browser-context recreation is only a WebView-like simulation, not native hardware acceptance.
- QA required 72 canonical migrations; G12 070 is applied **only** to the disposable database. No persistent live schema or flags changed. Synthetic Docker database removed after every run.
- A00 still owns final combined-source SHA and MUS UI/canonical checkout integration, numbered 070 reservation, live effective-grant certification and a physical Android smoke before GO. Do not conflate this task's PASSES with full production acceptance.
