import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planCycleCount} from '../shared/stock-cycle-count.js';

const base={unitCode:'PCS' as const,countedQuantity:'9',observedBaseUnits:'10',
  observedStockRevision:'8',lockedBaseUnits:'10',lockedStockRevision:'8',
  reservedBaseUnits:'3',varianceReason:'Damaged goods counted'};
test('G07 shrinkage is exact, preserves reserved stock and needs approval',()=>{
  const r=planCycleCount(base);
  assert.deepEqual(r,{beforeBaseUnits:'10',countedBaseUnits:'9',
    reservedBaseUnits:'3',availableAfterBaseUnits:'6',varianceBaseUnits:'-1',
    kind:'SHRINKAGE',requiresApproval:true,stockRevision:'8',
    varianceReason:'Damaged goods counted'});
  assert.equal(Object.isFrozen(r),true);
});
test('G07 matched physical count needs no variance approval',()=>{
  assert.deepEqual(planCycleCount({...base,countedQuantity:'10',varianceReason:null}),{
    beforeBaseUnits:'10',countedBaseUnits:'10',reservedBaseUnits:'3',
    availableAfterBaseUnits:'7',varianceBaseUnits:'0',kind:'MATCH',
    requiresApproval:false,stockRevision:'8',varianceReason:null});
});
test('G07 surplus and decimal weight count use integer grams',()=>{
  const r=planCycleCount({...base,unitCode:'KG',countedQuantity:'5.500',
    observedBaseUnits:'5000',lockedBaseUnits:'5000',reservedBaseUnits:'2000',
    varianceReason:'Extra received stock'});
  assert.equal(r.countedBaseUnits,'5500');
  assert.equal(r.availableAfterBaseUnits,'3500');
  assert.equal(r.varianceBaseUnits,'500');
  assert.equal(r.kind,'SURPLUS');
});
test('G07 concurrent sale or ABA movement invalidates earlier stock revision',()=>{
  assert.throws(()=>planCycleCount({...base,lockedBaseUnits:'9'}),/COUNT_STOCK_STALE/);
  assert.throws(()=>planCycleCount({...base,lockedStockRevision:'10'}),/COUNT_STOCK_STALE/);
  assert.throws(()=>planCycleCount({...base,observedBaseUnits:'12',lockedBaseUnits:'10'}),/COUNT_STOCK_STALE/);
});
test('G07 never reallocates reserved stock or permits invalid count',()=>{
  assert.throws(()=>planCycleCount({...base,countedQuantity:'2'}),/COUNT_BELOW_RESERVED/);
  assert.throws(()=>planCycleCount({...base,reservedBaseUnits:'11'}),/COUNT_RESERVATION_INVARIANT/);
  assert.throws(()=>planCycleCount({...base,countedQuantity:'0',reservedBaseUnits:'0',varianceReason:''}),/COUNT_VARIANCE_REASON_REQUIRED/);
  assert.throws(()=>planCycleCount({...base,countedQuantity:'9',varianceReason:'x'}),/COUNT_VARIANCE_REASON_REQUIRED/);
});
test('G07 rejects fractional piece, excessive base units, negative, float and invalid revisions',()=>{
  for(const countedQuantity of ['0.5','-1','1e3','1.0001'])
    assert.throws(()=>planCycleCount({...base,countedQuantity}));
  assert.throws(()=>planCycleCount({...base,lockedBaseUnits:'1000000001'}));
  assert.throws(()=>planCycleCount({...base,reservedBaseUnits:'2.1'}));
  assert.throws(()=>planCycleCount({...base,observedStockRevision:'-1'}));
});
