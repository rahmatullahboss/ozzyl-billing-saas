# OPS-01 — G07/G08 system-wide LIVE (2026-12-07)

## Owner directive — supersedes earlier pilot/merchant approval gates

Owner explicitly directed normal system-wide deployment, all current and future shops without individual activation approval. Earlier bounded-pilot reports, approved shop selection, and default-OFF instructions are historical, not current release requirements. G07 Stock Count and G08 Product Variants are available by default for every shop. An Owner may independently disable/re-enable either module in existing Settings; an explicit saved preference is respected. No preference/audit rows are fabricated for the system default. No whitelist, individual approval, merchant UAT or physical hardware sign-off is a deployment prerequisite. Existing tenant isolation, authenticated Owner/Cashier permissions, subscription, stock/financial invariants and audit remain intact.

## Source and design

- Main integration base `d11051a4896c74b88f2132ca0169bdc72e2eefeb`, merged implementation `c7fa13fec4328c37dbc3686a6b47d8bc09e6cb54`. Current running source `85af031053f23e65e8eaf084639ada963c470487` is the three inventory runtime files isolated over prior live `e66958273017a44c67956608066db8377b713325`; the concurrent not-yet-deployed GL review changes in Main were not silently included. Release source branch retained for exact provenance.
- `OZZYL_INVENTORY_ROLLOUT=ALL_SHOPS` makes each enabled module eligible for every valid shop UUID, including future shops. Independent backend kill switches remain. Bounded/test-only compatibility remains available but is not selected in Production. No wildcard allowlist.
- Missing preference means ON in system-wide mode, version 0; a persisted Owner OFF/ON overrides that default. Stock/variant write transactions lock the existing shop row before reading the override, in the same lock order as the restricted Settings command. No schema/SQL migration or generic writer permission changes. Existing SQL275 immutable command/audit/version behavior reused.
- Both Vite flags built true; exact runtime build from locked local dependencies, previous image dependency and SQL layers retained, rebuilt server and web bundles only. Current image `ozzyl-billing:ops01-systemwide-85af031053f2`.

## Local QA and production receipt

- Policy unit 7/7 PASS (existing/future shops, per-module kill switch, legacy bounded negative cases); TypeScript PASS, full affected server/web bundle build PASS.
- Chromium Owner Settings 2/2 PASS; prior retry/readback behavior preserved, copy no longer requires pilot approval.
- Actual image isolated PG18 262 canonical migrations, readiness 200, HTML/JS 200, mounted anonymous endpoints 401. Two separate synthetic Owners and Cashier authenticate normally. Both shops have both tools ON without preference/allowlist; actual variant creation and stock count approval 10→9; identical approval replay no duplicate; Owner A disables both and B stays ON; A re-enables both, 4 audit events, B zero; Cashier and cross-tenant denial; logout. Exit 0: `OPS01_SYSTEMWIDE_IMAGE_HTTP_PASS`. Fixture-only identity rows in disposable network-none cluster, no live credentials/session seed, own containers cleaned up.
- Read-only guarded dry-run: 64 existing Compose overlays, exact 262 checksums, existing fresh recovery evidence, app image + three inventory flags only. Production deployment `OPS01_SYSTEMWIDE_IMAGE_RELEASE_PASS` exit 0 (25051ms). Independent readback: new image healthy, PostgreSQL18 healthy/unchanged, writer configured, owner credential absent, system-wide true, G07/G08 true, both lists empty. 8 existing shops, 0 explicit preferences, all default ON under normal Owner access; anonymous routes 401, public Storefront parity PASS. No merchant data/stock/invoice DML and no migration.
- Live merchant-specific authenticated business writes were not performed. Physical Android/scanner/printer QA remains separate and is not a rollout gate. Shared source retains existing native adapters; native packaged update requires its own normal build/signing/release.

## Future release handoff (mandatory preservation)

Preserve the three active inventory environment keys and BOTH true Vite flags in subsequent application images. Preserve the current source changes and verified Compose overlay `ops/releases/ops01-systemwide-85af031053f2.image.yml` unless the Owner explicitly changes feature policy. Older GL/OPS scripts asserting G07/G08 OFF or using a pre-system-wide image are historical, must not be run as-is; rebase the next release over this current live source and reconcile concurrent Main changes. Keep merchant-specific overrides and restricted writer custody intact. Never recreate the pilot approval requirement.

[Master tracker](POS-MASTER-TRACKER-BN.md) · [Release script](../scripts/ops01-systemwide-image-release.mjs) · [Exact image QA](../scripts/ops01-systemwide-image-http-qa.mjs).
