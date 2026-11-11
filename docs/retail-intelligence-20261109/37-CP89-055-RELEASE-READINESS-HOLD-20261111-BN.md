# CP89 — Ozzyl Billing 040–055 Production Release Gate (11 November 2026)

**Owner request:** finish all remaining Ozzyl Billing integration/release work. **Outcome:** new read-only, fail-closed 055 gate implemented; pending physical/signoff dependencies cannot be fabricated. Do not call a GitHub merge a Docker deploy.

## Checked production facts

- GitHub `main` at gate creation: `005d71e13ee7a1058920ff000e26b0dafb3873b3` (newer UI spacing release docs after merged RI-06).
- Running PostgreSQL 18: **35 applied migration entries**, last `039_supplier_paid_return_receivables.sql`. Canonical source: **51**. Exactly **16** still pending: Dealer `040–053`, explicit Consent `054`, source-backed COGS `055`.
- Docker app `ozzyl-billing-app-1` is healthy, origin `/api/ready` returns `{"ok":true}`. This does not prove it runs the 055 source.
- Independent encrypted R2 DB + private-media backup/restore already passed in the previous A00 run on 11 November; the immutable backup-marker reader currently reports a fresh combined DB/media marker. **A log marker is not current exact-SHA restoration certification.**
- Official physical UAT [GitHub issue #11](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/11) is OPEN. Owner has observed barcode scanning working; that does **not** sign off thermal 58/80 cutter, 38 mm physical sticker measurements, printer disconnect/reconnect, physical cash drawer payout, supplier return or all 14 signed scenarios.

## CP89 code added (no data or financial mutation)

- `scripts/a00-055-release-readiness-readonly.mjs`: uses **existing** `a00-inspect-deployed-ledger-readonly.mjs` and `a00-audit-backup-freshness-readonly.mjs`, plus the existing private merchant-UAT validation contract. The script requires exact latest remote `main` identity, validates all 51 canonical migration versions and the exact 039-to-055 pending suffix, checks the joined backup log marker, and reports witnessed evidence state. It **never** runs migrations, creates a Docker image, sends messages, posts payment, changes the real database, or invents owner approval. Its exit code **2** means expected HOLD.
- `tests/a00-055-release-readiness.test.mjs`: **11/11 PASS**. Adversarial cases: checksum mismatch, unexpected/partial migration history, missing or stale backup/media, fake/skip hardware evidence, unreviewed paperwork, already-migrated schema, stale GitHub source, and false approval. TypeScript typecheck PASS.
- Execute from local nonproduction source: `node --import tsx scripts/a00-055-release-readiness-readonly.mjs`.
- Expected live report: `HOLD_RELEASE_NOT_AUTHORIZED`; 35/51 migration entries; 16 pending; `PHYSICAL_MERCHANT_UAT_14_CASE_EVIDENCE_MISSING`, `INDEPENDENT_PHYSICAL_WITNESS_REVIEW_REQUIRED`, `SIGNED_RELEASE_ROLLBACK_WINDOW_REQUIRED`, and `DEALER_PROVIDER_FINANCE_ACTIVATION_DISABLED`. A complete JSON form still requires human authentication and operator acceptance.

## Actual conditions to unlock release

1. Real devices: owner/operator witness signs all 14 scenario cases in Issue #11; redacted proof of POS58/80 Bengali receipts/cutter, A4/A5, 38mm QR/Code128, multi-scan and retry, actual cash drawer counted payout/refund/close, supplier credit/receivable, tenant Owner/Cashier. Do not create a fake live refund, sale or physical payout for QA. Evidence must be private and redacted.
2. Independent authorization: A00/reviewer authenticates the physical evidence, separately approves Dealer/Consent/COGS schema scope and documents a live rollback window. Dealer finance, provider authentication, commission settlement, WhatsApp/SMS sending stay OFF without their respective provider/legal approval.
3. Refresh exact latest remote `main`, run full scoped PostgreSQL/native/browser/security regression, actual encrypted R2 DB/media backup and paired independent restore, 20+ historical finance fingerprints, role/tenant isolation and FORCE RLS, then run controlled `040–055` migration only on accepted release day.
4. Release compatible Docker app from the exact approved SHA, verify auth/Owner-only RI-06 and Cashier/other-tenant 403, ledger checksum 51/51, finance-zero-difference, live readiness and image rollback. Android installed APK needs its own versioned build and real-device QA; web source merge does not update it.

**Current disposition:** source integration complete; **production 040–055 migration and new runtime activation HOLD**. Old live production and money remain unchanged by CP89. The new gate is deliberately an observation tool, never an unattended approval system.
