import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {inspectAdmission,prepareAtomic103,candidateOrder} from '../scripts/mig-p0-candidate-admission.mjs';

test('registered and historical exact-byte lineage, not admission',()=>{
 const r=inspectAdmission();
 assert.equal(r.decision,'HOLD');assert.equal(r.registered.length,87);
 assert.equal(r.legacyCollisions.length,6);
 assert.ok(r.legacyCollisions.every(x=>x.byteEqual&&x.filename!==x.proposed));
 assert.equal(r.candidates.length,23);
 assert.equal(r.unchangedCandidateCount,20);assert.equal(r.newCandidateCount,3);
 assert.ok(r.candidates.every(x=>x.admitted===false));
 assert.deepEqual(r.candidates.filter(x=>x.explicitTransactionBoundary).map(x=>x.filename),
 ['103_g10_physical_cash_split_evidence.sql']);
});
test('only pinned 103 wrapper can be removed; altered SQL rejected',()=>{
 const bytes=execFileSync('git',['show','9edbdd88fce13ac362f61c4bb40442ac2ecdcc10:sql/candidates/103_g10_physical_cash_split_evidence.sql']);
 const derivative=prepareAtomic103(bytes);
 assert.equal(createHash('sha256').update(derivative).digest('hex'),'47457a0fcdd58611ee49d7496a2a481df6281a2c66132deb848ef3f03b92144f');
 assert.equal(derivative.length,bytes.length-15);
 assert.doesNotMatch(derivative.toString(),/^(BEGIN|COMMIT);$/m);
 assert.throws(()=>prepareAtomic103(Buffer.concat([bytes,Buffer.from(' ')])));
});
test('dependency proposal is ordered and unnumbered candidates remain distinct',()=>{
 const seen=new Set();
 for(const [name,deps] of candidateOrder){
   assert.ok(!seen.has(name));
   for(const d of deps) assert.ok(seen.has(d));
   seen.add(name);
 }
 assert.equal(seen.size,23);
});

test('unmerged sealed sale SQL stays outside the executable candidate manifest',()=>{
 const r=inspectAdmission();
 assert.equal(r.pendingAgentA.candidates.length,2);
 assert.deepEqual(r.pendingAgentA.overlappingFunctionReplacements,['g16_serial_unit_custody_guard','g16_serial_verify_location_event']);
 assert.ok(r.pendingAgentA.candidates.every(x=>!x.admitted&&!r.candidates.some(c=>c.filename===x.filename)));
});
