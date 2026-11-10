import {test} from 'node:test';
import assert from 'node:assert/strict';
import {splitSupplierReturnCredit,remainingSupplierRefund,checkedSupplierMoney} from '../shared/supplier-paid-return.js';
import {planSupplierReturnCredit} from '../shared/supplier-return-credit.js';

const scenarios=[
  ['unpaid partial', '10000','0','0','2500','2500','0','7500'],
  ['unpaid full', '10000','0','0','10000','10000','0','0'],
  ['part paid, small return', '10000','4000','0','2500','2500','0','3500'],
  ['part paid crosses AP', '10000','7500','0','4000','2500','1500','0'],
  ['fully paid return', '10000','10000','0','3000','0','3000','0'],
  ['prior AP offsets', '10000','4000','2000','6000','4000','2000','0'],
  ['zero cost', '10000','0','0','0','0','0','10000'],
  ['exact last poisha', '7','5','0','2','2','0','0'],
  ['one poisha paid', '7','1','0','7','6','1','0'],
  ['all due previously zeroed', '100','0','100','20','0','20','0'],
  ['zero original and zero credit', '0','0','0','0','0','0','0'],
  ['safe integer ceiling', '9007199254740991','0','0','1','1','0','9007199254740990']
] as const;
for(const [title,originalMinor,paidMinor,apOffsetBeforeMinor,creditMinor,apOffsetMinor,refundReceivableMinor,remainingDueMinor] of scenarios){
  test('039 money: '+title,()=>{
    const r=splitSupplierReturnCredit({originalMinor,paidMinor,apOffsetBeforeMinor,creditMinor});
    assert.equal(r.apOffsetMinor,apOffsetMinor);
    assert.equal(r.refundReceivableMinor,refundReceivableMinor);
    assert.equal(r.remainingDueMinor,remainingDueMinor);
    assert.equal(BigInt(r.apOffsetMinor)+BigInt(r.refundReceivableMinor),BigInt(creditMinor));
    assert.ok(BigInt(r.remainingDueMinor)>=0n);
  });
}
test('039 split rounding of a 7-poisha accepted 3-piece line',()=>{
  let cumulative='0',credits=0n;
  for(const expected of ['2','3','2']){
    const plan=planSupplierReturnCredit({receivedBaseUnits:'3',receivedCostMinor:'7',
      returnedBeforeBaseUnits:cumulative,returnBaseUnits:'1'});
    assert.equal(plan.creditMinor,expected);
    credits+=BigInt(plan.creditMinor);
    cumulative=plan.cumulativeReturnedBaseUnits;
  }
  assert.equal(credits,7n);
});
test('039 refund: partial receipt is exact and no over-collection',()=>{
  assert.equal(remainingSupplierRefund({claimMinor:'1500',receivedMinor:'0',newReceiptMinor:'1000'}),'500');
  assert.equal(remainingSupplierRefund({claimMinor:'1500',receivedMinor:'1000',newReceiptMinor:'500'}),'0');
  assert.throws(()=>remainingSupplierRefund({claimMinor:'1500',receivedMinor:'1000',newReceiptMinor:'501'}));
  assert.throws(()=>remainingSupplierRefund({claimMinor:'1500',receivedMinor:'1600',newReceiptMinor:'1'}));
});
test('039 unsafe / malformed amounts are rejected',()=>{
  for(const raw of ['-1','1.1','1e3','01','', '9007199254740992','Infinity']){
    assert.throws(()=>checkedSupplierMoney(raw),raw);
  }
  assert.throws(()=>splitSupplierReturnCredit({originalMinor:'1000',paidMinor:'900',
    apOffsetBeforeMinor:'200',creditMinor:'1'}));
  assert.throws(()=>remainingSupplierRefund({claimMinor:'1',receivedMinor:'0',newReceiptMinor:'0'}));
});
