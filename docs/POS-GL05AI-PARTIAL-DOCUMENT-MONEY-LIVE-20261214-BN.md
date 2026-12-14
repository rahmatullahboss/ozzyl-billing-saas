# GL05AI — Partial Return document money source LIVE verified
Date: 2026-12-14. Main and deployed image revision `011700c20def215ace90ef0ebc258585b823e074`, image `ozzyl-billing:gl05ai-partial-document-money-20261214`.

Read-only improvement: exact Partial Return document monetary credit, invoice line credit sum, recorded-only refund reference/method/amount, physical restock count and historical restored COGS grouping. Separate recorded money and cost; computed credit-refund difference is **not** proven due offset or actual settled balance.

Full local acceptance:
- `env -u CI NODE_ENV=test node --import tsx --test tests/gl05ai-partial-document-money.test.ts tests/gl05af-partial-document-cost.test.ts` 13/13 PASS, 27 negative evidence cases fail closed.
- `env -u CI NODE_ENV=test node --import tsx scripts/gl05ai-partial-money-pg18-qa.mjs` disposable PG18 migrations 328/328 + replay, actual independent source SQL readback for synthetic Partial Return + refund event; shop isolation and no GL posting.
- `env OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare NODE_ENV=test npx --no-install playwright test --config browser-tests/gl05af-return-cost.config.ts` 4/4 PASS after fixing an accidental missing UUID regex segment in branch prior to merge; all 390px Owner UI controls and forged amount/no-posting rejection.
- `npm run build` full TS/Web/API PASS; only standard nonblocking Zod/Rollup chunk warnings.
- `node --import tsx scripts/gl05ai-partial-money-live-release.mjs preflight`: `GL05AI_PREFLIGHT_PASS`, prior REST09A image healthy, exact SHA/build hashes, 328 SQL ledger hash equality, paired R2 database/media restore marker younger than 12 hours, storage and Compose parity. Runtime allowlist includes unactivated REST09B pure preparation helper already merged in Main; no ingredient deduction or billing behavior activated.
- `GL05AI_OPERATOR_RELEASE=YES node --import tsx scripts/gl05ai-partial-money-live-release.mjs apply` returned `GL05AI_LIVE_VERIFIED`: same PostgreSQL container/environment/mounts, financial and stock row census unchanged, anonymous Return and Restaurant GET 401, current image healthy, no rollback. No Production merchant financial or return rows posted by release.
- Unfinished: actual Partial Return GL adjustment writer and owner posting/period policy; independent refund settlement and Inventory Asset reconciliation; authenticated merchant financial acceptance. Android packaged update not run.
