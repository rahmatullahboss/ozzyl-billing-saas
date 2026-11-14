# Courier / Custom Domain P0 — A00 integration handoff (2026-11-14)

## Scope and release state
- Repository: `rahmatullahboss/ozzyl-billing-saas`.
- Implementation owner task branch: `task/ozzyl-courier-domains-reconcile-20261114`.
- Original PR #33 source: `221e823c6f9d362b67ba1db1f7c5f49b405ff7e9`.
- A00 review baseline: `integration/a00-feature-followup-review-20261114`, reviewed `884c456e1ac5448440fd8509a5ca2b5585af023f`.
- Source change only: NO production DB, provider, Cloudflare, courier, R2, backup, deployment or main merge.
- **A00 integration and production release: HOLD** until a dedicated credential-positive API/PG18 certification and A00's migration/operator gates.

## P0 effective authority — old versus candidate
| Object / operation | Previously generic ozzyl_app | New generic ozzyl_app | Restricted domain writer |
|---|---|---|---|
| shops.storefront_active_hostname UPDATE | Allowed | Denied | Column UPDATE granted |
| storefront_custom_domains INSERT | Allowed | Denied | Granted |
| domain hostname/token/status/SSL/Cloudflare/timestamps UPDATE | Allowed | Denied | Named columns only |
| storefront_custom_domains SELECT (scoped) | Allowed | Allowed (FORCE RLS) | Allowed (FORCE RLS) |
| domain_control_assert_owner EXECUTE | Not present | Denied | Granted |
| role inheritance or SET ROLE from ozzyl_app | Risky generic DML | Denied | Independent server-only login required |

The shared app DB role is **not** a trusted origin for domain publication: its caller-supplied `app.shop_id` cannot obtain the domain-control role or update these fields. No secrets or LOGIN roles are written by migration. Separate `DOMAIN_CONTROL_DATABASE_URL` must be provisioned as a least-privileged non-owner, non-superuser PostgreSQL LOGIN with membership of NOLOGIN `ozzyl_domain_control_writer` (INHERIT TRUE, SET FALSE). It must not reuse auth, cash-refund, dealer, consent, migration or app credentials.

## HTTP / SQL authority
1. Existing authenticated Owner routes remain the only public command surface; no browser-supplied SQL, shop actor or role is accepted.
2. `domainControlWrite` confirms a dedicated PG credential, exact database target, role, no BYPASSRLS/CREATEROLE, session identity and isolated credential identity. Missing/untrusted connection fails closed (503).
3. For **every** domain mutation, the transaction binds tenant via SET LOCAL and invokes `domain_control_assert_owner(shop, actor, session-cookie SHA256)`; this checks the persisted verified session, current Owner membership, revocation, active flag and current subscription. Session, user, membership and shop evidence are locked with FOR SHARE until COMMIT.
4. The existing DNS TXT verification, CNAME target check, Cloudflare hostname ID/hostname identity, status and SSL active checks are preserved before public publication. Changes are state-locked, with stale-state and offboarding transitions denied.
5. Confirmed/uncertain PostgreSQL COMMIT outcomes remain distinct; uncertain commits are never automatically retried.

## Migration contract
- A00 currently owns exactly the ordered 040–085 namespace: 082 storefront/courier; 083 custom domains; 084 merchant Pathao; 085 courier environment evidence.
- The **revised 083 is safe only if not applied in the canonical live migration ledger**. A00 must compare ledger filenames AND SQL SHA-256 before adoption. If any environment already applied the old 083, do **not** mutate the historical file/checksum there: instead reserve a new number with A00 and create forward-only REVOKE/GRANT/authority containment against the existing schema, plus keep historical 083 bytes intact.
- SQL changes preserve the 001–081 lineage; migration apply/replay was tested only in a disposable local PostgreSQL 18 database.
- Do not activate the feature until the dedicated runtime secret, migration role grants and actual effective PG ACL have been independently audited.

## Focused local verification
- `npm run typecheck` — PASS, zero TypeScript errors.
- `node --import tsx --test tests/storefront-courier-domain-policy.test.ts tests/storefront-courier-money-safety.test.ts` — 7 PASS, 0 FAIL.
- `node --import tsx scripts/verify-storefront-disposable-qa.ts` — PostgreSQL 18 fresh apply 71, replay 0/71; 5 PASS, 0 FAIL. Within the integration test: effective `has_*_privilege` denies generic app UPDATE/INSERT/EXECUTE, direct SQL attempts with forged tenant context rejected (42501), SET ROLE rejected, restricted NOLOGIN group allowed scoped DML and authenticated function call, wrong-shop Owner proof rejected, disabled membership denied, expired subscription denied. Positive SQL tests use a transaction-local synthetic role grant and always ROLLBACK; **this is not proof of a separately configured runtime LOGIN credential or live DNS/TLS**.
- A00's prior courier-focused 22/22 and CP88/G20 25/25 + recovery/migration 20/20, 62→71 prefix/restore and TypeScript/build are reused only for unchanged source and assumptions. Do not present old evidence as fresh tests of this branch.

## Remaining A00 release dependencies
1. Verify a real, independent QA PostgreSQL 18 LOGIN, role ownership/grant boundaries and authenticated Owner API success with invalid/revoked/wrong-shop session denials; no mock authentication for final positive GO.
2. Inspect and approve 083 forward-only migration/checksum and role/operator provisioning on the exact A00 integration SHA. If historical 083 applied, reserve a NEW containment migration instead.
3. Independently assess that a stolen dedicated Domain Control credential is scoped least-privilege enough, and whether stronger command-only SQL authority is required before production.
4. Preserve review of unknown Cloudflare POST result, DNS/TLS stale provider responses and external offboard reconciliation without live provider calls during this task.
5. Await independent Auth ACL release signoff, fresh qualifying encrypted DB+private-media R2 recovery, and A00 non-CI operator verification. A00 alone decides main integration, migration and release.

No G10/G12 or live courier/Cloudflare activation is authorized by this handoff.
