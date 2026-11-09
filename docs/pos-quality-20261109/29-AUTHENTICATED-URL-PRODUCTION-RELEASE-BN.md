# Ozzyl Billing — Authenticated URL routing production release

**Release date:** 2026-11-09 (Asia/Dhaka).
**Deployed source SHA:** `68641dfb68e057be1d55de590ee06aa44caa4c26`.
**Public:** https://billing.ozzyl.com/

## Production behavior

- After login or verified session restoration, the authenticated billing UI now uses `/app/billing` rather than keeping the misleading `/login` pathname.
- Dashboard uses `/app/dashboard`; Settings uses `/app/settings`; other app pages use their matching `/app/<view>` routes. Browser Back/Forward and hard reload preserve authorized view routes.
- Explicit logout returns to `/login`. Direct `/app/*` links while logged out show the login form. Owner-only and platform-only pages remain role-restricted.
- This is a browser URL/state sync change only. No invoice totals, payment, customer records, authentication cookies/session backend, stock, database migration, tenant isolation or printer workflow changed.

## Tested source

- Full Node/PostgreSQL suite in dedicated disposable local QA databases: **155 PASS, 0 FAIL, 28 SKIP**.
- TypeScript and production Vite/API build: PASS; private media API/RLS integration 5 PASS; ops safety 18 PASS; production dependency audit 0 vulnerabilities.
- Full Playwright Chrome: **21/21 batches PASS**, totaling **41 spec files** in isolated disposable databases. The new route spec checks login/verification, billing URL, dashboard URL, reload, browser Back, re-opening a signed-in /login tab, explicit logout and unauthenticated deep links.
- Existing subscription browser test was updated to reflect the intentional preservation of `/app/settings` after reload. It explicitly navigates to Billing to check expired/disabled checkout restrictions; security behavior unchanged.
- Source integrated non-force to GitHub main commit `68641dfb68e057be1d55de590ee06aa44caa4c26`.

## Live release gates and evidence

- Pre-release disk preflight HEALTHY: 446.03 GiB free on /data; both app and PostgreSQL containers healthy.
- Docker Compose configuration `compose.yml` + `compose.retail-media.yml`: PASS.
- **Before deployment:** encrypted PostgreSQL+WebP-media private R2 backup `ozzyl-billing-2026-11-09T12-34-22.865Z-d6b3d854.pgc.gcm` downloaded, checksum MATCH, PostgreSQL independent RESTORE PASS, MEDIA RESTORE PASS with **1 actual media file / 1 active DB reference**.
- Built `ozzyl-billing:public` from exact tested source. Recreated **only** `ozzyl-billing-app-1` using both Compose files and `--no-deps`. No SQL migration or PostgreSQL/media volume reset.
- Post-release app and PostgreSQL containers both running/healthy, tunnel running, app image ID matches newly built image and private media writable bind mount remains active with 1 WebP file.
- `GET http://127.0.0.1:18788/api/ready` returned `{"ok":true}`. SPA entrypoints `/app/billing` and `/app/dashboard` returned HTTP 200. Private image URL without auth returned expected HTTP 401.
- Deployed Vite bundle inspection confirms `/app/` paths, browser history push/replace and popstate listener.
- Production PostgreSQL read-only gate: latest `030_supplier_purchase_drafts.sql` unchanged; media FORCE RLS true, active media refs 1 and stock reservation permission true.
- **After deployment:** encrypted R2 backup `ozzyl-billing-2026-11-09T12-38-02.893Z-0c9936c6.pgc.gcm`, downloaded checksum MATCH, independent PostgreSQL+media RESTORE PASS with **1 object / 1 active reference**.

## Final human check

Reload the signed-in Demo billing page. Its address should be `https://billing.ozzyl.com/app/billing`. Navigate to Dashboard; the address should become `/app/dashboard`. Refresh and use Back. Logout should return `/login`. The Chrome tests verify these flows locally; the user-device session via Cloudflare is the final acceptance check.
