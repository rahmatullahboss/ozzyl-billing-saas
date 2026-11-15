import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planPackReclassification,validatePackAllocation} from '../shared/physical-pack-allocations.js';

const initial={
  physicalBaseUnits:'120',reservedBaseUnits:'0',sealedPackCount:'10',
  looseBaseUnits:'0',baseUnitsPerSealedPack:'12'
};
test('opening and repacking box conserves canonical physical stock and costs',()=>{
  const opened=planPackReclassification({state:initial,kind:'OPEN',packCount:'2'});
  assert.equal(opened.sealedPackDelta,'-2');
  assert.equal(opened.looseBaseDelta,'24');
  assert.equal(opened.stockBaseDelta,'0');
  assert.deepEqual(opened.after,{...initial,sealedPackCount:'8',looseBaseUnits:'24'});
  validatePackAllocation(opened.after);
  const repacked=planPackReclassification({state:opened.after,kind:'REPACK',packCount:'1'});
  assert.equal(repacked.stockBaseDelta,'0');
  assert.deepEqual(repacked.after,{...initial,sealedPackCount:'9',looseBaseUnits:'12'});
});
test('do not reopen more packs, repack unavailable loose stock or change unknown reservations',()=>{
  assert.throws(()=>planPackReclassification({state:initial,kind:'OPEN',packCount:'11'}),/INSUFFICIENT_SEALED/);
  assert.throws(()=>planPackReclassification({state:initial,kind:'REPACK',packCount:'1'}),/INSUFFICIENT_LOOSE/);
  const withReserve={...initial,reservedBaseUnits:'1'};
  assert.throws(()=>planPackReclassification({state:withReserve,kind:'OPEN',packCount:'1'}),/RESERVATION_ALLOCATION_REQUIRED/);
  assert.throws(()=>planPackReclassification({state:initial,kind:'OPEN',packCount:'0'}),/PACK_COUNT_ZERO/);
  assert.throws(()=>planPackReclassification({state:initial,kind:'OPEN',packCount:'0.5'}),/PACK_COUNT_INVALID/);
});
test('invalid/duplicated allocation fails before any mutation',()=>{
  for(const state of [
    {...initial,looseBaseUnits:'12'},
    {...initial,physicalBaseUnits:'100'},
    {...initial,reservedBaseUnits:'121'},
    {...initial,sealedPackCount:'-2'},
    {...initial,baseUnitsPerSealedPack:'0'}
  ])assert.throws(()=>validatePackAllocation(state));
  assert.equal(initial.sealedPackCount,'10');
});
