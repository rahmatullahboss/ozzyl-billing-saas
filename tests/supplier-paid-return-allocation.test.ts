import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planSupplierPaidReturnAllocation,planSupplierRefundReceipt,
  type SupplierPaidReturnAllocationInput} from '../shared/supplier-paid-return-allocation.js';
import {planSupplierReturnCredit} from '../shared/supplier-return-credit.js';

const setup=():SupplierPaidReturnAllocationInput=>({
  originalMinor:'10000',paidMinor:'0',apOffsetBeforeMinor:'0',
  refundReceivableBeforeMinor:'0',refundReceivedBeforeMinor:'0',creditedBeforeMinor:'0',
  returnLine:{receivedBaseUnits:'10',receivedCostMinor:'10000',returnedBeforeBaseUnits:'0',returnBaseUnits:'4'}
});
const plan=(change:Partial<SupplierPaidReturnAllocationInput>={})=>
  planSupplierPaidReturnAllocation({...setup(),...change});

test('01 unpaid payable credits only available AP',()=>{
  const p=plan();
  assert.equal(p.creditedMinor,'4000');assert.equal(p.apOffsetMinor,'4000');
  assert.equal(p.refundReceivableMinor,'0');assert.equal(p.dueAfterMinor,'6000');
});
test('02 unpaid full return offsets entire payable without receivable',()=>{
  const p=plan({returnLine:{...setup().returnLine,returnBaseUnits:'10'}});
  assert.equal(p.creditedMinor,'10000');assert.equal(p.apOffsetMinor,'10000');
  assert.equal(p.refundDueMinor,'0');assert.equal(p.dueAfterMinor,'0');assert.equal(p.fullyReturned,true);
});
test('03 part-paid credit smaller than due stays AP only',()=>{
  const p=plan({paidMinor:'2000'});assert.equal(p.dueBeforeMinor,'8000');
  assert.equal(p.apOffsetMinor,'4000');assert.equal(p.refundReceivableMinor,'0');
});
test('04 part-paid crossing due splits offset and claim',()=>{
  const p=plan({paidMinor:'7500'});assert.equal(p.dueBeforeMinor,'2500');
  assert.equal(p.apOffsetMinor,'2500');assert.equal(p.refundReceivableMinor,'1500');
  assert.equal(p.refundDueMinor,'1500');assert.equal(p.dueAfterMinor,'0');
  assert.equal(p.creditedMinor,'4000');
});
test('05 fully-paid partial return creates only a receivable',()=>{
  const p=plan({paidMinor:'10000'});
  assert.equal(p.apOffsetMinor,'0');assert.equal(p.refundReceivableMinor,'4000');
  assert.equal(p.dueAfterMinor,'0');
});
test('06 fully-paid full return creates exactly original receivable',()=>{
  const p=plan({paidMinor:'10000',returnLine:{...setup().returnLine,returnBaseUnits:'10'}});
  assert.equal(p.creditedMinor,'10000');assert.equal(p.refundDueMinor,'10000');
});
test('07 zero-cost physical return does not create a financial claim',()=>{
  const p=plan({originalMinor:'0',returnLine:{...setup().returnLine,receivedCostMinor:'0'}});
  assert.equal(p.creditedMinor,'0');assert.equal(p.apOffsetMinor,'0');
  assert.equal(p.refundReceivableMinor,'0');assert.equal(p.remainingReturnableBaseUnits,'6');
});
test('08 odd-poisha split returns reconcile original cumulative value',()=>{
  let applied='0',receivable='0',credited='0';let total=0n;
  for(let i=0;i<3;i++){
    const p=planSupplierPaidReturnAllocation({
      originalMinor:'1',paidMinor:'1',apOffsetBeforeMinor:applied,
      refundReceivableBeforeMinor:receivable,refundReceivedBeforeMinor:'0',creditedBeforeMinor:credited,
      returnLine:{receivedBaseUnits:'3',receivedCostMinor:'1',returnedBeforeBaseUnits:String(i),returnBaseUnits:'1'}
    });
    total+=BigInt(p.creditedMinor);
    applied=p.apOffsetTotalMinor;receivable=p.refundReceivableTotalMinor;credited=p.creditedTotalMinor;
  }
  assert.equal(total,1n);assert.equal(receivable,'1');assert.equal(credited,'1');
});
test('09 prior AP offset from partial return is preserved in next plan',()=>{
  const p=plan({paidMinor:'3000',apOffsetBeforeMinor:'2000',creditedBeforeMinor:'2000',
    returnLine:{...setup().returnLine,returnedBeforeBaseUnits:'2',returnBaseUnits:'3'}});
  assert.equal(p.creditedMinor,'3000');assert.equal(p.dueBeforeMinor,'5000');
  assert.equal(p.apOffsetTotalMinor,'5000');assert.equal(p.dueAfterMinor,'2000');
});
test('10 different payable receipt lines can create multiple refund claims',()=>{
  const first=plan({paidMinor:'10000',returnLine:{receivedBaseUnits:'4',receivedCostMinor:'4000',returnedBeforeBaseUnits:'0',returnBaseUnits:'2'}});
  const second=planSupplierPaidReturnAllocation({originalMinor:'10000',paidMinor:'10000',
    apOffsetBeforeMinor:first.apOffsetTotalMinor,refundReceivableBeforeMinor:first.refundReceivableTotalMinor,
    refundReceivedBeforeMinor:'0',creditedBeforeMinor:first.creditedTotalMinor,
    returnLine:{receivedBaseUnits:'6',receivedCostMinor:'6000',returnedBeforeBaseUnits:'0',returnBaseUnits:'3'}});
  assert.equal(first.refundReceivableMinor,'2000');assert.equal(second.refundReceivableMinor,'3000');
  assert.equal(second.refundReceivableTotalMinor,'5000');
});
test('11 prior recorded refund receipt remains intact across a later return',()=>{
  const p=plan({paidMinor:'10000',refundReceivableBeforeMinor:'2000',
    refundReceivedBeforeMinor:'1200',creditedBeforeMinor:'2000',
    returnLine:{...setup().returnLine,returnedBeforeBaseUnits:'2',returnBaseUnits:'2'}});
  assert.equal(p.refundReceivedMinor,'1200');assert.equal(p.refundDueMinor,'2800');
  assert.equal(p.refundReceivableMinor,'2000');
});
test('12 partial supplier cash refund receipt is recorded only',()=>{
  const p=planSupplierRefundReceipt({refundReceivableMinor:'1500',refundReceivedBeforeMinor:'0',amountMinor:'1000'});
  assert.deepEqual(p,{refundReceivedMinor:'1000',refundDueMinor:'500',recordedOnly:true});
});
test('13 full final refund receipt clears claim without posting cash',()=>{
  const p=planSupplierRefundReceipt({refundReceivableMinor:'1500',refundReceivedBeforeMinor:'1000',amountMinor:'500'});
  assert.equal(p.refundDueMinor,'0');assert.equal(p.recordedOnly,true);
});
test('14 over-receipt of supplier refund is rejected',()=>{
  assert.throws(()=>planSupplierRefundReceipt({refundReceivableMinor:'100',refundReceivedBeforeMinor:'80',amountMinor:'21'}));
});
test('15 zero-value receipt is not a real receipt',()=>{
  assert.throws(()=>planSupplierRefundReceipt({refundReceivableMinor:'100',refundReceivedBeforeMinor:'0',amountMinor:'0'}));
});
test('16 rejects supplier P + applied AP beyond original',()=>{
  assert.throws(()=>plan({paidMinor:'9000',apOffsetBeforeMinor:'2000',creditedBeforeMinor:'2000'}));
});
test('17 rejects false total of old physical credits',()=>{
  assert.throws(()=>plan({apOffsetBeforeMinor:'2000',creditedBeforeMinor:'1000'}));
});
test('18 rejects refund receivable greater than immutable paid amount',()=>{
  assert.throws(()=>plan({paidMinor:'1000',refundReceivableBeforeMinor:'1500',creditedBeforeMinor:'1500'}));
});
test('19 rejects pre-existing receivable coexisting with nonzero AP due',()=>{
  assert.throws(()=>plan({paidMinor:'5000',refundReceivableBeforeMinor:'1000',creditedBeforeMinor:'1000'}));
});
test('20 rejects refund received above recognised receivable',()=>{
  assert.throws(()=>plan({paidMinor:'10000',refundReceivableBeforeMinor:'1000',refundReceivedBeforeMinor:'1001',creditedBeforeMinor:'1000'}));
});
test('21 rejects malformed, signed, decimal, padded, exponent or unsafe poisha amounts',()=>{
  for(const bad of ['-1','+1','1.2','01','1e2',' 2','2 ','NaN','Infinity','9007199254740992','999999999999999999999']){
    assert.throws(()=>plan({paidMinor:bad}),bad);
    assert.throws(()=>planSupplierRefundReceipt({refundReceivableMinor:'100',refundReceivedBeforeMinor:'0',amountMinor:bad}),bad);
  }
});
test('22 physical returned quantity cannot exceed actually received units',()=>{
  assert.throws(()=>plan({returnLine:{...setup().returnLine,returnedBeforeBaseUnits:'9',returnBaseUnits:'2'}}));
});
test('23 receipt line cost cannot exceed linked payable original',()=>{
  assert.throws(()=>plan({returnLine:{...setup().returnLine,receivedCostMinor:'10001'}}));
});
test('24 line previous credited history cannot exceed payable credits',()=>{
  assert.throws(()=>plan({returnLine:{...setup().returnLine,returnedBeforeBaseUnits:'2',returnBaseUnits:'2'}}));
});
test('25 current total credits cannot exceed payable original',()=>{
  assert.throws(()=>plan({apOffsetBeforeMinor:'7000',creditedBeforeMinor:'7000',
    returnLine:{...setup().returnLine,returnedBeforeBaseUnits:'0',returnBaseUnits:'4'}}));
});
test('26 safe integer upper bound is exact, not rounded through JS Number',()=>{
  const high='9007199254740991';
  const p=plan({originalMinor:high,returnLine:{receivedBaseUnits:'1',receivedCostMinor:high,
    returnedBeforeBaseUnits:'0',returnBaseUnits:'1'}});
  assert.equal(p.creditedMinor,high);assert.equal(p.apOffsetMinor,high);assert.equal(p.dueAfterMinor,'0');
});
test('27 over-bound refund claim and overflow source are rejected',()=>{
  assert.throws(()=>plan({originalMinor:'9007199254740992'}));
  assert.throws(()=>planSupplierRefundReceipt({refundReceivableMinor:'9007199254740992',refundReceivedBeforeMinor:'0',amountMinor:'1'}));
});
test('28 helper reuses unchanged cumulative half-up planner output',()=>{
  const line={receivedBaseUnits:'3',receivedCostMinor:'2',returnedBeforeBaseUnits:'1',returnBaseUnits:'1'};
  const pure=planSupplierReturnCredit(line);
  const p=planSupplierPaidReturnAllocation({originalMinor:'2',paidMinor:'2',apOffsetBeforeMinor:'0',
    refundReceivableBeforeMinor:'1',refundReceivedBeforeMinor:'0',creditedBeforeMinor:'1',returnLine:line});
  assert.equal(p.creditedMinor,pure.creditMinor);assert.equal(p.fullyReturned,pure.fullyReturned);
});
test('29 property-like exhaustive bounded original/paid single full return',()=>{
  let cases=0;
  for(let original=0;original<=40;original++)for(let paid=0;paid<=original;paid++){
    const p=planSupplierPaidReturnAllocation({originalMinor:String(original),paidMinor:String(paid),
      apOffsetBeforeMinor:'0',refundReceivableBeforeMinor:'0',refundReceivedBeforeMinor:'0',creditedBeforeMinor:'0',
      returnLine:{receivedBaseUnits:'1',receivedCostMinor:String(original),returnedBeforeBaseUnits:'0',returnBaseUnits:'1'}});
    assert.equal(BigInt(p.apOffsetMinor)+BigInt(p.refundReceivableMinor),BigInt(p.creditedMinor));
    assert.equal(p.dueAfterMinor,'0');assert.equal(p.refundDueMinor,String(paid));
    assert.equal(p.apOffsetMinor,String(original-paid));
    cases++;
  }
  assert.equal(cases,861);
});
test('30 property-like split return allocation across paid balances and odd rounding',()=>{
  let cases=0;
  for(let original=0;original<=29;original++)for(let paid=0;paid<=original;paid++){
    let applied='0',receivable='0',credited='0';
    for(let step=0;step<3;step++){
      const p=planSupplierPaidReturnAllocation({originalMinor:String(original),paidMinor:String(paid),
        apOffsetBeforeMinor:applied,refundReceivableBeforeMinor:receivable,
        refundReceivedBeforeMinor:'0',creditedBeforeMinor:credited,
        returnLine:{receivedBaseUnits:'3',receivedCostMinor:String(original),
          returnedBeforeBaseUnits:String(step),returnBaseUnits:'1'}});
      applied=p.apOffsetTotalMinor;receivable=p.refundReceivableTotalMinor;credited=p.creditedTotalMinor;
      assert.equal(BigInt(applied)+BigInt(receivable),BigInt(credited));
      assert.ok(BigInt(p.dueAfterMinor)>=0n);assert.ok(BigInt(p.refundDueMinor)>=0n);
      cases++;
    }
    assert.equal(credited,String(original));assert.equal(receivable,String(paid));
  }
  assert.equal(cases,1395);
});
test('31 deterministic replay of identical domain input has no side effects',()=>{
  const input={...setup(),paidMinor:'7500'};
  const once=planSupplierPaidReturnAllocation(input),twice=planSupplierPaidReturnAllocation(input);
  assert.deepEqual(twice,once);
  assert.equal(input.paidMinor,'7500');
});
test('32 remaining physical credit tracked independently of current supplier AP',()=>{
  const p=plan({paidMinor:'9000',returnLine:{...setup().returnLine,returnBaseUnits:'3'}});
  assert.equal(p.creditedMinor,'3000');assert.equal(p.apOffsetMinor,'1000');
  assert.equal(p.refundReceivableMinor,'2000');assert.equal(p.remainingLineCreditMinor,'7000');
});
