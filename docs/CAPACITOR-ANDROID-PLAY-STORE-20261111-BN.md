# Ozzyl Billing — Capacitor Android / Google Play Release Contract
Date: 2026-11-11 (Asia/Dhaka) | Status: **ANDROID SOURCE MERGED / PLAY RELEASE GATES STILL OPEN**

> **Current-source correction (2026-11-11):** This document contains a historical pre-merge snapshot in §0 claiming `main` did not include Android. That claim is superseded: the existing Capacitor implementation, native scanner and QA were merged into GitHub `main` at integration `1c9997e`. **Do not create another Android app or repeat the integration.** See the [canonical shared codebase/reuse/update runbook](mobile/WEB-ANDROID-SHARED-CODEBASE-UPDATE-REUSE-RUNBOOK-20261111-BN.md). The remaining Google Play policy, release and physical hardware acceptance gates here remain mandatory.

## 0. Decisions and source-of-truth
- One Ozzyl Billing product: **existing Fastify + PostgreSQL API and React/Vite web frontend**, packaged with Capacitor for Android; iOS is a future target. **Do not migrate to Flutter, create a second invoice application, or rewrite the POS.**
- Public web billing at billing.ozzyl.com remains working. Android is a second client surface, not a replacement for the existing web release.
- **Verified branch-specific state (2026-11-11):** current main package.json lacks Capacitor and main tree lacks android/ and capacitor.config.ts, **but an active unmerged implementation exists** at branch [task/capacitor-android-shell-20261110](https://github.com/rahmatullahboss/ozzyl-billing-saas/tree/task/capacitor-android-shell-20261110), SHA 20f8bcca62b39fc8c0710d51d54eecc4a007f194. This branch has Capacitor 8.6.0, Android package com.ozzyl.billing, local bundled Vite assets, API/session transport, camera scanner, private media/CSV/PDF sharing and native printer integration. Its docs: [implementation](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/task/capacitor-android-shell-20261110/docs/mobile/CAPACITOR-ANDROID-IMPLEMENTATION-20261110-BN.md), [camera/export/media](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/task/capacitor-android-shell-20261110/docs/mobile/ANDROID-NATIVE-MEDIA-EXPORT-CAMERA-20261111-BN.md), [Android UI E2E](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/task/capacitor-android-shell-20261110/docs/mobile/CAPACITOR-ANDROID-UI-E2E-20261111-BN.md). Reports contain Android emulator + disposable PostgreSQL E2E PASS, **not physical hardware or signed Play release**. Preserve this work; do not duplicate it or merge its implementation without its own release gates.
- Treat Google Play approval as a review outcome, never a technical guarantee. Re-check policy at submission date.
- Preserve [GitHub-first/local-QA/no-routine-PR workflow](GITHUB-FIRST-LOCAL-QA-AGENTS-20261108.md), [security](08-SECURITY-COMPLIANCE.md), [financial guardrails](50-ENGINEERING-GUARDRAILS-BN.md), [print profiles](43-PRINT-PROFILE-CONTRACT-BN.md) and [invoice-maker contract](INVOICE-MAKER-WEB-CAPACITOR-20261111-BN.md). Docs-only merge is **not** authorization to publish.

## 1. Packaging / runtime contract
1. Audit the actual mobile branch and existing React/Vite routes; only add a Capacitor shell around the **same** frontend bundle. Do not point a production Android shell to an arbitrary remotely hosted login page and call that an offline native app.
2. Capacitor must bundle versioned Vite assets locally for the app shell; HTTPS API calls go to configured canonical Fastify backend. No hard-coded developer LAN URL, credentials, or privileged secrets in APK/AAB. Separate dev/staging/prod configs with explicit environment gates.
3. Keep web and Android feature contracts aligned: invoice preview, PDF, scanner, permissions, business login, logout, navigation, guest mode, external links, deep links and error handling.
4. Android back button respects route/modal stack, keyboard and insets. Handle resume, process kill, browser-to-app return, intent share, file save, camera denial, Bluetooth denial, airplane mode, session expiration and app updates.
5. Camera continuous barcode scanner uses explicit user action, in-context rationale, permission request and visible stop control. Never start recording silently. Pause/release resources when backgrounded. Printer support is adapter-based; preserve POS58/POS80 output, paper sizing, Bluetooth runtime permissions and fallback to system print/PDF. **Physical printer UAT mandatory.**
6. Use least-privilege Android manifest permissions (camera, Bluetooth only when necessary). Avoid broad storage, contacts, location, SMS, call-log or notification access unless separately justified and approved. Use Android scoped storage / share sheet / document picker as appropriate.
7. Do not persist access tokens, passwords, sensitive customer data or full financial ledger in plain localStorage. For sessions use the already-approved secure cookie/auth approach; review native WebView cookie behavior, CSRF, origin allowlists and external-auth redirects on device. Offline guest drafts use an explicit local repository, not the production API's posted-bill tables.

## 2. Google Play compliance checklist (recheck before submission)
| Gate | Required evidence | Status |
| --- | --- | --- |
| Native release | Android project, applicationId, versionCode, versionName, Play App Signing strategy, signed release **AAB**, artifact checksum | OPEN |
| Target SDK | New Android app/update targets **Android 16 / API 36+** under rules effective 2026-08-31 | OPEN |
| Native library compatibility | Inspect every .so/SDK and verify **16 KB page size** support for 64-bit builds where applicable | OPEN |
| Functional utility | Real invoice creation/preview/share works on Android without fake buttons; installation, cold-start, network errors, back/resume tested | OPEN |
| User data | Public, globally accessible app-specific Privacy Policy linked in Play Console **and app**; SDK/data inventory aligns to Data Safety form | OPEN |
| Account deletion | Because app supports signup, offer discoverable account-deletion request within app **and via a public web URL**; document legitimate retention | OPEN |
| Monetization | **Digital Invoice Pro/Cloud subscription inside Play app** uses Google Play Billing unless an enrolled policy exception applies; no in-app web checkout steering | OPEN |
| Physical commerce | Customer checkout for **physical goods/services** must not be routed through Play Billing | OPEN |
| Integrity | Play's required declarations, target audience/content rating, app access/reviewer test credentials and login instructions, country distribution | OPEN |
| Testing | Internal test, applicable closed-test requirements, representative real devices, functional/security regression and reviewer-ready account | OPEN |
| Accessibility/locales | Bengali + English strings, accessible tap targets, font contrast and locale/currency rendering, 320px–large screen QA | OPEN |
| Privacy/auth | TLS, no debug builds/endpoints/logged PII, permission handling, account recovery/deletion, API tenant isolation | OPEN |

**Testing account nuance:** For newly created personal developer accounts subject to the rule, at least **12 testers opted in continuously for the preceding 14 days** are required before production-access application. Confirm actual Play Console account class and requirements; never assume waived.

**Monetization boundary:** Physical-goods POS payments (cash/bank/manual mobile/card as permitted) are **not** Google Play digital purchases. Android in-app purchase/upgrade of Invoice Pro (templates, cloud, additional productivity functionality) is a digital purchase and normally requires Google Play Billing. Web checkout may have its own lawful provider, but **Play-distributed UI must not route buyers to web payment** outside a supported, enrolled policy exception. Restore, cancel, renew, server-side purchase verification, refunds, subscription expiry and account portability require separate implementation + QA. Do not turn the existing manually approved shop SaaS entitlement into an unreviewed Android checkout bypass.

## 3. Publishing assets and operational safety
- Brand name: **Ozzyl Billing** (no unwanted "SaaS" in consumer-facing copy); proposed descriptive Play title may include "Invoice Maker" after listing review. Verify uniqueness, trademark and character limits.
- Prepare accurate short/full descriptions, category, screenshots captured from actual build, feature graphic, icon, support email, Privacy Policy URL, account deletion URL, content rating, data declarations and release notes. Do not advertise offline sync, government tax certification, or hardware printers until tested.
- App access: reviewer must be able to exercise meaningful free invoice workflow without subscription; provide test login for authenticated features if needed.
- Build and test unsigned/debug separately; keep signing keystore and Play credentials outside repo, CI output and chats. Maintain release versionCode and artifact hash; save rollback/release notes.
- Register exact Android SDK, Capacitor, Gradle, native plugins and dependency versions only after inspected and tested; choose supported toolchain, not invented versions.
- Android changes do **not** trigger automatic live Fastify/PostgreSQL migration. Any API/schema modification requires separate tenant/RLS, financial, backup/restore and deployment gates.

## 4. Android acceptance / no-go matrix
- G1: Web build existing billing checkout, RBAC, tenant security and receipt print regression PASS.
- G2: Signed internal Android test artifact installed on at least two physical Android versions + emulator; verified API 36 target, 16-KB test where relevant.
- G3: Guest Invoice: offline create/edit, PDF, long Bengali text/English, currency examples USD/BDT/JPY/KWD, share/save; app restart no data loss.
- G4: Business POS: network-dependent final posting remains server-authoritative; airplane-mode checkout fails safely with preserved draft, **never fake post success**; no duplicate on reconnect.
- G5: Camera/scanner, Bluetooth/USB printer, Android share intent, image/logo, back/resume, dark mode, safe permission denial tests PASS; printer photo/hardware evidence separate.
- G6: Free/Pro feature gates server-enforced for authenticated features; Play purchase verification and policy review PASS **before monetization activation**.
- G7: Data Safety, Privacy, deletion, reviewer-access, declarations and Play Console test-track conditions complete.
- G8: Final review at exact source SHA, signed AAB hash and reproducible local QA; then authorize release. **Until all relevant gates PASS: NO-GO.**

## 5. Authoritative sources checked 2026-11-11
- Capacitor native app publishing: https://capacitorjs.com/docs/android/deploying-to-google-play (or current version docs)
- Android target API: https://support.google.com/googleplay/android-developer/answer/11926878
- Functional utility: https://support.google.com/googleplay/android-developer/answer/9898783
- Payments: https://support.google.com/googleplay/android-developer/answer/9858738
- Data Safety: https://support.google.com/googleplay/android-developer/answer/10787469
- User Data/Account deletion: https://support.google.com/googleplay/android-developer/answer/10144311
- Account deletion detail: https://support.google.com/googleplay/android-developer/answer/13327111
- New personal account closed testing: https://support.google.com/googleplay/android-developer/answer/14151465
- 16 KB page sizes: https://developer.android.com/guide/practices/page-sizes

> Governance: This is a **product/release specification**, not evidence of an implemented Capacitor build, actual device QA, billing integration, a completed privacy policy or Play Store approval.
