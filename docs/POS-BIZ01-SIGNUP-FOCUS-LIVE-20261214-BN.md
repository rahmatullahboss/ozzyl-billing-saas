# BIZ-01 — Business-type new-shop signup Live (2026-12-14)

## Implementation
- Main/deployed source: `336ceec472eb138844f186635886066f65808aad`; image `ozzyl-billing:biz01-signup-focus-20261214`; GitHub task branch `task/biz01-signup-focus-20261214`, base `2b408bcae513a18fcdfb41ed66f8a479e284fc16`.
- Reused `shared/business-focus-contract.ts` eight validated shop presentation focuses (GENERAL, GROCERY, WHOLESALE, PHARMACY, ELECTRONICS, ONLINE, RESTAURANT, FASHION). Existing `src/app.ts` email signup and `src/google-routes.ts` Google new-shop creation already accept optional `businessFocus`, legacy default GENERAL.
- `web/SecureAuth.tsx` presents an accessible bilingual business-focus dropdown on email register and Google new-shop completion only. First Google login/assertion without shop remains identity-only and does not force shop creation or category. The selected category is submitted with existing allowed signup payload, preserving server-side Zod authority.
- `web/retail/business-focus-names.ts` centralizes names reused by current `web/retail/BusinessSetupGuide.tsx`. Scoped responsive CSS in `web/style.css`. Presentation only: never enables pharmacies, Restaurant KOT, stock/discount/payment/GL permission or new licensing. No SQL/database/permission/source of truth modifications.

## Exact local QA
- `env OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare NODE_ENV=test npx --no-install playwright test --config browser-tests/biz01-signup-focus.mock.config.ts`: 3/3 PASS; email Restaurant 390px payload, GENERAL legacy default, Google two-step Pharmacy preservation.
- `env OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare NODE_ENV=test npx --no-install playwright test --config playwright.business-workspace.config.ts browser-tests/business-onboarding.mock.spec.ts`: 2/2 PASS Owner category settings and explicit per-module capability state.
- `npm run build`: TypeScript, Vite/Web and esbuild/API PASS. Historical nonfatal zod pure comment and large chunk warning. Android shares the React UI but APK/AAB signing/publication and physical device test were not part of this change.

## Live guarded release
- `node --import tsx scripts/biz01-signup-focus-live-release.mjs preflight`: `BIZ01_PREFLIGHT_PASS`. Required exact reviewed runtime allowlist of 4 web files, SHA matched base, inherited OCI image/env, build artifact hashes, 328/328 existing migration name/hash match, fresh paired encrypted R2 DB+private media restore, storage and exact Compose/PG hash.
- Nonforce Main fast-forward `336ceec472eb138844f186635886066f65808aad` from `2b408bcae513a18fcdfb41ed66f8a479e284fc16`.
- `BIZ01_SIGNUP_RELEASE=YES node --import tsx scripts/biz01-signup-focus-live-release.mjs apply`: `BIZ01_LIVE_VERIFIED`, image `ozzyl-billing:biz01-signup-focus-20261214`, app healthy, live PostgreSQL container, env and host/mount settings unchanged. 328 migration receipts unchanged, no financial/inventory rows or saved shop/category counts changed, anonymous Workspace/Restaurant HTTP401, rollback not needed, old GL05AH image retained. No new merchant account was created by Live QA.
- Remaining: real owner completion of shop registration and external Google OAuth provider UX UAT; physical Android/native publication; capability/feature legal and provider acceptance. Further work continues under canonical roadmap, not a claim of full ERP completion.
