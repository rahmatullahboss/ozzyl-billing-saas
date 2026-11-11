# CP88 — বাস্তব R2 DB ও private media recovery certification

**ফলাফল:** `CP88_INDEPENDENT_DB_MEDIA_R2_RESTORE_PASS`। এটি independent backup recovery certification; production release/deployment-এর অনুমোদন নয়।

## Exact source ও local environment

- Repository: `rahmatullahboss/ozzyl-billing-saas`। Refreshed `origin/main` এবং পরীক্ষিত SHA: `627fd769ecb8ea3c61c8daa5fb00175e4c4591f0`। Restore শেষে remote main পুনরায় যাচাই করে একই SHA পাওয়া গেছে।
- Trusted production server: `pcare`। আলাদা detached checkout-এ source clean রেখে tests এবং restore চালানো হয়েছে। Documentation কেবল সব পরীক্ষা ও cleanup যাচাইয়ের পরে যোগ করা হয়েছে।
- Local process ancestry: Codex → ChatGPT → XFCE desktop → systemd host; source ও production Docker containers একই server-এ। Shell ও ancestor-এ `CI`/`GITHUB_ACTIONS` অনুপস্থিত। `CODEX_CI` শুধু Codex command child-এ দেখা যায়, desktop/Codex parent-এ নেই। পূর্ববর্তী HOLD এই marker-কে hosted CI ধরে নিয়েছিল; server/process evidence দিয়ে সেই classification সংশোধন করা হয়েছে। কোনো environment flag মুছে, spoof করে বা guard পাল্টে পরীক্ষা চালানো হয়নি। Pos connector-এ CI ছিল বলে সেটি দিয়ে tests/restore চালানো হয়নি।
- Account ID format, API token configuration, ৩২-byte AES key, compose project, private log এবং protected config valid। R2 authenticated list/GET সফল। কোনো credential বা customer row নথিভুক্ত হয়নি।
- Exact matching lockfile-এর existing dependency cache ব্যবহার করা হয়েছে; dependencies কপি হয়নি। Task-owned clone-এর local exclude ছাড়া source configuration বদলায়নি। Shared PostgreSQL QA lock নিয়ে restore চালানো হয়েছে।

## Commands ও fresh results

```bash
node --test tests/cp88-current-main-namespace.test.mjs tests/cp88-media-restore-evidence.test.mjs tests/cp88-local-only-guard.test.mjs
CP88_R2_QA_READONLY=YES CP88_EXPECTED_SHA="$(git rev-parse HEAD)" \
  node --env-file=/data/pos/ozzyl-billing-production/.env.production \
  scripts/cp88-r2-joined-media-restore-qa.mjs
```

Offline tests: **15 PASS / 0 FAIL / 0 SKIP**, exit 0। Existing restore script: exit 0, required success status পাওয়া গেছে। কোনো recovery script, migration বা backup mechanism তৈরি/পরিবর্তন করা হয়নি।

## Backup pair ও PostgreSQL restore

| Evidence | Result |
|---|---|
| Latest successful paired DB archive UTC | `2026-11-11T03:25:01.845Z` |
| Uniquely paired media archive UTC | `2026-11-11T03:25:17.284Z` |
| Pair gap | 15.439 seconds; script-rounded value 15 seconds |
| Authenticated R2 archive GET | 2 objects; GET/list only |
| DB AES-256-GCM authentication/decryption | PASS |
| Destination | Disposable PostgreSQL 18, loopback-only |
| Canonical migration ledger/checksum | 51 entries; SHA-256 parity PASS |
| First migration run on restored copy | 16 applied; no production migration |
| Second run | 0 applied / 51 skipped; no replay |
| Historical baseline metrics unchanged | 20 |
| FORCE RLS | Existing gate's 23 base tables plus 4 Consent/COGS tables PASS |
| Tenant isolation and app least privilege | Two-tenant probe, unscoped/foreign invoice and counter denial PASS |
| ACL | Restricted refund executor and application grants PASS |
| Finance integrity | Existing read-only reconciliation gate allZero=true; expense balance PASS |

Finance, migration SHA parity, replay, tenant and ACL findings are enforced by the unchanged child preflight/parent runner gates. The parent intentionally emits only sanitized final JSON, reproduced below. No separate DB encrypted-file SHA parity claim is made: that digest is not retained by the parent result; DB authentication/decryption and canonical migration SHA parity are certified by its existing gates.

## Actual WebP recovery

- Independently decrypted private media archive: **1 object / 44,198 actual WebP bytes**।
- Restored DB metadata reference digest vs media manifest SHA-256 parity: **PASS**।
- Actual bytes written into private scratch, read back from disk and checked against object SHA-256: **PASS**।
- Encrypted media archive SHA-256: `7f94078b2db229a246f6da59175d708762eeb6ba4ea015df7a51a305d2e91f4a`।

## Cleanup ও production boundary

Post-run Docker/scratch inventory compared with pre-run baseline: **0 newly remaining disposable PostgreSQL containers, 0 newly remaining restore scratch directories**। Thus temporary downloaded archives and restored media scratch were removed. Source clean ছিল post-restore verification পর্যন্ত; কেবল এই evidence documentation পরে যোগ করা হয়েছে।

`productionDatabaseMutated=false`, `productionMediaModified=false`, `liveConsentActivated=false`, `productionGO=false`। Production migration, Docker deployment, R2 PUT/DELETE, backup deletion, retention change, real transaction বা marketing activation হয়নি। Bank/payment-provider certification এই পরীক্ষার ফল নয়। অন্য agent-এর source, branch বা worktree পরিবর্তন করা হয়নি।

## Sanitized original runner output

```json
{
  "status": "CP88_INDEPENDENT_DB_MEDIA_R2_RESTORE_PASS",
  "verifiedCodeSha": "627fd769ecb8ea3c61c8daa5fb00175e4c4591f0",
  "databaseArchiveUtc": "2026-11-11T03:25:01.845Z",
  "mediaArchiveUtc": "2026-11-11T03:25:17.284Z",
  "archiveTimeGapSeconds": 15,
  "productionR2ObjectsRead": 2,
  "migrationLedgerVerified": 51,
  "firstMigrationRunApplied": 16,
  "secondMigrationRunApplied": 0,
  "historicalMetricsUnchanged": 20,
  "forcedRlsTables": 23,
  "restoredRefundExecutorAcl": true,
  "mediaObjectsRestored": 1,
  "actualWebpBytesRestored": 44198,
  "productMediaDbReferenceSha256Matched": true,
  "encryptedMediaArchiveSha256": "7f94078b2db229a246f6da59175d708762eeb6ba4ea015df7a51a305d2e91f4a",
  "independentMediaDiskByteSha256Pass": true,
  "mediaObjectBytesCertified": true,
  "bankPaymentProviderCertified": false,
  "productionDatabaseMutated": false,
  "productionMediaModified": false,
  "liveConsentActivated": false,
  "productionGO": false
}
```

