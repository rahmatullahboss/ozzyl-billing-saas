# Ozzyl Billing — Production GO-এর আগে বাস্তব দোকানের Physical Merchant UAT

প্রস্তুত করেছেন: A00 Master Coordinator · ১০ নভেম্বর ২০২৬
Software candidate: 793b38b99362e08629e9afe7e7357e5c5c49d308
বর্তমান UAT status: **NOT TESTED / NO-GO**। এই ডকুমেন্ট test plan, PASS report নয়।

## পরিবেশ ও সাক্ষী

- দোকান/টেস্ট সাইট: ___________________
- Owner/দোকানের অনুমোদিত প্রতিনিধি: ___________________
- Cashier (দোকানের প্রতিনিধি): ___________________
- তারিখ ও বাংলাদেশ সময়: ___________________
- Device brand/model + connection + firmware + printer DPI: ___________________
- POS receipt paper width (58/80 mm), label width (38 mm), barcode scanner connection: ___________________
- Test shop/server/URL: ___________________
- Witness initials/signature: ___________________

**নিরাপত্তা:** বাস্তব টাকা বা সত্যিকারের customer refund ব্যবহার না করে পূর্বানুমোদিত test transaction ব্যবহার করুন। Live shop-এ ফিনান্সিয়াল write-test হলে owner-এর স্পষ্ট উপস্থিতি/অনুমতি ও হিসাব মিলাতে হবে। Password, R2 key, বাস্তব customer phone/NID, card number, private API session ও অপ্রয়োজনীয় personal data evidence-এ রাখবেন না।

| ID | বাস্তব কাজ | গ্রহণযোগ্য প্রত্যাশা | প্রমাণ | ফল |
|---|---|---|---|---|
| HW01 | আসল POS58 printer-এ বাংলা ও ইংরেজি bill | সঠিক অক্ষর, পরিমাণ, ছাড়, মোট, paper width, cutter | receipt photo + model | NOT TESTED |
| HW02 | আসল POS80 printer-এ bill | অক্ষর/লাইন, amount, paper feed/cut ঠিক | receipt photo | NOT TESTED |
| HW03 | A4/A5 print/reprint | একই canonical invoice amounts, নাম overflow নয় | printed comparison | NOT TESTED |
| HW04 | 38mm label-এ Code128 ও QR | readable text, positioning, adhesive margins, physical scan | photo + scan result | NOT TESTED |
| HW05 | barcode scanner প্রথম scan/দ্রুত repeat | correct SKU, one scan one addition; duplicate scan ইচ্ছাকৃত হলে নিয়ন্ত্রিত | screen video/screenshot | NOT TESTED |
| HW06 | Printer disconnect/reconnect, cutter failure | duplicate paid invoice নয়, recovery ও explicit retry | timestamp + result | NOT TESTED |
| CASH01 | Recorded-only CASH refund | drawer balance **অপরিবর্তিত** | opening vs after ledger | NOT TESTED |
| CASH02 | Owner-confirmed real physical cash payout | exact payout only once, OPEN shift, immutable source + audit | masked source IDs, count | NOT TESTED |
| CASH03 | Cashier/foreign shop forged payout ও duplicate key | deny/replay; extra cash outflow নয় | response + ledger delta=0 | NOT TESTED |
| CASH04 | Day-end counted close | opening + sales + collections + top-up - paid-out - physical refund = expected counted cash | signed reconciliation | NOT TESTED |
| SUP01 | Partially paid Supplier Return | unpaid AP offset first, excess Refund Receivable | before/after payable | NOT TESTED |
| SUP02 | Supplier Credit Note / partial refund receipt | recorded-only; **Bank/Cash Drawer auto-credit নয়** | note, ledger snapshot | NOT TESTED |
| SUP03 | Browser refresh/reprint/second submit | state persistent; no duplicate return or receipt | masked request-key evidence | NOT TESTED |
| SEC01 | Owner/Cashier role and another shop | owner-only financial view, foreign tenant denied | screenshots without PII | NOT TESTED |

**GO rule:** সব critical case বাস্তব যন্ত্র/দোকানের স্বাক্ষরসহ PASS; যে case চালানো হয়নি সেটি SKIP/NOT TESTED থাকবে। POS58/80 বা 38mm label একই device দিয়ে সম্ভব কি না বাস্তব printer model/driver/paper profile-এ পরীক্ষা করতে হবে; software mock PASS hardware compatibility নয়। 038/039 rollout-এর আগে fresh encrypted PostgreSQL+private-media backup এবং actual restricted executor-login provisioning আলাদা security/recovery gate।

## QA evidence handoff

1. প্রত্যেক ID-এর ফল **PASS/FAIL/BLOCKED**, Bangladesh timestamp, device model ও masked artifact references লিখুন।
2. Actual drawer-count math টাকায় নয় **exact poisha** ও event ID-এর সঙ্গে reconcile করুন। Count variance হলে sign-off বন্ধ।
3. শুধু hardware failure হলে production financial SQL/migration আবার rerun নয়; root cause ও isolated retest করুন।
4. Owner/witness signed review ছাড়া **NO PRODUCTION GO**।

**সাক্ষী স্বাক্ষর:** ___________________    **Coordinator reviewer:** ___________________
