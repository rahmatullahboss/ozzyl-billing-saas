import assert from 'node:assert/strict';
import test from 'node:test';
import {finalExtensions} from '../scripts/mig-p0-final-extension-inventory.mjs';
const r=finalExtensions();
test('all latest candidate sources are pinned and ordered without admission',()=>{
 assert.equal(r.variants.latestPack.length,42);
 assert.equal(r.variants.latestRepair.length,43);
 assert.equal(new Set([...r.variants.latestPack,...r.variants.latestRepair].map(x=>x.filename)).size,45);
 assert.ok(r.common.every(x=>r.variants.latestPack.includes(x)&&r.variants.latestRepair.includes(x)));
 assert.ok(r.variants.latestRepair.includes(r.nonstock));
 assert.ok(!r.variants.latestPack.includes(r.nonstock));
 assert.ok(Object.values(r.variants).flat().every(x=>!x.admitted));
});
test('independent canonical certification does not waive later partial return overlap',()=>{
 assert.equal(r.overlap.length,4);
 assert.match(r.independent.scope,/canonical 36 only/);
 assert.match(r.independent.scope,/strict catalog gate still HOLD/);
 assert.equal(r.decision,'HOLD');
});
