# A05 read-only live ops observation — 2026-11-07
**Inspection limited to host configuration; NO production finance writes, secrets, hardware actions or deploy.**

- `crontab -l` shows one Billing production backup schedule at `25 3 * * *` (03:25 UTC / 09:25 Asia/Dhaka) from `/data/pos/ozzyl-billing-live-20261106`, writing `logs/offsite-backup.log`. This proves job configuration, **not** that the next scheduled execution or recovery will succeed.
- Billing backup watchdog schedule appears `10 */2 * * *` from `/data/pos/ozzyl-billing-discount-live-20261106`, using script at `/data/pos/ozzyl-billing-stock-main-final/scripts/backup-watchdog.mjs`. Both schedules are preserved untouched; source paths and isolation must be checked if agents change them.
- Server `lpstat` is not installed; USB enumeration reveals no **labeled** thermal printer or barcode reader. A separate local merchant terminal could still have these devices. **Physical POS58/POS80, cutter, USB/Bluetooth, scanner verification not executed.**
- Local `/api/ready` returned 200, anonymous order probe returned 401, public automated HTTPS was Cloudflare-challenged at earlier observation. Authenticated real browser with dedicated approved test shop still required.
- Other agent's F4 release67 includes independently documented encrypted pre/post R2 restores for the **already deployed** F4 image. It is not a fresh predeploy backup/restore approval for upcoming A01/02 code.
- No production merchant invoices/payments/refunds/inventory changed by this check. Current full operational sign-off remains blocked.
