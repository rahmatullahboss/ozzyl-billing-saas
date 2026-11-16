# INVOICE-MAKER-FINAL — A00 Integration Handoff (2026-11-16)

## Scope and source authority

- Repository: `rahmatullahboss/ozzyl-billing-saas`
- Task branch: `task/global-invoice-maker-final-reconcile-20261116`
- Frozen refreshed main baseline: `58977612f274a9f42e10a4d84e90714545a99ad2`
- Candidate SHA: read the branch HEAD with `git rev-parse HEAD` after this handoff is committed; final SHA is published with branch delivery.
- Older sources considered: `task/global-invoice-maker-free-mvp-20261111`, `task/global-invoice-maker-forward-main-20261112`, `task/agent03-global-invoice-p1-20261113`.
- Ahead/behind versus this main: Free MVP +4/-1078, Forward +3/-487, Agent03 +17/-435. Their old main.tsx, auth, landing, Android runner and global UI were **not** cherry-picked.

## Integrated reusable components

- `web/GuestInvoiceMaker.tsx`: free /invoice-maker page, live BN/EN editor, customer/business, item details, paid/tax/discount/shipping/due, 6 templates, A4/A5/Letter print/PDF, local history, backup/import, Android print/share entry.
- `shared/guest-invoice-contract.ts`: BigInt exact minor-unit calculation; BDT/USD/EUR/GBP plus legacy INR/JPY/KWD; paid and due, overpayment rejection; `LOCAL-` IDs and no shop/posting writes.
- `web/guest-invoice-store.ts`: IndexedDB persistence and manual SHA-256-integrity JSON backup/restore; legacy drafts without `paid` still work; refuses duplicate import IDs.
- `web/guest-invoice-maker.css`: print pagination, isolated screen styles, responsive editor/preview.
- `web/main.tsx`, `web/LandingPage.tsx`, `web/guest-invoice-entry.css`: single React/Vite public lazy route and visible guest entry from landing/login without importing outdated auth/routing. Native login default, hash priority and canonical authenticated POS routes retained.
- `android/.../MainActivity.java` + `OzzylGuestInvoicePrintPlugin.java`: register separate guest adapter in existing Capacitor app, strict https://localhost/invoice-maker native route, Android PrintManager and user-selected PDF share via system document picker. Existing POS/Classic printing plugins unchanged.
- `tests/guest-invoice-contract.test.ts` and `browser-tests/guest-invoice-maker.spec.ts`: paid/due, legacy compatibility, offline edits and browser-profile isolation, 50-line Bengali print/PDF sizes and responsive layouts.
- `android/app/src/androidTest/java/com/ozzyl/billing/OzzylGuestInvoiceUiTest.java`: three native instrumentation tests (draft reload, route-deny, PDF picker/cancel). `scripts/verify-android-emulator.mjs` calls them after existing Android smoke tests.
- `browser-tests/guest-invoice-only.config.ts`: isolated guest Chrome QA requiring no PostgreSQL backend.

## Verified at task worktree, 2026-11-16

| Gate | Result |
| --- | --- |
| `npm ci --no-audit --no-fund` | PASS |
| `npm run typecheck` | PASS |
| `node --import tsx --test tests/guest-invoice-contract.test.ts` | **10/10 PASS** |
| `npx playwright test --config browser-tests/guest-invoice-only.config.ts` | **9/9 PASS**, includes 50-line A4/A5/Letter PDF, independent browser contexts and offline edit |
| `npm run build` | PASS; existing Vite bundle-size warning |
| `npm run mobile:android:sync` | PASS, same shared app |
| `npm run mobile:android:doctor` (after sync) | PASS |
| `ANDROID_HOME=/opt/android-sdk ./gradlew :app:compileDebugJavaWithJavac --offline` | PASS |
| `ANDROID_HOME=/opt/android-sdk ./gradlew :app:compileDebugAndroidTestJavaWithJavac --offline` | PASS |
| POS/print focused unit regression (instant-print, ticket PDF, native-classic, native system print, print profile, receipt cut) | **20/20 PASS** |

The isolated guest Chrome runner does not start a Fastify backend. Its Vite proxy can report ECONNREFUSED on unrelated /api/me and /api/public-config; guest editing/printing tests pass without these APIs. This is not a substitute for end-to-end authenticated POS/backend regression.

## Data/security and release limits

- Guest documents are **editable LOCAL drafts**, not immutable server-posted POS receipts, verified bank payments, warehouse activity, or fiscal-certified invoices. No new backend route, SQL migration, cloud sync, POS payment writer or invoice numbering service.
- IDB is scoped to the browser/WebView **profile**, not to a separate real person on a shared profile. Separate clean browser contexts are isolated (tested), but multiple people sharing one browser profile can access local drafts. Owner must use separate profiles/OS accounts or clear drafts and sensitive local backups on shared devices. Plain JSON backup has SHA-256 integrity, **not encryption**.
- Guest-specific native bridge rejects Print/Share outside exact local guest path. Android physical printing and sharing remain to be accepted.
- A00 **hold** until native emulator instrumentation completes: `ANDROID_HOME=/opt/android-sdk OZZYL_ANDROID_QA_EMULATOR=emulator-5560 npm run mobile:android:qa` requires a connected emulator. The host had no connected ADB device during this branch's review. A00 should verify the selected emulator without affecting a real device.
- A00 human physical test: Android PrintManager Save as PDF on A4/A5, manually select saved PDF then share via SAF, inspect Bengali glyph shaping and multi-page continuity with a long 50-line invoice, printing in actual device; verify no interference with POS58/POS80/Bluetooth receipt printing.
- Full merged-main, PostgreSQL/RLS, release and physical device certification remain A00's responsibility. No main merge, deployment, signed APK or production release is authorized for this task.

## Integration instructions

1. Review exact task branch HEAD and compare it with the then-current main.
2. Inspect route handling of native login/token links, landing/login entry and dedicated guest PDF plugin; do not replace POS receipt logic with guest rendering.
3. Re-run the focused commands above on exact candidate SHA and verify main's transactional/security tests separately.
4. Run native emulator and device gates; decide whether browser-profile local storage privacy is acceptable to product.
5. Integrate only after A00 approval. **Task branch must not merge or deploy independently.**
