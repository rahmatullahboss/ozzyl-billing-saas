# Ozzyl Billing — Live Finance Integrity Read-Only Checkpoint

**Date:** 12 November 2026 (Asia/Dhaka)

## Scope

The owner has confirmed that **printing, barcode and repeated product scanning are DONE**. The current work is independent Cash Drawer / Supplier Return double-submit deployment readiness and finance reconciliation. Never recreate a test sale or fictitious physical cash payout in production just to mark a witness case PASS.

**Merged frontend fix:** `762f86e3d9203af3adda5ce495eb26847611a79e`.
**Exact G11Owner-base deployment candidate:** `27f9d44ff6490d10e07feaf4505e6f39a86ecc31`; staged image `sha256:b2c4ee315bb8fe8bb07bd5842a5e91333d31906b86b8a882c2031c3afff394c1`.
**Running G11Owner source at checkpoint:** `8da2013d5b49895d9f3682a0248b01c1f0703b01`. App healthy, API ready 200. Candidate still NOT deployed by this checkpoint.

## Verified recovery evidence — distinguish technical restore from release authorization

Read-only R2 GET + independent disposable PostgreSQL restore using current reviewed QA source SHA `7f1bf04c02027eb7a713be85af53307dae1e3690`:

- `G11_COUPON065_R2_RESTORED_PRODCOPY_PASS` (isolated), canonical **60** migrations, Auth/Consent/Dealer RLS and writer privileges retained; **20** original production financial fingerprint groups preserved and no production database mutation.
- No coupon 065 migration was installed in production. Existing 065 candidate is tested *only on restored disposable copy*.
- **All 60 registered SQL migration files and `src/migration-manifest.ts` are byte-for-byte identical** to the G11Owner finance candidate `27f9d44...`. Unregistered source-only 065 files are not included in this comparison. The finance candidate's actual compiled Fastify backend also matches the running image SHA-256 `e952905f6bb8097ac40e45b6000528f55790d69e16837549755f8ff3b3234a44`.
- This technical database recovery is significant evidence of schema compatibility, **not an exact-candidate independently signed DB + private-media release approval**. The test's `independentlyRestoredMediaBytesInThisRun=false`; the earlier G11/065 paired-media rehearsal belonged to a different source SHA. The current backup marker was fresh but is not a signed current-candidate full recovery.

No additional R2 backup PUT/DELETE or live database writes were made in this checkpoint.

## Live finance reconciliation — actual production observations

A new reusable non-mutating `scripts/a00-live-finance-invariants-readonly.mjs` executes one **PostgreSQL REPEATABLE READ READ ONLY** snapshot with `statement_timeout=3000ms`, using only aggregate counts, never IDs, names, source amounts, customer details or decrypted backups. It requires the expected Docker Compose project label and refuses missing/malformed data.

Current live result: `READONLY_FINANCE_AGGREGATES_PASS` with **60/60 migrations**.

| Live category | Observed count |
|---|---:|
| Cash shifts (open + closed) | **0** |
| Physical cash refund payouts | **0** |
| Supplier returns | **0** |
| Return allocations | **0** |
| Supplier refund receivables | **0** |
| Supplier refund receipts | **0** |
| Cash snapshot mismatches | **0** |
| Refund payout/event mismatches | **0** |
| Supplier unallocated returns | **0** |
| Supplier credit vs AP/receivable mismatch | **0** |
| Supplier receivable mismatch | **0** |
| Supplier over-received refund claims | **0** |

Eight distinct financial anomalies are checked; all currently zero. **Because there are no production Cash Drawer/Supplier Return records yet, this is “no live activity to witness,” NOT “real cash/settlement physically verified.”** It does not support concluding that a cash drawer counted balance or bank/provider deposit occurred.

Local synthetic security/accounting regression was already PASS: Cash native/API 52, Chromium same-tick one-submit 1/1; Supplier native/API 66, Chromium one-submit 1/1. The new read-only audit adds production aggregate evidence but does not replace these tests.

## Regression and safety

- `node --test tests/a00-live-finance-invariants-readonly.test.mjs`: **5/5 PASS** (zero records, nonzero synthetic records, eight anomaly categories, invalid counts/schema mismatch, mandatory read-only SQL).
- `node scripts/a00-live-finance-invariants-readonly.mjs`: **PASS** against running production, no mutations.
- TypeScript PASS. No financial posting, shop/user creation, schema migration, Docker restart or R2 PUT/DELETE.

## Release boundary / next decision

The double-submit fix exists in GitHub `main` and in a separate G11Owner-compatible image; the live container is still the earlier G11Owner image. The app-only rollout's **exact-candidate independent DB+private-media recovery signoff and explicitly approved rollback window** remain unresolved. A purely software issue that affects an unused Cash/Supplier UI cannot be certified by inventing a real financial transaction. The first real independent cash count/supplier settlement must be witnessed when these flows are actually used.

After an authorized rollout, re-run the read-only audit against actual ledger evidence. Its `productionDataModified=false` and `releaseAuthorized=false` are explicit; do not reinterpret the result as a deployment green light.
