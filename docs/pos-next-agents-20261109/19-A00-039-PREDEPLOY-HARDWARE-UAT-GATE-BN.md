# A00 — 039 Predeployment Physical Hardware UAT: Fail-Closed Evidence Gate

**তারিখ:** ১০ নভেম্বর ২০২৬ · Asia/Dhaka
**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Tested product source:** `793b38b99362e08629e9afe7e7357e5c5c49d308`
**Reviewed integration branch:** `integration/pos-039-domain-parity-20261110`
**Real merchant UAT issue:** https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/11

## বর্তমান সিদ্ধান্ত

Software/native/browser/PG18 এবং real encrypted-R2-restored production migration rehearsal সফল। কিন্তু **বাস্তব দোকানে POS58, POS80, 38mm label printer, scanner ও cash drawer**-এর witnessed tests এখনো পাওয়া যায়নি। শুধু browser mock/চলমান backup/SQL PASS দিয়ে physical device certification করা যাবে না। **PRODUCTION RELEASE HOLD**।

## নতুন read-only gate

`scripts/a00-039-release-readiness-readonly.mjs`

কমান্ড:

```sh
cd /data/pos/ozzyl-billing-a00-039-integration-20261110
node scripts/a00-039-release-readiness-readonly.mjs
```

Expected observed state (10 Nov 2026):
- `runningProductionLedger: true`: পরিচিত running Docker production DB-তে ২৭/৩৫ ordered SHA migrations match; `032–039` pending।
- `backupFresh: true`: latest verified DB + private media R2 restore marker fresh, ১ media object ও ১ active metadata reference।
- `executorStillNotProvisioned: true`: `038` এখনো live না থাকায় payout executor LOGIN অনুপস্থিত, এটি **pre-deploy expected state**। Full deployment-ready state নয়।
- `hardwareUat.status: HOLD_MERCHANT_UAT_NOT_SUPPLIED`: local protected UAT file নেই; Issue #11-তে signed physical evidence-ও জমা হয়নি।
- **Final `status: HOLD_PHYSICAL_MERCHANT_UAT`; exit code 2**, intentionally fail-closed। No application, schema, secret, Docker service or backup is modified.

এই script **কখনো** `productionGo=true` দেয় না। Field-evidence contract complete হলেও status `HOLD_AWAITING_HUMAN_WITNESS_AND_COORDINATOR_GO`; authenticity সত্যি কি না মানুষ যাচাই করবে। CLI output-এ witness/customer/device personal details বা credentials প্রকাশ করে না।

## Actual UAT evidence acceptance

Human checklist: `docs/pos-next-agents-20261109/18-PHYSICAL-MERCHANT-039-UAT-CHECKLIST-BN.md`।

Required 14 physical/witnessed cases: HW01–HW06, CASH01–CASH04, SUP01–SUP03, SEC01। প্রতিটি case-এর timestamp (Asia/Dhaka), **PASS** result, masked evidence reference, SHA-256, witness initials। Actual POS58/POS80/label38/scanner physical brand/model and connection; cash opening + sales + collections + topups − payouts − physically disbursed refunds = counted balance **exact poisha BigInt**। Recorded-only refunds cannot be called physically disbursed evidence.

A00's UAT machine-readable validator:
- `scripts/a00-039-uat-contract.mjs` and strict `.d.mts` typings
- `tests/a00-039-uat-contract.test.ts` — **12/12 PASS**, including missing/duplicate/skipped cases, invalid source SHA, unsafe evidence references, missing witness and wrong drawer reconciliation
- ঐ ১২টি synthetic unit tests **real hardware test নয়**।

A future authorized operator can maintain a **private**, mode 0600 signed-evidence JSON under
`/data/pos/ozzyl-billing-release-uat/039-signed-uat.json`.
It is deliberately outside Git, and must not include customer phone/NID, bank/card data, passwords, production API session or keys. Evidence references are private and sha256-addressed. Source photographs/scans + human-signed attestation still require external authenticity review. No default all-PASS JSON fixture is created.

## Frozen regression evidence discipline

After this review-only test file was added, the old compiler would otherwise count 74 current tests while its **actual** 793b product source ran 73. A00 changed `scripts/a00-compile-final-regression-evidence.mjs` to reconstruct the exact frozen SHA's tracked test-file manifest and match every batch file to that manifest, instead of counting mutable task-branch contents. Rerun **PASS**: 73 native files/37 batches, 300 tests (295 PASS, 5 SKIP) and 44 browser specs/22 batches (81/81 PASS), without misrepresenting new QA contract tests as previously run product tests.

## Production safety

No main merge or production migration. No production cash executor credentials or role creation. No live cashier refund, product purchase or media upload. The final release still needs real witnessed hardware evidence and subsequent Coordinator GO, migration checksum guard, dedicated executor secret provisioning, fresh DB+media backup and health/financial permission smoke.

**Verdict: Automated documentary preflight verified; authentic merchant hardware UAT NOT VERIFIED; Production NO-GO.**
