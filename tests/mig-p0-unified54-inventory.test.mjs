import assert from 'node:assert/strict';
import test from 'node:test';
import {unified54} from '../scripts/mig-p0-unified54-inventory.mjs';
const r=unified54();
test('exact 53 A00 common candidates plus G10, each 54th independently pinned',()=>{
 assert.equal(r.commonA00,53);
 assert.equal(r.variants.opened.length,56);
 assert.equal(r.variants.quarantine.length,56);
 assert.deepEqual(r.variants.opened.slice(0,55).map(x=>x.sha256),r.variants.quarantine.slice(0,55).map(x=>x.sha256));
 assert.equal(new Set([...r.variants.opened,...r.variants.quarantine].map(x=>x.filename)).size,57);
 assert.ok(Object.values(r.variants).flat().every(x=>!x.admitted&&!r.excluded.includes(x.filename)));
});
test('parallel transfer successor overlap prevents blind admission',()=>{
 assert.deepEqual(r.sharedFinalFunctionReplacements,['g16_serial_apply_exact_transfer','g16_serial_verify_original_transfer_event']);
 assert.equal(r.decision,'HOLD');
});

test('unified successor preserves both original alternative bytes and reconciles transfer functions',()=>{
 assert.equal(r.unified.length,58);
 assert.deepEqual(r.unified.slice(0,56).map(x=>x.sha256),r.variants.opened.map(x=>x.sha256));
 assert.equal(r.unified[56].sha256,r.variants.quarantine.at(-1).sha256);
 assert.equal(r.unified.at(-1).filename,'a00_pack_quarantine_opened_loose_compat_UNNUMBERED.sql');
 assert.ok(r.unified.every(x=>!x.admitted));
});
