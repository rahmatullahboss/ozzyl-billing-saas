# SEC-P0 — Independent G16/MUS/Finance security review (2026-11-19)

**Original A00 exact SHA:** `6c9c877fa85adcd5093d2cf6e31a2f2b905be22f` (draft PR #117).  
**Scope:** candidate source only, no production SQL/deploy/activation.  
**Independent verdict on original candidate:** **FAIL — SEC-P0-001 confirmed**.  
**Disposition of this patch:** **DRAFT / HOLD**; no final combined-SHA signoff. This is a fail-closed source patch, not feature activation.

## SEC-P0-001 — forgeable serial pack GRN provenance (confirmed)

The original `sql/candidates/serial_p0_physical_membership_UNNUMBERED.sql` grants
`ozzyl_app` direct INSERT on `electronics_serial_pack_events`,
`electronics_serial_pack_containers`, and
`electronics_serial_pack_memberships`, and direct UPDATE of container/member
metadata. The `electronics_pack_metadata_guard` checks that a referenced
`GRN` event and receipt-line FK exist, but does not prove that the event was
inserted by the original authenticated GRN transaction, using a current
authenticated session. FORCE RLS isolates the asserted tenant, but does not
establish actor authenticity or GRN event provenance.

**Independent native PG18 reproduction on an isolated, disposable, local DB:**

1. Start with canonical 87 migrations, G16 location+finance+tracked-order+
   original-GRN candidates, then the original unnumbered serial pack candidate.
   Never use a real DB or a production environment.
2. Create a synthetic owner, shop, product, supplier purchase, accepted
   `purchase_receipt_line`, and matching original serial. Execute
   `g16_post_canonical_grn` and serial capture in the original scoped
   transaction. COMMIT. Verify precisely one stock movement.
3. Expire/delete the synthetic authentication session, then open an
   **independent SQL connection as `ozzyl_app`**, with only
   `set_config('app.shop_id',synthetic_shop,true)`. No original receipt
   transaction and no active authenticated HTTP session.
4. In the new SQL transaction, INSERT
   `electronics_serial_pack_events` with `kind='GRN'`, a valid old
   `receipt_line_id`, arbitrary new UUID, valid idempotency/hash and any
   old authenticated-looking `actor_user_id`. INSERT a `SEALED` BOX
   container referencing this event and the old receipt line. INSERT the
   previously received unit into `electronics_serial_pack_memberships`
   referencing the fake event and box. COMMIT.
5. **Observed: SQL COMMIT succeeded** and the originally loose serial
   appeared as sealed membership despite the original GRN having completed
   and the app authentication session having been revoked.

This is an **application database role / SQL execution boundary exploit**.
It is **not evidence of unauthenticated public HTTP access**.

## Tested source and observed results

Test commands below ran from an independent worktree checked out at the
**original candidate SHA**, with `npm ci` (333 packages, 0 vulnerabilities),
disposable `postgres:18` on loopback only. They are **not** reused from A00
author-side assertions.

| Control / evidence | Original candidate result | Notes |
| --- | --- | --- |
| G16 native PG18 + authenticated Fastify HTTP | 36/36 PASS | Sessions, membership/grant revocation, subscription, RLS, stock/Finance and concurrency; 87 baseline migrations |
| STOCK-02 native PG18 + authenticated Fastify | 13/13 PASS | Original reservation, handover, replay and race negatives |
| Original GRN PG18 + authenticated Fastify | 11/11 PASS | Accepted supplier GRN, invalid session, cross-shop, replay, rollback, legacy flag OFF |
| SEC-P0 independent adversarial baseline | 9/9 checks PASS including **one confirmed exploit** | Direct `ozzyl_app` forged new pack event/container/membership after committed GRN |
| PG18 FORCE RLS on checked G16 / pack tables | PASS for checked tables | Not an exhaustive all-installation audit |
| NOLOGIN G16 stock poster/executor and no app membership | PASS for checked roles | No blanket SECURITY DEFINER signoff |
| Cross-shop/branch tenant access | PASS for tested HTTP and RLS-negative cases | Raw app-controlled `app.shop_id` provenance remains an explicit assumption |
| APP direct stock mutation / payment DELETE | denied in tested SQL | Does not imply every Finance writer is certified |
| Full original physical refund, return, warranty, pack sale/transfer | HOLD | No combined original-writer end-to-end proof |
| SQL search_path / SECURITY DEFINER privilege escalation | HOLD for exhaustive surface | G16 reviewed functions pin `pg_catalog,public`; check all candidates and PUBLIC grants |
| All-installation migration authority and checksums | HOLD | Synthetic 87-migration ledger unchanged; unnumbered candidate is NOT authorized |
| LEGACY/SHADOW with production flags OFF | targeted PASS / overall HOLD | No live activation or site-wide flag audit |
| Final A00 combined SHA security signoff | HOLD | Re-run affected certification on final combined SHA after integration |

**Isolated patched-source regression observed before local connector failure:**
G16 PG18/Fastify **36/36 PASS**, STOCK-02 PG18/Fastify **13/13 PASS** on
separate fresh `postgres:18` disposable DB. The patched original-GRN rerun,
new direct privilege regression and full combined serial custody rerun were
**not completed** after the development-server connector failed. Do not label
the patch independently certified.

## Focused fix and explicit limitation

This draft patch removes direct `INSERT/UPDATE/DELETE` privileges on all
three serial pack metadata tables from generic `ozzyl_app`; it retains
tenant-scoped `SELECT` and FORCE RLS. It updates the existing candidate
ACL assertion and adds `scripts/sec-p0-pack-dml-pg18-qa.mjs` to explicitly
require SQLSTATE `42501` for unauthorized app-role pack INSERT.

**Intentional fail-closed behavior:** the current original GRN metadata
capture and MUS repack code uses app-role DML. With that privilege removed,
serial pack persistence cannot be activated until Stock/Serial owners provide
a **narrow original-transaction authenticated writer**. It must bind
original GRN/actor/session/epoch/location/receipt to the same atomic
transaction, enforce immutable provenance and replay, and restrict its
SECURITY DEFINER ownership, ACL and search_path. Do not restore generic app
DML or bypass the guard just to make tests pass.

## Exact follow-up gate

1. Review this patch as an independent security finding; keep this PR DRAFT.
2. Recreate a new disposable PG18 DB and apply the reviewed candidates
   without enrolling them in `migration-manifest.ts`.
3. Run `node scripts/sec-p0-pack-dml-pg18-qa.mjs` against loopback
   `127.0.0.1:55729/g16qa`. Confirm three denied direct INSERTs, FORCE RLS,
   protected role identity and no app DML grant.
4. Re-run authentic GRN, tracked-order, relevant stock/Finance
   concurrency, and serial pack **negative/positive original writer** tests.
   Expected: serial pack activation remains blocked until trusted writer exists.
5. Audit `pg_proc.prosecdef`, `pg_get_functiondef`, `pg_roles`,
   `pg_auth_members`, `information_schema.role_table_grants`,
   `pg_class.relforcerowsecurity` and actual grants on exact combined DDL.
6. Require Stock, Finance, Security independent signoffs and migration owner
   admission on the **same final combined SHA**, or re-run affected tests.

**No production activation, SQL execution, deployment, feature flag flip,
financial posting or main merge is authorized by this document or PR.**
