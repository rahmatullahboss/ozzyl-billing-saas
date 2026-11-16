# A00 Electronics Showroom — Release Candidate / NO-GO (2026-11-16)

## Source lineage
- Canonical input: origin/main `31d8e757a5f545039977db9cd517b646f4298dfc`.
- Reviewed A00 `44d1621d92f3fd9a98f0026da96c61801f163205`.
- Full-shop EMI report `e8fba9a6ad506d6ab9d2d8e421554703f3a29fd6`.
- Serial P0 `efea7fcf7a1ca9057eacf505a4c0129212315903`.
- SMS E2E sandbox `5fdd85559738cc58874f5f3516940c8b9fc7f1db`.
- Customer EMI/Digital Invoice `3814fb805b4625048434065254aeaef96838f71b`.
- Independent PG18 + Chromium QA `fcb9dd31871ddab2309c69f17c3a4e73ed64d179`.
- Only one content conflict, `web/TrackedOrders.tsx`: preserve serial selector and link controls.

## Corrections from independent QA
- Fix EMI keyset cursor loss of PostgreSQL microseconds; JavaScript Date silently skipped same-transaction plans. Use exact `created_at::text`.
- Preserve 390px/UI assertions despite newly added historical schedule tables by scoping test selector to the active schedule.
- Forward-only numbered additions: `089_electronics_serial.sql`, `090_customer_invoice_nonrevoking_links.sql`, `091_pos_transactional_sms.sql`. Historical `001–088` contents left untouched.
- Update tests to pin immutable historical migration prefixes while allowing reviewed additive migrations.

## Independently executed, isolated/local
- PG18.6 full 77-file bootstrap, SHA256 ledger validation and no-op replay: PASS.
- PG18.6 serial canonical GRN/sale/delivery/returns, stock conservation, provenance, RLS: PASS.
- PG18.6 SMS outbox, invoice link reissue, EMI scheduler dedupe, RLS, no external send: PASS.
- Chromium real Fastify/PG18 E06: 11/11 PASS. 1,002 EMI plans reported without clipping; report API 4,598 ms. Desktop sale, collection, 390px mobile dashboard, secure public invoice/revoke and owner/shop isolation passed.
- Focused unit tests: 68/68 PASS.
- Additional Playwright (mocked service browser tests): serial 3/3, EMI customer 3/3, Digital Invoice 3/3 PASS.
- Ops safety tests: 18/18 PASS. Android package preflight/Capacitor Doctor: PASS after assets sync.
- Full `npm test` run: **953 PASS, 5 FAIL, 54 SKIP** (1,012 reported). Three Auth Control writer tests fail closed (`AUTH_CONTROL_WRITER_NOT_READY`), one Customer Management test fails against an incomplete test DB (`walk_in_full_paid_enabled` missing), and one Order Credit test expects unavailable PG port 55502. Do not suppress these failures or falsely mark all tests green.
- Android emulator `emulator-5560` disconnected: native Android UAT **NOT EXECUTED**.

## Release controls
- PostgreSQL and web source integration is a **candidate only**. No production migration, deployment, main merge, or live activation.
- Runtime flags default OFF: `OZZYL_SHOWROOM_EMI_ENABLED`, `OZZYL_CUSTOMER_INVOICE_ENABLED`, `OZZYL_ELECTRONICS_SERIAL_ENABLED`, `OZZYL_POS_SMS_OUTBOX_ENABLED`, customer/EMI/SMS UI opt-in flags.
- SMS dispatcher/admin separate roles remain unnumbered candidates; operator privilege/credential review is required. Provider callback route is intentionally not mounted; provider credentials, signing, approved consent/templates and live send remain HOLD.
- No recent production automatic encrypted PostgreSQL + private media backup evidence or independent restore proof has been certified in this review. Consequently no live schema change is authorized.
- Serial-linked G10 exchange and real Android hardware/printer/UAT require explicit final acceptance. Verify ordinary POS and full-shop reporting performance under production-like 1,000–2,000+ plans before approval.

**Decision: NO-GO for main merge, production deployment and human merchant UAT release.** Keep this reviewed code on its isolated release-candidate branch until all release gates pass. No force push.
