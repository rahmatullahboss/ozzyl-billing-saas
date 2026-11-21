# A00 combined 54-candidate whole pack quarantine acceptance — 2026-11-21

Implementation: `f24f4b56e34226248124384d6cef48550b14ca86`. Integrated baseline `f8322d59` (53 candidates, expiry retry hardening and sealed transfer). Candidate #54 `a00_sealed_pack_quarantine_UNNUMBERED.sql` SHA256 `a2945972953d0d8ed51f4ea002028a361d26a0751e7fdd8a2e8c57e9403ef9ec`. QA-only; not admitted. All 87 registered migrations unchanged.

## Scope completed
A packed original transfer can receive the exact entire top-level sealed carton/box into the destination branch quarantine. Partial pack, mixed-disposition split, direct pack loss, unauthorized source and missing original evidence fail closed. The original transfer stock/serial writers remain authoritative. Owner can physically inspect and unpack exactly the quarantined root linked to the original receipt, with confirmed evidence, verified immutable membership, original transfer identity, durable replay and no money or stock movement. Every contained unit remains quarantined; existing independently authorized per-serial release and witnessed disposal perform actual stock effects. UI supports exact pack ID scan, explicit selection, mandatory confirmation, reason, and identical-request retry with exact receipt validation. No generic metadata DML or extra stock writer.

## Executed evidence
- 54/54 candidates fresh PG18 applied; 87 registered ledger unchanged.
- Actual mounted HTTP/PG18 transfer-only 3/3 groups, expanded with intact sealed carton AND box quarantine receipt/unpack, split and direct-loss denial, wrong-root/product/transfer/confirmation and cashier denial, pre-unpack release denial, concurrent replay, unchanged stock/money on unpack, one original authorized release and one witnessed disposal with stock -1. Overlapping 18/18 sealed and 18/18 loose serial regression groups rerun successfully.
- Catalog 6/6: 50 exact definer hashes/signatures/ACL, 18 protected RLS tables, 21 private triggers, invoker-only helper restrictions. Not independent F approval.
- Populated 72-to-87 + 54 candidate migration rehearsal PASS: 141 QA-only ledger entries, rollback/retry/replay, historical parity, restore and checksum drift rejection. No live change/admission.
- Chromium 3/3 mocked transport across new owner unpack and existing intact transfer picker, including 390 px scan/confirmation, incomplete receipt and exact retry. TypeScript/Web/API build PASS (existing nonfatal bundle-size and third-party annotation warnings).

## Remaining
Direct whole-pack recognized loss, packed customer-return damage, and moved loose metadata repack are deliberately fail-closed; no invented quantity or commercial proof. G16 warranty replacement/exchange (G10 admission), pharmacy lot/location custody, same-line split location and cross-branch fulfillment, historical valuation/evidence-dependent corrections, final independent verification, live installation lineage, worker provisioning/activation, native Android/scanner/printer/operator acceptance and production migration/deployment remain outstanding. No main merge or production writes.
