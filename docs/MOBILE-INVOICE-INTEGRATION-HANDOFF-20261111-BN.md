# A00 Handoff — One Ozzyl Billing Web + Android / Global Invoice Maker
Date: 2026-11-11 | Status: **INVOICE MAKER SPECIFICATION ONLY; ANDROID ALREADY IN MAIN**

> **Current-source correction:** The `20f8bcc` Android branch cited below is historical. Capacitor Android code and scanner were integrated into `main` at `1c9997e`; do **not** create or merge a second Android app. Follow the [reuse-first/update runbook](mobile/WEB-ANDROID-SHARED-CODEBASE-UPDATE-REUSE-RUNBOOK-20261111-BN.md) for all future modules. The standalone global Invoice Maker remains a separately scoped **proposal**, not evidence of implemented Free/Pro functionality. Existing A00/module ownership and non-duplication restrictions still apply.

## Current source identities (do not confuse)
- Existing public app source: `main` in rahmatullahboss/ozzyl-billing-saas. Web is Fastify + React/Vite + PostgreSQL. No Flutter migration.
- Existing Android candidate: `task/capacitor-android-shell-20261110`, checked at `20f8bcca62b39fc8c0710d51d54eecc4a007f194`. Capacitor 8.6 Android project, `com.ozzyl.billing`, API transport/session policy, camera, PDF/CSV/media adapters and POS printer code already exist. **Do not restart or duplicate mobile implementation.**
- Existing templates: `web/InvoiceTemplates.tsx`, six template IDs and `docs/42-PREMIUM-INVOICE-STUDIO-BN.md`. Current print-ready studio is **not** proof a public standalone Invoice Maker exists.
- Existing Owner/Cashier/tenant/POS and subscription code stays authoritative; no new posting, customer permissions, migration, receipt/stock logic or production data change is authorized by docs.
- Detailed contracts: [Android / Play](CAPACITOR-ANDROID-PLAY-STORE-20261111-BN.md) and [Invoice Maker / Web + Capacitor](INVOICE-MAKER-WEB-CAPACITOR-20261111-BN.md).

## Workstream ownership to avoid duplicate agents
| Workstream | Single owner | Touches | No-touch boundaries |
| --- | --- | --- | --- |
| Android release readiness | Existing Capacitor agent, using its existing branch | Native shell, device permissions, transport, file/share/print, AAB and Play gates | No new web invoice engine; no production finance migrations |
| Global Invoice Maker | One dedicated Invoice Maker implementation agent | Shared React invoice composer, guest local drafts, invoice PDF adapter, exact money/locale, feature-gated Free/Pro UI | Existing POS post/stock/receipt logic unchanged except reviewed adapters |
| Integration/release | A00 coordinator only | Reconciliation, code review, local combined QA, merge/release approval | No force push, no blind deploy, no production schema mutation |

Do not split the *same Invoice Maker module* across competing agents. Native Android agent and Invoice Maker agent should coordinate on shared interface contracts, not edit each other's files. All agent work must follow [GitHub-first and local-only QA](GITHUB-FIRST-LOCAL-QA-AGENTS-20261108.md); **routine PRs and GitHub-hosted tests are disallowed** by current project policy. Keep task branches isolated. Do not reinterpret this documentation merge as merge approval for the unverified Android feature branch.

## Implementation steps and exact acceptance
1. **Inventory and freeze.** Map current web routing, InvoiceTemplates six themes, customer directory, receipt APIs, billing model and existing Android branch. Record real source SHA and owner of each file. Identify whether current Android branch is ahead/behind main and reconcile without losing concurrent work.
2. **Shared invoice domain.** Add standalone invoice types distinct from POS sales; exact minor-unit arithmetic; ISO 4217 currency scale and locale-independent PDF; no cross-currency sum. No clone of posted receipt/stock code.
3. **Guest Free Web + Android.** One responsive React editor route on both surfaces, draft/preview/PDF/share, English/বাংলা, basic templates, local-only storage and explicit backup/restore. Guest history must not become a shop transaction. Proposed Free 10/month/device is a soft UI/product limit, not enforceable billing or a security guarantee.
4. **Authenticated and Pro.** Verified account and RLS/role checks; invoice history, issuance/partial payments; Pro entitlement enforced on server, billing-channel-specific purchase (Google Play for Android digital upgrades, lawful web flow for web). Never show unsupported Pro claims or steer Android users to web checkout.
5. **Native QA.** Confirm current Android branch's declared emulator tests and run new React invoice guest+signed-in E2E on exact candidate; session restart, camera denied, PDF share chooser, app offline and no duplicate posting.
6. **Independent review + release.** Docs markdown/link checks first; feature source requires actual PG18, role/RLS, financial, backup/restore, web browser and Android device QA. Real printer/barcode/cloud tests require real device evidence before signoff. Signed AAB + Play Console declarations/test track are separately gated.

## Owner-facing plan states
| Deliverable | Today |
| --- | --- |
| Android implementation branch exists | VERIFIED (unmerged) |
| Android transport + React login/checkout emulator E2E | REPORTED PASS in Android branch's QA docs; physical test not proven |
| Reusable six-template invoice preview | EXISTS in web app |
| Standalone global Invoice Maker Free on web | NOT VERIFIED / TO IMPLEMENT |
| Standalone global Invoice Maker Free in Android | NOT VERIFIED / TO IMPLEMENT |
| Authenticated standalone issue + due + Pro gates | TO IMPLEMENT |
| Play Billing subscription and purchase validation | TO IMPLEMENT |
| Signed release AAB, real device UAT, Play approval | NOT VERIFIED |
| This document set | Documentation only, never a runtime release |

## Explicit release HOLDs
- No publish button or claims of Play Store approval from a docs-only merge.
- No mobile code merge before branch-specific code review and local exact SHA QA.
- No Google Play paid upgrade without billing policy, API verification and privacy declarations.
- No offline *financial* POS commit, no fabricated issued/server invoice numbers, no fake payment verification.
- No govt-certified fiscal/tax invoice claims without jurisdiction-specific compliance signoff.
- No accidental overwrite of Android branch's pending work or any other agent's checkout.

**Integration definition of done:** One Android app and one web app share the same Invoice Maker, Free plan behaves consistently on both, paid state is authoritative, existing POS is unchanged in financial behavior, independent QA is recorded at exact merged SHA, and Play release approval is separately evidenced.
