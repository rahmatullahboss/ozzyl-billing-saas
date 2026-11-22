# Agent A — tracked nonstock salvage recovery, 2026-11-22

Candidate #90: sql/candidates/agent_a_tracked_nonstock_salvage_UNNUMBERED.sql
SHA256 fd96ddcf0af051b3aecc1ba0723209161f8663871599944225c8df75263f59a5.
NOT_ADMITTED; existing numbered migration history unchanged. A00 owns admission.

Original tracked partial return only. Exact held and inspected original serial, already loose or original pack physically opened (#89), owner and same-branch original saleable location. One append-only salvage event and one original RETURN stock movement linked to original partial-return receipt; existing valuation writer/ledger computes historical COGS. Reject if cost is not known/proven or asset delta disagrees. No payment, refund, credit, new ledger, direct valuation edit or historical receipt rewrite. Original receipt unique movement index remains unique for non-salvage rows; salvage FK/index identifies each recovery. Historical customer return read excludes new salvage movements. Original pack/sibling metadata remains untouched. New route and English/Bengali owner UI use exact source/target, witnessed serial, evidence, frozen idempotency request and receipt verification.

Evidence:
- Native PG18 disposable fresh candidate schema 90/90, numbered migrations unchanged (87).
- Native tracked mixed return + physical opening + recovery 3/3, including paid original return variant: +1 original shelf/global PCS, original COGS +100 minor units, no new refund/payment/partial return, sibling remains rejected. Invalid origin, serial, destination, sibling rejection and before-opening requests denied. Parallel identical key replays one movement; duplicate different key denied.
- Mobile-size Chromium custody 4/4 including wrong scan, uncertain outcome, wrong receipt and same-key frozen retry.
- Typecheck and git diff --check PASS.

Outstanding verification: unknown-cost rollback is coded fail-closed but not independently demonstrated by an unknown-cost fixture. Direct valuation mutation was denied by original guard; actual loose transfer loss did not produce unknown valuation. Neither guard was weakened and no failing fixture is retained. Immediate-refund salvage requires original immediate-refund cost writer integration (Agent C candidate not admitted); ACTIVE pack exchange requires original cross-domain authority integration, not alternate stock/finance writers. Cross-branch recovery unsupported intentionally. Native hardware, integrated release, migration admission and production deployment remain outside this candidate. No production change.
