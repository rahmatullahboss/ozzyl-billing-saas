# A00 independent Courier P0 patch review — 2026-11-14

## Exact source reviewed
- A00 parent: `47eb4b45bec8af6c9d376cd68bcb4efd0e5f5851`.
- Courier agent new patch: `23f27f94a6300f8350985adb45888aa19eb9febe` from `task/ozzyl-courier-domains-reconcile-20261114`; merged without conflicts into isolated A00 review checkout.
- All original 001–081 historical names/checksums unchanged. Proposed SQL083 was **never observed in production**: live *read-only* ledger audit (2026-11-14 14:45:53 UTC) confirmed exactly 62 rows ending at independently deployed `080_product_manufacturer_barcode_aliases.sql`, historical 065 Coupon checksum parity PASS. Proposed 62→71 is 9 additional SQL, no live writes.

## New implementation verified
- SQL083 removes generic `ozzyl_app` domain INSERT/UPDATE and `shops.storefront_active_hostname` UPDATE; introduces `ozzyl_domain_control_writer` NOLOGIN role and restricted Owner/session verification helper.
- `src/domain-control-db.ts` uses a separate `DOMAIN_CONTROL_DATABASE_URL`, fails closed when missing/untrusted, refuses generic app/owner/session/finance credential reuse, sets a scoped transaction-local tenant, locks current verified session + active Owner membership and distinguishes unknown COMMIT outcome.
- React/Fastify TypeScript PASS.
- Courier A00 source audit now returns `A00_CUSTOM_DOMAIN_PRIVILEGE_REVIEW_REQUIRED`, **not** security GO. Source tests 3/3 PASS (including old unsafe-grant regression fixture); Courier policy tests 7/7 PASS.
- On a newly created/drop-only isolated PostgreSQL 18 database, 71 migrations applied and replay 0. The authenticated Fastify/PG18 Storefront 5/5 suite passed with a **new independent PostgreSQL LOGIN** `ozzyl_domain_qa_<random>` possessing only membership in the dedicated domain writer NOLOGIN group and a unique random password. Successful Owner domain setup HTTP exercised the actual restricted writer connection; generic app guessed-shop domain/hostname mutation, SET ROLE escalation, wrong-shop identity, revoked membership, and expired subscription were denied. Disposable DB and LOGIN removed after the run. Browser/frontend and prior unmodified finance/stock 942-PASS regression remain source-relevant but were not blindly rerun.
- CP88 archive/source lineage 14/14 PASS; no DB recovery or private R2 media was attempted.

## NEW high-priority least-privilege review HOLD

Despite generic-app privilege containment, SQL083 grants `UPDATE(storefront_active_hostname) ON public.shops TO ozzyl_domain_control_writer` and direct domain verification-state DML to this same group. `public.shops` is the globally visible host directory and does not have a tenant RLS policy. Therefore a **stolen dedicated writer credential** may be able to set any shop's globally routable host without independently invoking `domain_control_assert_owner` or proving Cloudflare DNS/TLS evidence. Domain-control HTTP routes call the check correctly, but SQL privileges do not structurally require that check. This remains a material privilege-boundary weakness, so A00 does **not** authorize production domain activation.

**Owner agent continuation:** replace unrestricted direct publication/state mutation with command-scoped audited SQL authority, or a design that independently enforces same-transaction Owner/session/tenant/proven Cloudflare-DNS/TLS evidence. Ensure stolen writer can't cross-shop update `shops.storefront_active_hostname`, bypass membership proof, forge ACTIVE TLS state, replay stale proof or grab another shop's hostname. Must cover positive/negative tests for actual dedicated LOGIN; no generic app privilege or role inheritance; no live secrets. A00 will review and integrate that patch.

## Release still HOLD

- Existing G20 production fresh paired encrypted DB+private media R2 independent download/decrypt/restore and RPO/RTO/cron correction remain unproven.
- Auth production effective PostgreSQL ACL/session DELETE revoke is not deployed; local QA is no substitute.
- Merchant real Cloudflare/DNS/TLS, courier providers and Android/printer physical UAT are not certified.
- Do not merge into `main`, run live SQL/cron/R2/provider API, activate financial/courier/email features or deploy until A00 GO.
