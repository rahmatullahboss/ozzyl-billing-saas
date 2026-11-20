# SERIAL-P0-S1 — restricted original loose-piece GRN custody (2026-11-20)

**Source status:** narrow original-GRN source implementation with real PostgreSQL 18 proof. **Overall G16/MUS/Serial/Finance release: HOLD / NO-GO.**

## Ownership and scope
- Repo: `rahmatullahboss/ozzyl-billing-saas`.
- Reviewed starting A00 R2 source: `2935d8230f2aa09dd5cef279f9448120080de7c1` (includes merged SEC-P0 PR #121), branch `integration/a00-final-g16-mus-serial-fin-r2-20261119`.
- Isolated task worktree: `/data/pos/ozzyl-a00-serial-pack-writer-slice-20261120`, branch `task/a00-serial-pack-verified-writer-slice-20261120`.
- This is not a replacement for SERIAL-P0 owner, original G16/Stock/Finance writers, or A00 release authority. No other dirty agent worktree was altered.

## Implemented (small, independently reviewable positive slice)
1. Added candidate-only `sql/candidates/serial_p0_original_loose_grn_UNNUMBERED.sql`. Its NOLOGIN `ozzyl_g16_bill_poster` SECURITY DEFINER function accepts **only loose physical serialized pieces** from the original authenticated owner-sourced, current-transaction GRN. Checks current tenant, session/revocation, original receipt and line current xid, original receipt actor, G16 ACTIVE epoch/branch, original canonical PURCHASE movement, original G16 location GRN event and exact original serial-unit/receipt/mapping identity. Reuses the existing unit inventory; no new stock/serial money ledger.
2. Generic `ozzyl_app` remains **SELECT-only** for all three physical pack metadata tables. Only the limited NOLOGIN poster can insert GRN events and loose memberships; container INSERT/UPDATE and all OPEN/REPACK remain unavailable. No unrestricted login/GRANT or bypass-RLS role.
3. Existing `capturePhysicalSerialPackReceiptTx` now invokes the restricted verified SQL inside the **same original `scopedTx`** instead of direct metadata INSERT. The original Purchase route passes its G16 session and epoch. If authorization, schema/function, receipt source or permission is missing the operation fails closed with a controlled SerialIntegrityError.
4. Explicit **sealed Carton/Box receipt fails closed** until a separate restricted reviewed container writer exists. Existing physical-pack OPEN/REPACK and ACTIVE location guards are unchanged; unsupported operations are not claimed complete.
5. Disposable test setup supports a bounded numeric `G16_QA_PORT` on loopback (previous hardcoded 55718 only), so parallel agents' QA ports are not touched.

## Actual test evidence (same isolated disposable PostgreSQL 18)
Container `ozzyl-serial-looseqa2-20261120`, database `g16qa` on `127.0.0.1:55892`, synthetic fixtures only. Another first-iteration disposable container at `55891` contained the diagnostic version and was never connected to production. No production SQL or migration ledger changed.

- `G16_QA_PORT=55892 node --import tsx scripts/g16-pg18-runtime-qa.ts`: **36/36 PASS**.
- `G16_QA_PORT=55892 node --import tsx scripts/g16-tracked-order-pg18-qa.ts`: **13/13 PASS**.
- `G16_QA_PORT=55892 node --import tsx scripts/a00-final-combined-candidates-pg18-qa.ts`: PASS; 4 unnumbered candidate SQL plus existing 87 manifest ledger immutable, app pack DML denied.
- `G16_QA_PORT=55892 node --import tsx scripts/serial-loose-grn-pg18-qa.ts`: **7/7 PASS**, including original G16 GRN→canonical stock movement→original serial receipt→restricted loose membership in one transaction, preservation of exact one stock movement, sealed pack refusal with full GRN/stock/serial rollback, original receipt replay and revoked session denial, direct app pack forgery denial `42501`.
- `G16_QA_PORT=55892 node --import tsx scripts/g16-original-grn-pg18-qa.ts`: **11/11 PASS**, original authenticated Fastify purchase and legacy behavior.
- `npx tsx --test tests/serial-physical-pack-persistence.test.ts tests/serial-physical-pack-plan.test.ts tests/electronics-serial-domain.test.ts tests/mus03-transaction-adapters.test.ts`: **34/34 PASS**, including new loose-only trusted writer call and sealed fail-closed expectation.
- `npm run typecheck`: PASS.
- `npm run build:api`: PASS.
- `git diff --check`: PASS at commit.

An original restricted-role `42501` on sensitive serial units was fixed by using original newly created receipt-line FK provenance rather than broadly granting access to `xmin` system columns. The NOLOGIN poster retains column-scoped SELECT; no table-wide serial read grant.

## Outstanding P0 release gates
- This proves only **loose pieces** in the original purchase transaction; no restricted sealed CARTON/BOX GRN metadata, OPEN/REPACK, serial-location transfer, reserved-sale/return/handover/warranty full lifecycle and independent exact-final-SHA Security/Stock/Finance signoff.
- Original authenticated Fastify **HTTP serialized loose GRN** and all-device scanner/thermal acceptance not separately tested on this new candidate (original Fastify nonserial GRN is covered). Additional HTTP QA is required before activation.
- Migration candidate is UNNUMBERED, UNREGISTERED, not admitted by MIG-P0; no per-installation historical 087–092/102+ migration authority proof.
- Flag `OZZYL_SERIAL_PACK_PERSISTENCE_ENABLED` remains OFF in default production. Production rollout, SQL application, `main` merge, Android signed app and deploy are **not** authorized.

**Disposition: source-only review PASS for narrow loose GRN, whole release HOLD.**
