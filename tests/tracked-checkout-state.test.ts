import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildTrackedDraft} from '../web/order-delivery-api.js';
import {expandG16SourceAllocations} from '../src/branch/g16-source-allocation.js';

const lines=[{description:'চাল',quantity:'5',unitPriceMinor:200000,productId:'7b43e8a1-c6bc-4acd-b1c1-38a3a3c1f3d2',requiresDelivery:true}];
const base={
  customerName:'ক্রেতা এক',customerPhone:'01712345678',lines,
  payment:'FULL' as const,partialMinor:0,method:'CASH' as const,
  delivery:'TAKE_NOW' as const,expectedDate:'',paymentDueDate:'',deliveryNote:'',totalMinor:1000000
};
test('normal checkout remains separate: optional full-paid immediate tracked path has exact full payment',()=>{
  const draft=buildTrackedDraft(base,'2026-11-06');
  assert.equal(draft.handoverMethod,'TAKE_NOW');
  assert.equal(draft.expectedDeliveryOn,undefined);
  assert.deepEqual(draft.initialPayments,[{amountMinor:1000000,method:'CASH',receivedOn:'2026-11-06'}]);
  assert.equal(draft.sourceLocationId,undefined);
  assert.equal(draft.branchId,undefined);
});
test('G16 source and cash shift survive checkout; unpaid order has no payment',()=>{
  const g16Source={sourceLocationId:'location',branchId:'source-branch',shift:{id:'shift',branchId:'cash-branch'}};
  const paid=buildTrackedDraft({...base,g16Source},'2026-11-06');
  assert.equal(paid.sourceLocationId,'location');
  assert.equal(paid.branchId,'source-branch');
  assert.deepEqual(paid.initialPayments,[{amountMinor:1000000,method:'CASH',receivedOn:'2026-11-06',branchId:'cash-branch',cashShiftId:'shift'}]);
  const unpaid=buildTrackedDraft({...base,g16Source:{...g16Source,shift:null},payment:'NONE'},'2026-11-06');
  assert.deepEqual(unpaid.initialPayments,[]);
  assert.throws(()=>buildTrackedDraft({...base,g16Source:{...g16Source,shift:null}},'2026-11-06'));
});
test('today advance, collection due later, and physical pickup later are independent',()=>{
  const draft=buildTrackedDraft({...base,payment:'PARTIAL',partialMinor:300000,
    delivery:'PICKUP_LATER',expectedDate:'2026-11-16',paymentDueDate:'2026-11-12'},'2026-11-06');
  assert.equal(draft.initialPayments[0].amountMinor,300000);
  assert.equal(draft.paymentDueOn,'2026-11-12');
  assert.equal(draft.expectedDeliveryOn,'2026-11-16');
});
test('full payment with deferred delivery, and delivery now with no money, are both possible',()=>{
  const prepaid=buildTrackedDraft({...base,delivery:'SHIP_LATER',expectedDate:'2026-11-16'},'2026-11-06');
  assert.equal(prepaid.initialPayments[0].amountMinor,1000000);
  assert.equal(prepaid.handoverMethod,'SHIP_LATER');
  const credit=buildTrackedDraft({...base,payment:'NONE',delivery:'TAKE_NOW'},'2026-11-06');
  assert.equal(credit.initialPayments.length,0);
  assert.equal(credit.handoverMethod,'TAKE_NOW');
});
test('invalid partial, empty customer and missing pickup date are rejected before sending',()=>{
  assert.throws(()=>buildTrackedDraft({...base,payment:'PARTIAL',partialMinor:0},'2026-11-06'));
  assert.throws(()=>buildTrackedDraft({...base,payment:'PARTIAL',partialMinor:1000000},'2026-11-06'));
  assert.throws(()=>buildTrackedDraft({...base,customerName:'   '},'2026-11-06'));
  assert.throws(()=>buildTrackedDraft({...base,delivery:'PICKUP_LATER'},'2026-11-06'));
  assert.throws(()=>buildTrackedDraft({...base,lines:[{...lines[0],requiresDelivery:false}]},'2026-11-06'));
});

test('explicit per-line shelf and independent owner reservation deadline survive a delayed unpaid checkout',()=>{
  const draft=buildTrackedDraft({...base,payment:'NONE',delivery:'PICKUP_LATER',expectedDate:'2026-11-16',
    reservationExpiresOn:'2026-11-10',g16Source:{sourceLocationId:'primary',branchId:'branch'},
    lineSources:[{lineNo:1,sourceLocationId:'secondary'}]},'2026-11-06');
  assert.deepEqual(draft.lineSources,[{lineNo:1,sourceLocationId:'secondary'}]);
  assert.equal(draft.reservationExpiresOn,'2026-11-10');assert.equal(draft.expectedDeliveryOn,'2026-11-16');
  assert.throws(()=>buildTrackedDraft({...base,reservationExpiresOn:'2026-11-10'},'2026-11-06'));
});

test('automatic release requires explicit separate opt-in and deadline',()=>{
 const unpaid={...base,payment:'NONE' as const,delivery:'PICKUP_LATER' as const,expectedDate:'2026-11-16',g16Source:{sourceLocationId:'primary',branchId:'branch'}};
 const manual=buildTrackedDraft({...unpaid,reservationExpiresOn:'2026-11-10'},'2026-11-06');
 assert.equal(manual.autoReleaseReservation,undefined);
 const auto=buildTrackedDraft({...unpaid,reservationExpiresOn:'2026-11-10',autoReleaseReservation:true},'2026-11-06');
 assert.equal(auto.autoReleaseReservation,true);assert.deepEqual(auto.initialPayments,[]);
 assert.throws(()=>buildTrackedDraft({...unpaid,autoReleaseReservation:true},'2026-11-06'));
});

test('logical row allocation retains exact quantity, price and original sources',()=>{
  const groups=[{lineNo:1,allocations:[{sourceLocationId:'primary',quantity:'3'},{sourceLocationId:'secondary',quantity:'2'}]}];
  const draft=buildTrackedDraft({...base,payment:'NONE',delivery:'PICKUP_LATER',expectedDate:'2026-11-16',
    g16Source:{sourceLocationId:'primary',branchId:'branch'},lineAllocations:groups},'2026-11-06');
  assert.deepEqual(draft.lineAllocations,groups);
  const split=expandG16SourceAllocations(draft);
  assert.equal(split.body.lineAllocations,undefined);
  assert.deepEqual(split.body.lines.map(l=>[l.productId,l.quantity,l.unitPriceMinor]),[
    [lines[0].productId,'3',200000],[lines[0].productId,'2',200000]]);
  assert.deepEqual(split.body.lineSources,[{lineNo:1,sourceLocationId:'primary'},{lineNo:2,sourceLocationId:'secondary'}]);
  assert.equal(split.groups[0].quantity,'5');
  assert.deepEqual(draft.lineAllocations,groups,'request not mutated');
  assert.throws(()=>expandG16SourceAllocations({...draft,handoverMethod:'TAKE_NOW'}));
  assert.throws(()=>expandG16SourceAllocations({...draft,lines:[{...draft.lines[0],serialNumbers:['1234']}]}));
  assert.throws(()=>expandG16SourceAllocations({...draft,lineAllocations:[{lineNo:1,allocations:[{sourceLocationId:'primary',quantity:'3'},{sourceLocationId:'primary',quantity:'2'}]}]}));
  assert.throws(()=>expandG16SourceAllocations({...draft,lines:[...draft.lines,{...draft.lines[0],quantity:'1'}],discount:{mode:'FIXED',amountMinor:1}}));
});
