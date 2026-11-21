import assert from 'node:assert/strict';
import test from 'node:test';
import {inspectPending,pendingBytes} from '../scripts/mig-p0-pending-agent-batches.mjs';
const r=inspectPending();
test('ten exact new candidates exclude the superseded sealed overlay',()=>{
 assert.equal(r.items.length,10);
 assert.equal(new Set(r.items.map(x=>x.filename)).size,10);
 assert.ok(r.items.every(x=>!x.admitted&&pendingBytes(x).length===x.bytes));
 assert.ok(!r.items.some(x=>x.filename===r.superseded.filename));
});
test('separate executable batches preserve the unresolved cross-agent function boundary',()=>{
 assert.equal(r.baselineCandidateCount,23);
 assert.equal(r.batches.sealed.length,7);
 assert.equal(r.batches.loose.length,5);
 assert.ok(r.batches.sealed.every(x=>x.agent!=='B'));
 assert.ok(r.batches.loose.every(x=>x.agent!=='A'));
 assert.equal(new Set([...r.batches.sealed,...r.batches.loose].map(x=>x.filename)).size,10);
 assert.equal(r.overlappingFunctionReplacements.length,4);
 assert.equal(r.decision,'HOLD');
 assert.equal(r.excludedFromCombinedAdmission,true);
});
test('pinned SQL rejects a changed hash',()=>{
 assert.throws(()=>pendingBytes({...r.items[0],sha256:'0'.repeat(64)}),/source hash drift/);
});
