# Agent B exact serial transfer candidate — 2026-11-21

Base f0b933ea (A00 1a2ee720). Existing task branch; no main merge or live activation.

Implemented: original G16 transfer dispatch, partial destination receipt, reverse transit and inspected origin receipt, exact quarantine/loss and destination sale. Current custody fields live on electronics_serial_units; original GRN location remains in immutable pack membership. Transfer identity evidence uses original branch_transfer_events and electronics_serial_events. No extra quantity ledger; migration candidate remains unnumbered and unregistered.

QA: isolated agent-owned PG18 g16qa port 55941, existing 87-entry ledger and original loose serial candidates. Applied serial_p0_g16_exact_transfer_UNNUMBERED.sql successfully. Authenticated real HTTP script scripts/agent-b-g16-exact-transfer-pg18-qa.ts 9/9 PASS, npm run typecheck PASS. Original loose serial HTTP 11/11 and scanner Chromium 6/6 passed at f0b933ea; these are prior evidence, not re-run on this delta.

Shared Web/Capacitor transfer workspace now exposes exact source/forward/reverse serial selections. Selector API tested in PG18; browser/native interaction not yet tested. Options bounded at 1500 per line; individual transfer command capped at 500 serials per line. No large-list scan fallback for transfer chooser yet.

Remaining: sealed pack transfer reconciliation with Agent A, quarantine inspected release, customer return/restock/nonstock, supplier serial returns, warranty repair/replacement/exchange and print parity. Need A00 integration of newer main/agent changes and independent security/migration review. Full lifecycle not accepted; no production migration, enablement, or deployment.
