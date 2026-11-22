# A00 combined 87 integration — 2026-11-22

Verified source: 45d66f3ee02247ab09e56330c69ec69bdb91a2ca.
Prior published checkpoint 85: 58aaf80c1d297b0b89c863789a0f81fa04324d7f. Agent A 63e8c73c integrated at 42bfded5. Existing 87 registered migrations unchanged; all 87 unnumbered candidates remain NOT_ADMITTED.

## Changes
- #85 preserves original pharmacy whole-lot quarantine and its exact destination evidence.
- #86 agent_a_nonstock_salvage_inspection_UNNUMBERED.sql (5b1397360588ae7dd97c02feda8e166cf29eb50feb01acdfe211c47b3fd831bf): immutable inspection/rejection; pending inspection prevents disposal until explicit rejection. This is not physical stock recovery or cost posting.
- #87 a00_cross_branch_damaged_pack_partial_return_UNNUMBERED.sql (4c1b34bf590da1503a1089c1645596e03337e48e9d45ac2d8ab0f3caed7fb71c): preserve candidate 81 original partial return authority and reinstate compatible damaged-pack guards from Agent A. No second writer, no changed historical migration or broad ACL.
- Correct stale version ordering before automatic payment source selection, under the same invoice row lock. Explicit allocations and zero refund remain unchanged. Original version mismatch returns STALE_RETURN_VERSION 409.
- Pharmacy lot trace now includes separately paginated immutable original transfer receipts, actual transfer identity, lane, quantity, destination, actor, timestamp and inspection evidence. Original movement history remains intact; no fabricated stock movement or current location claim. Owner-only. UI has separate trace pagination.

## Validation on disposable PostgreSQL 18
Fresh candidates 87/87; sealed pack 17/17; Agent D 8/8 (cross branch 5, partial 1, expiry 1, logical 1); Agent C 10/10; pharmacy 12/12 including exact quarantine trace and pagination. Two integration failures (stale automatic allocation ordering and overwritten damaged-pack guard) corrected and suites rerun without weakening assertions. Pharmacy timestamp corrected to original created_at and bad offset returns validated 422.
Catalog: eight groups PASS, exact 60 protected definer bodies/owners/ACL, 36 private triggers, 19 FORCE RLS, six read-only pharmacy verifier functions and exact two-column posting grants.
TypeScript PASS. Populated and fresh 174-entry migration rehearsal, rollback, replay, backup/restore and drift checks PASS. Mixed immediate 3/3 on preceding 86 checkpoint, not represented as new 87 evidence.
No production changes, migration admission, main merge, new browser or native hardware evidence.

## Remaining
ACTIVE G10 exchange and warranty settlement; payment correction writer; exact pharmacy held-lot disposal/transit loss/release and true partial lot splitting, reservations, delivery/cancellation/customer and supplier returns; special-stock exact COGS/P&L; physical nonstock salvage recovery; tracked mixed-condition same-line and delegated cashier all-remote scope; independent acceptance, Android physical hardware and production admission.
