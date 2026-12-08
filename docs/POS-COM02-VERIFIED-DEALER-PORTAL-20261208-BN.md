# COM-02 — Verified Dealer Portal Member Selection, 8 December 2026

## Status
**Production LIVE — verified read-only Dealer Portal selection.** Public Dealer applications, lead creation, finance, earnings and payout remain OFF.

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

## Verified production release — 8 December 2026
- Main feature SHA: `fe5f4488777326531088d4e9d48255adfd070d99`; exact live-base image source `8c45d20d64b9aae2bed070da6984162a5bb2c0b7`. Scoped operator admission scripts `0589d03b`, branch `release/com02-portal-live-20261208`.
- New image `ozzyl-billing:com02-member-portal-20261208` **Healthy** on exact previous COM01 Pricing image. Compose dry-run confirmed **68 previous overlays** retained and only migrator/app image changed; G07/G08 ALL_SHOPS, COM01 Pricing, COM02 Settings environment unchanged. No PostgreSQL container replacement.
- Canonical additive SQL280 applied after fresh paired R2 DB + private-media backup check; **265→266** migration ledger, SQL checksum readback PASS. No previous migration modified, no merchant or Dealer rows modified.
- Anonymous `/api/dealer/memberships`, `/api/dealer/me`, Pricing Settings and Commission Settings HTTP **401**; public Dealer Program 200 with portal `true`, public applications `false`. Real synthetic QA separately verified active member, two-membership choice, wrong dealer 403, stale token deny and logout revoke. Production Dealer members **0** so no active member browser UAT possible without actual enrolment.
- Storefront public read-only parity: **2 published/2 visible PASS**; production Dealer, member, commission preview and Pricing policy counts **0**. POS and PG remain healthy. No payout/earning/permission for merchant POS enabled.
