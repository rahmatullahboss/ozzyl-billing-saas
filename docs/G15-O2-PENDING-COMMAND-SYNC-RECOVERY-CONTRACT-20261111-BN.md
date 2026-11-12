# Agent 14 — G15 O2 Offline POS Pending Command & Unknown-Commit Recovery Contract

**Status:** PROPOSED P2 PROTOCOL / **NO-GO** code, native app, server endpoint, migration or production activation. **Date:** 2026-11-11.
**Main inspected:** 6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df. **Task branch:** task/g15-g16-architecture-design-20261111.
**Related:** [G15/G16 ADR](G15-G16-FUTURE-OFFLINE-MULTIBRANCH-ADR-20261111-BN.md) · [O1 Privacy threat model](G15-O1-OFFLINE-PRIVACY-THREAT-MODEL-20261111-BN.md) · [B1 Branch grants](G16-B1-BRANCH-IDENTITY-AUTHORIZATION-SECURITY-DESIGN-20261111-BN.md) · [Independent source review](G15-G16-A00-INDEPENDENT-REVIEW-AND-P2-GATES-20261111-BN.md).

## 1. Reuse the current server financial authority exactly once

Current main has a normal online Fastify route POST /api/shops/:shopId/bills in src/app.ts and an active-session React inFlight key in web/main.tsx. The server transaction creates invoice, invoice lines, stock movements, payments/cash events, audit, and stored idempotency response atomically. The idempotency action today is scoped to the **actual actor ID** (post_bill_<actorId>) and the hash is calculated from the parsed/computed bill request, not from a random client-supplied JSON checksum. Existing GET bill/receipt routes require authenticated shop access.

**Hard compatibility rule:** The future Android pending envelope is local custody metadata, **not** a replacement billing backend. Future sync must call the existing bill engine (or a thin audited adapter to it) under a freshly authenticated same-shop actor. Any branch field, durable device ID, schema revision, status lookup or hash canonicalization that would change current idempotency semantics requires separate A00 design and regression approval. This document does **not** claim the existing route currently accepts offline envelopes or branch IDs.

## 2. V0 proposal: narrow pending-intent envelope, not an offline receipt

Illustrative application-level shape, **not a published API or runnable schema**:

~~~json
{
  "envelopeVersion": 1,
  "commandType": "CREATE_BILL",
  "localCommandId": "uuid-v4",
  "shopIdHint": "uuid",
  "actorIdHint": "uuid",
  "branchIdHint": null,
  "idempotencyKey": "stable-random-16-to-100-char-token",
  "createdAtDevice": "client-clock-advisory",
  "payloadFormat": "EXISTING_BILL_POST_V1",
  "billBody": {
    "customer": "existing-bill-customer-object-or-null",
    "lines": "existing-bill-lines-with-product-id-where-applicable",
    "payments": "existing-supported-methods-and-minor-amounts",
    "discount": "existing-discount-shape-when-applicable"
  },
  "canonicalRequestDigest": "server-compatible-sha256-of-exact-on-wire-request",
  "localState": "PENDING_LOCAL"
}
~~~

This is a **type outline**: the strings describing billBody members stand for current Zod-validated shapes, not literal acceptable payload values. Future implementation must pin the exact request bytes/normalized fields and the server's canonical algorithm with golden fixtures. Avoid adding unvalidated new fields to the existing strict request. Never store session cookie, bearer credential, password or payment provider secret in the envelope. Store encrypted payload on Android only after O1 approval; no web financial pending persistence in O2 pilot.

**Immutable submission identity:** (actual authenticated shop, actual actor, server action name, stable idempotency key, canonical request body). Client hints cannot alter identity, permissions or DB tenant. One localCommandId can map to one logical financial attempt only; an identical server key with a changed amount, discount, customer or branch is forbidden. Never reuse an idempotency key for a replacement command.

**Initial O2 pilot scope** (if later authorized): **Android-only**, manually reviewed standard full-paid CREATE_BILL intent, single verified shop/location, no branch-enabled transfer, no partial credit/delivery, refund, void, stock correction, supplier payment, provider-settlement claim, coupon redemption or cash-out while offline. Even a cash method noted offline is an uncommitted request, not a cash drawer entry or provider-verified settlement. Barcode scanning/cart editing may continue, but no posted invoice/official receipt number can exist locally.

## 3. State machine and visible status vocabulary

| State | Persisted? | Meaning / allowed action | Forbidden behavior |
|---|---|---|---|
| LOCAL_DRAFT | Optional encrypted app-private | Operator edits intent; no submission attempt | Show paid, settled, posted or stock-deducted |
| PENDING_LOCAL | Encrypted durable save ACK | Client has saved an intent, not a sale; operator may review | Implicit auto-submit / assign official invoice |
| SUBMITTING | Durable write-ahead of same key/body | One foreground authenticated attempt to canonical server route | Change payload mid-flight |
| SERVER_CONFIRMED | Server ACK or authorized corroborated durable invoice record | Only then show actual server invoice ID/status; printable server receipt | Claim provider verification without actual provider evidence |
| OUTCOME_UNKNOWN | Timeout, connection loss, abort after request may have reached server | Freeze same key/body; status/reconcile with fresh auth; show ambiguous UX | Declare failed, create new key/sale, clear linkage or retry changed body |
| REJECTED | Definitive negative outcome scoped to **specific proven attempt**, with no simultaneous unresolved prior attempt | Show reason; preserve audit/tombstone; edited replacement only after confirming no earlier commit | Treat auth expiration as evidence no earlier commit |
| NEEDS_REVIEW | Stale policy, changed product/price/stock, missing authorization, unsupported version | Ask operator to revalidate after unresolved prior attempt is reconciled | Silent price rewrite, forced commit or guessed branch |
| ACCESS_DENIED_RECOVERY | Actor revoked/expired and original outcome unknown | Keep non-PII correlation; owner-assisted private reconciliation | Disclose previous customer PII to another actor, claim uncommitted |
| LOCAL_DATA_UNAVAILABLE | Key invalidated, storage corrupt, OS eviction | Fail closed; disclose draft loss possibility and recovery paths | Rebuild guessed body/amount and auto-post |

**Offline UI suggested copy:** "অফলাইনে বিক্রির খসড়া সংরক্ষিত—এখনও বিল, টাকা বা স্টক আপডেট হয়নি।"
**Unknown server status:** "সার্ভার লেনদেন সম্পন্ন করেছে কি না নিশ্চিত নয়। যাচাই না হওয়া পর্যন্ত একই বিক্রি আবার করবেন না।"

**Never retry on authorization denial** without fresh credentials, permission and explicit operator action. A 409 IDENTITY_MISMATCH requires investigation, never an automatic key reset. A logged-in but expired subscription may be blocked before existing idempotency replay: that means *access denied*, NOT proof of failed original POST.

## 4. Proposed restricted read-only recovery interface (not implemented)

The default existing bill/receipt GET endpoints are not a safe universal recovery contract because the client may not know invoice ID after a lost ACK. A00 must decide whether to add a **narrowly authenticated, actor-scoped** resolution endpoint or owner-only recovery service. Proposed semantics:

**Input (future):** shop path context + idempotency key + intended action / local command ID + canonical request digest, with authenticated actor determined server-side. Never expose an arbitrary actorId selector for cashier lookup; require current membership and field-level scope authorization. Rate limit; time-bound lookup; audit access; no raw request body in error/log.

| Server response class | Meaning | Safe client transition |
|---|---|---|
| CONFIRMED | Authoritatively verified original committed transaction and scoped invoice reference | SERVER_CONFIRMED, then ordinary receipt permission check |
| HASH_CONFLICT | Key exists with different server request digest | NEEDS_REVIEW / support, no new post |
| PENDING_REVIEW | In-flight/recovery state cannot yet be proved committed or rejected | OUTCOME_UNKNOWN |
| UNRESOLVED_NOT_FOUND | No authoritative matching retained record; could be missing/expired/never arrived | Remain OUTCOME_UNKNOWN; **not** permission to duplicate |
| ACCESS_DENIED | Session, membership or branch authorization denied | ACCESS_DENIED_RECOVERY, owner-assisted reconciliation |
| REJECTED_PROVEN | A specifically evidenced prior failed attempt, with no unresolved competing attempt, is conclusive | REJECTED; new revised command only after user review |

**Consistency requirement:** A read-only lookup with no result is **not** an atomic guarantee that a delayed original POST cannot still commit. To convert UNKNOWN into definitively SAFE_TO_RETRY_NEW_KEY, a future server fence/tombstone protocol must prove the original key cannot still commit, including lock-order race and retention horizon. Otherwise preserve UNKNOWN and require owner investigation. Do not claim a negative lookup alone certifies non-commit.

**Retention:** no evidence of the current idempotency-key retention guarantee was established from source inspection. A future TTL (7 days was a planning **proposal**, not existing policy) cannot safely purge unresolved transaction identity without a non-PII, server-authored terminal tombstone/fence and approved financial record retention. Never purge authoritative financial idempotency evidence on the strength of a device-side clock or local cleanup timer.

## 5. Validation/replay algorithm (future contract; no code)

1. Locally save encrypted exact intended body and stable random idempotency key **durably**, then show PENDING_LOCAL. O1 controls enforce actor/shop-specific access; on logout/switch shop no silent submit.
2. On explicit foreground user action and live HTTPS, obtain fresh session; verify current shop membership and subscription, future branch grant, supported client envelope version and online product/stock/discount/tax. Show conflicts for operator review; **never** mutate the already-submitted body while preserving the same key.
3. Atomically mark SUBMITTING with original body/key before network call. Invoke canonical server endpoint. Server performs normal exact money, product, tax and authorization validation, creates all effects or rolls back completely.
4. If server ACK includes committed bill ID, mark SERVER_CONFIRMED and fetch server receipt. If authoritative ACK omitted/lost, set OUTCOME_UNKNOWN even if network says "failed"; do not create new invoice number.
5. Under fresh authorization, use the narrowly defined read-only resolution path; if not yet authorized/implemented, re-submit **exact same original body/key** only under current access and a reviewed idempotency retention guarantee. Do not use blind re-POST after key expiry.
6. If original intent is definitively rejected/not committed, operator may edit an ordinary draft and choose a **new** command ID/key. If cannot prove original status, remain OUTCOME_UNKNOWN and escalate to owner.
7. When status is confirmed, purge local sensitive command body according to O1 data policy, retain only a permissible non-PII receipt/status correlation. No guest document is converted automatically into a financial invoice.

**Negotiated price nuance:** V1 checkout intentionally permits cashier-entered unit price and bargaining. A current catalog price change is a **review hint**, not automatic proof the agreed manual price is invalid. Owner-approved discount and tax authority remains server-side.

## 6. Test and integration burden — all FUTURE / NOT RUN

| Case | Fault injection / requirement | Required result |
|---|---|---|
| O2-T01 | Save pending body then Android process kill/restart | Encrypted exact body/key reopens or fails closed; no implicit bill |
| O2-T02 | Server COMMIT succeeds but HTTP ACK intentionally dropped | One invoice/payment/cash/stock/audit effect; recovered ID, no second key |
| O2-T03 | 100 concurrent identical submissions from same/other device | One canonical committed effect, deterministic replay for same actor/key/body |
| O2-T04 | Same key, changed amount/customer/payment or branch hint | Rejected as mismatch; never silently rewrite prior commit |
| O2-T05 | Session expires immediately after first request | Unknown preserved; new auth can read own authorized status; no duplicate |
| O2-T06 | Shop membership or future branch grant revoked mid-flight | Current permission/revocation fence enforced; unknown not misclassified |
| O2-T07 | Read-only status returns no row but old POST still in-flight | New-key submission **blocked**; terminal fence design tested |
| O2-T08 | Product disabled / stock depleted after offline draft | Exact server reject or operator review; no stock-negative posting |
| O2-T09 | Negotiated manual price differs from changed list price | Correct owner/manual-price policy; no automatic arbitrary override |
| O2-T10 | Offline payment method CASH/MOBILE/BANK | No collection/drawer/provider settlement before server confirmed |
| O2-T11 | Server response and receipt fetch fails after posting | Invoice remains committed; receipt fetch can retry without POST |
| O2-T12 | Android account/shop switch or device theft | No cross-actor pending body reads, no auto-submit, no log secrets |
| O2-T13 | Keystore invalidation / encrypted DB corruption | LOCAL_DATA_UNAVAILABLE, no plaintext fallback or fake success |
| O2-T14 | Old app/schema version submits unknown command | Explicit unsupported version; no silent conversion |
| O2-T15 | Invalid tax quote, coupon/discount expiry | Fail closed; reviewed new request requires proof prior not posted |
| O2-T16 | Two tabs/devices accidentally use same local ID but different keys | Client/server mapping rejects ambiguity; do not treat as same attempt |
| O2-T17 | Idempotency retention expiry plus delayed old POST | No duplicate; durable tombstone/fence or remain unresolved |
| O2-T18 | Adversarial cross-tenant/other-actor recovery request | 403/404 with no PII leakage or enumerable key oracle |

**Ownership:** A00 Billing/Finance for existing route/idempotency and any read-only recovery; Agent 06 for hold-cart lifecycle, Agent 10 for Android crypto/OS lifecycle, Agent 05 for inventory and stock, Agent 08 for payment distinctions, Agent 13 for DB migration/recovery, Agent 14 design review. **Release authority remains A00**. Existing business logic and invoice engine stay untouched until explicit GO.

**Current validation:** GitHub source review and docs only. No Android key, new API, SQL, migrations, local PostgreSQL, browser/device E2E, CI or production changes. **P2 HOLD.**
