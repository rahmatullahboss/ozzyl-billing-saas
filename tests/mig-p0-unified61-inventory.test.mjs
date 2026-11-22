import assert from 'node:assert/strict';
import test from 'node:test';
import {unified61} from '../scripts/mig-p0-unified61-inventory.mjs';
const r=unified61();
test('latest physical quarantine proof has exact narrow grant and follows all owner candidates',()=>{
 assert.equal(r.sequence.length,63);
 assert.equal(r.sequence.at(-1),r.delta);
 assert.equal(r.delta.filename,'g16_historical_quarantine_proof_read_UNNUMBERED.sql');
 assert.equal(new Set(r.sequence.map(x=>x.filename)).size,63);
 assert.ok(r.sequence.every(x=>!x.admitted));
});
test('57 independent delta is not full approval or G10 activation',()=>{
 assert.match(r.independent.scope,/full adjudication not certified/);
 assert.match(r.finance.scope,/ACTIVE G10 HOLD/);
 assert.equal(r.decision,'HOLD');
});
