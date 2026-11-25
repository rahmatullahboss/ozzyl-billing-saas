import test from 'node:test';
import assert from 'node:assert/strict';
import {
  planG16FundedSettlement,assertG16FundedDowngradeCashEvidence
} from '../src/commerce/exchange-g16-funded-downgrade-contract.js';

const base={
  returnedCreditMinor:'5000',originalPriorRemainingDueMinor:'3000',
  originalDueReleasedMinor:'3000',originalRemainingDueAfterMinor:'0',
  refundablePaidBackingMinor:'2000',internalCreditPossibleMinor:'1500',
  physicalRefundPossibleMinor:'500',replacementTotalMinor:'1500'
};
const plan=planG16FundedSettlement(base);
test('G16 funded downgrade: 5000 original / 2000 paid / 1500 replacement conserves every minor',()=>{
  assert.deepEqual(plan,{
    originalCreditMinor:'5000',originalDueReleasedMinor:'3000',
    originalPaidBackingMinor:'2000',internalCreditMinor:'1500',
    physicalCashRefundMinor:'500',replacementTotalMinor:'1500',
    replacementAdditionalCollectedMinor:'0',replacementRemainingDueMinor:'0'
  });
  assert.equal(BigInt(plan.originalDueReleasedMinor)+
    BigInt(plan.internalCreditMinor)+BigInt(plan.physicalCashRefundMinor),
  BigInt(plan.originalCreditMinor));
});
test('G16 funded downgrade: reject fictitious cash and over-applied internal credit',()=>{
  const invalid=[
    {...base,physicalRefundPossibleMinor:'0'},
    {...base,physicalRefundPossibleMinor:'501'},
    {...base,internalCreditPossibleMinor:'2000'},
    {...base,originalDueReleasedMinor:'2999'},
    {...base,originalRemainingDueAfterMinor:'1'},
    {...base,returnedCreditMinor:'4999'},
    {...base,refundablePaidBackingMinor:'0'},
    {...base,internalCreditPossibleMinor:'-1'},
    {...base,physicalRefundPossibleMinor:'9007199254740992'}
  ];
  for(const entry of invalid)
    assert.throws(()=>planG16FundedSettlement(entry));
  assert.throws(()=>planG16FundedSettlement(base,'1'));
});
test('G16 funded downgrade: exact original 038 cash payout + G10 split link required',()=>{
  const expected={
    originalReturnId:'return-1',cashRefundId:'refund-1',allocationId:'alloc-1',shiftId:'shift-1'
  };
  const payout={
    payoutId:'payout-1',drawerEventId:'payout-1',shiftId:'shift-1',
    refundRecordId:'refund-1',amountMinor:'500',method:'CASH',
    cashPhysicallyDisbursed:true,originalRefundRecordedOnly:true,
    bankSettlementVerified:false,expensePosted:false
  };
  const link={
    originalReturnId:'return-1',cashRefundId:'refund-1',
    physicalPayoutId:'payout-1',physicallyDisbursedMinor:'500',
    allocationId:'alloc-1'
  };
  assert.doesNotThrow(()=>assertG16FundedDowngradeCashEvidence(plan,expected,payout,link));
  for(const changed of [
    {...payout,cashPhysicallyDisbursed:false},
    {...payout,amountMinor:'1500'},
    {...payout,drawerEventId:'unlinked'},
    {...payout,refundRecordId:'foreign-refund'},
    {...payout,shiftId:'wrong-shift'},
    {...payout,bankSettlementVerified:true},
    {...payout,expensePosted:true}
  ])assert.throws(()=>assertG16FundedDowngradeCashEvidence(plan,expected,changed,link));
  for(const changed of [
    {...link,physicalPayoutId:'missing'},
    {...link,physicallyDisbursedMinor:'0'},
    {...link,allocationId:'foreign-allocation'},
    {...link,cashRefundId:'foreign-refund'}
  ])assert.throws(()=>assertG16FundedDowngradeCashEvidence(plan,expected,payout,changed));
});
