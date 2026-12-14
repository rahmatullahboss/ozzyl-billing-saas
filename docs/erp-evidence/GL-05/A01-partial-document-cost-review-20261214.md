# GL05AF — Document-scoped Partial Return COGS ceiling

Base Main: `e5ac6bc0286bce0cfa263aa99e744c81017cb3ea`; branch `task/gl05af-partial-document-cost-20261214`; owner A01 finance/A00 integration.

Reuse existing GL05AA chronological half-up cost allocations, GL05AB all-lines physical coverage, GL05AE stored tracked-pair journal readback. A new **read-only** per-document inspector verifies exact Return UUID/movement/custody, original signed Sale and source cost, verified tracked Invoice+COGS journal pair, six-place UTC timestamp ordering, quantity and half-up residual, no mixed Full/Legacy docs, no duplicate movement or evidence, no physical shortfall, exact per-document sums, and original booked ceiling.

Output is an explicitly **unposted candidate**, never automatic posting or settlement, and is withheld entirely on any cost source conflict. It intentionally does not accept legacy original journal as tracked. No SQL, migration, role, finance or stock writer is introduced; original aggregate Return source behavior is unchanged. Existing Web/Capacitor Owner review gains optional structured per-document cost source and blocking reasons. Actual cost journal, account mapping, opening/source eligibility, exact financial replay, Inventory Asset reconciliation and merchant acceptance remain separate.

Risk-focused tests: `env -u CI NODE_ENV=test node --import tsx --test tests/gl05af-partial-document-cost.test.ts tests/gl05q-return-cogs-source.test.ts`. Browser component/TS/build on reviewed source; no new backup for source edit. No source-independent proof is inferred from a human document, no serial/damaged refund posting.

## Actual verified local integration

- Exact combined REST08 + GL05AF SHA `3dcfe5304a88636106bb57ddda78d69753ce3696`; exact branch isolated against Main `e7c7c8dbc46daeaef80e1e25724deaa6fcd2d441` and conflict-free two-parent merge.
- `env -u CI NODE_ENV=test node --import tsx --test tests/gl05af-partial-document-cost.test.ts tests/gl05q-return-cogs-source.test.ts`: 45/45 PASS (including negative 14-class source tamper cases and no posting grants).
- `env OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare NODE_ENV=test npx --no-install playwright test --config browser-tests/gl05af-return-cost.config.ts`: 2/2 390px Chrome PASS; invalid `canPostJournal:true` response rejected by UI validator.
- `npm run build`: TypeScript/Vite/API bundle PASS; non-blocking legacy Rollup comment and chunk warnings; no new native code or Android package.
- `env -u CI NODE_ENV=test node --import tsx scripts/rest01a-ticket-pg18-qa.mjs`: 325/325 disposable PG18, migration replay and REST08/07/06/05 test blocks PASS; fault-injection server logs expected within tests. No production financial data involved.
- Production REST08 initial health unhealthy was independently observed before this merge; current REST07 container returned healthy. GL05AF source was NOT deployed during QA, no backup or DB mutation triggered. Journal admission remains fail-closed. Main merge and production verification are separate.
