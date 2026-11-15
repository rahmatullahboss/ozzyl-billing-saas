# G15 Safe Offline Draft & Sync — A00 handoff (2026-11-15)

**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Task branch:** `task/g15-safe-offline-sync-20261115`
**Starting source:** `origin/main@31d8e757a5f545039977db9cd517b646f4298dfc`
**Gate:** **SOURCE-ONLY / OFF / NOT MERGED / NOT DEPLOYED.**

## Reused authorities and hard boundaries

- Existing `src/commerce/held-cart-contract.ts`, `web/commerce/durable-held-cart-client.ts` and `web/commerce/durable-held-cart-session.ts` provide G12 draft editor, CAS server revision, authenticated same-shop/actor scope, authoritative restore-review, and no financial state.
- G15 historical contracts `docs/G15-G16-FUTURE-OFFLINE-MULTIBRANCH-ADR-20261111-BN.md`, `docs/G15-O1-OFFLINE-PRIVACY-THREAT-MODEL-20261111-BN.md` and `docs/G15-O2-PENDING-COMMAND-SYNC-RECOVERY-CONTRACT-20261111-BN.md` distinguish stored local drafts, secured Android financial intents, UNKNOWN server outcome, financial idempotency and genuine invoice confirmation.
- One React/Vite app within Capacitor; no second Android app, bill engine, database, checkout, payment, stock writer, route, migration, or background sync.
- `src/app.ts` POST `/bills` and authoritative financial DB transaction are completely untouched. `G15DraftSyncCoordinator` can **only** issue a `G12 held-carts POST` to save a **DRAFT_ONLY** server Hold; it does not accept a financial commit callback.
- A00 is the sole owner of authentication integration, canonical posted checkout API, contested Web billing UI, and all production activation.

## Implementation files / ownership

| File | Purpose |
| --- | --- |
| `web/commerce/g15-offline-store.ts` | IndexedDB nonfinancial cache/draft, scope, operation UUID, revision CAS, atomic discard guard; memory-only customer hints |
| `web/commerce/g15-draft-sync.ts` | Foreground fresh identity and product review, price/stock conflicts, supervised G12 Hold upload, unknown-status read-only resolution, digest/id protection |
| `web/commerce/G15OfflineDraftPanel.tsx` + CSS | Disabled-by-default reusable Web/Android React UI: UNSYNCED, REVIEW_REQUIRED, SYNC_OUTCOME_UNKNOWN, FAILED, CONFIRMED_SERVER_DRAFT; explicit price and Hold acknowledgement |
| `tests/g15-offline-sync.test.ts` | 19 functional and security-negative tests |
| `tests/g15-offline-concurrency.test.ts` | 8 race, session-revocation, stale-discard, capacity and duplicate tests |
| `scripts/verify-g15-browser-idb.mjs` | Actual local Chromium IndexedDB offline/reload/namespace/CAS/PII smoke (6 checks) |
| `scripts/verify-g15-panel-privacy.mjs` | Actual local Chromium React actor/shop switch, review clearing, A→B→A stale action and mismatched list rejection (6 checks) |

**Privacy:** Offline persisted cart contains item row UUID, product UUID, unit and quantity only. Catalog contains advisory product IDs/names/current prices and stock. No customer name, phone, provider reference, session token, recorded cash/bank/mobile payment, negotiated prices, invoice, delivery or stock movements are queued. Customer search hints are memory-only, short-lived and wiped on identity change. Browser IndexedDB **is not encrypted safe storage for financial or sensitive drafts**. Android WebView shares the same restrictions; no native Keystore-backed sensitive storage is being falsely claimed.

**Staleness:** product cache label becomes stale after 10 minutes; local draft's 7-day age blocks review. These client times do not confer authorization or server transaction status. Product price can be changed legitimately by bargaining in the actual checkout; G15 never asserts that its advisory list-price quote establishes financial eligibility.

## Recovery semantics

1. User saves a local nonfinancial draft. No internet or session is needed for local edit.
2. On reconnect no request is sent automatically. Explicitly opening review requires fresh authenticated actor/shop and server-retrieved product identity, price, available stock, and active flag.
3. Before a G12 draft save, require operator acknowledgement and price-change review; display fresh unit prices. The local operation UUID is reused as the G12 draft UUID.
4. Atomically mark `SYNC_OUTCOME_UNKNOWN` and persist hash of the exact G12 editor **before** the POST. Lost HTTP ACK / unauthorized status cannot be treated as a rejected sale.
5. Reconcile by authorized `GET /held-carts/:id`; validate actor, shop, strict DRAFT_ONLY status, and original digest. If missing/denied, preserve UNKNOWN and its original ID. **Do not replay a guessed body, generate a new key or post a bill.**
6. Per-tab and cross-tab revision CAS prevents stale edits. Atomic conditional discard prevents deleting a draft after another tab marks its operation outcome UNKNOWN. Confirmed server Hold may have **only its local copy** explicitly cleared, never the actual G12 server record; unresolved drafts are immutable.

## QA evidence (local-only; no live services)

- `node --import tsx --test tests/g15-offline-sync.test.ts tests/g15-offline-concurrency.test.ts` — **27/27 PASS**.
- `node scripts/verify-g15-browser-idb.mjs` — **6/6 PASS** in locally installed system Chrome. Browser QA bundle is isolated from the production app.
- `node scripts/verify-g15-panel-privacy.mjs` — **6/6 PASS** real local Chrome React account switch/review clear/late response/mismatched owner isolation.
- `node --import tsx --test tests/agent06-durable-held-cart-client.test.ts tests/agent06-held-cart-contract.test.ts tests/agent06-commerce-preflight.test.ts tests/agent06-held-cart-routes-mock.test.ts` — **40/40 PASS**.
- `npm run typecheck` — **PASS**.
- `npm run build` — **PASS** (preexisting chunk-size/annotation warnings, no failures).
- Independent read-only Codex review pass 1 found **P1** atomic discard race and **P2** missing fresh price display; both fixed with conditional atomic deletion and showing current unit prices. Pass 2 found **P1** fallback editor accepting incomplete/out-of-range prices; hard-blocked using `EDITOR_INVALID`. Pass 3 found **P2** draft capacity overflow and concurrent-list missing record; fixed with transactional max-100 drafts and missing-row tolerance. Pass 4 found **P2 OPEN**: interrupted pre-send G12 Hold may remain `SYNC_OUTCOME_UNKNOWN` after server GET 404. This is **intentionally fail-closed** because the authoritative GET-not-found does not fence a delayed POST, and exact safe replay after process death is not proven. A00 must approve the replay/terminal-fence or owner-assisted reconciliation API before release. This is NOT a zero-findings review. Exact committed SHA review then found **P2** stale React panel state on session/shop switch: fixed with mandatory authenticated `identity` prop, scope-tagged drafts/review, render-time cross-account concealment, and real Chromium regression. A00 must pass the correct identity and bind the coordinator on every session change. Next exact-SHA review found **P1** A→B→A stale async action could copy B's list into A's scope. Fixed using synchronous session-generation fencing, scope verification of every loaded draft, and action/refresh cancellation after session switch; Chromium regression expanded to 6 checks.

## A00 mandatory gates before any activation

1. **UI binding:** Audit/apply `G15OfflineDraftPanel` to existing `BillingWorkspace` behind owner-approved OFF-by-default flag, passing the current authenticated `identity` prop and binding the coordinator on each shop/actor change. Do not introduce a parallel billing page. Status is currently integration-ready but not mounted.
2. **Session binding:** Plug `currentIdentity` into real authorized session/membership and subscription; `loadProducts` must fetch the authoritative exact selected product IDs and return authoritative available stock. Never trust local hints or selected shop IDs for server authorization.
3. **G12 activation:** Confirm independently approved G12 migration/route/RLS/cashier ownership; only then allow the G15 draft-to-G12 Hold path, still not sale.
4. **Unknown G12 recovery open P2:** Define an authenticated terminal server fence/tombstone or provably idempotent same-ID, same-editor replay after process death. Until then, 404 stays UNKNOWN, source branch stays OFF, and unresolved local records cannot be silently cleared. **Actual financial commit:** Retain existing online-only canonical invoice engine. A00 must design and independently verify typed idempotent, authenticated financial commit and read-only unknown-commit resolution before **any** offline financial command policy is proposed. There is no financial POST in G15 code.
5. **Sensitive Android O2:** Android Agent10 + Security review Android Keystore AEAD, app-private encrypted queue, device loss, biometric reset, backup exclusions, key invalidation, revoked access, process kill and actual Android 13+ hardware tests. The source-only browser ID cache **must not** be represented as such a queue.
6. **Security/release:** Two-shop/cashier RLS, actual PG18 concurrent held-cart/financial and lost-ACK replay, full authenticated Chromium checkout UAT, Android device UAT, independent review, backup/restore, A00 exact SHA acceptance, rollback path. Never activate G15 from this task branch alone.

**Rollout:** No GitHub PR, no main merge, no production deploy, no server schema migration, no platform financial activation and no APK/AAB publication by this task.
