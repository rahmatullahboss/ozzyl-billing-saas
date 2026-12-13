# REST-03 — Restaurant shop activation gate (2026-12-13)

Owner A00. Branch: task/rest03-scaffold-shop-activation-20261213. Base: 2644dd737e587b664fbdd1646ed399a7ec0f32bf.

## Implementation
- Reuses SQL301 Owner-published Restaurant feature settings, SQL302 Floor/Table, SQL303 Ticket/KOT/Bill Draft, existing Fastify session/auth-control credential and shared Web/Capacitor frontend. No additional SQL migration or financial engine.
- Every existing Restaurant Floor and Ticket GET/POST/PATCH/DELETE now requires the independent server OZZYL_RESTAURANT_ENABLED=true flag plus exact shop setting enabled=true. The original membership role and active subscription are still checked. Neither business focus nor client state grants activation.
- The guard calls the pre-existing trusted read_shop_restaurant_setting SECURITY DEFINER function with current authenticated actor/session/shop. Neither ozzyl_app nor the isolated auth-control role can SELECT the setting table directly. There is no fallback to owner credentials, direct SQL or storefront setting.
- All new shops remain disabled. Owner can opt in through the existing versioned and audited setting publisher. Owner-only Floor/Table write, Cashier Ticket access; no Kitchen dispatch, payment, inventory, bill posting or price movement. All tickets remain nonposting.

## Fresh isolated PostgreSQL18 QA
- Canonical migration 309/309 apply, then 309/309 no-op replay; ticket and floor suites PASS.
- Test-only isolated trusted login has only auth-control role; direct preferences SELECT denied to both auth-control and app roles; trusted function is permitted.
- Global OFF -> HTTP503; Owner shop OFF -> HTTP409 for Floor and Ticket reads/writes, including item POST/PATCH/DELETE, KOT draft and Bill Draft. Owner CAS toggles OFF/ON; Cashier cannot toggle setting. Denied attempts create no ticket, change no item/stock, and preserve Floor/Table version.
- Existing Owner/Cashier positive CRUD, void, cross-tenant isolation, RLS and zero invoice/payment/stock side effects PASS. No production customer/merchant records touched in development.

## Known remaining boundaries
- HTTP-admission setting check is not an in-flight transaction lock. A stricter transactional recheck is still required before any Restaurant financial or kitchen posting. Do not describe current workflow as race-free canonical bill integration.
- Canonical ticket-to-bill integration, idempotency, kitchen dispatch, thermal printer/device certification, recipe inventory and real authenticated merchant UAT remain outstanding.
- Pharmacy dispensing, regulatory verification and sale-time FEFO remain independently OFF.

Production release receipt will be appended only after verified deployment.