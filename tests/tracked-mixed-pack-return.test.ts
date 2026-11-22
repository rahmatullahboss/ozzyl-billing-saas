import test from 'node:test';
import assert from 'node:assert/strict';
import {mixedPackRestockBase} from '../shared/tracked-mixed-pack-return.js';
import {acceptPartialQuote,type TrackedOrderDetailResponse,type TrackedPartialQuoteDraft} from '../web/order-delivery-api.js';
const groups=[{physicalId:'box-a',factor:2,serialKeys:['SERIAL-A','SERIAL-B']},{physicalId:'box-b',factor:2,serialKeys:['SERIAL-C','SERIAL-D']},{physicalId:'box-c',factor:2,serialKeys:['SERIAL-E','SERIAL-F']}];
const base={receivedQuantity:'2',sellingFactor:'2',physicalPackIds:['box-a','box-b'],intactSealsInspected:true as const,damagedPackSerialNumbers:[' serial-c ','SERIAL-D'],groups};
test('mixed quote exact original partition restores only intact members',()=>{
 assert.equal(mixedPackRestockBase(base),2);
 for(const damage of [['SERIAL-C'],['SERIAL-A','SERIAL-C'],['SERIAL-C','SERIAL-C'],['SERIAL-E','SERIAL-F'],['SERIAL-A','SERIAL-B','SERIAL-C','SERIAL-D']]){
  assert.equal(mixedPackRestockBase({...base,damagedPackSerialNumbers:damage}),null);
 }
 assert.equal(mixedPackRestockBase({...base,physicalPackIds:['box-a','box-a']}),null);
 assert.equal(mixedPackRestockBase({...base,intactSealsInspected:undefined}),null);
 assert.equal(mixedPackRestockBase({...base,groups:[...groups,groups[0]]}),null);
});
test('client refuses quote substituting damaged member evidence or restoring entire mixed line',()=>{
 const detail={order:{invoiceId:'invoice',updatedAt:'2026-11-22T00:00:00Z',creditAdjustmentMinor:0,refundedMinor:0,totalMinor:600,receivedMinor:0,lineItems:[{id:'line',sellingFactor:'2',sealedPackGroups:groups}]}} as unknown as TrackedOrderDetailResponse;
 const draft:TrackedPartialQuoteDraft={scope:'PARTIAL_ITEMS',refundAmountMinor:0,items:[{invoiceLineId:'line',quantity:'3',receivedQuantity:'2',inspected:true,restockable:true,physicalPackIds:['box-a','box-b'],releasePhysicalPackIds:['box-c'],intactSealsInspected:true,damagedPackSerialNumbers:['SERIAL-C','SERIAL-D']}]};
 const quote={scope:'PARTIAL_ITEMS',invoiceId:'invoice',orderUpdatedAt:detail.order.updatedAt,quotedAt:new Date().toISOString(),verified:true,expectedCreditBeforeMinor:0,expectedCreditMinor:600,refundAmountMinor:0,cumulativeCreditMinor:600,cumulativeRefundMinor:0,adjustedTotalMinor:0,netReceivedMinor:0,dueMinor:0,allReturned:true,items:draft.items,effects:[{invoiceLineId:'line',returnedQuantity:'3',receivedQuantity:'2',releasedPieces:2,restockedPieces:2,creditMinor:'600'}]};
 assert.ok(acceptPartialQuote(detail,draft,quote));
 assert.equal(acceptPartialQuote(detail,draft,{...quote,effects:[{...quote.effects[0],restockedPieces:4}]}),null);
 assert.equal(acceptPartialQuote(detail,draft,{...quote,items:[{...draft.items[0],damagedPackSerialNumbers:['SERIAL-A','SERIAL-B']}]}),null);
});
