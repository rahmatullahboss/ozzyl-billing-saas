import assert from 'node:assert/strict';
import test from 'node:test';
import {unified64} from '../scripts/mig-p0-unified64-inventory.mjs';
const r=unified64();
test('three new exact proposals follow 63 pinned SQL candidates without admission',()=>{
 assert.equal(r.sequence.length,66);
 assert.equal(r.additions.length,3);
 assert.deepEqual(r.sequence.slice(-3),r.additions);
 assert.equal(new Set(r.sequence.map(x=>x.filename)).size,66);
 assert.ok(r.sequence.every(x=>!x.admitted));
 assert.equal(r.decision,'HOLD');
});
test('latest proposed damaged-pack and historical release and count proofs remain distinct',()=>{
 assert.deepEqual(r.additions.map(x=>x.filename),['agent_a_damaged_pack_nonstock_return_UNNUMBERED.sql','serial_p0_historical_release_metadata_reconciliation_UNNUMBERED.sql','g16_historical_cycle_count_proof_read_UNNUMBERED.sql']);
 assert.match(r.note,/No joint runtime approval/);
});
