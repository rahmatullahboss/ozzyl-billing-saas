# A01 Stage 3 — সীমিত tracked return: fixture repair ও blocked native acceptance

**তারিখ:** 2026-11-07 UTC। **Verdict: P0 NO-GO / native acceptance BLOCKED।**

বর্তমান source/SQL candidate ও আগের uncommitted কাজ অক্ষত আছে। Task branch
`feat/lean-refund-backend-a01-20261107`; frozen HEAD/BASE_SHA
`f17489111bd7ba2b6af21d7f476b05eb2b152ae1`। Read-only local `main` ও
`origin/main` ref দুটোই `cd79b2c2e7ea36bcb5c1f8174f6fe7815c151de0` পাওয়া গেছে;
remote fetch হয়নি, তাই এটি fresh remote observation নয়। A00 contract-এর পুরোনো
baseline `a82e46f` এবং বর্তমান task HEAD এক নয়। নতুন result commit **তৈরি হয়নি**:
ব্যবহারকারীর test-pass gate native DB/restore ও full suite-এ পূরণ হয়নি।
Merge/push/deploy/PR হয়নি; production বা shared application database-এ কোনো
সফল connection/write হয়নি।

## কাজ ও বর্তমান আচরণ

- পূর্বের `025_tracked_order_returns.sql`, return repository/route/schema,
  report/CSV changes ও test candidate সংরক্ষিত। Ordinary refund repository,
  normal checkout, `web/`, `shared/` ও historical SQL পরিবর্তন করা হয়নি।
- Concurrency fixture-এ `order-stock:lock-lines` handler বজায় রেখে এখন line
  snapshot পড়ার আগে reservation-column lock নেওয়ার assertion এবং transaction
  শেষে fixture lock cleanup আছে। পূর্বের দুই fixture failure-এর সংশ্লিষ্ট
  file এখন **3 PASS / 0 FAIL**। এটি serialized fake; PostgreSQL race proof নয়।
- Actual stock lock/conditional decrement/release ও sorted product locks অক্ষত।
  Candidate lock repair হলো mutable `reserved_pieces` column-এ no-op UPDATE,
  তারপর original snapshot SELECT; unrestricted invoice-line UPDATE grant নেই।
  এটি original PG 42501 defect-এর **native-অযাচাইকৃত** candidate repair।
  PostgreSQL-এর [locking privilege documentation](https://www.postgresql.org/docs/18/sql-select.html)
  যাচাই করা হয়েছে; documentation native regression-এর বিকল্প নয়।
- Return posting এখন `PENDING`/`READY` stage ছাড়া fail-closed: `POSTED` status
  কিন্তু `CANCELLED`/`FULFILLED` stage-এর অসংগত memo-ও টাকা/স্টক write-এর আগে
  প্রত্যাখ্যাত। নতুন guard tests-এর **19 PASS**: partial-paid/delivered,
  service/empty lines, payment/discount/history mismatch, overrefund/overcredit,
  closed/ordinary invoice, membership/entitlement এবং unsafe money।
- Native test-এর disposable guard এখন দুই URL-এর host/port/database/user মেলায়।
  Cashier ordinary refund policy ON থাকলেও tracked return নিষেধ, ordinary
  refund/cancel bypass, immutable line/payment snapshots, once-only
  return/refund/audit, app role flags, FORCE RLS, append-only grants,
  return-vs-handover ও reservation-release-vs-normal-checkout race assertions
  যোগ হয়েছে। **এগুলোর native execution হয়নি।**
- Local retail restore fingerprint manifest-এ customers, handovers/lines,
  return parent/lines ও schema ledger যোগ হয়েছে: **28 fingerprint tables,
  22 tenant/RLS tables**। Static SQL-name/duplicate consistency PASS;
  restore execution বা production recovery certification নয়। Existing restore
  runner এখনো Docker-নির্ভর; native restored-copy migrate-twice gate পূরণ হয়নি।

## API ও A02 coordination

Binding A00 decision read-only পড়া হয়েছে:
`/data/pos/ozzyl-billing-golive-a00-20261107/docs/production-readiness-20261107/qa/A00-REFUND-CONTRACT-DECISION-BN.md`।
A02 worktree-এর `web/order-delivery-api.ts` ও refund dialog read-only মিলিয়ে
endpoint/body/response মিলেছে; অন্য worktree-তে কোনো edit/message পাঠানো হয়নি।

OWNER-only `POST /api/shops/:shopId/orders/:invoiceId/returns`, existing
16–100-character `Idempotency-Key`। বর্তমান body অপরিবর্তিত:

```json
{
  "confirmed": true,
  "scope": "FULL_UNDELIVERED",
  "reason": "Customer cancelled before any handover",
  "expectedCreditMinor": 9000,
  "refundAmountMinor": 9000,
  "method": "MANUAL_BANK",
  "reference": "synthetic-reference"
}
```

`reference` optional; method `CASH`/`MANUAL_MOBILE`/`MANUAL_BANK`। পূর্ণ paid,
সম্পূর্ণ unhanded tangible memo-তেই পূর্ণ credit এবং সমপরিমাণ actual manual
recorded refund এক transaction-এ। Reservation release হয়; physical stock
বাড়ে না। Original totals/payments/quantity/handovers অপরিবর্তিত; status
`REFUNDED`, stage `CANCELLED`; due zero। First 201/replay 200, mismatch 409।
Response-এর `recordedOnly:true`, `externalReversalExecuted:false` এবং
`physicalRestockedPieces:0` বহাল; provider reversal/settlement দাবি নেই।

**Integration blocker:** A02 UI server response-এ
`returnCapability:{enabled:true,scope:'FULL_UNDELIVERED'}` ছাড়া action enable
করে না। A01 backend বর্তমানে এই capability advertise করে না। Native/backend
acceptance না হওয়ায় এই turn-এ সেটি চালু করা হয়নি। A00 acceptance-এর পরে
explicit capability integration, shared `REFUNDED` union/additive financial
types ও browser verification দরকার। HTTP route উপস্থিত মানেই UI-ready নয়।

## চালানো command ও ফল

| Exact command | ফল |
|---|---|
| `git status --short`; `git branch --show-current`; `git rev-parse HEAD main origin/main` | উপরের source identity ও dirty candidate যাচাই |
| `npm run typecheck` | TypeScript শেষ হয়েছে; chained `npx tsx` step IPC EPERM-এ ব্যর্থ |
| `node node_modules/typescript/bin/tsc --noEmit` | PASS; final build-ও TypeScript পরীক্ষা করেছে |
| `npm test` | **BLOCKED / exit 1**, assertions শুরু হয়নি: `listen EPERM /tmp/tsx-1000/...pipe` |
| `node --import tsx scripts/verify-retail-qa.ts` | **BLOCKED**: `connect EPERM 127.0.0.1:55492`; database create/migration/tests/restore শুরু হয়নি |
| `docker info --format '{{.ServerVersion}}'` | Docker socket permission denied; fallback restore চালানো যায়নি |
| `node --import tsx tests/order-stock-concurrency.test.ts` | **3 PASS / 0 FAIL**, fixture regression repaired |
| `node --import tsx tests/order-stock-engine.test.ts` | **10 PASS / 0 FAIL**, stock fixtures |
| `node --import tsx tests/order-return-guards.test.ts` | Final targeted rerun **19 PASS / 0 FAIL** |
| `node --import tsx tests/order-return-schema.test.ts` | **1 PASS / 0 FAIL** |
| `node --import tsx tests/retail-refunds.test.ts` | **8 PASS / 0 FAIL / 1 native SKIP** |
| `node --import tsx tests/order-return-api.test.ts` | **0 PASS / 0 FAIL / 1 SKIP**, disposable DB required |
| `npm run build` | PASS; final log `/tmp/a01-stage3-build-final.log`; existing >500 kB bundle warning |
| `git diff --check` | PASS |

Final socket-free batch-এ প্রতিটি file পৃথক process-এ নিচের exact command
চালানো হয়েছে; এটি `npm test`-এর পূর্ণ বিকল্প নয়। বাস্তবে প্রতিটি Node command-এর
stdout/stderr `/tmp/a01-stage3-$name.log`-এ redirect করা হয়েছে:

```bash
for name in billing-discount csv customer-schema escpos-raster expense-security http-error-boundary labels migration-manifest money order-delivery-security order-return-guards order-return-schema order-stock-concurrency order-stock-engine platform-cursor print-profile report-cashflow report-money retail-refunds retail-security retail-tax tracked-checkout-state tracked-order-print-history order-return-api report-snapshot-concurrency; do
  node --import tsx "tests/$name.test.ts" > "/tmp/a01-stage3-$name.log" 2>&1 || exit 1
done
```

প্রথম 25-file batch Python `subprocess.run` দিয়ে একই পৃথক Node commands চালিয়ে
**98 PASS / 0 FAIL / 7 SKIP** দিয়েছিল। এরপর stage mismatch guard যোগ করে
final source-এ উপরের shell loop পুনরায় চালানো হয়েছে: **100 PASS / 0 FAIL /
7 SKIP (107 assertions)**; guard file-এ 19 PASS। Final TypeScript/build-ও
PASS। আগের run-এর overlapping assertions আবার মোটে যোগ করা হয়নি। Final
per-file summary: `/tmp/a01-stage3-unit-summary.json`।

সাত SKIP-এর classification: billing-discount native posting; platform-cursor
native pagination; retail-refunds native races/RBAC; retail-security native
RLS/session; retail-tax native policy/posting; order-return-api native return;
report-snapshot-concurrency native snapshot। সবগুলো disposable PostgreSQL
environment-gated; কোনোটি PASS নয়। অন্য DB/Mailpit-dependent suite এই
socket-blocked environment-এ চালানো হয়নি। Hardware/human/browser UAT হয়নি।

## Migration, finance ও বাকি gate

025-এ দুই নতুন FORCE-RLS append-only event table; cash outflow existing
`refund_records`-এই থাকে, second cash ledger নয়। Manifest এখন 21 entries;
historical migration checksum/source অপরিবর্তিত। `refund_minor=credit_minor`,
one return/refund per invoice এবং zero physical-restock constraints এই narrow
full-return policy-ই প্রকাশ করে। Destructive down-migration/data deletion নয়;
future financial writes-এর পরে পুরোনো binary-তে blind rollback নিরাপদ দাবি নয়।

বর্তমান cross-date native test original collection date, refund date, credit
date, signed recorded net flow, detail/CSV ও current due reconcile করতে চায়।
Synthetic owner fixture-এ payment date বদলানো হয়েছে; production history
rewrite-এর permission নয়। এই test **চালানো হয়নি**, তাই finance reconciliation
PASS দাবি নেই। Original sale-period current-net ও event-date cash flow আলাদা।

**P0 NO-GO:** part-paid/unpaid return, partial item/quantity credit, partial বা
fully delivered physical return, explicit receipt/non-restockable handling,
credit-only এবং refund-later unsupported। পূর্ণ discounted amount-এর partial
allocation, multiple refund events ও delivery stock reversal এই schema/API-তে
সত্যভাবে প্রকাশিত নয়; native proof ছাড়াই সেই restriction সরানো হয়নি।

**P0 acceptance blocked:** current-source native fresh 025 apply, ledger rerun,
restored-copy upgrade/migrate twice, baseline PG 42501 closure, native
owner/cashier/tenant/RLS/composite FK, retries/overrefund/stock races এবং
cross-date sales/customer/CSV reconciliation। Independent A03/A04 review ও
integrated A02 browser acceptance বাকি। Existing native assertions থাকা
বাস্তব PASS evidence নয়। F1–F9-এর কোনো finding CLOSED ঘোষণা হয়নি।

**A00 next action:** এই uncommitted candidate সংরক্ষণ করে socket/native-PG ও
Git-write সক্ষম authorized execution environment-এ একই branch-এর source
freeze করুন। `scripts/verify-retail-qa.ts` দিয়ে fresh migration twice/full
suite চালান; native restored-copy apply/twice/grants/RLS/financial fingerprints
সম্পন্ন করুন। সব applicable gate PASS হওয়ার পরেই task-branch commit,
capability/types/UI integration ও independent review। কোনো agent merge/push/
deploy করবে না।
