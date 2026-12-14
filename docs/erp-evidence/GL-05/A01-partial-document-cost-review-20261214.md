# GL05AF — Document-scoped Partial Return COGS ceiling

Base Main: `e5ac6bc0286bce0cfa263aa99e744c81017cb3ea`; branch `task/gl05af-partial-document-cost-20261214`; owner A01 finance/A00 integration.

Reuse existing GL05AA chronological half-up cost allocations, GL05AB all-lines physical coverage, GL05AE stored tracked-pair journal readback. A new **read-only** per-document inspector verifies exact Return UUID/movement/custody, original signed Sale and source cost, verified tracked Invoice+COGS journal pair, six-place UTC timestamp ordering, quantity and half-up residual, no mixed Full/Legacy docs, no duplicate movement or evidence, no physical shortfall, exact per-document sums, and original booked ceiling.

Output is an explicitly **unposted candidate**, never automatic posting or settlement, and is withheld entirely on any cost source conflict. It intentionally does not accept legacy original journal as tracked. No SQL, migration, role, finance or stock writer is introduced; original aggregate Return source behavior is unchanged. Existing Web/Capacitor Owner review gains optional structured per-document cost source and blocking reasons. Actual cost journal, account mapping, opening/source eligibility, exact financial replay, Inventory Asset reconciliation and merchant acceptance remain separate.

Risk-focused tests: `env -u CI NODE_ENV=test node --import tsx --test tests/gl05af-partial-document-cost.test.ts tests/gl05q-return-cogs-source.test.ts`. Browser component/TS/build on reviewed source; no new backup for source edit. No source-independent proof is inferred from a human document, no serial/damaged refund posting.
