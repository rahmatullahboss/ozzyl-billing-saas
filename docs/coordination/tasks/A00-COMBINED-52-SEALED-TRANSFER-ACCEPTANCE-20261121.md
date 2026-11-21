# A00 combined 52-candidate intact sealed transfer acceptance — 2026-11-21

Implementation `28f59e2754300cada5f6bbbc9f170f718c1496f7`; synchronized owner-authorized expiry baseline `ca4e6b41`. Candidate #52 `a00_sealed_pack_transfer_UNNUMBERED.sql`, SHA256 `cc2d05316d5e9ab0a10cc88d2fd45d35e044f6da427d074abdbc7d2757b1d947`. QA-only, not admitted. Existing 87 registered migrations and 51 preceding candidates unchanged.

## Implemented
Original G16 transfer authority resolves every member of an intact top-level sealed box/carton; partial or mixed dispositions splitting a root fail atomically. Root, child and member location move only upon independently authenticated receipt, with immutable initial GRN identity and linked original transfer custody proof. Whole reverse transit requires origin receipt. Sale/reservation/return guards, source picker and open/repack respect current custody; supplier return requires original GRN location. Operator picker selects or scans exact packed ID, expands all original unit IDs, denies unsupported damage/loss lanes, maintains base-piece quantity. No additional stock or money writer; no generic app or service-executor metadata DML.

## Executed QA
- 52/52 exact candidates installed on isolated PG18, 87 registered migration rows unchanged.
- A sealed lifecycle 18/18 groups (includes intact carton transit, partial denial, location provenance, open/repack, reverse receipt, and original supplier return). Additional transfer-only 3/3 groups independently include destination immediate sale/refund. These overlap; do not sum as distinct coverage.
- B exact loose serial transfer/return/repair/disposal 18/18 groups.
- Expanded catalog 6/6 groups: 47 exact SECURITY DEFINER signatures/body hashes and ACL, 21 private triggers, 16 FORCE RLS tables, three new restricted invoker helpers, and no direct app/executor location DML. Not independent F certification.
- Populated 72-to-87 + 52 QA-only rehearsal PASS; 139 temporary ledger rows; rollback/retry/replay, backup/restore, checksum drift denial and historical parity. Production manifest unchanged.
- Web/API/worker build and TypeScript PASS; mocked-transport Chromium 2/2 (mobile group selection, exact scanned group, capacity and unsupported quarantine rejection). Non-native hardware evidence only.

## Remaining
Packed damage/quarantine/loss/disposal and movement of opened loose membership with already moved provenance are deliberately fail-closed pending their own full lifecycle. Warranty replacement/exchange including G10 admission, location-specific pharmacy lots, same-line split and cross-branch fulfillment, historical financial evidence/approved corrections, independent final F, live installation lineage, production migration admission, expiry service provisioning/activation and native Android/printer/scanner acceptance remain open. No main merge or production deployment, no live write.
