# A00 — Real authenticated CSV import acceptance gap closed

Base Main: `7cd08b555cdabe28be7c85614b2d64cd82e34851`. No production runtime, migrations, financial logic, roles or configuration changed.

The earlier independent Agent5 report (A5-005) recorded the catalog-import browser suite blocked by absent Mailpit. Added a narrow `catalog-import` mode to the existing disposable PG18/retail runner, reusing existing random-name loopback PostgreSQL and Mailpit containers, restricted identity logins, SMTP+HTTP readiness and disposable restore checks. No real provider or live DB is used. The original CSV browser test itself remains the same business workflow.

Actual execution:
```sh
env OZZYL_ELECTRONICS_DISPOSABLE_QA=YES NODE_ENV=test node scripts/verify-electronics-disposable-pg18.mjs catalog-import
```

- Baseline: unsupported mode exit 2.
- First real run: local SMTP/HTTP ready, retail R01 native test PASS, isolated snapshot restore PASS; browser failed at preview count selector expecting ASCII 2 instead of rendered Bengali ২. The recorded screenshot/accessibility tree showed both valid products, correct quantities, and enabled confirmation. Corrected only the localized preview/confirm/notice test strings for exact counts 2, 140, 120 (including the localized notice's space). No business assertions removed.
- Second real run: **exit 0**, 39.223 seconds. `A00_CATALOG_MAILPIT_READY`, real retail R01 1/1 PASS, 0 skipped, `A00_CATALOG_AUTHENTICATED_BROWSER_PASS`, `A00_ELECTRONICS_DISPOSABLE_PASS suite=catalog-import nativePG18=true`, and both disposable cleanup markers.
- Original browser test exercises actual email verification and authenticated Owner product import (2 + 140 + 120 products), invalid-file rejection, generated barcode, authoritative product readback, tracked stock, pagination and checkout search beyond first 200 products. All data synthetic.
- Typecheck and git diff --check PASS. Full independent V1 certification is not claimed; this closes only one identified browser coverage gap, on original registered schema contract, not all 231 migration proposals.

Production remains unchanged: 144 forward migrations review-only, complete installed estate not attested, independent whole-V1 acceptance and actual merchant hardware remain outstanding. Owner has requested deployment; qualified deployment still requires actual safety evidence.
