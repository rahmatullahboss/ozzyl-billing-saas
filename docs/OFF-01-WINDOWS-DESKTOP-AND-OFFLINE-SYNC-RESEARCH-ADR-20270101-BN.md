# OFF-01 — Ozzyl Billing অনলাইন-অফলাইন সিঙ্ক এবং Windows Desktop অ্যাপ রিসার্চ ও আর্কিটেকচার ডকুমেন্ট (ADR)

**তারিখ:** ২০২৭-০১-০১  
**স্ট্যাটাস:** ওনার অনুমোদিত — **ধাপ ১ (ব্যাকএন্ড সিঙ্ক ইঞ্জিন + মাইগ্রেশন `351_`), ধাপ ২ (ফ্রন্টএন্ড অফলাইন সিঙ্ক অ্যাডাপ্টার ও UI), এবং ধাপ ৩ (Tauri v2 Windows Desktop Shell) সম্পূর্ণ বাস্তবায়িত ও ভেরিফায়েড**  
**অনুমোদিত সিদ্ধান্ত (২০২৭-০১-০১):** Windows অ্যাপ = **Tauri v2**, ফেজ-১ অফলাইন স্কোপ = **Cash Sale + Due Sale (বাকি) + Hold Cart**, অফলাইন লিজ মেয়াদ = **৭ দিন (১৬৮ ঘণ্টা)**।  
**রোডম্যাপ আইডি:** `OFF-01` (সূত্র: `docs/POS-MASTER-TRACKER-BN.md`)  
**সংশ্লিষ্ট পূর্ববর্তী ডকুমেন্ট:**
- `AGENTS.md` (Reuse-first ও ফিন্যান্সিয়াল সেফটি নীতিমালা)
- `docs/OFFLINE-POS-RESEARCH-AND-DESIGN-BN.md`
- `docs/G15-O1-OFFLINE-PRIVACY-THREAT-MODEL-20261111-BN.md`
- `docs/G15-O2-PENDING-COMMAND-SYNC-RECOVERY-CONTRACT-20261111-BN.md`
- `src/offline/offline-queue-contract.ts`

---

## ১. নির্বাহী সিদ্ধান্ত (Executive Decision)

এই রিসার্চের মূল দুটি প্রশ্নের চূড়ান্ত প্রযুক্তিগত সিদ্ধান্ত:

1. **Windows Desktop অ্যাপের ফ্রেমওয়ার্ক:** **Tauri v2 (প্রস্তাবিত চূড়ান্ত পছন্দ)** — নেটিভ .NET (WPF / WinUI 3) বা Electron নয়।
2. **অফলাইন সিঙ্ক আর্কিটেকচার:** **Local Encrypted SQLite (WAL) + Server-Authoritative Command Outbox & Delta Pull** — সাধারণ টু-ওয়ে CRDT বা তৃতীয় পক্ষের সিঙ্ক SaaS (PowerSync/ElectricSQL) নয়।

### কেন Native .NET-এর বদলে Tauri v2 জিতেছে?

`ozzyl-billing-saas` একটি **Single-Frontend SaaS** (`AGENTS.md`: *"one Fastify/PostgreSQL backend, one React/Vite frontend, one Capacitor Android shell—not multiple applications"*). এই কোডবেসে ইতিমধ্যে Retail, Pharmacy, Restaurant, Barcode, Dark Mode, Bangla/English i18n, Invoice Studio, Customer/Credit, Cash Shift ও HR মডিউলগুলো **React 19 + Vite**-এ তৈরি আছে।

| মূল্যায়ন মানদণ্ড | Tauri v2 (প্রস্তাবিত) | Native .NET (WPF / WinUI 3) | .NET + WebView2 (Blazor/WPF Host) | Electron |
| :--- | :--- | :--- | :--- | :--- |
| **বিদ্যমান `web/` UI রিইউজ** | **১০০% রিইউজ** (কোনো রি-রাইট নেই) | **০%** (পুরো UI XAML/C#-এ নতুন করে বানাতে হবে) | আংশিক/পুরোটা WebView2-এ চালানো যায় | **১০০% রিইউজ** |
| **ইনস্টলার সাইজ** | **~৩–১০ MB** (WebView2 OS-এ থাকে) | ~৪২–৫৬ MB (Self-contained) অথবা আলাদা .NET Runtime লাগে | ~৪৫–৬৫ MB (Self-contained) | ~১১৫–২০০ MB (Chromium + Node বান্ডেল) |
| **Idle RAM (Windows 11)** | ~৮০–১৪০ MB (WebView2 সহ) | **~৬০ MB** (সবচেয়ে কম) | ~১০০–১৫০ MB | ~১৫০–৪০০ MB |
| **সাইলেন্ট থার্মাল প্রিন্ট (ESC/POS)** | Win32 `WritePrinter` / `tauri-plugin-printer` v2 দিয়ে USB, LAN (9100), Serial, BT সরাসরি সাপোর্ট | Win32 `RawPrinterHelper` দিয়ে দারুণ সাপোর্ট | Win32 `RawPrinterHelper` দিয়ে সাপোর্ট | `node-thermal-printer` / native addon |
| **বিল্ট-ইন অটো-আপডেটার** | **হ্যাঁ** (Code-signed `tauri-plugin-updater`) | **না** (আলাদা Velopack/Squirrel যোগ করতে হবে) | **না** (আলাদা টুল লাগে) | হ্যাঁ (`electron-updater`) |
| **সিকিউরিটি মডেল** | Deny-by-default Capability সিস্টেম + Rust মেমোরি সেফটি | OS-লেভেল native (সঠিক হার্ডেনিং করতে হয়) | C# + WebView2 ব্রিজ ম্যানুয়ালি হার্ডেন করতে হয় | Node.js এক্সপোজার রিস্ক বেশি |
| **দীর্ঘমেয়াদী মেইনটেন্যান্স** | **একটি UI কোডবেস** (Web + Android + Windows) + পাতলা Rust শেল | **দুটি সম্পূর্ণ আলাদা UI** মেইনটেইন করতে হবে (খরচ ২x) | দুটি রানটাইম (Node/TS + .NET C#) মেইনটেইন করতে হবে | একটি ল্যাঙ্গুয়েজ (TS), তবে ভারী বাইনারি |

**সৎ সীমাবদ্ধতা ও বাস্তবতা (Trade-offs):**
- **Windows 7 সাপোর্ট:** Tauri v2 (এবং WinUI 3) অফিশিয়ালি **Windows 10 ও Windows 11** সাপোর্ট করে (WebView2 রানটাইম দরকার)। কোনো দোকানে যদি এখনো পুরোনো Windows 7 থাকে, সেখানে কেবল লিগ্যাসি .NET Framework 4.8 WPF চলে—কিন্তু ২০২৭ সালে Windows 7-এর জন্য পুরো SaaS-এর দ্বিতীয় UI কোডবেস তৈরি করা অর্থনৈতিক ও কারিগরিভাবে অযৌক্তিক।
- **RAM বাস্তবতা:** Tauri-র ইনস্টলার ৩–১০ MB হলেও Windows 11-এ WebView2 চালু থাকলে বাস্তব Idle RAM সাধারণত ~৮০–১৪০ MB হয় (Pure WPF-এর ~৬০ MB-এর চেয়ে বেশি, তবে Electron-এর তুলনায় কম)। বাংলাদেশের ৪GB–৮GB RAM-এর সাধারণ দোকান পিসিতে এটি অনায়াসে চলে।
- **Windows বিল্ড হোস্ট:** আমাদের বর্তমান ডেভ/QA সার্ভার `pcare` হলো Linux। তাই Windows `.exe` / NSIS ইনস্টলার বিল্ড ও সাইনিং করার জন্য একটি Windows বিল্ড মেশিন (বা আপনার লোকাল Windows পিসি / অনুমোদিত Windows বিল্ড পাইপলাইন) লাগবে; তবে ব্যাকএন্ড API, SQL মাইগ্রেশন ও TypeScript সিঙ্ক লজিকের সব টেস্ট `pcare`-এই চালানো যাবে।

---

## ২. বর্তমান কোডবেস অডিট (`ozzyl-billing-saas`)

সোর্স কোড সরাসরি যাচাই করে পাওয়া বর্তমান অবস্থা:

- **টেক স্ট্যাক (`package.json`):** Fastify `5.6.0`, PostgreSQL 18 (`pg 8.16.0`), React `19.2.0`, Vite `7.2.0`, TypeScript `5.9.0`, Zod `4.1.0`, Capacitor Android `8.6.0`।
- **ডেটাবেস ও সিকিউরিটি (`src/db.ts`, `src/auth.ts`):**
  - প্রতিটি ট্রানজ্যাকশন `scopedTx(shopId, ...)`-এর ভেতর `set_config('app.shop_id', $1, true)` দিয়ে টেন্যান্ট RLS নিশ্চিত করে এবং `statement_timeout`, `lock_timeout` ও `idle_in_transaction_session_timeout` এনফোর্স করে।
  - সেশন অথেনটিকেশন `ozzyl_session` HttpOnly কুকি (`sessions` টেবিলে SHA-256 হ্যাশ) দিয়ে চলে এবং `shopActor()` প্রতি রিকোয়েস্টে `memberships.active = true` ও `activeSubscription()` যাচাই করে।
  - সর্বশেষ মাইগ্রেশন: `350_g16_restaurant_preparation_location_custody_read.sql` (`src/migration-manifest.ts`)। নতুন অফলাইন সিঙ্ক মাইগ্রেশন `351_` থেকে শুরু হবে।
- **বিদ্যমান G15 অফলাইন ফাউন্ডেশন:**
  - `web/commerce/g15-offline-store.ts`: `ozzyl-g15-nonfinancial-v1` IndexedDB স্টোর (সর্বোচ্চ ১০০টি ড্রাফট, ৭ দিন TTL, প্রাইস ছাড়া ক্যাটালগ হিন্ট)।
  - `sql/285_g15_shop_offline_draft_optin.sql` ও `src/g15-shop-setting-repository.ts`: শপ-লেভেল অপ্ট-ইন সেটিং (`offlineFinancialPosting: false`, `automaticSync: false`)।
  - `src/offline/offline-queue-contract.ts`: ফেইল-ক্লোজড ভ্যালিডেশন কন্ট্রাক্ট (বর্তমানে ড্রাফট-অনলি, সব ফিন্যান্সিয়াল ফিল্ড ব্লক করা)।
- **গ্যাপ (যা এখনো নেই):**
  1. এনক্রিপ্টেড লোকাল SQLite ডেটাবেস (IndexedDB-এর বদলে স্থায়ী ডিস্ক স্টোরেজ)।
  2. ডিভাইস রেজিস্ট্রেশন ও সাইন্ড অফলাইন পলিসি লিজ (Revocation ও Subscription মেয়াদ নিয়ন্ত্রণ)।
  3. লোকাল ক্যাটালগ প্রাইস/ট্যাক্স/স্টক প্রজেকশনসহ অফলাইন ক্যাশ বিলিং ও তাৎক্ষণিক থার্মাল প্রিন্টিং।
  4. সার্ভারের সাথে Idempotent Batch Push/Pull সিঙ্ক API এবং কনফ্লিক্ট রিভিউ সিস্টেম।

---

## ৩. অফলাইন-ফার্স্ট সিঙ্ক আর্কিটেকচার (Local SQLite + Command Outbox)

### কেন কাস্টম Fastify Delta + Outbox সেরা (বনাম PowerSync / CRDT)?
- **CRDT / Last-Write-Wins POS-এ চলে না:** দুটি কাউন্টার অফলাইনে একই প্রোডাক্ট বিক্রি করলে বা স্টক আপডেট করলে "শেষ আপডেট জিতবে" নিয়মে টাকা ও স্টক হারিয়ে যাবে। POS-এর জন্য **Append-Only Command / Ledger Model** বাধ্যতামূলক।
- **PowerSync বনাম কাস্টম Outbox:** PowerSync Postgres লজিক্যাল রেপ্লিকেশন দিয়ে লোকাল SQLite-এ ডেটা স্ট্রিম করে, কিন্তু ফিন্যান্সিয়াল রাইটের জন্য তবুও নিজের ব্যাকএন্ডে কাস্টম `uploadData()` ভ্যালিডেশন লিখতেই হয়। পাশাপাশি Docker VPS-এ আরেকটি নতুন সিঙ্ক সার্ভিস ও লজিক্যাল রেপ্লিকেশন স্লট মেইনটেইন করতে হয়। আমাদের Fastify + PG18 মনোলিথে সরাসরি Delta-Pull ও Idempotent Outbox-Push বানালে কোনো বাড়তি সার্ভিস বা ভেন্ডর লক-ইন থাকে না, এবং সব RLS ও অডিট রুল ১০০% অক্ষুণ্ণ থাকে।

### ৪-স্তম্ভের সিঙ্ক ডিজাইন

#### স্তম্ভ ১: ডিভাইস রেজিস্ট্রেশন ও সাইন্ড অফলাইন লিজ (Offline Policy Lease)
- প্রতিটি Windows পিসি (বা Android ডিভাইস) প্রথমবার অনলাইনে লগইন করলে `POST /api/shops/:shopId/offline-devices/register` কল করে একটি ইউনিক `device_id` (UUID) ও সার্ভার-সাইন্ড **Offline Policy Lease** নেয়।
- **লিজে যা থাকবে (HMAC/Ed25519 সার্ভার-সাইন্ড):**
  - `shopId`, `deviceId`, `actorId`, `role`
  - `allowedOfflineModes`: যেমন `["CASH_SALE", "HOLD_CART"]` (Phase 1-এ রিফান্ড/ক্রেডিট/সিরিয়াল বন্ধ)
  - `leaseIssuedAt`, `leaseExpiresAt` (সর্বোচ্চ ২৪–৭২ ঘণ্টা, এবং কখনোই `subscription.activeUntil`-এর পরে নয়)
  - `offlineSequencePrefix`: যেমন `OFF-D1` (প্রতি ডিভাইসের জন্য ইউনিক, যাতে বিল নম্বর কখনো না মেলে)
- **ক্লক রোলব্যাক প্রতিরোধ:** ডিভাইস লোকাল SQLite-এ `last_seen_monotonic_ms` ও সর্বশেষ সার্ভার টাইম রাখে। কেউ Windows-এর ঘড়ি পিছিয়ে দিলে অফলাইন মোড ফেইল-ক্লোজ হয়ে লক হয়ে যাবে।

#### স্তম্ভ ২: ডাউনস্ট্রিম ডেল্টা সিঙ্ক (Server → Local SQLite)
- এন্ডপয়েন্ট: `GET /api/shops/:shopId/offline-sync/pull?deviceId=...&cursor=...&limit=500`
- প্রথমবার Full Snapshot, এরপর প্রতি ২–৫ মিনিটে (অনলাইন থাকলে) শুধু `updated_at > cursor` পরিবর্তনগুলো নামবে:
  - `products`, `product_variants`, `barcode_aliases`, `selling_units` (সার্ভার-অথরাইজড integer minor units প্রাইস ও ট্যাক্স রেট সহ)
  - `customers` (ন্যূনতম প্রয়োজনীয় ফিল্ড: id, name, phone, credit_limit — প্রাইভেসি নীতিমালা মেনে)
  - `stock_snapshots` (শেষ জানা অ্যাভেইলেবল স্টক)
  - `shop_settings` (ইনভয়েস হেডার, প্রিন্ট প্রোফাইল, ডিসকাউন্ট লিমিট)

#### স্তম্ভ ৩: লোকাল SQLite ডেটাবেস (WAL + এনক্রিপশন)
Windows-এ অ্যাপের প্রাইভেট ডেটা ডিরেক্টরি (`%LOCALAPPDATA%\OzzylBilling\data\pos.db`)-এ SQLite থাকবে **WAL (Write-Ahead Logging)** মোডে (`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;`), যাতে হঠাৎ বিদ্যুৎ চলে গেলেও (লোডশেডিং) ডেটাবেস করাপ্ট না হয়। এনক্রিপশন কী Windows **DPAPI** (এবং Android-এ **Android Keystore**) দিয়ে সুরক্ষিত থাকবে।

**মূল লোকাল SQLite টেবিলসমূহ:**
1. `sync_meta` (`key`, `value`, `updated_at`) — `pull_cursor`, `device_id`, `signed_lease_json`, `last_server_time_ms`।
2. `local_products` (`id`, `shop_id`, `sku`, `barcode`, `name`, `unit_code`, `price_minor`, `tax_bps`, `track_stock`, `server_stock_qty`, `version`, `active`, `updated_at`)।
3. `local_stock_deltas` (`product_id`, `pending_sold_qty`) — লোকাল স্ক্রিনে `effective_stock = server_stock_qty - pending_sold_qty` দেখানোর জন্য।
4. `offline_outbox` (`local_command_id`, `idempotency_key`, `shop_id`, `device_id`, `actor_id`, `command_type`, `local_receipt_no`, `payload_json`, `payload_sha256`, `state`, `attempt_count`, `last_error_code`, `server_invoice_id`, `server_invoice_no`, `created_at_device`, `updated_at`)।
5. `offline_audit_log` — লোকাল লগইন, লিজ রিফ্রেশ, প্রিন্ট ও সিঙ্ক ইভেন্টের লগ।

#### স্তম্ভ ৪: আপস্ট্রিম আইডেম্পোটেন্ট ব্যাচ সিঙ্ক ও রিকভারি (Local SQLite → Server)
`docs/G15-O2-PENDING-COMMAND-SYNC-RECOVERY-CONTRACT-20261111-BN.md`-এর স্টেট মেশিন অনুসরণ করে:
`LOCAL_DRAFT` → `PENDING_LOCAL` → `SUBMITTING` → `SERVER_CONFIRMED` | `OUTCOME_UNKNOWN` | `NEEDS_REVIEW` | `REJECTED`

1. **পুশ এন্ডপয়েন্ট:** `POST /api/shops/:shopId/offline-sync/push`
   - লোকাল `offline_outbox` থেকে `PENDING_LOCAL` কমান্ডগুলো ক্রমানুসারে (`created_at_device ASC`) ব্যাচে (যেমন সর্বোচ্চ ২০টি করে) পাঠাবে।
   - সার্ভার প্রতিটি কমান্ড আলাদা **PostgreSQL ট্রানজ্যাকশন (`scopedTx`)**-এ চালাবে:
     - প্রথমে `offline_sync_commands` টেবিলে `(shop_id, idempotency_key)` চেক করবে। আগে কনফার্মড থাকলে নতুন করে বিল না বানিয়ে আগের `server_invoice_id` ও `server_invoice_no` রিটার্ন করবে (Exactly-Once)।
     - একই `idempotency_key` কিন্তু ভিন্ন `payload_sha256` হলে `HASH_CONFLICT` (`409`) রিটার্ন করবে।
     - বিদ্যমান ক্যানোনিকাল বিলিং ইঞ্জিন (integer minor units, invoice + lines + payment + stock movement + audit) কল করে মূল ইনভয়েস তৈরি করবে।
2. **রিকভারি ফেন্স (`OUTCOME_UNKNOWN`):**
   - `SUBMITTING` অবস্থায় নেট ড্রপ করলে কখনোই নতুন `idempotency_key` বানানো যাবে না। নেট ফিরলে `GET /api/shops/:shopId/offline-sync/commands/:idempotencyKey` দিয়ে স্ট্যাটাস যাচাই করে তবেই পরবর্তী পদক্ষেপ নেবে।

---

## ৪. PostgreSQL 18 প্রস্তাবিত স্কিমা (Migration `351_`)

*(এটি কেবল ডিজাইন প্রস্তাবনা—রিভিউ ছাড়া কোনো SQL ফাইল বা `src/migration-manifest.ts` পরিবর্তন করা হয়নি।)*

1. **`offline_devices`** — `(id, shop_id, registered_by_user_id, device_name, platform ['WINDOWS_TAURI'|'ANDROID_CAPACITOR'], sequence_prefix, status ['ACTIVE'|'REVOKED'], lease_expires_at, last_sync_at, created_at)` — RLS: `shop_id = current_setting('app.shop_id')::uuid`।
2. **`offline_sync_commands`** — `(id, shop_id, device_id, actor_id, idempotency_key, command_type, payload_sha256, local_receipt_no, client_created_at, status ['CONFIRMED'|'CONFLICT_REVIEW'|'REJECTED'], server_invoice_id, conflict_flags jsonb, error_code, processed_at)` — `UNIQUE (shop_id, idempotency_key)`।
3. **`offline_conflict_reviews`** — `(id, shop_id, sync_command_id, conflict_type ['PRICE_DRIFT'|'STOCK_OVERSELL'|'DISABLED_PRODUCT'|'REVOKED_ACTOR'], details jsonb, resolution_status ['OPEN'|'ACKNOWLEDGED'|'ADJUSTED'], resolved_by, resolved_at)`।

---

## ৫. ফিন্যান্সিয়াল সেফটি, কনফ্লিক্ট ও স্কোপ নিয়মাবলি

### কনফ্লিক্ট হ্যান্ডলিং ম্যাট্রিক্স

| পরিস্থিতি (Edge Case) | সার্ভারের আচরণ | কারণ |
| :--- | :--- | :--- |
| **অফলাইনে থাকা অবস্থায় প্রোডাক্টের দাম বদলে গেছে** | কাস্টমার যে দামে ক্যাশ দিয়েছে সেই দামেই সেলটি পোস্ট হবে + `PRICE_DRIFT` ওয়ার্নিং `offline_conflict_reviews`-এ যাবে | সেল রিজেক্ট করলে ক্যাশ ড্রয়ারের টাকার হিসাব মিলবে না |
| **২ কাউন্টার অফলাইনে শেষ ১ পিস বিক্রি করেছে (Oversell)** | সেলটি রেকর্ড হবে (কোনো বিক্রি মুছবে না) + স্টক নেগেটিভ/ফ্ল্যাগড হয়ে `STOCK_OVERSELL` রিভিউ কিউতে যাবে | বাস্তবে কাস্টমার পণ্য নিয়ে টাকা দিয়ে গেছে; ওনার পরে স্টক অ্যাডজাস্ট করবেন |
| **রিসিট নম্বর সংঘর্ষ** | অফলাইনে প্রিন্ট হবে `OFF-D1-00042` (`PROVISIONAL / PENDING SYNC` ব্যাজ ও QR সহ); সিঙ্ক হলে মূল সার্ভার ইনভয়েস নম্বরের সাথে লিংক হবে | মূল সার্ভার সিকোয়েন্স কখনোই ভাঙা বা ডুপ্লিকেট হবে না |
| **অফলাইনে স্টাফ রিমুভ বা সাবস্ক্রিপশন এক্সপায়ার** | পুশ রিকোয়েস্ট `ACCESS_DENIED_RECOVERY` অবস্থায় আটকে যাবে; ওনারের অনুমোদন ছাড়া অটো-পোস্ট হবে না | সিকিউরিটি ও টেন্যান্ট কন্ট্রোল বজায় রাখা |
| **NBR / ভ্যাট রিসিট নীতিমালা** | অফলাইন রিসিটে স্পষ্টভাবে লেখা থাকবে এটি প্রোভিশনাল রিসিট, NBR/EFD ফিসক্যাল ইনভয়েস নয় | `AGENTS.md` কমপ্লায়েন্স রুল |

### ফেজ-১ স্কোপ বাউন্ডারি
- **অফলাইনে চালু থাকবে:** সাধারণ ক্যাশ সেল (Retail / Pharmacy basic / Grocery), বারকোড স্ক্যানিং, হোল্ড কার্ট, লোকাল সার্চ, সাইলেন্ট থার্মাল প্রিন্টিং ও অটো-সিঙ্ক।
- **শুরুতে অনলাইন-অনলি থাকবে:** রিফান্ড/ভয়েড, সিরিয়াল/IMEI প্রোডাক্ট, মাল্টি-ব্রাঞ্চ স্টক ট্রান্সফার, সাপ্লায়ার পারচেজ/AP, GL পিরিয়ড ক্লোজিং এবং পেমেন্ট গেটওয়ে ভেরিফায়েড সেটেলমেন্ট।

---

## ৬. Windows Desktop (Tauri v2) আর্কিটেকচার ও হার্ডওয়্যার পরিকল্পনা

রিপোর ভেতর নতুন ডিরেক্টরি: `desktop/` (মূল `web/` ও `src/` অপরিবর্তিত রেখে)।

### পাতলা Rust শেল (`desktop/src-tauri/`) — মাত্র ৪টি নেটিভ ব্রিজ
৯৫% লজিক ও ১০০% UI থাকবে আমাদের বিদ্যমান TypeScript (`web/`)-এ। Rust কোড থাকবে একদম ছোট ও অডিটেবল:
1. **`sqlite_vault`:** SQLite WAL ডেটাবেস (DPAPI-প্রটেক্টেড কী দিয়ে এনক্রিপ্টেড) ও অটো-ডেইলি লোকাল ব্যাকআপ (শেষ ৭ দিন `%LOCALAPPDATA%\OzzylBilling\backups\`-এ)।
2. **`escpos_printer`:** Windows-এর ইনস্টলড USB প্রিন্টার (Win32 `WritePrinter` RAW spooler), নেটওয়ার্ক প্রিন্টার (`TCP 9100`), Serial COM পোর্ট ও Bluetooth প্রিন্টারে **কোনো ব্রাউজার পপআপ ছাড়াই** ৫৮mm/৮০mm সাইলেন্ট ESC/POS প্রিন্ট এবং ক্যাশ ড্রয়ার কিক-ওপেন (`ESC p 0 25 250`)। বাংলা রিসিটের জন্য আপনার বিদ্যমান রাস্টার ইমেজ রেন্ডারিং (`web/receipt` → PNG/Bitmap → ESC/POS `GS v 0`) ব্যবহার করা হবে, যাতে বাংলা ফন্ট কখনো না ভাঙে।
3. **`device_identity`:** মেশিন-বাউন্ড `device_id`, DPAPI সিকিউর স্টোরেজ ও সিস্টেম ক্লক-ড্রিফট চেক।
4. **`updater_tray`:** ব্যাকগ্রাউন্ড সিঙ্ক স্ট্যাটাস দেখানোর জন্য সিস্টেম ট্রে আইকন ও কোড-সাইন্ড `tauri-plugin-updater`।

*(নোট: USB বারকোড স্ক্যানারগুলো Windows-এ HID কীবোর্ড হিসেবে কাজ করে, তাই আপনার বিদ্যমান `web/` স্ক্যানার লিসেনার কোনো পরিবর্তন ছাড়াই Tauri-তে কাজ করবে।)*

---

## ৭. ধাপে ধাপে বাস্তবায়ন রোডম্যাপ ও QA গেট

### ধাপ ১: ব্যাকএন্ড সিঙ্ক ইঞ্জিন ও কন্ট্রাক্ট (সব টেস্ট `pcare`-এ চলবে)
- `sql/351_off01_offline_devices_and_sync.sql` মাইগ্রেশন + RLS পলিসি।
- `src/offline/`-এ ডিভাইস রেজিস্ট্রেশন, সাইন্ড লিজ জেনারেটর, `pull` ও idempotent `push`/`recovery` রুট।
- PG18 ইন্টিগ্রেশন টেস্ট: ডুপ্লিকেট পুশ (Idempotency), `HASH_CONFLICT`, `PRICE_DRIFT`, `STOCK_OVERSELL`, রিমুভড স্টাফ, ক্রস-টেন্যান্ট আইসোলেশন।

### ধাপ ২: ফ্রন্টএন্ড সিঙ্ক অ্যাডাপ্টার (`web/offline/`)
- একটি কমন `OfflineStorageAdapter` ইন্টারফেস বানানো—যা Windows Tauri-তে নেটিভ SQLite, Android Capacitor-এ SQLite এবং সাধারণ ব্রাউজারে বিদ্যমান G15 ড্রাফট মোড ব্যবহার করবে।
- অফলাইন ইন্ডিকেটর, পেন্ডিং সিঙ্ক কাউন্টার, ম্যানুয়াল "Sync Now" বাটন ও ওনারের জন্য `Conflict Review` স্ক্রিন।

### ধাপ ৩: Tauri v2 Windows Desktop শেল (`desktop/`)
- `desktop/src-tauri/` সেটআপ, `web/` Vite বিল্ড সংযোগ, SQLite + DPAPI ব্রিজ, সাইলেন্ট ESC/POS থার্মাল প্রিন্টার ও NSIS `.exe` ইনস্টলার প্যাকেজিং।
- Windows 10/11 মেশিনে ফিজিক্যাল ৫৮mm/৮০mm প্রিন্টার, বারকোড স্ক্যানার এবং লোডশেডিং (হঠাৎ অ্যাপ ক্লোজ) রিকভারি টেস্ট।

---

## ৮. কাজ শুরুর আগে রিভিউ চেকলিস্ট (আপনার অনুমোদনের জন্য)

কোড শুরু করার আগে নিচের ৪টি বিষয় নিশ্চিত করুন:

1. **ফ্রেমওয়ার্ক অনুমোদন:** Windows অ্যাপের জন্য **Tauri v2** (একই React/Vite UI রিইউজ + পাতলা Rust শেল) চূড়ান্ত করব কি না?
2. **ফেজ-১ অফলাইন স্কোপ:** শুরুতে অফলাইনে শুধু **ক্যাশ সেল + হোল্ড কার্ট** (আর বাকি/ক্রেডিট ও রিফান্ড অনলাইন-অনলি) রাখব, নাকি কাস্টমার বাকি (Due) সেলও ফেজ-১-এই অফলাইনে চান?
3. **অফলাইন লিজ মেয়াদ:** নেট ছাড়া একটি কাউন্টার পিসি সর্বোচ্চ কতক্ষণ (যেমন **৭২ ঘণ্টা / ৩ দিন** নাকি **৭ দিন**) অফলাইনে বিক্রি করতে পারবে?
4. **প্রথম ধাপের শুরু:** অনুমোদন পেলে কি প্রথমে **ধাপ ১ (PostgreSQL 18 মাইগ্রেশন `351_` + Fastify অফলাইন সিঙ্ক API + পূর্ণাঙ্গ টেস্ট)** দিয়ে কাজ শুরু করব?
