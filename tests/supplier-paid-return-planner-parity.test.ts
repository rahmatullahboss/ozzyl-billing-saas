import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planSupplierReturnCredit} from '../shared/supplier-return-credit.js';
import {planSupplierPaidReturnAllocation,planSupplierRefundReceipt}
  from '../shared/supplier-paid-return-allocation.js';
import {splitSupplierReturnCredit,remainingSupplierRefund}
  from '../shared/supplier-paid-return.js';

/** Coordinator parity proof: one source line, progressive physical returns.
 * The old 039 splitter and the new validated allocator must agree on every
 * legitimate AP/receivable transition. The latter additionally fails closed
 * on impossible historical aggregates before the route posts stock or cash.
 */
test('039: stronger planner preserves valid existing split across 2,250 cumulative returns',()=>{
  let cases=0;
  for(let original=0;original<=150;original++){
    for(const paid of new Set([0,Math.floor(original/2),original])){
      let offset=0n,receivable=0n,credited=0n,received=0n;
      for(let piece=0;piece<5;piece++){
        const returnLine={receivedBaseUnits:'5',receivedCostMinor:String(original),
          returnedBeforeBaseUnits:String(piece),returnBaseUnits:'1'};
        const line=planSupplierReturnCredit(returnLine);
        const old=splitSupplierReturnCredit({
          originalMinor:String(original),paidMinor:String(paid),
          apOffsetBeforeMinor:String(offset),creditMinor:line.creditMinor
        });
        const next=planSupplierPaidReturnAllocation({
          originalMinor:String(original),paidMinor:String(paid),
          apOffsetBeforeMinor:String(offset),
          refundReceivableBeforeMinor:String(receivable),
          refundReceivedBeforeMinor:String(received),
          creditedBeforeMinor:String(credited),returnLine
        });
        assert.equal(next.creditedMinor,line.creditMinor);
        assert.equal(next.apOffsetMinor,old.apOffsetMinor);
        assert.equal(next.refundReceivableMinor,old.refundReceivableMinor);
        assert.equal(next.dueBeforeMinor,old.dueBeforeMinor);
        assert.equal(next.dueAfterMinor,old.remainingDueMinor);
        offset=BigInt(next.apOffsetTotalMinor);
        receivable=BigInt(next.refundReceivableTotalMinor);
        credited=BigInt(next.creditedTotalMinor);
        // Independently record partial supplier-to-shop evidence; it must
        // never alter AP, original payments or the next physical return cost.
        const outstanding=receivable-received;
        const amount=outstanding/3n;
        if(amount>0n){
          const receipt=planSupplierRefundReceipt({
            refundReceivableMinor:String(receivable),
            refundReceivedBeforeMinor:String(received),amountMinor:String(amount)
          });
          const oldDue=remainingSupplierRefund({
            claimMinor:String(receivable),receivedMinor:String(received),newReceiptMinor:String(amount)
          });
          assert.equal(receipt.refundDueMinor,oldDue);
          assert.equal(receipt.recordedOnly,true);
          received=BigInt(receipt.refundReceivedMinor);
        }
        cases++;
      }
      assert.equal(credited,BigInt(original));
      assert.equal(offset+receivable,credited);
      assert.ok(BigInt(paid)+offset<=BigInt(original));
      assert.ok(receivable<=BigInt(paid));
      assert.ok(received<=receivable);
    }
  }
  assert.equal(cases,2250,'unexpected scenario discovery count');
});

test('039: stronger planner rejects malformed historical aggregates missed by split-only check',()=>{
  const basic={originalMinor:'100',paidMinor:'20',apOffsetBeforeMinor:'0',creditMinor:'5'};
  assert.equal(splitSupplierReturnCredit(basic).apOffsetMinor,'5');
  const row={receivedBaseUnits:'10',receivedCostMinor:'100',returnedBeforeBaseUnits:'0',returnBaseUnits:'1'};
  const valid={originalMinor:'100',paidMinor:'20',apOffsetBeforeMinor:'0',
    refundReceivableBeforeMinor:'0',refundReceivedBeforeMinor:'0',creditedBeforeMinor:'0',
    returnLine:row};
  assert.throws(()=>planSupplierPaidReturnAllocation({...valid,creditedBeforeMinor:'20'}),
    /physical credit total differs/);
  assert.throws(()=>planSupplierPaidReturnAllocation({
    ...valid,refundReceivableBeforeMinor:'10',creditedBeforeMinor:'10'
  }),/refund receivable exceeds recorded supplier payments|prior refund receivable cannot coexist/);
  assert.throws(()=>planSupplierPaidReturnAllocation({
    ...valid,refundReceivableBeforeMinor:'5',creditedBeforeMinor:'5',
    refundReceivedBeforeMinor:'6'
  }),/refund received exceeds receivable/);
  assert.throws(()=>planSupplierPaidReturnAllocation({
    ...valid,refundReceivableBeforeMinor:'5',creditedBeforeMinor:'5'
  }),/prior refund receivable cannot coexist/);
});
