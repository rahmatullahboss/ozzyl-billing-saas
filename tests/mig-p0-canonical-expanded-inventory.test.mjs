import assert from 'node:assert/strict';
import test from 'node:test';
import {canonicalExpanded} from '../scripts/mig-p0-canonical-expanded-inventory.mjs';
const r=canonicalExpanded();
test('canonical A00 36 plus exact G10 pair, exclude parallel successors',()=>{
 assert.equal(r.canonical.length,36);
 assert.equal(r.variants.canonical.length,38);
 assert.ok(r.g10[1].atomicDerivative&&!r.g10[1].atomicDerivative.approved);
 assert.ok(r.variants.canonical.every(x=>!r.excluded.includes(x.filename)&&!x.admitted));
 assert.equal(r.decision,'HOLD');
});
test('separate A and B variants preserve shared writer ownership boundary',()=>{
 assert.equal(r.variants.pack.length,40);
 assert.equal(r.variants.repair.length,40);
 assert.equal(new Set([...r.variants.pack,...r.variants.repair].map(x=>x.filename)).size,42);
 assert.equal(r.overlappingFunctionReplacements.length,4);
 assert.ok(r.am.every(x=>!r.variants.repair.some(y=>y.filename===x.filename)));
 assert.ok(r.bm.every(x=>!r.variants.pack.some(y=>y.filename===x.filename)));
});
