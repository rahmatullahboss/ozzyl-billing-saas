# A00 — Agent5 G11 চারটি মূল Skipped Test: ২৩১-schema বাস্তব PostgreSQL18 acceptance

**তারিখ:** ২৭ নভেম্বর ২০২৬  
**পরীক্ষিত source commit:** `79785102c3e274ce6d89a556484ff7cb9102eb51` (প্রথম full-231 execution)  
**Production:** অপরিবর্তিত। **Main merge/deploy:** নয়।

## সম্পন্ন

মূল Agent5-এর চারটি test file **একটিও বদলানো হয়নি**। নতুন `scripts/a00-g11-independent-231-four-original.mjs` executable একটি আলাদা Docker localhost PostgreSQL18 container তৈরি করে, canonical **৮৭ historical + ১৪৪ অ-অনুমোদিত numbered forward = ২৩১** migration চালায়, তারপর মূল synthetic দুই-shop loyalty fixtures এবং original invoice sequence প্রস্তুত করে। এরপর মূল চারটি test একই schema-তে বাস্তবে চলে:

| আসল test file | PASS | FAIL | SKIP |
| --- | ---: | ---: | ---: |
| `tests/g11-loyalty-pg18.test.ts` | 14 | 0 | 0 |
| `tests/g11-loyalty-pg18-finance.test.ts` | 6 | 0 | 0 |
| `tests/g11-coupon-eligibility-pg18.test.ts` | 9 | 0 | 0 |
| `tests/g11-loyalty-owner-dashboard-pg18.test.ts` | 3 | 0 | 0 |
| **মোট** | **32** | **0** | **0** |

Receipt: `A00_G11_FROZEN_231_ALL_FOUR_ORIGINAL_SKIPS_PASS`; ephemeral container removed: `A00_G11_ORIGINAL_231_DISPOSABLE_CLEANUP_PASS`.

এছাড়া মূল Agent5 script-টি অপরিবর্তিত রেখে কেবল hard-coded পুরোনো commit pin বদলে বর্তমান frozen source-এ তার আগের **৮৭+৩ provisional G11** baseline-ও চালানো হয়েছে: **32/32 PASS, 0 SKIP**। নতুন full-231 test এই ফলের চেয়ে শক্তিশালী, কিন্তু আলাদা প্রমাণ হিসেবে গণনা করতে হবে।

## পুনরায় চালানোর command

```sh
A00_G11_INDEPENDENT_231_FOUR=YES NODE_ENV=test \
  node scripts/a00-g11-independent-231-four-original.mjs <exact-clean-40-character-SHA>
```

এখন `scripts/a00-v1-231-frozen-source-acceptance.mjs`-এর `--phase=independent`-এও একই কাজ source SHA pinning, clean-tree gate এবং original receipts-সহ চালানো যায়। Test-only Docker container, sandbox SQL runtime এবং staged files run শেষে সরানো হয়। User data/production DB, role privileges, historical source hash, transaction writer বা migration manifest পরিবর্তন করা হয়নি। Original suite-এর positive এবং negative assertion কোনোটি শিথিল করা হয়নি।

## Release decision

এটি **G11-এর চারটি পুরোনো skipped test ২৩১-schema-তে সম্পন্ন হওয়ার প্রমাণ**, পুরো V1-এর স্বাধীন Agent5 কর্তৃক চূড়ান্ত exact-SHA certification নয়। Production install lineage gate এখনো তিনটি owner-census শর্তে **exit 2 / HOLD**, একমাত্র canonical Compose-এর ৭২ historical SHA row যাচাই হয়েছে। প্রস্তাবিত forward migration production-authorized নয়। Serial/COGS-এর অবশিষ্ট edge-path contract, physical Android10 barcode/USB/Bluetooth printer, signed APK এবং সব installation-এর owner attestation পৃথকভাবে প্রয়োজন। SMS off, Main ও live database অপরিবর্তিত।
