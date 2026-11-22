# A00 final integration checkpoint — 73 candidates — 2026-11-22

This supersedes the initial ownership ledger's pending integration status; the historical ledger remains immutable. Source tested: ae4a534e790302333fed9e3056078228bc332dee. Earlier 72-candidate checkpoint: 5e15d9fc63c59ee5c2d9640e8fdf5be5aa3950e7. Main: bf792fff7ca4bcc079bc652b1770ef7f2d347340. PR #123 and previous 71-candidate lineage are included. Separate server worktree; no production mutation.

## Integration ownership and reconciliation
A 305e7a69: mixed-condition refund, candidate 72 appended without overwriting 69–71. B 36ab581a: serial warranty/exchange. C 2de02aca: original finance writers and report attribution. D 14a4e2c3: G16 location fulfillment; shared UI conflict resolved while retaining historical serial release and active quarantine filter. E 10e673e7: pharmacy API/UI, preserving transfer-aware original location custody and adding proven original GRN display. E's overlapping standalone SQL proposal is preserved but is not applied; existing A00 original-location/whole-lot sequence 68/70/71 remains canonical. F 28df958c: independent 71/72 evidence, docs only, merged after 73 source QA. A00 alone owns manifest ordering, cross-agent reconciliation and release admission. All pinned A–E heads are ancestors. No new money or stock ledger.

## Candidate 73 and security
a00_g16_pharmacy_verifier_least_privilege_UNNUMBERED.sql SHA256 8cd6e581985a811cf6453e339e3ef2d3271d74d0411bec670a29ac1cb7f3173a. Addresses F-PHARM-OWNER-01 by moving three definer triggers and one invoker helper off migration superuser to dedicated read-only NOLOGIN, NOINHERIT, NOSUPERUSER, NOBYPASSRLS verifier. Explicit SELECT permissions and FORCE RLS; no caller membership, CREATE or DML. Strict catalog73 verifier added, historical hashes untouched. Independent retest on 73 remains required.

## Executed evidence
- 72: focused Node 57/57; fresh 72/72 install; A mixed-pack 3/3; C finance HTTP 11/11 scenario groups (optional ACTIVE G10 excluded); E pharmacy HTTP 9/9; native D G16 36/36 (separate subset schema); legacy B canonical G10 native suite PASS on its staged 102/103 schema (not ACTIVE G16); populated migration/restore rehearsal PASS with 159 temporary ledger entries. Independent F 72: 3/3 mixed-pack, Chromium mocked transport 3/3, finance 11/11, pharmacy 9/9. F also reproduced missing g10_exchange_allocations on combined schema in optional ACTIVE test.
- 73: fresh install 73/73, registered 87 unchanged; pharmacy HTTP 9/9 rerun; catalog 7 groups PASS, 58 exact protected definitions/ACL, 19 FORCE RLS metadata tables, 28 private triggers. Populated rehearsal PASS (160 temporary ledger entries): transaction rollback, retry, replay, checksum drift rejection, stock/money/serial parity and synthetic backup/restore. Full Web/API build and TypeScript PASS; nonfatal bundle-size/annotation warnings.
- Broader source slice: 386 tests, 365 pass, 4 fail, 17 skip on first attempt. Isolated legacy network fixture, registered 87 migrations, three failed RI03/customer/expense tests rerun 3/3 PASS. Remaining api.test.ts not certified; restricted credential provisioning unavailable. No claim that full automated suite passes.
- All A00-owned disposable PostgreSQL/Mailpit containers stopped; other agents' containers untouched. Native Android/full hardware unverified (F reported no device).

## Outstanding requirement traceability
MUS: partial damage inside one physical pack, salvage/damaged supplier return, tracked-order mixed condition and exchange.
SERIAL: ACTIVE G16 original canonical exchange writer, free replacement and warranty carryover/renewal.
FIN: actual payment correction posting, G10 102/103 transaction and schema admission reconciliation; F-G10-SCHEMA-01 missing allocation relation; no activation via staging alone.
G16: same-line multi-location allocation, distinct issue/fulfillment attribution and ambiguous history.
Pharmacy: partial lot split, reservation/handover, return/disposal, manufacturer and physical pack identity/regulatory gates.
QA/release: final independent 73 source certification, remaining broader source tests, authenticated full browser and Android, physical devices, production lineage/migration admission, approved release/rollback and deployment. Synthetic restore is not production restore approval.

Software incomplete; pinned agent integration complete; independent acceptance applies only to recorded prior SHAs. 73 candidates NOT_ADMITTED, no main merge, no production migration/deployment or real financial transaction.
