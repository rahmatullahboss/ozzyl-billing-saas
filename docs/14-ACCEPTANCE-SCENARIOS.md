# 14 — 24 local end-to-end test scenarios (UNRUN)
Record PASS/FAIL, Git SHA, DB version, browser, receipt screenshot and reviewer for each. These are requirements, not test results.

## Cashier / billing
01. Owner creates shop A and invites cashier C1; C1 logs in.
02. C1 enters free-text 'চা' qty 2 ৳15 and 'বিস্কুট' qty 1 ৳20; server prints ৳50 exactly.
03. C1 receives 58mm receipt with store, bill no, date, lines and paid method.
04. C1 reprints same bill 5 times; still 1 invoice and 1 payment.
05. Double-click confirm / retry same idempotency: 1 invoice.
06. Same idempotency key + different amount: 409; original unchanged.
07. Negative, invalid/NaN, too-large, blank descriptions and excessive lines rejected.
08. Date changes at midnight Asia/Dhaka; cashier today summary correctly resets.
09. Cashier shows own day's billed count/amount; excludes other employees.
10. Cashier tries direct /reports/range and CSV export: denied.
11. Cashier tries yesterday/all-staff/current-shop aggregate endpoint: denied by default.
12. Cashier guesses another employee's invoice ID: denied without existence leak.
13. C1 changes shop A path to shop B: denied (also for receipt).
14. Owner sees shop A all invoices/history and by-C1 figures; no access to B.
15. Owner voids bill for reason; original remains in audit; totals reversed once.
16. Cashier void attempt denied; repeat owner void does not double-reverse.
17. Printer disconnected after commit; bill still saved, reprint possible.
18. Network drops after server commit; same key retry returns existing bill.
19. Disabled cashier token/session can't create bill or read old invoice.
20. Subscription expired: POST denied server-side even with manipulated browser.
21. Owner retains previous records/export for renewal state.
22. Platform superadmin sees shop plan not bill details without support grant.
23. Restore encrypted backup to fresh Postgres, reconcile counts/totals and audit.
24. All 24 scenarios run without stock/product tables or UI, no hidden inventory calls.

## Additional concurrency tests
Two cashiers concurrently create 100 invoices; unique numbers, no duplicate idempotency results, owner totals equal sum of committed paid invoices, zero unknown status. Fiscal compliance checks separate.

## Acceptance gate
At least 24/24 relevant scenarios pass independently in LOCAL QA; no invented PASS. Owner signs first real-store invoice layout and permission semantics. A certified fiscal invoice requires separate compliance gate where applicable.
