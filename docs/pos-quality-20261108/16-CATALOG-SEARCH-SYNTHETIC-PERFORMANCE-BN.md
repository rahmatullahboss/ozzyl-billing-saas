# Ozzyl Billing — Local Catalog Search Performance Baseline
Date: 2026-11-08 (Asia/Dhaka).
**Scope:** synthetic LOCAL test only; NO production data, internet request, live customer data or SQL/schema modification.

## Motivation and methodology
- Source baseline: live Cashier full-catalog search implementation from `77ec802`, with no change to runtime code or database indexes in this task.
- New reproducible developer tool: `scripts/bench-pos-catalog-search-local.ts` invoked through `POS_RELEASE_STAGE=benchmark npx tsx scripts/verify-pos-isolated-release.ts`.
- Existing verified local runner creates a fresh random disposable PostgreSQL 18 database under `127.0.0.1:55492`, validates canonical grants and 10 forced-RLS preflight, applies all 24 source migrations, then destroys this database in a `finally` block.
- Benchmark additionally insists that both DB URLs are local-only, usernames are approved `ozzyl_owner`/`ozzyl_app`, database name matches a strict random `ozzyl_r08_qa_...` fixture, and `production=false`.
- Inserts 10,000 and 20,000 unique synthetic named catalog products into a synthetic shop, with a different-shop product as a tenant isolation sentinel.
- Authenticates a synthetic Cashier with a verified-email test account and short-lived session; goes through **real Fastify route** `GET /api/shops/:shopId/products?limit=8&status=active&summary=1&search=...` via `app.inject`; no HTTP network or browser rendering included.
- For each scenario, first makes 5 warm-up requests, then records 40 sequential durations using `performance.now()`. Reports sample p50, p95, maximum. Scenarios: specific last SKU, common matching name, and completely missing search term.
- On EVERY benchmarked call, asserts status 200, maximum 8 products, no Owner summary or cost price; separately asserts the last SKU can be found and foreign-shop product cannot be found.

## Actual measured results (milliseconds)
| Synthetic products in one shop | Deep SKU p50 / p95 | Common name p50 / p95 | Missing p50 / p95 | Verdict |
| ---: | ---: | ---: | ---: | --- |
| 10,000 | 25.80 / **39.16** | 24.88 / **29.69** | 35.38 / **50.22** | PASS |
| 20,000 | 55.71 / **76.46** | 48.32 / **75.87** | 55.01 / **80.65** | PASS |

Additional observed maximums at 10k: 49.97 / 32.94 / 60.60 ms; at 20k: 85.90 / 90.76 / 120.21 ms (SKU/common/missing).
All invocations used distinct disposable databases; all three scenarios ran 40 samples each.
Both fixture sizes: tenant isolation PASS, Cashier cost/summary privacy PASS, source grants/migration preflight PASS.

## Interpreting this correctly
- **This is NOT production p95**: `Fastify.inject` skips Cloudflare/network/TLS/browser/render/real operator device; results are sequential, single-process, warmed, on a local test host, without real contention. They are exploratory baselines, not an SLA.
- The observed scale trend justifies keeping the search response bounded at 8. It does not establish a need for a trigram index or any migration today, especially with only seven catalog records seen in the pre-release production snapshot.
- There are no performance regression pass/fail thresholds in this tool because sample sizes and shared developer-machine load vary.
- Index tuning should be evidence-driven: collect authorized production p95 latency and query-plan/tenant-scale observations first, then evaluate a reversible, isolated migration with cost/backup/restore gates.
- External/hardware acceptance remains outstanding: physical scanner/POS58/80 printer, authorized Owner/Cashier UAT and nonempty R2 media restore.

## Code changes and release
- QA tooling ONLY: `scripts/bench-pos-catalog-search-local.ts` and isolated runner stage `benchmark`; no frontend/runtime function changed, no DB migration changed, no runtime deployment required.
- Verify syntax with `npm run typecheck` and rerun representative benchmark as needed.
- Do not pass a real DB URL or privileged production configuration to the benchmark script. It has explicit fail-closed local guards.
