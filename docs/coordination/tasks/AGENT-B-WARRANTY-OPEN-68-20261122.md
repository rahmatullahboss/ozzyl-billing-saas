# Agent B — exact warranty opening receipt, 22 November 2026

Base: A00 remote `84a2228560bdb41d86b6ac34f8a13c0d5a000a6d`, 67 QA-only candidates; contains previous Agent B `8e45c1a9` and Agent C `415f6074` (ancestry verified). Task: `task/final-agent-b-serial-warranty-20261122`; isolated local worktree used for coordinated SQL/API/integration test edits. No A00 manifest or registered migration changes.

## Actual implementation

Protected claim-open writer now appends immutable opening command key to the original claim event, unique per shop. Old six-argument application execution revoked. Seven-argument protected writer retains original actor/session, invoice, unit, handover, coverage and warranty validation. API matches original event, command key, actor, unit, complaint and optional coverage before replay; never returns generic cache JSON as authoritative receipt. Missing or mismatched proof fails closed; historical claims remain readable and no key is invented for legacy receipt replay. The original event can recover a matching committed command if its cache response is absent. This is not a new serial or financial authority. Candidate must be installed with runtime; old candidate-only ACTIVE opening now fails closed rather than bypassing evidence. Candidate #68 proposed (not A00 admission); SHA256 7a789e95725e9a55a1ee94fb630ffef56810875d4b7c1bc4c45d2c3a992eb624.

## Executed evidence

Private PG18 container `ozzyl-final-agent-b-open-receipt-20261122`, loopback port 55954, synthetic data only:
- `env G16_QA_PORT=55954 A00_COMBINED_DISPOSABLE_QA=YES node --import tsx scripts/a00-combined-candidate-fresh-pg18-qa.ts`: 67/67 baseline candidate installation, 87 registered entries unchanged.
- `docker exec ozzyl-final-agent-b-open-receipt-20261122 psql -U postgres -d g16qa -v ON_ERROR_STOP=1 -1 -f /tmp/agent-b.sql`: appended exact receipt SQL, PASS; source copied via docker cp.
- `env G16_QA_PORT=55954 node --import tsx scripts/agent-b-g16-exact-return-pg18-qa.ts`: 18/18 groups PASS, including authenticated exact transfer, supplier/partial/customer returns, quarantine/disposal, historical warranty and claim physical lifecycle; same-key concurrent open, mismatched request, forged cache replay denial, cross-tenant denial and persisted command key assertions.
- ACL query: old app execution false, new app execution true, executor execution false; original registered migration ledger 87.
- `npm run typecheck`: PASS.
- `node --import tsx --test tests/warranty-management.test.ts tests/electronics-serial-domain.test.ts`: 15/15 PASS; generic G10 unit test is not ACTIVE end-to-end proof.
- `git diff --check`: PASS.
- Connector supports maximum 120 seconds per command rather than requested 600 seconds; all successful checks completed within limit. Host psql absent, used PG18 container psql.

## Remaining / coordination

Actual ACTIVE G10 atomic exchange and warranty replacement remain unimplemented/not certified. Original 102/103 governance and finance principal/transaction escape are not bypassed. Agent C and A00 must establish original financial and stock command composition and migration admission before actual replacement posting; correlate old/new exact IDs and warranty coverage, concurrent exchange, rollback, no double refunds. Replacement warranty policy, full real-device Web/Android/scanner printing acceptance, mixed partial damaged pack and salvage/ambiguous historic custody remain pending as applicable. This proposal requires A00 combined installation, independent Agent F catalog and lifecycle review, populated migration rehearsal, and approved migration lineage. No production/main merge, deployment or feature activation. No direct external coordination message claimed; this handoff is repository evidence.
