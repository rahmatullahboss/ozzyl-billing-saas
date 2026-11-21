# Agent C — ordinary PCS partial and terminal return, 2026-11-21
Release HOLD: verified scoped candidate, not full Finance certification.

Implementation commit 9d9fb6a3. Base A00 29e1e96e. New candidate:
sql/candidates/g16_original_partial_tracked_return_UNNUMBERED.sql
SHA256 769c45b8321ec95e6463c747b0ed64d183d8a68cee1709db4c4bc95748ac3061.
No numbered migration changed; 87 ledger entries remain unchanged.

Original PARTIAL_ITEMS route now uses an ACTIVE restricted writer only for ordinary inspected saleable PCS at original shelf (single source location); no legacy stock fallback. Existing original immutable return header/line/refund and stock movement owners, exact cumulative line credit and paid caps, original handover/location movement provenance, reservation releases with unique return-line identity, stock conservation and canonical COGS recovery. Repeated partial returns may reach terminal REFUNDED after all outstanding credit and receipts reconcile. Separate actual refund branch, explicit original location, cash refund obligation vs original physical payout. Active app role cannot insert return lines directly; deferred header completeness guard denies header-only forgery. UI uses original server capability, location and branch/shift selection, same frozen retry key and receipt verification. Existing legacy path retained.

QA: fresh disposable PG18 with 21 A00 candidates plus this candidate, port 55928:
A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=55928 node --import tsx scripts/agent-c-g16-partial-return-http-qa.ts
4/4 real HTTP scenario groups PASS: historical NULL/Dhaka/owner scope; repeated inspected partial, stale/replay, paid terminal, stock and COGS and refund branch; distinct cash obligation and actual payout, concurrent same-key payout, forged header/old event denied; exact independently authenticated successor shift receipt. TypeScript PASS. Prior focused return regression run 25 pass, 6 database-dependent skipped, zero fail. No browser or device QA.
Do not rerun candidate installation against preinstalled database.

Remaining gates: exact serial/pack/pharmacy and damaged return custody (D/B), exchange-credit mutation and customer payment reversal with admitted G10 restricted writer, genuine external bank verification, historical as-of due and complete valuation, three-way collection/return/payout/close race, independent privileged function review and final manifest incl supplier cash candidate. A00 must reconcile B tip 1457fd4a and D tip c004629b with this work; no claim of combined acceptance of those tips. Preserve original operation locks and deny unsupported scopes. No production or main changes.
