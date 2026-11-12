# Agent 14 — G15 O1: Offline privacy, command custody and fail-closed UX threat model

**Date:** 2026-11-11 · **Status:** **Design/research only; runtime OFF; NO-GO implementation**.
**Source baseline:** `main@6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df`, with [G15/G16 ADR](G15-G16-FUTURE-OFFLINE-MULTIBRANCH-ADR-20261111-BN.md) and [independent review](G15-G16-A00-INDEPENDENT-REVIEW-AND-P2-GATES-20261111-BN.md). No server, UI, SQL, Android plugin or production change is authorized here.

## 1. Actual source boundary

| Surface | Existing / candidate behavior | Financial authority |
|---|---|---|
| Signed-in POS, `web/main.tsx` | `inFlight` is memory-scoped; same key/body retained in active session after an ambiguous network failure; `heldSales` is an in-memory draft. | Online `POST /api/shops/:shopId/bills` to existing Fastify/PostgreSQL transaction **only**. |
| Proposed Guest Invoice Maker P1 | On `task/global-invoice-maker-free-mvp-20261111` branch, `web/guest-invoice-store.ts` uses local IndexedDB + SHA-256 digest of explicit JSON backup. Provisional `LOCAL-` IDs. **Candidate branch evidence; not verified on main**. | Personal documents: no POS payment/stock/official invoice. SHA-256 detects casual corruption; it **does not** encrypt a backup or authenticate its creator. |
| Existing Android Capacitor | Shared React/Vite UI, platform-specific adapters; no separate Android financial engine. | Server performs identity, price/tax, money, stock, audit, idempotency. Native local storage is never trust authority. |
| Future G15 O2 | Narrow encrypted pending `CREATE_BILL` intent behind disabled feature flag, if A00 explicitly approves after O1. | No post, paid state, stock effect, official invoice no. or provider verification until online server-confirmed commit. |

**False-success invariant:** An offline receipt-looking document cannot use the canonical official POS invoice serial. The UI may show `LOCAL_DRAFT` / `PENDING_LOCAL`; it must not say "Paid", "Completed", "Stock deducted", "Verified payment", "Uploaded" or print the ordinary completed-sale receipt before receiving server confirmation. On unknown outcome it must NOT promise that checkout failed.

## 2. Data inventory, minimization and privilege separation

| Data | Sensitivity | Proposed offline rule |
|---|---|---|
| Customer name, mobile, contact/address; line-item details and negotiated price | Merchant/customer PII and commercially sensitive | Only strictly necessary intent fields; Android encrypted app-private store; avoid unbounded history and copies in app logs. Web financial-pending store OFF until independently reviewed encryption/key/XSS model. |
| `shopId`, future `branchId`, `actorId`, command UUID, timestamps | Correlation/metadata risk | Namespace by device+account+shop(+branch); minimize plaintext metadata. Inside authenticated envelope, bind these identities cryptographically as authenticated additional data (AAD); still revalidate on server. |
| Session cookies, passwords, refresh tokens, MFA or provider API credentials | Secrets | **Never in pending payload, IndexedDB or exported JSON**. Existing `ozzyl_session` remains HttpOnly/secure/sameSite subject to existing session policy. |
| Item quantities, product IDs, barcode, unit, discounts, tax confirmation | Financial intent | Advisory cached input, not authoritative availability or tax/discount; re-fetch policy online and explicitly review conflicts. |
| Recorded cash/mobile/bank note in an offline UI | Unverified operator statement | No ledger or provider settlement, no drawer cash event, no invoice payment until server commit. |
| Idempotency key and request hash | Replay deduplication linkage | Stable random key preserved through unknown outcomes; no secrets in logs; request-hash scope includes actor/shop/branch/command/version and canonical payload. |
| Device encryption keys | Highly sensitive key material | Android Keystore-managed non-exportable key, app-private ciphertext with authenticated encryption (e.g. AES-GCM subject to mobile review); never use a hardcoded key or store plaintext key with ciphertext. |

**Storage/ciphertext notes:** Under Android Keystore, keys can be hardware-backed on capable devices; software-backed environments have weaker guarantees. Keystore key extraction resistance does not prevent a compromised process from **using** authorized keys. Encrypting a queue protects some local read threats, not a rooted/XSS-compromised app or malicious server-side request. The final algorithm, IV/nonce uniqueness, authentication, key rotation and key-unavailable behavior require Android Agent 10/security review.

**Web restriction:** IndexedDB's same-origin isolation does not provide user-to-user isolation within a shared browser profile or confidentiality from a compromised origin; Web Crypto alone does not solve JavaScript/XSS key-access risk. Thus G15 web offline **financial** queue remains OFF in phase O1. Keep ordinary in-memory POS drafts or other independently approved Agent 06 hold-cart functionality separate; never use Guest Maker DB as an auth-scoped POS queue.

## 3. Threat register (STRIDE-inspired)

| ID | Threat / example | Security control | Failing test expected |
|---|---|---|---|
| O1-T01 | Spoofed `actorId`, `shopId` or `branchId` inside queued JSON | Authenticated server session, transaction-local shop tenancy, current grant checks; client IDs are hints only | Cross-tenant/branch payload rejected; zero writes |
| O1-T02 | Attacker edits price/stock/currency/tax in local queue | AEAD on device; server exact money, product existence, current policy, request hash; user re-review | Changed payload fails integrity or online validation |
| O1-T03 | Lost server ACK after committed bill, then client retries | Persist same key/body; read-only status resolution for uncertain outcome; one invoice/payment/stock/audit effect | Reconnect 1/10/100 retries => one effect |
| O1-T04 | Session expired or membership revoked while device offline | No offline auth lease; fresh session + current shop/branch membership and subscription before any write | Fail closed; never treat HTTP rejection as proof earlier commit absent |
| O1-T05 | Shared Android phone / another account logs in | Account-scoped encrypted namespace, previous queue locked; no cross-user listing, status or auto-submission | New account cannot read or sync old PII |
| O1-T06 | Browser XSS/script reads IndexedDB or uses stored CryptoKey | Default web financial queue OFF, CSP/DOM XSS/code audit if proposed later | Script can access no persisted POS financial queue |
| O1-T07 | Android logs, crash snapshots, PDF, backup or exported files leak PII | Structured log redaction, no automatic export/Android backup of sensitive ciphertext+keys, no public storage | Static + device privacy audit finds no payload in logs/external storage |
| O1-T08 | Device storage eviction/OS kill before pending intent is durable | Explicit durable-write acknowledgement, quota/space errors shown; pending ≠ successful transaction | Kill/restart preserves or visibly reports lost local draft; no false paid state |
| O1-T09 | Keystore invalidation after biometric reset, reinstall or restore | Fail closed with recovery UX, no key export, loss policy documented; A00 approve retention | No plaintext fallback; operator sees inaccessible draft |
| O1-T10 | Retry runs silently after connectivity resumes / wrong shop selected | Explicit authenticated foreground review/confirm; server requires current same actor/branch authorization | No silent post from OS network callback |
| O1-T11 | Unsupported app version posts old command format | Versioned allowlist, forward-compat server negotiation, fail closed | Invalid schema/version not converted silently |
| O1-T12 | Clock rollback, fake TTL or manipulated offline date | Server receives canonical date/timestamps; local TTL is cleanup, never entitlement | Expired subscription cannot post by device clock change |
| O1-T13 | Payment method recorded as verified provider settlement | Provider-verified settlement only via Agent 08 reconciled evidence; offline labels explicit | No VERIFIED payment or cash balance source from local note |
| O1-T14 | Queue purged on logout while prior commit is uncertain | Local plaintext access removed/locked but keep non-sensitive recovery correlation per approved retention; owner-assisted lookup | No duplicate checkout; previous actor can resolve under fresh authorization |
| O1-T15 | Compromised/poisoned imported Guest JSON becomes POS bill | No automatic Guest→POS conversion; user-initiated preview + full online validation if later authorized | No direct guest document to financial endpoint |
| O1-T16 | Duplicate tabs/devices race to submit same intent | Server unique idempotency, actor/shop/action scope, transaction locks | Exactly one financial effect, deterministic replay/mismatch |

## 4. Proposed future lifecycle — no automation without explicit user action

```mermaid
stateDiagram-v2
  [*] --> LOCAL_DRAFT
  LOCAL_DRAFT --> PENDING_LOCAL: encrypted save completed
  PENDING_LOCAL --> NEEDS_REVIEW: expired policy or conflict
  PENDING_LOCAL --> SUBMITTING: online and explicit Confirm
  SUBMITTING --> SERVER_CONFIRMED: committed ACK and real invoice ID
  SUBMITTING --> OUTCOME_UNKNOWN: network timeout or uncertain response
  SUBMITTING --> REJECTED: definitive server rejection
  OUTCOME_UNKNOWN --> SUBMITTING: same key and same payload after fresh auth
  OUTCOME_UNKNOWN --> NEEDS_REVIEW: cannot resolve under current authorization
  NEEDS_REVIEW --> PENDING_LOCAL: only after prior intent proven not committed or definitively rejected
  REJECTED --> LOCAL_DRAFT: edited draft, never same mutation key with changed body
```

**No unsafe restart:** When prior commit status cannot be established, keep the original intent in HOLD/OUTCOME_UNKNOWN; no new financial idempotency key or duplicate checkout for the same sale. If the actor loses access, an authorized OWNER must reconcile against server records before any replacement sale.

**Key correctness rule:** On an uncertain outcome, editing amount or changing branch is **not** a valid retry. Resolve original key/hash first; if truly not posted or definitively rejected, a new operator-authorized action can get a new key. An expired/unauthorized actor must not be given an enumeration-capable result lookup; provide owner-assisted reconciliation instead of a blind duplicate submission.

**Price nuance:** V1 permits negotiated/manual `unitPriceMinor`. A catalog list-price change alone is not proof that the operator's negotiated price is invalid; conflict handling must distinguish legitimate bargaining from owner-controlled current discount/tax policy. This belongs to A00 Billing contract.

**Suggested in-app copy (not implemented):** "অফলাইনে খসড়া সংরক্ষিত। বিক্রি বা পেমেন্ট সম্পন্ন হয়নি।" / "সার্ভারের উত্তর নিশ্চিত নয়। একই লেনদেন যাচাই না করে আরেকটি বিল দেবেন না।" / "বর্তমান মূল্য, স্টক ও অনুমতি আবার যাচাই করুন।"

## 5. Android key and backup decision log

1. **Preferred pilot scope:** Android only, test devices first; server unchanged until O2 authorized. Store ciphertext in app-private storage; keys in Android Keystore, with authenticated encryption and context binding. No raw key or credentials in JS-visible storage. Java/Kotlin/native plugin needed only for encryption/storage bridge, not stock or checkout computation.
2. **Key lifecycle:** Generate per-installation/store key; rotation strategy requires versioned envelope, old-version read/rewrap and atomic replacement. Hardware-backed availability checked, not assumed. Key invalidation and database corruption must fail closed, never return plaintext.
3. **OS backup / migration:** Android auto-backup/restore of ciphertext may not restore non-exportable Keystore keys. Explicitly exclude financial command storage from unreviewed Android backups and cloud sync; define local-only draft-loss warnings and export policy. Do not promise cross-device pending intent recovery.
4. **Purge/retention:** Proposed 7-day pending-intent TTL (needs owner/privacy approval), per-device item/byte caps and auto-redaction. An unresolved `OUTCOME_UNKNOWN` may require a **non-PII** correlation tombstone longer than the local PII retention under approved privacy policy; it cannot be used as payment evidence.
5. **Android log/share/file handling:** Crash and telemetry never send decrypted payload/keys, no external-storage unencrypted export, no implicit PDF generation or print from pending intent, Android file chooser/Share only for confirmed receipts or distinct user-approved non-POS guest documents.
6. **Physical device tests required:** Android 13–current supported range per existing project policy; process kill, network flap, screen lock, biometric reset, key unavailable, storage full, app upgrade, logout/switch tenant, rooted-device threat assumptions, reinstall and backup restore. Emulator is insufficient to certify hardware Keystore guarantees.

## 6. Official security references, evidence and limits

- [Android Developers — Android Keystore system](https://developer.android.com/privacy-and-security/keystore): keys may be non-exportable, hardware-backed when supported, with usage restrictions; this is not remote authorization.
- [OWASP MASVS-STORAGE](https://mas.owasp.org/MASVS/05-MASVS-STORAGE/): protect sensitive local data and incidental leaks.
- [OWASP MASWE-0003](https://mas.owasp.org/MASWE/MASVS-STORAGE/MASWE-0003/): avoid storing cryptographic keys outside platform keystore.
- [OWASP HTML5 Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html): client-side storage/IndexedDB secrets and XSS risks.
- [MDN IndexedDB basics](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Basic_Terminology) and [Storage quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria): origin-scoped local storage and best-effort eviction semantics.

These sources describe platform security characteristics; they are **not** evidence that the current Ozzyl Android app has implemented encrypted pending commands or passed OWASP certification.

## 7. O1 acceptance / GO criteria (all FUTURE; not executed)

- **O1-G1** — A00 and Security approve specific Android encryption API, data classification, logs, retention, backup exclusion and device-loss policy.
- **O1-G2** — Agent 03 confirms Guest local documents remain separate; Agent 06 confirms hold-cart storage/ownership, with no hidden second financial queue.
- **O1-G3** — Agent 10 confirms Keystore-backed native adapter interfaces, lifecycle/key invalidation and test devices. No native code required for this design phase.
- **O1-G4** — A00 Billing defines official server idempotency replay/unknown-commit read-only reconciliation semantics and legal price/discount/tax conflict rules.
- **O1-G5** — A00/Agent 08 confirm offline cash notes do not count as cash drawer, payment settlement, revenue or verified provider records.
- **O1-G6** — Future tests demonstrate fail-closed behavior for all O1-T01–T16 plus no local/customer PII leakage on shared devices.
- **O1-G7** — Capacity and restore owners approve per-device limits, storage failure UX, zero new queue infrastructure, and recovery/failback.
- **O1-G8** — A00 explicit O2 implementation approval after O1 review; keep web offline financial queue OFF until separate browser threat-model acceptance.

**Current evidence/status:** Source and official reference review only; no device encryption implementation, no local/browser/Android/PG QA, no production feature flag, no migration, no release. **GO = pending A00.**
