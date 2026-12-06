# OPS01 — Authenticated inventory HTTP QA (2026-12-06)

Base Main `2c3c80efbc95abfd41adc502e61105398aeed72f`, executed test commit `0595f09d6674c826d75a429e5e8a2bfae91ea59c`. This closes the **isolated authenticated journey**, not actual Production merchant activation.

Runner: `OPS01_DISPOSABLE_HTTP_QA=YES node --import tsx scripts/ops01-authenticated-inventory-http-qa.mjs` on pcare after offline npm ci. Real PostgreSQL 18 ephemeral Docker, random credentials, loopback-only DB/HTTP/SMTP, actual restricted auth control/session and Commerce writer roles. No direct user/shop/session seed or external mail. Normal API registration creates two distinct Owner shops, verifies captured one-time email links, logs out and logs in with password. Staff invitation creates Cashier, accepts one-time link and logs in. Exact single-shop allowlists inside the disposable process; no Production flags or records changed.

Nine checkpoints PASS:
1. 262 canonical migrations apply and replay.
2. Two real Owner registrations, verifications and logins; unverified login and used token denied.
3. Cashier invitation, acceptance, login and replay denial.
4. Default OFF, exact operator allowlist, Cashier/foreign/anonymous denial.
5. Owner Settings audited opt-in, revision CAS, identical replay, conflicting replay rejection.
6. Variant group and SKU creation, barcode lookup and replay.
7. Stock count submit/approve, 10→9, one correction, identical replay; Cashier denied.
8. Opt-out immediately disables both routes; four immutable setting events, other shop zero products, one stock correction.
9. Logout revokes each legitimate session.

Output `OPS01_AUTHENTICATED_DISPOSABLE_HTTP_E2E_PASS`, migrations 262, captured local emails 3, disposableContainerRemoved=true, productionChanged=false. First invocation rejected the generic CI marker set by the local executor; corrected the test's guard to exact pcare hostname plus GitHub Actions/Codespaces denial. No GitHub CI used.

Production currently runs healthy GL05AC `2ddc8481b0f7a0c58fdfb4c3d04f2e40f47d91e6`. Earlier prepared paired image is pinned to GL05AB; it must not replace newer GL05AC without matching source rebuild. No live shop has been approved; real Production registration requires legitimate email access. Do not use synthetic credentials or insert sessions in Production. Remaining: selected dedicated live QA shop, current-source paired image, guarded deployment, genuine authenticated live UAT, physical Android/scanner/printer acceptance.

[Prior pilot preparation](POS-OPS01-G07G08-BOUNDED-PILOT-READY-20261206-BN.md) · [Master Tracker](POS-MASTER-TRACKER-BN.md).
