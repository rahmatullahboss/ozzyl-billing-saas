import test from 'node:test';
import assert from 'node:assert/strict';
import {planPurchaseReceiptQuantity} from '../shared/purchase-receiving-quantity.js';
const sample={orderedPacks:'10',baseUnitsPerPack:'12',receivedBeforeBaseUnits:'0',receivePacks:'3',costPerPackMinor:'10000'};
test('10 cartons of 12: partial receipt adds exactly 36 units, not ordered 120',()=>{
  assert.deepEqual(planPurchaseReceiptQuantity(sample),{
    orderedBaseUnits:'120',previousReceivedBaseUnits:'0',receivedBaseUnits:'36',
    cumulativeReceivedBaseUnits:'36',remainingBaseUnits:'84',receiptCostMinor:'30000',
    cumulativeReceivedCostMinor:'30000',fullyReceived:false
  });
});
test('second delivery completes only remaining cartons',()=>{
  const p=planPurchaseReceiptQuantity({...sample,receivedBeforeBaseUnits:'36',receivePacks:'7'});
  assert.equal(p.remainingBaseUnits,'0');assert.equal(p.receivedBaseUnits,'84');
  assert.equal(p.receiptCostMinor,'70000');assert.equal(p.fullyReceived,true);
});
test('weight UOM: two 25kg sacks purchased; first receiving adds 25000 grams',()=>{
  const p=planPurchaseReceiptQuantity({orderedPacks:'2',baseUnitsPerPack:'25000',receivedBeforeBaseUnits:'0',receivePacks:'1',costPerPackMinor:'150000'});
  assert.equal(p.orderedBaseUnits,'50000');assert.equal(p.receivedBaseUnits,'25000');assert.equal(p.receiptCostMinor,'150000');
});
test('three decimal fractional packages only when resulting base units are integral',()=>{
  assert.equal(planPurchaseReceiptQuantity({orderedPacks:'1.500',baseUnitsPerPack:'2',receivedBeforeBaseUnits:'0',receivePacks:'0.500',costPerPackMinor:'101'}).receivedBaseUnits,'1');
  assert.throws(()=>planPurchaseReceiptQuantity({orderedPacks:'1',baseUnitsPerPack:'1',receivedBeforeBaseUnits:'0',receivePacks:'0.5',costPerPackMinor:'100'}),/fractional base units/);
});
test('over-receipt and bad existing cumulative counts are blocked',()=>{
  assert.throws(()=>planPurchaseReceiptQuantity({...sample,receivedBeforeBaseUnits:'120',receivePacks:'1'}),/exceeds outstanding/);
  assert.throws(()=>planPurchaseReceiptQuantity({...sample,receivedBeforeBaseUnits:'121',receivePacks:'1'}),/previous receiving exceeds/);
});
test('partial-cost rounding reconciles to full total with no drift',()=>{
  const input={orderedPacks:'3',baseUnitsPerPack:'1',costPerPackMinor:'1'};
  let before='0',sum=0n;
  for(let i=0;i<3;i++){const p=planPurchaseReceiptQuantity({...input,receivedBeforeBaseUnits:before,receivePacks:'1'});sum+=BigInt(p.receiptCostMinor);before=p.cumulativeReceivedBaseUnits;}
  assert.equal(sum,3n);
  const half={orderedPacks:'2',baseUnitsPerPack:'2',costPerPackMinor:'1'};
  const a=planPurchaseReceiptQuantity({...half,receivedBeforeBaseUnits:'0',receivePacks:'0.5'});
  const b=planPurchaseReceiptQuantity({...half,receivedBeforeBaseUnits:'1',receivePacks:'1.5'});
  assert.equal(BigInt(a.receiptCostMinor)+BigInt(b.receiptCostMinor),2n);
});
test('strict reject of scientific notation, negatives, excess precision, zero and overflow',()=>{
  for(const receivePacks of ['0','-1','1e3','0.0001','1.0000','1,5','0.000']){
    assert.throws(()=>planPurchaseReceiptQuantity({...sample,receivePacks}));
  }
  assert.throws(()=>planPurchaseReceiptQuantity({...sample,baseUnitsPerPack:'1000000001'}));
  assert.throws(()=>planPurchaseReceiptQuantity({...sample,costPerPackMinor:'10000000001'}));
});
test('same deterministic input creates identical plan, no stock or DB writes',()=>{
  assert.deepEqual(planPurchaseReceiptQuantity(sample),planPurchaseReceiptQuantity({...sample}));
});
