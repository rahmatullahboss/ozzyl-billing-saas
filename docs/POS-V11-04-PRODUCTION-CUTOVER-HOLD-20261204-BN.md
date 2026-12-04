# Ozzyl POS V11-04 server-sync — Historical Production HOLD (resolved 2026-12-04)

**Superseded:** The earlier credential HOLD was resolved using existing private Compose `migrate` service, with no owner credential in the App environment. Production migration 251, the App image and post-cutover checks all PASS. Refer to [LIVE release evidence](POS-V11-04-SERVER-SYNC-LIVE-RELEASE-20261204-BN.md). The HOLD data below is retained as historical incident context.

## Verified
- GitHub Main runtime source `3acf3823dbd233723ca0f3cf8d0f66d4f397ae56` implements server-synced Owner-only business focus; subsequent Main `2728197f501c21a7eb58933e6362b4d8d0c754de` adds backup/restore role fixes and does not change the running App business code.
- Docker built image `ozzyl-billing:v11-04-sync-3acf382-20261204` carries exact OCI revision, build PASS.
- Local fresh PostgreSQL 18 apply **237/237** and replay **237/237 no-op**, business-focus/Storefront integration **7/7 PASS**. Browser mock 1/1, unit 1/1, TypeScript PASS.
- Protected existing production Docker Compose has 11 live overlays; dry-run `V11_FOCUS_SYNC_DRY_RUN_PASS` confirmed only App image changed, current **236** migration receipts, only `251_shop_business_focus.sql` pending, image/DB health PASS. Existing production app `ozzyl-billing:v11-04-a71beaf-20261204` stays healthy.
- The backup blocker was resolved: scheduled disposable restore role placeholders now include current restricted role set; 2026-12-04 R2 DB+media encrypted backup checksum/download and isolated restore PASS, `FRESH_DB_MEDIA_RESTORE_MARKER` at 04:18 UTC. See [backup repair evidence](POS-V11-BACKUP-RESTORE-ROLE-REPAIR-20261204-BN.md).

## Actual blocked attempt and why
- The first `--deploy` call to the narrow image-only Compose runner **returned HOLD** before any migration was installed; no App replacement. Read-only ledger still **236**, previous App still healthy.
- Root cause: normal `app` image/service **correctly excludes privileged** `DATABASE_OWNER_URL`. The one-off migrator inside `docker compose run app` inherits only the unprivileged app credential, so its default owner endpoint failed connection.
- A potential automatic owner credential extraction edit was denied by editor security controls; **do not bypass those controls**. Never put the PostgreSQL owner password into Git, command-line arguments, logs, URL messages, Docker image or unprivileged long-running application env.
- The reviewed release runner now explicitly **requires an authorized operator process** to supply `DATABASE_OWNER_URL` and `DATABASE_APP_PASSWORD` only in its own short-lived environment; it injects them to the single-use migration container by variable **names**, and checks owner host/port/database identity against the running app connection. It also rechecks current DB+media backup freshness, exact ledger and unchanged Compose environment. The running app never receives the owner credential.
- This is an operator-secret availability block, not a migration code regression. **Do not claim migration/production release/owner UAT complete.** Do not perform raw SQL migration as `ozzyl_app`, modify `schema_migrations` manually or create another database/service as a workaround.

## Operator completion path, when authorized host credentials are available
Use the existing protected system owner credential service without copying or exposing secret values:
```sh
cd /data/pos/pos-doc-roadmap-20261204
node --import tsx scripts/v11-04-focus-sync-release.mjs --dry-run
# Supply DATABASE_OWNER_URL and DATABASE_APP_PASSWORD through the existing
# authorized private operator environment, not through chat or Git.
OZZYL_V11_FOCUS_SYNC_DEPLOY=YES node --import tsx scripts/v11-04-focus-sync-release.mjs --deploy
node --import tsx scripts/storefront-live-ledger-readonly.ts
node scripts/v11-02-live-storefront-public-readonly.mjs
```
Expect **237** exact production receipts, App image `ozzyl-billing:v11-04-sync-3acf382-20261204`, `/api/ready` 200, PostgreSQL container ID unchanged, unauthenticated owner-only endpoint 401 and actual logged-in Owner GET + PUT verified only with an authorized owner session. The prior deployed App image is retained for rollback; no down-migration permitted.

## Current result
**SOURCE_MERGED + BUILT + VERIFIED_LOCAL; PRODUCTION_CUTOVER_HOLD** until owner-only migrator credential handoff is available. G15 completed offline financial sale, general-ledger accounting, provider mobile money, regulated VAT, payroll, native device UAT and optional restaurant/iOS remain separate roadmap gates.
