# Issue #11 — বর্তমান Live Merchant UAT ও SEC01 Case Mapping

**তারিখ:** ১২ নভেম্বর ২০২৬ (Asia/Dhaka)। **Authority:** GitHub Issue #11-এর বর্তমান ১৪টি case; ২০২৬-১১-১০-এর frozen 039-era checklist নয়।

**Snapshot:** এই review-তে GitHub main `654fcf528398c8aeee5ae514b9c28c6e6de550c4`, running healthy G11M2 container checkout `74f4b884797a8a09e4c5418f518c9a6efa04b1a7`। Checkout বা commit দেখে full Docker image provenance প্রমাণ হয় না। Stage-এ 065 migration candidate থাকলেও running ledger আগে 60/60 verified। কোনো deploy/migration করা হয়নি।

## Historical case-ID mismatch — বিপজ্জনক ভুল এড়ান

Old `18-PHYSICAL-MERCHANT-039-UAT-CHECKLIST-BN.md`-এ CASH01 = recorded-only refund, CASH02 = physical payout, CASH03 = cashier denial লেখা আছে। কিন্তু **বর্তমান GitHub Issue #11**-এ canonical mapping: **CASH01 = opening float**, **CASH02 = recorded-only refund**, **CASH03 = owner-confirmed physical payout + cashier/foreign denial**। পুরোনো নথি historical reference হিসেবে থাকবে; তার CASH01–03 status নতুন Issue #11-এ ভুল ID-তে স্থানান্তর করা নিষিদ্ধ।

## প্রত্যেক পরীক্ষার গ্রহণযোগ্য ফল

| Case ID | বাস্তব পরীক্ষা | শর্ত/প্রত্যাশা | এই মুহূর্তে ফল |
|---|---|---|---|
| HW01 | আসল POS58 রসিদ, বাংলা/ইংরেজি, paid/due, footer, reprint | লেখা ও পরিমাণ সঠিক; paper/feed/cutter মেলে | PENDING_PHYSICAL_WITNESS |
| HW02 | আসল POS80 রসিদ, লাইন alignment, cutter, disconnect/reconnect | print/reprint ঠিক; duplicate invoice/charge নয় | PENDING_PHYSICAL_WITNESS |
| HW03 | আসল A4/A5 connected printer-এ bill/reprint | invoice amounts ও page break একই | PENDING_PHYSICAL_WITNESS — PDF print কাজ করছে বলে Owner জানিয়েছেন, কিন্তু A4/A5 দুই format আলাদা verified নয় |
| HW04 | আসল 38 mm sticker-এ QR ও Code128, 203 DPI | sticker physical measure, quiet zone ও scan ঠিক | PENDING_PHYSICAL_WITNESS — printed PDF barcode scan সফল; কিন্তু 38 mm label + QR + মাপ সাক্ষ্য নেই |
| HW05 | real scanner/mobile দিয়ে QR ও Code128 প্রথম ও পরের scan | correct product এবং repeat scan quantity/invoice behaviour ঠিক | PENDING_PHYSICAL_WITNESS — Owner printed barcode scan PASS জানিয়েছেন; QR/mobile/duplicate entry যাচাই হয়নি |
| HW06 | print/scanner disconnect → reconnect ও intentional retry | কোনো duplicate bill, stock movement বা অনিচ্ছাকৃত receipt job নয় | PENDING_PHYSICAL_WITNESS |
| CASH01 | আসল drawer opening float রেকর্ড ও আলাদাভাবে physical count | Opening amount exact poisha-তে count মেলে | PENDING_PHYSICAL_WITNESS |
| CASH02 | Recorded-only refund—টাকা বাস্তবে দেওয়া হয়নি | cash drawer / bank balance অপরিবর্তিত, false payout নয় | PENDING_PHYSICAL_WITNESS |
| CASH03 | Owner-confirmed বাস্তব physical payout | exact poisha একবার কমবে; cashier, cross-shop, replay denied | PENDING_PHYSICAL_WITNESS |
| CASH04 | Shift close ও counted actual cash | opening + sales + collections + topups − paidOut − physicalRefunds = counted; variance signed | PENDING_PHYSICAL_WITNESS |
| SUP01 | Real part-paid supplier return | AP offset আগে, excess receivable আলাদা; bank/drawer auto-credit নয় | PENDING_PHYSICAL_WITNESS |
| SUP02 | Credit note ও recorded-only supplier refund | note/reference, amount/timing retained; no unverified bank settlement | PENDING_PHYSICAL_WITNESS |
| SUP03 | Refresh/retry/double submit supplier return | previous totals/references immutable; duplicate stock/refund নয় | PENDING_PHYSICAL_WITNESS |
| SEC01 | Real authorized Owner, Cashier ও controlled second shop | Owner-only finance denied to Cashier; foreign-shop data read/write denied; revoked actor denied | PENDING_PHYSICAL_WITNESS |

**Owner-এর ইতিমধ্যে বলা ফল:** PDF তৈরি ও কাগজে প্রিন্ট কাজ করে; PDF-generated **barcode** কাগজ থেকে scanner-এ decode হয়েছে। এটি HW03/HW04/HW05-এর সীমিত subflow evidence; QR scan, A4/A5 print profiles, 38 mm sticker dimensions, scanner repeat-to-cart behaviour, printer cutter বা অন্যান্য physical cases এখনও পৃথকভাবে PASS নয়।

## নিরাপদ Owner execution sequence

1. **Device receipt tests (HW01–HW06):** Owner Settings → `প্রিন্টার ও বারকোড স্ক্যানার পরীক্ষা`-র **NOT A SALE** sample ব্যবহার করুন। নিজের paper/scanner model ও connection লিখুন। আগের successful barcode PDF test পুনরায় করতে হবে না, যতক্ষণ না নতুন model/label profile পরীক্ষা করছেন। Print double-click, disconnect/reconnect এবং real cutter tested হলে masked photo ও actual device model যুক্ত করুন।
2. **Drawer (CASH01–CASH04):** অনুমোদিত dedicated test shop/shift-এ opening float independently count করুন। Recorded-only refund আলাদা করে observe করুন। **বাস্তবেই cash handout ঘটেনি এমন refund-কে কখনো physically paid হিসেবে mark করবেন না।** Only legitimate, authorized actual payout-এ Owner-confirmation ব্যবহার করুন; cashier/foreign shop access denial synthetic/controlled accounts দিয়ে যাচাই করুন। Close-এর আগে exact poisha reconcile ও witness sign নিন।
3. **Supplier (SUP01–SUP03):** পূর্বানুমোদিত test supplier/stock ব্যবহার করুন। Original due, paid, credit, AP offset, receivable, money received, remaining due আলাদা নথি রাখুন। শুধু recorded refund হলেই real bank credit প্রমাণিত নয়। Duplicate/retry আর refresh-এর পর row count ও totals তুলনা করুন।
4. **SEC01:** নিজের অনুমোদিত দুইটি test shop এবং দুটো পৃথক সত্যিকারের Owner/Cashier account ব্যবহার করুন। Cashier যেন Owner-only physical payout/financial change করতে না পারে, এবং দ্বিতীয় দোকানের customer/finance/stock API-তে cross-shop access denied—এই ফল যাচাই করুন। কোনো বাস্তব অপরিচিত দোকান বা customer ID ব্যবহার করবেন না।

## Evidence এবং approval

প্রতি case-এ: **test timestamp +06:00**, printer/scanner brand/model, paper/profile, owner/operator initials, expected বনাম observed ফল, redacted artifact reference এবং SHA-256, financial case হলে amount **poisha**-তে, independent witness/signature প্রয়োজন। Actual owner identity/phone, customer details, JWT/session token, real bank reference, secrets এবং raw receipt PII GitHub public issue-তে রাখবেন না; private reviewer evidence location-এ দিন।

Physical status শুধু `PASS`/`FAIL`/`BLOCKED`/ `PENDING_PHYSICAL_WITNESS`—কোনো automated test result এই status নিজে `PASS` করবে না। Historical contract `scripts/a00-039-uat-contract.mjs` old 039-specific SHA pin করে; current-source full physical sign-off হিসেবে ওই 039 contract-কে পুনর্ব্যবহার করা যাবে না। Signed artifact independently verify করতে হবে। Issue #11 বন্ধ হওয়া বা production GO approval শুধু browser/API test PASS দিয়ে সম্ভব নয়।

## বর্তমান SEC01 সফটওয়্যার QA

Source `654fcf528398c8aeee5ae514b9c28c6e6de550c4`-এ disposable PostgreSQL18:
- `npx tsx scripts/verify-purchase-receiving-qa.mjs`: **52 PASS, 0 FAIL, 2 gated SKIP**, DB/executor cleanup PASS। Includes owner/cashier/foreign shop and FORCE RLS.
- `npx tsx scripts/verify-supplier-paid-return-039.mjs`: **66 PASS, 0 FAIL, 0 SKIP**, cleanup PASS। Includes owner-only supplier returns, cross-shop and duplicate/idempotency.
- Live `/api/ready` 200, running G11M2 container healthy.
- The dedicated `g11-auth-role-live-readonly.mjs` script correctly **refused CI-marked execution**. No attempt to bypass it; production ACL witness still requires authorized non-CI review. This QA does not claim production ACL certification.

**Release verdict:** scoped software QA PASS; real physical/financial SEC01 and HW/CASH/SUP witness pending; Issue #11 OPEN. No production mutation.
