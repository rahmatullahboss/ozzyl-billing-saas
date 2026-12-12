# OPS-04 — বাস্তব medicine source admission resolution (2026-12-12)

**Owner:** A00; **base:** ab248753; **task:** task/ops04-source-admission-resolution-20261212. Scope: source due diligence and operator acceptance checklist only. Existing offline source validator, HMS export, app, credentials, migration and Pharmacy flags unchanged.

## Verified alternatives (2026-12-12)

| Source | Evidence | Admission status |
| --- | --- | --- |
| Existing HMS master / MedEx | [Terms](https://medex.com.bd/terms-of-use) limits ordinary use to personal/non-commercial; [contact](https://medex.com.bd/contact) | HOLD: exact upstream written redistribution rights needed; cannot relabel mixed historical records |
| DGDA/DGHS official registry | [FHIR ValueSet](https://fhir.dghs.gov.bd/core/ValueSet-dgda-registered-drugs.html), [CodeSystem](https://fhir.dghs.gov.bd/core/CodeSystem-dgda-drug-registry.html): 39,196 finished product concepts, DAR/trade-name identity, DGDA ownership stated | Preferred authority for identity verification; no verified bulk commercial licence or complete pack-level MRP feed |
| BDMedData | [Research group](https://ccds.ai/publications/absar_2026_bdmeddata), [paper](https://doi.org/10.1038/s41597-026-08643-9), [dataset DOI](https://doi.org/10.34740/kaggle/ds/8100082). Authors describe >50k entries from public DGDA registry (Dec 2025), retail price for allopathic entries. Paper metadata has noncommercial article licence; paper describes CC0 dataset while a third-party comparison says CC BY. [Older Mendeley version](https://data.mendeley.com/datasets/3x5gsr2jm3/1) withdrawn at author's request; Kaggle current data card inaccessible in this review. | HOLD: verify actual version/licence and upstream reuse rights with authors/DGDA; no dataset downloaded. Stale prices and missing pack/unit distinctions require independent current evidence. |
| Oushodh | [Terms, updated Dec 7](https://oushodh.dev/terms-of-use) explicitly allow app use under licence, vendor temporary cache (one day), permanent database only with written Custom licence. Public contact hello@oushodh.dev. | HOLD for permanent import; commercial quote and explicit written redistribution/storage rights required. No account, API key or purchase made. |

## Closure plan (reuse existing import/refresh gates)

1. Preferred lower-cost path: seek DGDA/DGHS written confirmation and a versioned official register export with stable DAR identity; obtain current manufacturer/authorized supplier pack and MRP evidence. For faster licensed bulk source, request Oushodh Custom or MedEx written commercial grant. Do not purchase or accept terms on owner's behalf.
2. Keep new source namespace/identity distinct from legacy HMS IDs; do not overwrite mixed historical records or pretend an external ID was assigned by HMS. Before adapter code, require approved schema/sample and confirm exact per-unit vs pack/strip MRP, BDT precision, human/veterinary category, registration status, source dates, field lineage, and ID mapping. Exclude unresolved or ambiguous records rather than guessing. Do not publish historical prices as current.
3. Actual source admission requires documentary commercial use/retention/redistribution scope, exact versioned non-PHI file and independent row count/hash; reviewer signs dataset review and every row provenance, root authority signs current registry with independently managed pin. Existing HMS-specific gates must not be bypassed for a different dataset; add a distinct scoped adapter only after source authorization is established.
4. Dry-run, isolated PG18 apply + exact replay and drift/role/tenant regression; real source reconciled counts/identity and price evidence; separately approved production import only. Reference publication never authorizes dispensing. Merchant pharmacy licence, product batch/expiry/stock, and separate regulatory/operator readiness must remain enforced.

## Evidence/limitations

- Existing Phase 14 source hardening 41/41 focused local tests is historical; this is docs-only and no new runtime test is claimed.
- Related Gmail search for medicine-data licensing/permission returned no matching messages; absence in this search is not proof that no contract exists.
- No lawful source export, independent reviewer/root configuration or actual operator admission found. No scrape, dataset download, live import, price publication, activation, release or credentials changes. **HOLD — source acquisition / independent rights confirmation, not additional speculative cryptographic work.**
