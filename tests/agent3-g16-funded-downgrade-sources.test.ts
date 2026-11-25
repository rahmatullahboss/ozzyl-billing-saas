import test from 'node:test';
import assert from 'node:assert/strict';
import type {PoolClient} from 'pg';
import type {ShopActor} from '../src/auth.js';
import {planG16FundedSettlement} from '../src/commerce/exchange-g16-funded-downgrade-contract.js';
import {
  verifyG16FundedDowngradePhysicalPayoutTx,
  allocateG16FundedDowngradeOriginalPaymentsTx
} from '../src/commerce/exchange-g16-funded-downgrade-sources.js';

const actor={id:'actor-id',shopId:'shop-id',role:'OWNER'} as ShopActor;
const p=planG16FundedSettlement({
  returnedCreditMinor:'5000',originalPriorRemainingDueMinor:'3000',
  originalDueReleasedMinor:'3000',originalRemainingDueAfterMinor:'0',
  refundablePaidBackingMinor:'2000',internalCreditPossibleMinor:'1500',
  physicalRefundPossibleMinor:'500',replacementTotalMinor:'1500'
});
const source={
  claimId:'claim',originalInvoiceId:'original-invoice',
  originalReturnId:'original-return',originalInternalRefundId:'internal-refund',
  cashRefundId:'cash-refund',originalInternalAllocationId:'g10-allocation',
  shiftId:'shift'
};
const good={
  original_return_id:'original-return',cash_refund_id:'cash-refund',
  physical_payout_id:'payout',physically_disbursed_minor:'500',
  allocation_id:'g10-allocation',refund_record_id:'cash-refund',
  amount_minor:'500',method:'CASH',shift_id:'shift',
  drawer_event_id:'payout',drawer_event_kind:'CASH_REFUND',
  drawer_amount_minor:'500',refund_method:'CASH',
  refund_amount_minor:'500',recorded_only:true,
  payout_actor_id:'actor-id',drawer_actor_id:'actor-id',owner_user_id:'actor-id'
};
const db=(rows:unknown[])=>({
  query:async(sql:string,values:unknown[])=>{
    assert.match(sql,/pg_current_xact_id\(\)/);
    assert.match(sql,/g10_exchange_cash_refund_links/);
    assert.match(sql,/cash_refund_payouts/);
    assert.match(sql,/cash_drawer_events/);
    assert.deepEqual(values,[
      'shop-id','original-return','g10-allocation','cash-refund',
      'original-invoice','internal-refund','actor-id','shift'
    ]);
    return {rows,rowCount:rows.length};
  }
} as unknown as PoolClient);

test('funded 500 cash downgrade requires actual same-XID original G10 + 038 rows',async()=>{
  assert.deepEqual(await verifyG16FundedDowngradePhysicalPayoutTx(
    db([good]),actor,p,source),{
    cashRefundId:'cash-refund',physicalPayoutId:'payout',
    drawerEventId:'payout',physicalCashRefundMinor:'500',
    postingAllowed:false,commitCertified:false
  });
});
test('missing original 038 cash record fails closed before either source allocation',async()=>{
  await assert.rejects(
    allocateG16FundedDowngradeOriginalPaymentsTx(
      db([]),actor,'f'.repeat(64),source,p
    ),{code:'G16_FUNDED_DOWNGRADE_038_COMMITTED_SOURCE_MISSING'});
});
test('wrong shop, drawer, amount or actor evidence fails closed',async()=>{
  for(const mutated of [
    {...good,amount_minor:'499'},
    {...good,drawer_amount_minor:'499'},
    {...good,physical_payout_id:'different'},
    {...good,refund_method:'EXCHANGE_CREDIT'},
    {...good,recorded_only:false},
    {...good,owner_user_id:'other-owner'},
    {...good,drawer_actor_id:'different-actor'},
    {...good,shift_id:'other-shift'}
  ]){
    await assert.rejects(
      verifyG16FundedDowngradePhysicalPayoutTx(db([mutated]),actor,p,source)
    );
  }
  await assert.rejects(
    verifyG16FundedDowngradePhysicalPayoutTx(
      db([good,good]),actor,p,source
    ),{code:'G16_FUNDED_DOWNGRADE_038_COMMITTED_SOURCE_MISSING'});
});
