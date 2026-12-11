# PHARM-01 / A10 — Refreshed Main source audit (2026-12-11)

- Agent: A00 direct audit (A10 subagent delegation attempted but failed with "Free usage limit reached")
- Branch: `task/a00-erp-orchestrator-20261211`
- Exact reviewed source/base SHA: `14ede991c00e0a482a759de2cac56fe4884f3638` (`origin/main`, same tree)
- Scope: discovery only; no code change, no migration, no deploy, no production mutation, no merchant data, no regulatory activation.
- Inputs: `docs/POS-ERP-PHARMACY-PLAN-BN.md` (2026-12-11 source audit table), tracker PHARM-01 rows, `docs/pharmacy/*` handoffs (historical), current source/tests.

## Source anchors verified (current Main)

- Routes registered: `src/app.ts` imports/registers `registerPharmacyBatchRoutes` and `registerMedicineLookupRoutes`; imports `readOriginalInvoiceBatchesTx`.
- Pharmacy source modules: `src/pharmacy/batch-routes.ts`, `batch-safety.ts`, `dispensing-policy.ts`, `fefo-allocation.ts`, `invoice-batch-history.ts`, `location-fefo.ts`, `medicine-lookup-routes.ts`, `original-batch-targets.ts`, `unit-aware-fefo.ts`, `hms-import-reconcile.mjs`, `medex-adapter.ts`.
- Web UI: `web/pharmacy/MedicineMasterLookup.tsx`, `web/pharmacy/medicine-lookup.css`, `web/retail/PharmacyCustodyPanel.tsx`, `web/retail/PharmacyInvoiceHistory.tsx`.
- Migration manifest pharmacy-named entries (26): `092,093,094,169,171,172,174,179,186,198,199,200,201,202,204,205,206,208,210,215,216,217,218,219,221,247`.
- App guard: pharmacy tables check present (`pharmacy_(batches|batch_events)_` regex in app).

## PHARM-01a–f matrix (source-implemented / verified-local / schema-live / runtime-enabled / external-proof-blocked / genuine-gap)

| Slice | Status (this audit) | Evidence | Genuine gap / next action |
|---|---|---|---|
| PHARM-01a inventory/flags/tests map | SOURCE_IMPLEMENTED / DOC_GAP | Code + manifest + routes present; docs/pharmacy has 2026-11 handoffs; no fresh 2026-12-11 live flag/permission readback in this session. | Need refreshed exact-SHA test run selection + live/runtime flag/permission readback evidence. Do not rerun all historical suites blindly. |
| PHARM-01b master/batch/GRN/FEFO/transfer/quarantine | SOURCE_IMPLEMENTED (per code/manifest anchors) | medicine lookup routes/UI, batch routes, unit-aware FEFO, GRN custody SQL 093, lot transfer/quarantine/loss/disposal SQLs. | Verify current runtime behavior and merchant flow on isolated PG18 only where risk requires; confirm no alternate writer. No rebuild. |
| PHARM-01c checkout/FEFO/return/refund linkage | SOURCE_IMPLEMENTED / HISTORICAL_VERIFIED_LOCAL evidence exists | `094/218/247` present; `original-batch-targets.ts`, `invoice-batch-history.ts`, return routes. Historical 11/11 real React/PG18 evidence is on isolated QA lineage (per plan) not re-run now. | Only run targeted regression if source/assumption changed; otherwise reuse evidence with SHA/assumption note. |
| PHARM-01d recall/trace/hold/contact/disposal | SOURCE_IMPLEMENTED | 208/210 recall trace/manual contact; batch-routes trace/hold/relocate/dispose. | Manual contact is not delivery; no live message by default. External operator workflow proof remains external. |
| PHARM-01e operator/legal gating | SOURCE_IMPLEMENTED_GUARD / EXTERNAL_PROOF_BLOCKED | `dispensing-policy.ts`, operator verification routes/events/requests in batch routes. Plan states gate requires approval/verified identity/class/operator/prescription as applicable. | Legal/authority/real credential/merchant DGDA evidence NOT established. Must remain fail-closed. No activation claim. |
| PHARM-01f settings/UI/print/native | SOURCE_IMPLEMENTED_UI / RUNTIME_UNKNOWN | Custody panel + invoice history + medicine master UI exist. | Need discoverability/permission/runtime readback and targeted mobile/desktop/native checks only if changed. Physical hardware acceptance separate. |

## Reuse-first decision

- No pharmacy code change made. No SQL reapply. No gate weakening.
- Genuine code gaps not proven by this read-only pass; next contributor must run targeted tests only for touched/at-risk areas and record exact SHAs.

## Blockers

- Subagent quota blocked delegated A10 execution.
- External/legal/merchant/real device evidence cannot be fabricated.
- Live production flag/merchant data not inspected in this pass.
