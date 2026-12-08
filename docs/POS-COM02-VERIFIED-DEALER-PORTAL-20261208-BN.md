# COM-02 — Verified Dealer Portal Member Selection, 8 December 2026

## Status
**Verified local only.** Does not enable public Dealer applications, lead creation, finance, earnings or payout.

## Reuse
Existing `/dealer` React route, shared Ozzyl login, DealerPortalEntry, DealerDashboard, Dealer-specific restrictive PG18 login and `dealer_lock_member_authority` are retained. No second authentication module, portal, or data store.

## Change
- SQL280 adds `dealer_portal_member_choices(actor,session_hash)` restricted SECURITY DEFINER read with live email-verified session, active dealer and active membership; result returns only dealer UUID/name, bounded at 21 for fail-closed server enforcement. No generic app/PUBLIC EXECUTE.
- New `GET /api/dealer/memberships` uses current HttpOnly cookie, actor identity and separately restricted Dealer runtime credential to fetch verified choices, without accepting any requested dealer ID.
- Client handles single membership automatically and multiple memberships through explicit server-returned choices. A choice is not authority: every private Dealer API still executes `dealer_lock_member_authority(actor,token,selectedDealer)`; other dealers and revoked sessions rejected.
- Existing read-only Dealer Portal shows only own approved shops, territories and previously permitted leads. Client rejects unexpected merchant financial data/PII. Revenue, commission, payout, public application, new leads and transfer remain unavailable.

## Local checks
- Isolated real PostgreSQL 18: canonical 266/266 migrations fresh apply/replay PASS; two real member choices, stranger token/actor denied, cross-member dealer rejected, cookie revocation denied; actual Fastify authenticated route checks PASS.
- Portal API + default-OFF safety unit/contract tests: 24/24 PASS.
- Chromium 360px portal choice/denied tests: 2/2 PASS.
- TypeScript and G07/G08-preserving Vite/Fastify build PASS.
- No production merchant/user, commission, bank data created.

## Production release requirements
Preserve exact COM01 live image and Compose 67+ overlays, G07/G08 ALL_SHOPS. Forward-only SQL280 via canonical migrator with fresh paired R2 backup check and existing checksum verification. Scoped app image overlay after migration. Live smoke must verify no-user 401, merchant session with no membership 403, public Dealer application OFF, no payout, app/storefront health and zero production dealer records. Do not enable Partner commission or payout as a side effect.
