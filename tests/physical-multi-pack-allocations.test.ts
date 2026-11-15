import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  validateMultiPackAllocation,planMultiPackReclassification
} from '../shared/physical-multi-pack-allocations.js';
const box='11111111-1111-4111-8111-111111111111';
const carton='22222222-2222-4222-8222-222222222222';
const state={
  physicalBaseUnits:'252',reservedBaseUnits:'0',looseBaseUnits:'12',
  sealedUnits:[
    {sellingUnitId:carton,baseUnitsPerPack:'120',sealedPackCount:'1'},
    {sellingUnitId:box,baseUnitsPerPack:'12',sealedPackCount:'10'}
  ]
};
test('nested cartons and boxes remain a single 252-piece stock balance',()=>{
  validateMultiPackAllocation(state);
  const opened=planMultiPackReclassification({
    state,sellingUnitId:carton,kind:'OPEN',packCount:'1'
  });
  assert.equal(opened.stockBaseDelta,'0');
  assert.equal(opened.after.looseBaseUnits,'132');
  assert.equal(opened.after.sealedUnits[0].sealedPackCount,'0');
  const boxes=planMultiPackReclassification({
    state:opened.after,sellingUnitId:box,kind:'REPACK',packCount:'11'
  });
  assert.equal(boxes.after.looseBaseUnits,'0');
  assert.equal(boxes.after.sealedUnits[1].sealedPackCount,'21');
  assert.equal(boxes.after.physicalBaseUnits,'252');
  validateMultiPackAllocation(boxes.after);
});
test('multilevel pack selection rejects unknown unit, missing stock, reservations and duplicate profile',()=>{
  assert.throws(()=>planMultiPackReclassification({
    state,sellingUnitId:carton,kind:'REPACK',packCount:'1'
  }),/INSUFFICIENT_LOOSE/);
  assert.throws(()=>planMultiPackReclassification({
    state,sellingUnitId:'33333333-3333-4333-8333-333333333333',
    kind:'OPEN',packCount:'1'
  }),/PROFILE_NOT_FOUND/);
  assert.throws(()=>planMultiPackReclassification({
    state:{...state,reservedBaseUnits:'1'},
    sellingUnitId:box,kind:'OPEN',packCount:'1'
  }),/RESERVATION/);
  assert.throws(()=>validateMultiPackAllocation({
    ...state,sealedUnits:[...state.sealedUnits,state.sealedUnits[0]]
  }),/DUPLICATE_PROFILE/);
  assert.throws(()=>validateMultiPackAllocation({
    ...state,looseBaseUnits:'13'
  }),/STOCK_CONSERVATION/);
});
