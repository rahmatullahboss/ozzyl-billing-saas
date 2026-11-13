# A00 G11 Coupon — বাস্তব Merchant Hardware UAT Evidence Contract (13 November 2026)

**Status:** Source-only evidence-preparation tools. **Physical UAT NOT DONE** in this task. Coupon production migration 065, new writer login, management and posting are **OFF**.

## Existing functionality reused; no second screen

- Existing **Owner → Store & Bill Design → HardwareSelfTest** (`web/retail/HardwareSelfTest.tsx`): focused scanner Enter/Tab counts and nonfinancial synthetic paper specimen. This browser interaction alone is **not proof of physical scanner or successful printer output**; the operator must actually operate a device and inspect its paper.
- Existing `scripts/a00-039-uat-contract.mjs` artifact-reference, SHA-256, witness and Bangladesh date validation. The new **separate** `inspectG11CouponMerchantUat` uses the same helpers but does not alter historical 039 Cash/Supplier cases or their fixed product SHA.
- Existing G11 Owner/Cashier/Receipt, immutable coupon ledger and refund/void E2E. No duplicate checkout, printer driver, database, API or Android code was created.

## What the owner and technician must actually do

Use **isolated merchant QA** (real attached physical device, disposable shop + synthetic buyer, Coupon 065 installed only in nonproduction PostgreSQL 18), or a separately **authorized pilot shop** after a signed release plan. **Never issue test coupon sales in live production before migration, credential and feature activation approval.**

In that authorized environment, the operator and merchant witness must complete every one of these cases. Keep minimal non-PII evidence (e.g., photos of dummy specimen paper, screenshot with synthetic data, device model/transport and signed dated witness form); do **not** upload personal customer records or private keys.

| Case | What must be witnessed |
|---|---|
| `G11_HW_HID_ENTER_TAB` | Real connected HID scanner: Enter and Tab suffix, consecutive/repeated scans |
| `G11_HW_POS58_BANGLA` | Real POS58: Bangla/English font, receipt width, complete Coupon line and reversal formatting |
| `G11_HW_POS80_BANGLA` | Real POS80: same checks, independent physical printer or verified 80-mm paper setup |
| `G11_HW_CUTTER_FEED` | Actual cutter/feed, no clipping and no hidden line truncation |
| `G11_OWNER_DRAFT_ACTIVATE_CLOSE` | Owner-created draft, activate exactly once, close permanently |
| `G11_CASHIER_SHOP_SCOPED_QUOTE` | Cashier quote and authorization for that shop only |
| `G11_ONE_USE_EXACT_MONEY_POST` | Redeem one Coupon, exact checkout payment and stored discount in poisha |
| `G11_IMMUTABLE_COUPON_RECEIPT` | Reprint immutable Coupon code and amount after posting; no recomputation |
| `G11_CONCURRENT_ONE_USE_DENIAL` | Two competing use attempts: one succeeds, second denied without double charge |
| `G11_VOID_REVERSES_COUPON_ONCE` | Void appends one reversal and ordinary stock/payment evidence unchanged |
| `G11_FULL_REFUND_REVERSES_ONCE` | Full refund appends once, no duplicate credit, invoice history kept |
| `G11_TAX_AND_STACKING_DENIED` | Coupon must not combine with unsupported Tax-ON or manual discount |
| `G11_FOREIGN_SHOP_DENIED` | Other shop cannot see/use coupon or its receipt |
| `G11_ORDINARY_BILL_REFUND_UNCHANGED` | No-coupon Billing/Refund/thermal receipt still work |
| `G11_POSTING_OFF_DENIED` | Coupon disabled => new posting refused without breaking old invoices |

For **an Android-included release**, set `G11_ANDROID_UAT_REQUIRED=YES` and additionally prove `G11_ANDROID_CAMERA_REAL_DEVICE` on an actual Android device. Desktop browser emulation is not a substitute.

## Fill and locally inspect the private witness manifest

Use the exact frozen source SHA of the **actual candidate under review** (not a previous test SHA). Do **not** commit filled files or signed merchant material to GitHub; keep evidence privately and allow independent operator access to verify artifact references and SHA-256.

```sh
node scripts/g11-coupon-merchant-uat-review.mjs --template <FROZEN_40_CHARACTER_SHA>
```

Copy its JSON output into an **untracked private** `/secure/path/g11-uat.json` under your organization's approved secure evidence storage. Fields include source SHA, immutable Coupon SQL SHA, `isolated-merchant-qa` or `authorized-pilot-shop` environment, real Bangladesh-time performance/signature, merchant witness, technician, four physical device models, signed attestation artifact reference+SHA and per-case evidence+SHA, time and witness initials.

After actual devices and synthetic merchant-finance flow were observed:

```sh
node scripts/g11-coupon-merchant-uat-review.mjs /secure/path/g11-uat.json <FROZEN_40_CHARACTER_SHA>
# Set G11_ANDROID_UAT_REQUIRED=YES separately if an Android package is in scope
```

Invalid, missing, duplicate, stale, future-dated or mismatched evidence returns exit 2 and `HOLD_G11_PHYSICAL_UAT_EVIDENCE_INVALID`. All fields complete produces `G11_PHYSICAL_UAT_EVIDENCE_COMPLETE_PENDING_INDEPENDENT_REVIEW`, **not** device certification. No SQL, API, file upload, print command or production write is performed by the reviewer.

The tool validates **only manifest structure and digest notation**. It **does not open the evidence files, calculate their real hashes, verify a photographic source, check witness identity or inspect actual printer/scanner operation**. An independent authorized person must inspect real reference files, verify hashes and merchant signatures and explicitly sign off.

**Always returned:** `certifiedPhysicalHardware:false`, `humanAuthenticityReviewed:false`, `couponPostingAuthorized:false`, `productionGo:false`. The latter is intentional even for a fully filled manifest; migration, credential and rollback approvals are separate.

## Engineering tests and continuing HOLD

- `node --test tests/g11-coupon-merchant-physical-uat.test.mjs` exercises empty/wrong source hash, incompatible SQL pin, missing printer/scanner/cutter, missing physical witness, incomplete/duplicate cases, timezone, evidence digest and optional Android real-device requirement. Synthetic fixtures are not physical evidence.
- Historical `tests/a00-039-uat-contract.test.ts` and HardwareSelfTest browser tests must still pass.
- G11 PHP? **No:** this is the existing Fastify/PostgreSQL/React app, not a new UAT server or marketing data store.
- No change to the Coupon ledger, Checkout, payment calculation, SQL migrations, R2 backup routines, Docker application or checkout UI.

**Release remains HOLD** until physical merchant witness, independently authenticated evidence review, a controlled approved migration/credential/rollback window and actual schema/role readiness are certified. Existing POS Billing continues normally.
