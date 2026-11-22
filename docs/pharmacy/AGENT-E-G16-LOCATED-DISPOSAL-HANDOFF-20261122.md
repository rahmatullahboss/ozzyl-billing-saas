# Agent E — location-specific held-lot disposal (2026-11-22)

Parent 7e10026a9aef1d126abdea05e3c6333ecf11afed. Fetched main bf792fff7ca4bcc079bc652b1770ef7f2d347340, D b8f6c5028d1dc8c53c45bf30516c5fd2ef097da0, A 9ddc5de979025db02fbd0cd9e9f21794eb2193a6, C 5429162673a42e006ca6bd067de2757474896fcc; not merged. A00 reconcile with concurrent original writer revisions.

## Implementation
- Forward candidate UNNUMBERED_PHARMACY_G16_LOCATED_DISPOSAL.sql after pharmacy manufacturer/GRN cost and G16 quarantine. Existing immutable pharmacy custody action carries exact location FK. Existing no-login G16 bill poster posts one canonical global DAMAGE and one location ADJUST; narrow internal pharmacy preparation only performs original lot projection/action and is not executable by ordinary app. Owner session, active authority, active location/branch, independently verified operator, whole original lot hold, original GRN acquisition evidence, local exact batch quantity, revision and no local/global reservations required. No new stock table or parallel finance writer.
- Location and movement gates validate same transaction exact actor, source, quantity, action and location; existing deferred partition proof includes original disposal movement. Original COGS sidecar event and current valuation physical quantity required for commit. Monetary write-off is REVIEW_REQUIRED, not invented batch cost.
- Original owner disposal endpoint accepts locationId and locationRevision for ACTIVE shops, rejects missing inputs and does not fall back to legacy. Existing idempotency and legacy disposal retained; shared UI selects reconciled local lot and revision. Whole-lot hold prior to disposal is conservative safety policy; no direct disposal of partly held lots.
- Authenticated report exposes current location revision and active flag plus location disposal readiness. No production activation.

## Actual verification
- Fresh disposable PostgreSQL 18, 87 numbered + 10 ordered unnumbered candidates (previous nine plus new disposal). All applied. G16 PG18 22/22 test groups PASS. Added authenticated POST omission/local shortfall/stale revision rejection, unchanged stock after failure, successful quarantine disposal, same-key replay with same action, exact DAMAGE and COGS sidecar, location/global/lot conservation and authenticated reconciled report. Earlier transfer tests remain DB-level.
- Legacy PG18/Fastify 23/23 and source 49/49 PASS. Final full Web/API build after fixing JSX and undefined selection errors PASS (existing Vite chunk-size/annotation warnings). No browser/device acceptance of disposal form yet.
- No production deploy, main merge or live pharmacy approvals.

## Remaining
- G16 shortage/loss in transit, exact cost accounting with Agent C (sidecar physical reduction is proven, financial loss amount not certified), reservation/delivery/cancel, G16 customer/supplier return, multi-lot and packs, historical opening, full authenticated restricted executor transfer and browser/Android acceptance. No general stock adjustment or inspected release admitted.
