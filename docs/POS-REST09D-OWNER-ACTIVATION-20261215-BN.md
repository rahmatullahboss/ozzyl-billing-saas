# REST-09D — Shop Owner-controlled Financial Activation (15 December 2026)

**Owner directive:** REST-09 must be usable when a restaurant owner enables it. A generic Restaurant ON/OFF preference must never silently grant inventory/finance posting. Use **`$pos` connector only** for local and PKR/pcare host operations.

## Features and authority

- **Restaurant/Cafe preference** remains a separate, non-financial setting.
- The Restaurant workspace now includes **Financial Activation — Owner only**. Owner can separately enable/disable **Prepared Ingredient Posting + Prepared Billing** and **Full Recorded-only Refund**, one shop at a time. Both begin OFF on every new tenant and remain OFF without the Owner explicitly switching on.
- Enable requires the published Restaurant setting, active G16 authority, current signed Owner session, separate server release flag and source-verification gates. Disabling either option remains available even if a server-level emergency OFF flag is set.
- The recorded-only Refund **never transmits actual Cash/Bank/Mobile Money** and never returns consumed food ingredients as raw stock. Prepared posting still requires signed original KOT, actual ingredient cost/provenance, stock location and original GL. Bill and Refund verify their sources independently.
- New PostgreSQL 18 forward-only `349_restaurant_owner_finance_activation.sql` includes immutable events, optimistic revision, idempotent request replay, per-Shop advisory lock, exact Owner bearer/session checks, tenant FORCE RLS, limited auth-control EXECUTE, **no ordinary app or auth-control direct DML**, and fail-closed mismatch detection if an authority was changed outside the authorized event path.
- The Owner UI shows platform availability, Restaurant setting, G16 readiness, separate controls and safe retry of the **same** request after an uncertain response. Mobile layout and denied/corrupt responses are verified. No buttons silently finalize/refund a financial transaction.

## Risk-based QA on approved local `pcare`

1. `npm ci --no-audit --no-fund` — PASS, 333 dependencies.
2. `npm run typecheck` and `npm run build` — PASS, full API, TypeScript and Web bundle.
3. `env OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare node --import tsx scripts/qa/rest09d-owner-activation-pg18-http.mjs` — PASS. Full **335/335** genuine SQL migration chain on isolated native PG18; synthetic two-Shop Owner/Cashier HTTP sessions, locked/refused cross-tenant state, exact POST replay, same-version concurrent state conflict, future-shop default OFF, safe disable, full SQL348 Refund exact-once source/GL/stock invariant, direct app authority mutation denied, immutable audit triggers and out-of-band authority drift fail-closed. No production merchant write.
4. `env -u CI -u GITHUB_ACTIONS -u CODESPACES OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare npx playwright test --config browser-tests/rest09d-owner.config.ts` — PASS **4/4** actual Chromium mobile Owner UI interaction, same-key network retry, release/G16 disabled controls, emergency disable and forged state refusal.

## Final Production release boundary

- Verify current Main, image and database ledger; run restored-production forward migration rehearsal 334→335, existing paired R2 backup freshness and no-credential/overlay drift checks.
- Release only forward-additive schema and reviewed code, preserving all existing financial/stock rows. If server-level controls are enabled, they **only allow authorized Owners to opt in**; SQL authority rows remain OFF until a specific Owner uses the UI. Do not auto-activate any shop, including demo shops.
- A live restaurant user does not currently exist in Production (0 opted-in Restaurant settings/tickets at the start of this phase); therefore a real merchant/browser transaction is separate from successful synthetic acceptance and must not be invented.
- Keep an app-image-only rollback; 349 is not destructively reversed. Never perform a real external Refund for UAT.

**Current release status:** Source and isolated QA completed. Main merge and Production activation status must be recorded after each actual operation; do not infer them from this development evidence.
