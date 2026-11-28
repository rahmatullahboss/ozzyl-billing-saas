# A00 — Numbered 231 marketing/SMS disabled-schema security and owner census reconciliation

Base Main: 2f1fd0cf9a730ed49d9b6d5aef473e47be51a1be.

Actual command:
```sh
env A00_G11_G16_231_SCHEMA_QA=YES A00_231_MARKETING_SCHEMA_QA=YES NODE_ENV=test node scripts/a00-v1-231-migration-security-qa.mjs
```
Exit 0, 16.607s. Full 231 disposable PostgreSQL18. Eight marketing tables FORCE RLS, three restricted NOLOGIN roles without app membership, app write denial, marketing provider-account write denial, SMS scoped role read/enable denial, five safe defaults, zero provider accounts/jobs/SMS outbox before fixtures: PASS. Original two-shop campaign acceptance reused with only disposable connection and already-applied-schema setup adapted; owner-only DRAFT, foreign owner/scheduled creation rejection, tenant RLS and generic app write denial PASS. Original 87 checksums, rollback/replay and restore PASS; disposable cleanup PASS. No provider activation or actual messages.

The omitted SMS role candidate is inferior to registered 100: it grants raw SELECT on global shops/memberships, whereas registered 100 uses scoped security-barrier views and validates role attributes and membership. Keep registered 100 and do not replay the omitted alternative. The actual final-schema SMS denial checks passed. This does not establish real provider acceptance.

Remaining G11 least-privilege review: candidate 240 grants raw SELECT on shops and memberships to the dedicated NOLOGIN marketing writer. The tested app and SMS roles are separate and the marketing provider is not activated; this review does not certify the marketing writer's global control-plane read scope. A source-owner must evaluate exact existing query requirements before admitting an additive ACL successor. No historical or proposed SQL changed in this test-only task.

Owner-attested census from previous Main is now used by live lineage report, conditional on single canonical roster and freshly matching actual checksum and source validity. Regression 5 PASS / 1 FAIL before fix; combined live+estate tests 10/10 PASS afterward. Actual canonical read-only CLI returned allInstallationsAttested=true and allInstallationsInspected=true, zero local blockers. No new installations presumed. The four distinct remaining release gates are unadmitted migrations, whole-V1 independent certification, physical hardware acceptance, and qualified cutover authorization. General owner deployment instruction is already present; this report does not establish the qualified cutover. No production DB mutation or deploy.
