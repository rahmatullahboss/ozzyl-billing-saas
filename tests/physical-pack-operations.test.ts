import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planPhysicalPackOperation} from '../shared/physical-pack-operations.js';
const initial={
  physicalBaseUnits:'120',reservedBaseUnits:'0',sealedPackCount:'10',
  looseBaseUnits:'0',baseUnitsPerSealedPack:'12'
};
const reason='Owner-approved warehouse adjustment';
test('open/repack/packaging damage conserves one canonical stock balance',()=>{
  const opened=planPhysicalPackOperation({state:initial,kind:'OPEN',packCount:'1',reason});
  assert.equal(opened.stockBaseDelta,'0');
  assert.equal(opened.after.sealedPackCount,'9');
  assert.equal(opened.after.looseBaseUnits,'12');
  assert.equal(opened.requiresCanonicalLossWriter,false);
  const wrapped=planPhysicalPackOperation({state:opened.after,kind:'PACKAGING_DAMAGED',packCount:'1',reason});
  assert.equal(wrapped.after.physicalBaseUnits,'120');
  assert.equal(wrapped.after.sealedPackCount,'8');
  assert.equal(wrapped.after.looseBaseUnits,'24');
  const repacked=planPhysicalPackOperation({state:wrapped.after,kind:'REPACK',packCount:'2',reason});
  assert.deepEqual(repacked.after,initial);
});
test('expired packs have a negative stock delta and require canonical loss writer',()=>{
  const loss=planPhysicalPackOperation({state:initial,kind:'EXPIRE',packCount:'2',reason});
  assert.equal(loss.stockBaseDelta,'-24');
  assert.equal(loss.after.physicalBaseUnits,'96');
  assert.equal(loss.after.sealedPackCount,'8');
  assert.equal(loss.after.looseBaseUnits,'0');
  assert.equal(loss.requiresCanonicalLossWriter,true);
});
test('authorized direct reversal rejects changed state and non-reversible loss',()=>{
  const opened=planPhysicalPackOperation({state:initial,kind:'OPEN',packCount:'2',reason});
  const prior={kind:'OPEN' as const,packCount:'2',before:opened.before,after:opened.after};
  const restored=planPhysicalPackOperation({
    state:opened.after,kind:'REVERSE',packCount:'2',reason,prior
  });
  assert.deepEqual(restored.after,initial);
  assert.throws(()=>planPhysicalPackOperation({
    state:initial,kind:'REVERSE',packCount:'2',reason,prior
  }),/STATE_CHANGED/);
  assert.throws(()=>planPhysicalPackOperation({
    state:opened.after,kind:'REVERSE',packCount:'2',reason,
    prior:{...prior,kind:'DAMAGE_STOCK' as any}
  }),/EVIDENCE_REQUIRED/);
});
test('reject reservations, shortages, invalid quantities and bad reason',()=>{
  assert.throws(()=>planPhysicalPackOperation({
    state:{...initial,reservedBaseUnits:'1'},kind:'OPEN',packCount:'1',reason
  }),/RESERVATION/);
  assert.throws(()=>planPhysicalPackOperation({
    state:initial,kind:'EXPIRE',packCount:'11',reason
  }),/INSUFFICIENT_SEALED/);
  assert.throws(()=>planPhysicalPackOperation({
    state:initial,kind:'OPEN',packCount:'0',reason
  }),/COUNT_INVALID/);
  assert.throws(()=>planPhysicalPackOperation({
    state:initial,kind:'OPEN',packCount:'1',reason:'oops'
  }),/REASON_REQUIRED/);
});
