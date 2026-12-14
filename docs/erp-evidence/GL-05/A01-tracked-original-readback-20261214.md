# GL05AG — Tracked original journal readback (Owner-only, no posting)

Baseline Main: `f2d3072c1a214c2d226b6cbd672983aea5dda326`. A01/A00 owner, branch `task/gl05ag-tracked-journal-readback-20261214`. Forward-only SQL340 from previously isolated `GL05AE` read-only candidate.

The new function `g17_tracked_original_journal_readback` reads immutable GL257 receipt hashes, journal lines, source kinds and audit counts for tracked Invoice/COGS, distinguishing legacy immediate journals. It is SECURITY DEFINER, Owner/shop checked, read-only, grants only app execute on the narrow reader. It cannot insert journals, prove physical delivery, certify merchant payouts, open GL periods, or settle refunds. Existing `src/retail/gl-tracked-original-journal-readback.ts` already performs narrow capability detection; no new API, writer or parallel ledger.

Still missing: original tracked poster source candidate GL05AD (not in manifest), verified actual merchant docs, Partial Return adjustment writer and issuer settlement. Do not claim automatic posting. No Android code or new permission to access GL journal tables directly.

Local acceptance: disposable PostgreSQL 18 full canonical migrations+replay, hash and function ACL/SECURITY DEFINER, Owner no-journal readback vs anonymous/Cashier/cross-shop/revoked Owner, untouched journal row count and generic app INSERT/SELECT forbidden. Existing unit classifier for positive/negative receipts retained. 
