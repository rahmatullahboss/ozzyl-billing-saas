# A00 — G11/G16 invoice-close trigger ACL regression: reviewed 231-schema candidate

**Date:** 2026-11-27 (Asia/Dhaka)  
**Source baseline:** `ee443ea02cb8d53274ae934b967dd994c3236abd`  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Admission:** **QA PASS / OWNER REVIEW HOLD — NOT ADMITTED**.

## 1. বাস্তব regression এবং root cause

পুরোনো 222-schema Finance suite সফল হয়েছিল। কিন্তু fully numbered 230-schema (G11/G12/G13 সহ) একই original, authenticated G16 warranty/cash writer চালানোর সময় PostgreSQL **42501 permission denied for table g11_points_events**, Fastify HTTP **500/500** ফেরায়। এটি source/ACL conflict, test fixture counting error নয়।

কারণ নতুন G11 deferred `g11_loyalty_closed_invoice_guard()` invoice status close হলে `g11_points_events` পড়ে; original G16 restricted invoice posting context `ozzyl_g16_bill_poster`-এর প্রয়োজনীয় SELECT columns ছিল না। Original 230-schema রক্ষা করতে হবে: **G11 event immutable**, `FORCE RLS` এবং tenant scope, no arbitrary role escalation or broadened table-wide grants.

## 2. Minimum-permission proposed additive forward

- Earlier 87 registered/historical SQL and 143 proposed forwards, including G16 finance 236 and G11 237–242, **unchanged**.
- New review-only SQL: `sql/review/a00_g11_g16_loyalty_trigger_read_boundary_UNNUMBERED.sql`.
- SHA-256: `dbc210708937d08da49cc50241c7d039ae1a0f34c6eecb3987d23684cfa9b96e`.
- **Proposed 245**, after 244; **87+144=231** proposed QA ledger. Neither numbered source nor registration changed in `src/migration-manifest.ts`.
- Only `GRANT SELECT (shop_id,id,source_invoice_id,customer_id,kind,source_event_id) ON public.g11_points_events TO ozzyl_g16_bill_poster`. Does not grant amount, timestamp, UPDATE/DELETE/INSERT, generic app membership, NOLOGIN changes, SECURITY DEFINER changes, or RLS bypass.
- SQL preflight verifies existing required trigger, role, canonical partial-return function, FORCE RLS and tenant policy. Postflight denies sensitive columns, writer DML and app role escalation. `sql/review/` is intentional: Agent6's original exact 26 omitted-`sql/candidates` source audit remains fail-closed.
- SHA-pinned review manifest `docs/coordination/tasks/A00-G11-G16-231-REVIEW-MANIFEST-20261127.json`; reproducible builder `scripts/a00-g11-g16-231-review-package.mjs` only stages `/tmp/ozzyl-agent6-*` and never executes live SQL.

## 3. Actual executable evidence, disposable PostgreSQL18

| Mode | Result | Exact QA |
| --- | --- | --- |
| 230 original, no correction | **FAIL (reproduced)** | 42501 g11_points_events; HTTP 500/500 before real cash/warranty completion; no release claim |
| 230 + six-column QA-only role permission | **PASS** | Original G16 cash/zero-backed, full warranty six cases, positive persisted nonstock salvage/COGS and restricted issuer checks |
| 230 + full guarded candidate SQL in disposable DB | **PASS** | Exact same original Finance/COGS suite, no historical changes |
| **231 canonical staged manifest** | **PASS** | 72 installed baseline → 159 additional (15 historical + 144 proposed) → ledger 231; replay 0 reapplied; actual authenticated original cash and warranty six scenarios; persisted positive salvage/COGS; app migration ledger and cash poster restrictions |
| **231 authenticated G11** | **27/27 PASS** | Real isolated PostgreSQL18 + Mailpit, actual Fastify G11 checkout, coupon, rewards, return compensation and two-shop RLS |
| **231 migration rollback/restore** | **PASS** | Original 87 preserved; forced SQL failure at proposed 245 rolls back to 230; retry 231; replay 231 skip; checksum tamper denied; pg_dump/restore 231 |
| **231 privilege + FORCE RLS** | **PASS** | Only six link columns readable, points_delta denied, no INSERT/UPDATE/DELETE, app role not a bill-poster member, ENABLE+FORCE RLS |
| Pinned contracts + previous complete V1 source coverage | **10/10 PASS** | No changes to 87 original / 143 earlier forward checksums |

Reproducible commands:

```sh
node scripts/a00-g11-g16-231-review-package.mjs
node --test tests/a00-g11-g16-231-contract.test.mjs tests/agent6-complete-v1-migration-coverage.test.mjs
A00_V1_230_FINANCE_BUSINESS_QA=YES A00_V1_G11_NUMBERED_231_QA=YES NODE_ENV=test node scripts/a00-v1-230-finance-original-qa.mjs
A00_G11_AUTH_231_QA=YES NODE_ENV=test node scripts/a00-v1-231-g11-auth-qa.mjs
A00_G11_G16_231_SCHEMA_QA=YES NODE_ENV=test node scripts/a00-v1-231-migration-security-qa.mjs
```

All QA containers were destroyed. The original test script was adapted **only** to the staging/ledger number with temporary local source copies; original business assertions and source money/stock writers unchanged. No SMS/WhatsApp/provider interaction.

## 4. Final boundary

This closes the **reproduced G11/G16 42501 cross-module regression in disposable QA only**, and provides an additive forward packet for review. It does NOT establish owner approval, installed-production lineage, admission of proposed 102–245, or production release.

Outstanding: AG3/G16 finance owner's 236 warranty-claim/cash-only negative-semantic review; seven Serial/COGS alternate implementations and exact guarded physical-flow parity; AG09L consent/provider OFF review; all-installation raw checksum census; independent Agent5 certification on eventual A00 frozen SHA; physical Android10 OTG/USB, Bluetooth, real printer/scanner, signed APK, merchant and paired recovery acceptance.

**No main merge, live SQL, deployment or SMS activation.**
