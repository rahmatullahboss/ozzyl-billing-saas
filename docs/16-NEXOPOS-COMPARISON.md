# 16 — Time-to-value decision: new minimal billing vs existing NexoPOS
## Current context (not an independent fresh audit)
Existing /data/pos contains many NexoPOS SaaS worktrees. Documented prior effort includes Laravel/PHP vendor core, SaaS provisioning control, printing, backup, signup and tenant roles. Migrating every NexoPOS feature to new code would be slower; building *billing only* may be simpler.

## Fair comparison metrics (collect from real demos)
| Metric | Greenfield billing | Existing NexoPOS | Evidence needed |
|---|---|---|---|
| First fully-paid receipt | Unimplemented | Requires fresh QA | Video + invoice ID + DB evidence |
| Cashier can't see owner reports | Unimplemented | Requires fresh QA | Direct API tests |
| Tenants isolated | Unimplemented | Requires fresh QA | adversarial two-store |
| Signup + staff | Unimplemented | Requires fresh QA | demo account steps |
| Subscription expire blocks posts | Unimplemented | Requires fresh QA | bypass attempt |
| Print existing receipt | Unimplemented | Requires fresh QA | physical print |
| Independent backup restore | Unimplemented | Requires fresh QA | restore log |
| Dev effort | Unknown | Unknown remaining | measured engineer-hours |

## Experiment
Timebox initial M1 greenfield bill, prevent feature creep; compare against actual current existing demo, not speculation. Keep previous source, data, GitHub repo and backups untouched. If new minimal product reaches first shop flow earlier, continue; otherwise pause and reconsider.

## Avoid repeating causes of delay
- Define narrow acceptance and stop features outside it.
- One modular monolith; no sprawling parallel branches/PR queue.
- No CI service if owner doesn't want it; local tests still mandatory.
- Don't let backup/system-admin/printing infrastructure block first LOCAL paid test bill, but DO NOT deploy without their readiness.
- Separate development demo from production compliance.
