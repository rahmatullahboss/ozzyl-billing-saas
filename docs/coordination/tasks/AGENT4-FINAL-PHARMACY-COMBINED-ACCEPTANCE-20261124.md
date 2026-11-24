# Agent 4 — Pharmacy Final Acceptance: exact combined A00 QA (24 Nov 2026)

**Verdict: focused Pharmacy PG18/Fastify PASS; V1 release remains HOLD.** This is a QA-only, no-source-code-change handoff, not an independent production approval.

## Provenance and safety
- Repository: `rahmatullahboss/ozzyl-billing-saas`
- Exact A00 integration source: `ce23d5ac8e71bb4dd02ced0e4c7d33fc68f165be`, `integration/a00-final-complete-20261122` (GitHub fetched).
- Isolated detached worktree: `/data/pos/ozzyl-agent4-final-qa-20261124`; no modification to the older dirty A00 checkout.
- Fresh isolated `postgres:18-alpine`, local-only `127.0.0.1:55870`, synthetic disposable `g16qa`. No live installation, migrations, production credentials, real customer data, or operator approval used.
- The **87 registered** historical migrations were applied unchanged; the **110 exact SHA-pinned and NOT_ADMITTED** A00 candidates were then applied transactionally for synthetic QA. The five existing Agent4 SQL proposals were applied strictly as:
  1. `agent4_pharmacy_g16_claims_UNNUMBERED.sql`
  2. `agent4_pharmacy_g16_handover_UNNUMBERED.sql`
  3. `agent4_pharmacy_g16_partial_release_UNNUMBERED.sql`
  4. `agent4_pharmacy_g16_customer_return_UNNUMBERED.sql`
  5. `agent4_pharmacy_g16_owner_expiry_UNNUMBERED.sql`
- The compatibility runner proved original migration ledger parity, checked every 110-candidate SHA256, rejected the incompatible legacy reservation SQL and preserved 87 registered ledger records. No numbering, schema manifest change, feature activation, or source reimplementation occurred.
- A00 separately stages unadmitted Agent1 one-sided serial/pack and Agent3 original CASH correction SQL. These two **were not co-applied** in this Pharmacy-focused 110+5 run. A00/migration owner must approve and independently test the full **110+7** forward-only combined admission order; this report does not claim it has been certified.

## Executed local commands and results on exact SHA

| Run | Result | Evidence |
|---|---|---|
| `npm run test:pharmacy:source` | **49/49 PASS** | HMS import, medicine policy, FEFO, original batch target, return/quarantine and migration namespace |
| `AGENT4_PHARMACY_DISPOSABLE_QA=YES AGENT4_PHARMACY_POSTING_QA=YES G16_QA_PORT=55870 node --import tsx scripts/agent4-pharmacy-reservation-compat-pg18-qa.mjs` | **PASS** | Fresh PG18 original 87; SHA-pinned 110; five proposals in exact dependency order; original ledger unchanged; legacy incompatible proposal savepoint rollback |
| `scripts/a00-g16-pharmacy-location-http-qa.ts` with all existing `AGENT4_PHARMACY_*` posting, return, concurrency, expiry, unit, held, recalled, claimed transfer, supplier, supplier race and destination-claim flags enabled | **27/27 PASS** | Original authenticated Fastify/PG18 FEFO reservation, all unit factors, atomic handover/release, original quarantined return, paid `MANUAL_BANK` refund, COGS, role/RLS, replay, oversell race, supplier/transfer claim protection, supplier-return vs handover race |
| Same HTTP suite, with original A00 whole-lot transfer, quarantine, AgentC loss/disposal/supplier-return/damaged-supplier flags enabled | **17/17 PASS** | Original transfer, return custody, lot hold, physical loss, supplier AP offset/receivable, WAC/COGS, replay, immutable provenance and audit |
| `npm run typecheck` | **PASS** | TypeScript semantic check |
| `npm run build:api` | **PASS** | Bundled Fastify server, migrator and expiry worker |

All tests ran against the pinned local A00 code. This report is not a claim about an evolving later branch head.

## Specific original-source acceptance

- **Claim conservation**: FEFO 3+2 original batches, exact location, Shop/RLS, duplicate/oversell and concurrent reservations; no alternative inventory or financial journal.
- **Original fulfillment**: line and batch identities survive partial/final HANDOVER and original RELEASE/expiry; quantity/movement provenance and immutable batch ledger remain aligned.
- **Customer medicine return**: original SALE movement and batch-sale event required; wrong source/tenant/over-return denied; returned medicine physically enters QUARANTINE, never automatically saleable. Paid `MANUAL_BANK` partial refund, original refund receipt and COGS reversal checked.
- **Supplier/transfer against claims**: claimed full-lot dispatch returned HTTP 409 with unchanged original physical/claim rows even where other free stock exists; claimed entire supplier-lot return HTTP 409 and no AP/stock mutation. Unreserved quantity returned once; source claim preserved and subsequent original handover produced the exact SALE/COGS. Concurrent unreserved supplier return and reserved handover produced one exact stock/COGS result. Destination branch's existing claimed lot was unaffected by receipt of a different free lot.
- **Regressions**: original supplier AP offset vs paid refund receivable (no fictional receipt of cash), held/disposal/transit loss WAC, original lot relocation and transfer replay.

## Mandatory holds, not silent deferrals

1. **Migration admission HOLD**: Five proposal files remain UNNUMBERED/NOT_ADMITTED. Full current 110+7 co-admission with Agent1/Agent3, exact installed-migration lineage across installations, forward-only number reservations, least-privilege and independent review are still required; do not treat QA schema as live.
2. **Transfer race coverage LIMIT**: Existing claimed-lot transfer denial and destination claim preservation were exercised; a separately orchestrated simultaneous **new reservation vs source dispatch** stress case was not performed in this run. Revalidate against exact final full candidate if either transfer/claim writer changes.
3. **Refund method coverage LIMIT**: Original source-linked paid `MANUAL_BANK` refund/COGS PASS. Original CASH shift payout/correction and other paid-method variants belong to Finance final acceptance and were not certified here.
4. **Physical/operator HOLD**: genuine licensed operator verification, inspected return/release and merchant physical lot handback/receipts remain external, and synthetic inspections must never be passed off as evidence.
5. **Device/browser HOLD**: real logged-in merchant Web/Capacitor Android checkout-to-return, new signed Android package, Bluetooth/USB printing, scanning and actual device evidence were not run in this focused backend acceptance.
6. **Independent release HOLD**: Agent5 and A00 must certify the current final SHA, stock/finance cross-module regressions, production migration approval, existing scheduled DB+private-media backup/recovery applicability and final release smoke before any main merge/flag change/deploy.

**Recommendation to A00:** accept the current five Agent4 SQL files as a dependency-ordered QA proposal with 27/27 exact-SHA original authenticated Fastify/PG18 and 17/17 original custody regression evidence. Keep activation OFF and status `QA_ONLY / RELEASE_HOLD` until the above gates pass. Do not recreate existing candidates or post a second money/stock authority.
