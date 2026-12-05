# GL-04K — Smart Opening Balance Setup Guide (reuse-first, no financial writer)

**Date:** 2026-12-05. **Starting Main:** `2b15f470c2d14755cf47c083aee655f77b289e8e`.

## বাস্তব সমস্যা ও scope
- Production-এর read-only inspection-এ 2026-12-05 তারিখে Opening draft, SHA fingerprints, stored originals এবং Owner statements — চারটির row-ই **0** ছিল। Owner-এর বাস্তব হিসাব বা ব্যাংক statement ছাড়া এইগুলো স্বয়ংক্রিয়ভাবে তৈরি করা যায় না।
- বিদ্যমান Owner **Chart of Accounts → Opening Balance — Account Mapping ও খসড়া** screen-ই reuse করা হয়েছে। দ্বিতীয় onboarding page, নতুন login, আলাদা activation switch, approval gate, SQL migration, financial writer বা server route নেই।
- Existing `openingAccountCandidates`, `parseOpeningTaka`, `checkOpeningDraft`, exact saved-revision comparison ও current protected draft GET/PUT authority অপরিবর্তিত।
- নতুন **Smart Setup Guide** বর্তমান shop/field state থেকে context-aware next action দেখায়: missing Fiscal Calendar, invalid opening date, missing valid Chart accounts, source selection, stale/missing account, unknown/malformed amount, missing evidence reference, draft preflight error, safe partial draft save এবং saved draft-এর existing evidence path। এক ক্লিকে সংশ্লিষ্ট **বিদ্যমান ফিল্ডে focus** করে; এটি নিজে কোনো টাকা, zero, Account, reference বা Fiscal date সেট করে না।
- Existing saved draft edit করলে আগে থেকে সংরক্ষিত GL255 Review, GL259/265 original file, GL268 Owner confirmation আগের immutable revision-এ থাকার সতর্কতা দেখানো হয়; নতুন revision-এ evidence আবার যুক্ত করতে হতে পারে। **নতুন বাধ্যতামূলক reviewer বা save blocker তৈরি করা হয়নি।**
- A valid partial draft can be saved using the **existing** CAS; unknowns remain blank, zero is accepted only if explicitly typed as a real evidenced amount. Existing GL04J combined evidence gaps remains the way to check the saved line-by-line evidence.
- All display flags remain `independentSourceVerified=false`, `canImportOpeningBalances=false`, `canPostJournal=false`. A draft, hash or Owner self-attestation is NOT proof of independent bank/supplier source amounts. No opening amount is posted to any journal.

## Targeted QA
- Pure reusable guide tests **3/3 PASS**: unconfigured fiscal, invalid date, no accounts, first-use hints, stale account, malformed amounts, no automatic zeros, partial draft, saved-vs-edited revision and posting disabled.
- Shared Web/Capacitor 390px Chromium tests **12/12 PASS**, including end-to-end guide focus, exact integer minor units after save, 1 authorized draft PUT only, no extra writes during guidance, revision warning, independent shop reset and existing GL04A–J regression.
- TypeScript `npm run typecheck` PASS. No SQL or backend changed. Existing Android native shell is shared, but no new APK has been assembled, installed, or published for GL04K; existing GL05N v39 Android debug evidence is retained.
- Remaining GL04 work is **actual merchant evidence entry**, independent bank/supplier verification where needed, actual encrypted offsite financial document recovery and future source-eligible opening posting. These are real input/evidence dependencies, not external reviewer certification gates.
