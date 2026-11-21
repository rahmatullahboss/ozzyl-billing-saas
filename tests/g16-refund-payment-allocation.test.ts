import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allocationPayload,emptyAllocation} from '../web/retail/RefundPaymentAllocation.js';
import type {RefundAllocationEvidence} from '../shared/order-delivery-contract.js';
const e:RefundAllocationEvidence={available:true,historyComplete:true,unallocatedRefundMinor:'0',history:[],sources:[
 {paymentId:'first',method:'CASH',collectedBranchId:'a',receivedAt:'2026-11-20T03:00:00Z',remainingMinor:'101'},
 {paymentId:'second',method:'MANUAL_BANK',collectedBranchId:'b',receivedAt:'2026-11-20T04:00:00Z',remainingMinor:'200'}]};
test('explicit original payment allocation uses exact poisha, no auto-attribution',()=>{
 assert.equal(allocationPayload(e,emptyAllocation(),200),undefined);
 assert.deepEqual(allocationPayload(e,{enabled:true,amounts:{first:'1.01',second:'0.99'}},200),[
  {paymentId:'first',amountMinor:101},{paymentId:'second',amountMinor:99}]);
});
test('allocation rejects stale balance, unknown payment, fractional poisha and partial total',()=>{
 for(const amounts of <Record<string,string>[]>[{first:'1.02',second:'0.98'},{unknown:'2'},{first:'1.001',second:'1'},{first:'1'}])
   assert.equal(allocationPayload(e,{enabled:true,amounts},200),null);
 assert.equal(allocationPayload({...e,available:false},{enabled:true,amounts:{first:'1'}},100),null);
 assert.equal(allocationPayload(e,{enabled:true,amounts:{first:'0'}},0),null);
});
