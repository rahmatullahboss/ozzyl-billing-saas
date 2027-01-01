# Ozzyl Billing POS — Windows Desktop (Tauri v2) বিল্ড গাইড

এই ফোল্ডারে (`desktop/src-tauri/`) Ozzyl Billing POS-এর অফিসিয়াল **Windows Desktop Shell (Tauri v2)** রয়েছে। এটি বিদ্যমান React 19 + Vite (`web/`) ফ্রন্টএন্ড ১০০% পুনর্ব্যবহার করে এবং নেটিভ Rust লেয়ারের মাধ্যমে নিচের সুবিধা দেয়:

- **SQLite WAL অফলাইন স্টোরেজ** (`%LOCALAPPDATA%\com.ozzyl.billing.pos\ozzyl_pos_offline.db`) — `PRAGMA journal_mode = WAL` ও `PRAGMA synchronous = FULL` সহ পাওয়ার-কাট সেফ।
- **এক ক্লিকে হট ব্যাকআপ** (`VACUUM INTO`) — `%LOCALAPPDATA%\com.ozzyl.billing.pos\backups\` ফোল্ডারে সংরক্ষিত।
- **সাইলেন্ট থার্মাল প্রিন্টিং (ESC/POS)** — Win32 Print Spooler (`RAW`) দিয়ে USB/ইনস্টলড প্রিন্টার এবং LAN TCP `9100` প্রিন্টারে কোনো ব্রাউজার প্রিন্ট ডায়ালগ ছাড়াই রসিদ প্রিন্ট।
- **ক্যাশ ড্রয়ার কিক** (`ESC p 0 25 250`) — প্রিন্টের সাথে বা আলাদা বাটনে ড্রয়ার খোলার সাপোর্ট।
- **৭ দিনের অফলাইন পলিসি লিজ** — ক্যাশ সেল (`CASH_SALE`), বাকি বিক্রি (`DUE_SALE`) ও হোল্ড কার্ট (`HOLD_CART`) অফলাইনে চালিয়ে অনলাইন হলে অটোমেটিক সিঙ্ক।

## পূর্বশর্ত (Windows 10 / 11 বিল্ড মেশিনে)

1. **Node.js 20+** এবং `npm`
2. **Rust (rustup + stable MSVC toolchain)**: [rustup.rs](https://rustup.rs/) থেকে ইনস্টল করুন।
3. **Visual Studio Build Tools 2022** ("Desktop development with C++" ওয়ার্কলোড সহ)।
4. **WebView2 Runtime**: Windows 11-এ বিল্ট-ইন থাকে; Windows 10-এ NSIS ইনস্টলারের `embedBootstrapper` স্বয়ংক্রিয়ভাবে ইনস্টল করে নেবে।
5. **Tauri CLI v2**:
   ```powershell
   cargo install tauri-cli --version "^2"
   ```

## ডেভেলপমেন্ট মোডে চালানো

```powershell
# রিপোজিটরির রুটে (ozzyl-billing-saas) ডিপেনডেন্সি ইনস্টল করুন
npm ci

# Tauri ডেস্কটপ ডেভ উইন্ডো চালু করুন (আগে web dev server স্বয়ংক্রিয়ভাবে উঠবে)
cd desktop
cargo tauri dev
```

## Windows ইনস্টলার (`.exe` NSIS) তৈরি করা

```powershell
cd desktop
cargo tauri build
```

বিল্ড সফল হলে ছোট সাইজের (~৮–১৫ MB) Windows NSIS ইনস্টলার পাওয়া যাবে:
`desktop/src-tauri/target/release/bundle/nsis/Ozzyl Billing POS_0.1.0_x64-setup.exe`

## প্রোডাকশন ডিপ্লয়ের আগে চেকলিস্ট

1. PostgreSQL-এ নতুন মাইগ্রেশন `sql/351_off01_offline_devices_and_sync.sql` চালান।
2. ব্যাকএন্ড `.env`-এ একটি শক্তিশালী `OFFLINE_LEASE_SIGNING_KEY` (কমপক্ষে ৩২ ক্যারেক্টার) সেট করুন।
3. প্রথমবার কাউন্টার পিসিতে লগইন করে **Settings → Offline POS & Desktop Sync** সেকশন থেকে **"ডিভাইস রেজিস্টার ও সিঙ্ক করুন"** বাটনে ক্লিক করে ৭ দিনের অফলাইন লিজ ও ক্যাটালগ ডাউনলোড করুন।
