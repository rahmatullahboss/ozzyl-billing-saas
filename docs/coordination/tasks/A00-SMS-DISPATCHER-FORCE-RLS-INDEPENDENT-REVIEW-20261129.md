# A00 — Scoped independent read-only review and real SMS dispatcher RLS acceptance

**Source reviewed:** application/SQL tree at `ee752d94cb75b4872d2de4195496f18bf20e8cfd`; Android QA docs-only Main moved to `95e6eb28ee293313dd81c8bac18423a1096faa0d` with the same product/SQL source. **Date:** 2026-11-29 Asia/Dhaka.

## Independent scoped code review (not a whole-product release certificate)

Read-only independent OpenCode `plan` reviewer, model `opencode/beam-free`, started with CLI-level `OPENCODE_CONFIG_CONTENT` denying bash, edit, task, webfetch/websearch and external-directory access. Denied shell attempt observed; reviewed relevant source files, the original 100 SMS role SQL, unnumbered scoped-owner 246 review candidate, 232 manifest builder, API auth/DB and G11 routes. The process exited 0. No repository edit, provider call, SQL query or Production write by the reviewer.

Result: **No concrete scoped G11 owner/tenant/RLS bypass found.** One low-severity defense-in-depth observation: `sql/100_pos_sms_restricted_roles.sql:90-111` asserts FORCE RLS on only a subset of tables with dispatcher SELECT privileges. The reviewer noted all actual granted tables had FORCE RLS elsewhere in registered migrations; that observation required an actual database check.

This is a *scoped source review* by an automated reviewer, **not** Agent5's independent final V1 original-business-flow/Finance/security certification and not authorization to admit 145 unreviewed SQL migrations. The review included permission-denied/incorrect-path tool errors; no claims about unseen source are made.

## Actual PostgreSQL18 verification of the observation

Added a focused test into the existing `A00_231_MARKETING_SCHEMA_QA` disposable canonical 87→231 security runner. It now checks **all 15 existing dispatcher-granted tables** directly from `pg_class` and `has_table_privilege`, requiring both `relrowsecurity=true` and `relforcerowsecurity=true` for every table, plus an actual SELECT grant for the restricted dispatcher role.

Tables checked:
`pos_sms_settings`, `pos_sms_suppressions`, `pos_sms_outbox`, `pos_sms_delivery_receipts`, `pos_sms_attempts`, `customers`, `invoices`, `invoice_payments`, `invoice_order_returns`, `invoice_order_partial_returns`, `refund_records`, `showroom_emi_plans`, `showroom_emi_revisions`, `showroom_emi_installments` and `customer_invoice_shares`.

Command:
```sh
env A00_G11_G16_231_SCHEMA_QA=YES A00_231_MARKETING_SCHEMA_QA=YES NODE_ENV=test \
 node scripts/a00-v1-231-migration-security-qa.mjs
```

Actual exit **0**, duration 16.782s:
- `A00_231_SMS_DISPATCHER_ALL_15_GRANTED_TABLES_FORCE_RLS_PASS`
- G11 marketing/SMS default-OFF, NOLOGIN role/access controls PASS
- G11 original two-tenant acceptance PASS
- G16 original serial guard authority PASS
- 87 initial → 231 migrations, injected final-step rollback, ledger replay and restore PASS
- disposable PostgreSQL instance removed.

No missing FORCE RLS defect was reproduced in the current 231 schema. The historical immutable `100_pos_sms_restricted_roles.sql` and its checksum are unchanged. This is a regression hardening test, not a new forward migration. It covers the explicit 15 dispatcher-granted relations in the registered 100 SQL; additional future grants must be included in future reviews.

## Remaining release gates

The canonical live instance remains at 72 installed migrations; newer 232 review packet has 145 forward proposals and is **not admitted**. Whole-V1 final independent certification, physical Android 10 scanner and POS58/POS80 real printer/merchant signoff, exact-SHA qualifying cutover and bounded live smoke are still unverified. Existing valid backup evidence and user-standing authorization do not transform a review-only packet into Production-ready SQL. **No Production deployment or monetary mutation occurred** in this task.
