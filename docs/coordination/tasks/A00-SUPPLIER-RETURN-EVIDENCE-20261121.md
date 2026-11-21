# A00 supplier-return acknowledgment finishing — 2026-11-21

Base: 33843b24678200c73ca244f1489571fc2d56e6b3 (latest combined candidate and ordinary PCS supplier return).
Task: task/a00-supplier-return-evidence-20261121.

Original shared Web/Capacitor SupplierPurchases now checks the response against the submitted original payable, receipt line and exact base units, verifies immutable event identity, nonnegative integer minor-unit amounts, AP offset + refund receivable = credit, consistent claim identity, and explicit no-money flags. Invalid or uncertain success does not clear the original return retry; unrelated mutations/order navigation are blocked during that retry, and the selected return line can retry with its original idempotency key. Server transaction remains authoritative; no stock, money, schema, deployment or historical ledger changes.

Evidence: node --import tsx --test tests/g16-supplier-return-evidence.test.ts tests/g16-receipt-draft.test.ts: 9/9 PASS (4 focused new cases and 5 existing receipt-draft regressions). npm run typecheck PASS. Read-only SHA256 of actual bytes matched all 14 ordered, unique, NOT_ADMITTED candidate manifest entries. Existing 33843b24 ordinary PCS supplier-return PG18 QA (6 groups) remains the unchanged backend evidence; not rerun. No real browser/device acceptance for this small UI revision; independent final certification pending. Production HOLD unchanged.
