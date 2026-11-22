# Agent E — exact transit shortage/loss (2026-11-22)

Parent 6d343b66cd1b03290c4d36dc0c1f83ecf94022dc. Fetched main bf792fff7ca4bcc079bc652b1770ef7f2d347340, D 66adc20aa48aa44ecfaeddf7ace2e48d8fb956ec, A b0bce82db674b2077240dc47671236df393fc827, C 61dbfc1a2cd7a1a0d2a4e73ee13d2bd3f43cc200; not merged. A00 must reconcile shared transfer code, original actor guards and COGS owner.

## Delivered
- Forward-only candidate docs/pharmacy/sql/UNNUMBERED_PHARMACY_G16_TRANSIT_LOSS.sql after G16 located disposal. Original stock_movements OUT has explicit immutable transfer-event FK and unique per-product event identity. Existing transfer receipt must identify exact pinned batch, quantity, owner and physical shortage evidence. No new stock ledger or location debit for inventory already dispatched.
- Existing G16 no-login bill poster role executes narrow pharmacy loss posting from the existing G16 receive transaction, requires executor context, current owner session, ACTIVE authority, original event in same transaction, current independently verified operator, exact GRN, quantity and no reserved stock. Uses existing stock movement and COGS sidecar; no generic executor financial privileges. Batch projection subtracts from wholly saleable or wholly held original lot, refuses ambiguous partial hold. Deferred proof reconciles loss evidence, stock movement, sidecar, stock and location/transit partition.
- Original G16 receipt route delegates pharmacy shortage to the narrow poster, ordinary products use the previous loss writer. Capability-gated loss input in shared transfer form, owner inspection evidence required. Existing owner batch report subtracts exact recognized loss from transit. Immutable loss evidence view retains batch, event and movement.
- Financial value remains review-required in original sidecar; no artificial loss monetary posting.

## Actual verification
- Real disposable PG18, 87 numbered and 11 unnumbered candidates applied. Initial successful candidate application exposed an old l.lost_base<>0 partition condition on valid loss; removed condition and reapplied corrected partition function on same disposable DB. Then all 24/24 G16 groups PASS. Added non-owner, insufficient evidence, missing/mismatched OUT, invalid session, rollback, exact partial accepted/lost/reverse return, duplicate denial and reconciled owner report with original COGS physical event.
- Loss exercise uses synthetic owner fixture to create original transfer events, and narrow no-login poster with real session verification, not full mounted restricted executor HTTP acceptance. Earlier location disposal authenticated API regression retained.
- Legacy PG18/Fastify 23/23 PASS, source 49/49 PASS, full typecheck/Web/API build PASS, existing bundle size/annotation warnings.
- No production changes, regulatory certification or main merge. Candidate numbering belongs to A00.

## Remaining
Location-specific order reservation/delivery/cancel, G16 supplier and customer returns, inspected release, multi-lot/pack integration, actual financial COGS write-off amount, historical opening, invoice print and device/browser acceptance, combined agents and full authenticated restricted executor transfer tests. Production remains fenced. No automatic lost stock recovery; requires separate original custody evidence.
