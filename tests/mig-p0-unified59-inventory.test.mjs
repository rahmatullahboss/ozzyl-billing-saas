import assert from 'node:assert/strict';
import test from 'node:test';
import {unified59} from '../scripts/mig-p0-unified59-inventory.mjs';
const r=unified59();
test('unified 56 plus three exact owner extensions and G10 QA-only pair',()=>{
 assert.equal(r.sequence.length,61);
 assert.equal(r.appended.length,3);
 assert.deepEqual(r.sequence.slice(-3),r.appended);
 assert.equal(new Set(r.sequence.map(x=>x.filename)).size,61);
 assert.ok(r.sequence.every(x=>!x.admitted));
});
test('independent 56 delta and finance scope do not imply release approval',()=>{
 assert.match(r.independent.scope,/no final approval/);
 assert.match(r.finance.scope,/ACTIVE exchange HOLD/);
 assert.equal(r.decision,'HOLD');
});

test('new A00 inspected-release candidate preserves prior prefix and owner extensions',()=>{
 assert.equal(r.extended.length,62);
 assert.equal(r.extended[58].filename,'a00_pack_inspected_release_custody_UNNUMBERED.sql');
 assert.deepEqual(r.extended.slice(-3),r.appended);
 assert.ok(r.extended.every(x=>!x.admitted));
 assert.match(r.historicalF.scope,/older d5d7f987/);
});
