import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planSupplierReturnCredit} from '../shared/supplier-return-credit.js';
const example={receivedBaseUnits:'120',receivedCostMinor:'10000',returnedBeforeBaseUnits:'0',returnBaseUnits:'36'};
test('partial supplier return generates only proportional credit',()=>{
  const p=planSupplierReturnCredit(example);
  assert.equal(p.creditMinor,'3000');assert.equal(p.remainingReturnableBaseUnits,'84');
  assert.equal(p.fullyReturned,false);
});
test('following return completes exactly to receipt value',()=>{
  const p=planSupplierReturnCredit({...example,returnedBeforeBaseUnits:'36',returnBaseUnits:'84'});
  assert.equal(p.creditMinor,'7000');assert.equal(p.cumulativeCreditMinor,'10000');
  assert.equal(p.fullyReturned,true);
});
test('tiny-poisha multiple returns reconcile cumulative rounded price without drift',()=>{
  let total=0n;
  for(let i=0;i<3;i++){
    const p=planSupplierReturnCredit({receivedBaseUnits:'3',receivedCostMinor:'1',
      returnedBeforeBaseUnits:String(i),returnBaseUnits:'1'});
    total+=BigInt(p.creditMinor);
  }
  assert.equal(total,1n);
});
test('zero-cost physical return is supported as zero credit',()=>{
  assert.equal(planSupplierReturnCredit({...example,receivedCostMinor:'0'}).creditMinor,'0');
});
test('fences zero/over-receipt, malformed quantities and money overflow',()=>{
  for(const value of ['0','-1','1e2','0.5','01','1000000001']){
    assert.throws(()=>planSupplierReturnCredit({...example,returnBaseUnits:value}));
  }
  assert.throws(()=>planSupplierReturnCredit({...example,returnedBeforeBaseUnits:'119',returnBaseUnits:'2'}));
  assert.throws(()=>planSupplierReturnCredit({...example,receivedCostMinor:'9007199254740992'}));
});
test('same immutable historical cost and quantity returns same plan',()=>{
  assert.deepEqual(planSupplierReturnCredit(example),planSupplierReturnCredit({...example}));
});
