import {test} from 'node:test';
import assert from 'node:assert/strict';
import {orderReturnInput} from '../src/order-delivery-schema.js';
test('tracked return requires explicit full-unhanded confirmation and exact integer manual refund',()=>{
  const body={confirmed:true,scope:'FULL_UNDELIVERED',reason:'Customer cancelled before delivery',
    expectedCreditMinor:9000,refundAmountMinor:9000,method:'CASH'};
  assert.equal(orderReturnInput.safeParse(body).success,true);
  for(const invalid of [
    {...body,confirmed:false},{...body,scope:'PARTIAL'},
    {...body,physicalReceived:true},{...body,restock:true},
    {...body,refundAmountMinor:0},{...body,refundAmountMinor:0.5},
    {...body,expectedCreditMinor:Number.MAX_SAFE_INTEGER+1},
    {...body,method:'GATEWAY'},{...body,items:[]}
  ])assert.equal(orderReturnInput.safeParse(invalid).success,false);
});
