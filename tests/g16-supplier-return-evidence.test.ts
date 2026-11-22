import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifySupplierReturnReply} from '../web/retail/supplier-return-evidence.js';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const body={purchaseReceiptLineId:id(2),returnBaseUnits:'2',reason:'Damaged package',reference:null};
const reply={returnId:id(3),payableId:id(1),receiptLineId:id(2),returnedBaseUnits:'2',
 creditMinor:'200',apOffsetMinor:'150',refundReceivableMinor:'50',refundReceivableId:id(4),
 remainingDueMinor:'0',receivedMoney:false,bankRefundRecorded:false,replayed:false,returnedLocationId:id(5)};
test('original and replayed AP/receivable acknowledgements preserve exact event identity',()=>{
 assert.deepEqual(verifySupplierReturnReply(id(1),body,reply),reply);
 assert.equal(verifySupplierReturnReply(id(1),body,{...reply,replayed:true}).returnId,id(3));
});
test('legacy AP-only and zero-cost return are legitimate, with no invented claim',()=>{
 const r={...reply,apOffsetMinor:'200',refundReceivableMinor:'0',refundReceivableId:null,returnedLocationId:undefined};
 assert.equal(verifySupplierReturnReply(id(1),body,r).refundReceivableId,null);
 assert.equal(verifySupplierReturnReply(id(1),body,{...r,creditMinor:'0',apOffsetMinor:'0'}).creditMinor,'0');
});
test('wrong source, quantity, missing event or malformed success must remain uncertain',()=>{
 for(const mismatch of [{payableId:id(9)},{receiptLineId:id(9)},{returnedBaseUnits:'1'},
  {returnId:undefined},{returnId:'unknown'},{returnedLocationId:'unknown'},{replayed:undefined}]){
  assert.throws(()=>verifySupplierReturnReply(id(1),body,{...reply,...mismatch}),/retry the same request/);
 }
 assert.throws(()=>verifySupplierReturnReply(id(1),body,null),/retry the same request/);
});
test('never acknowledge mismatched credits, invalid integer money, invented claim or money received',()=>{
 for(const mismatch of [{creditMinor:'199'},{apOffsetMinor:'-1'},{creditMinor:'200.0'},
  {creditMinor:200},{remainingDueMinor:'-1'},{refundReceivableId:null},
  {refundReceivableMinor:'0',apOffsetMinor:'200'},{receivedMoney:true},{bankRefundRecorded:true}]){
  assert.throws(()=>verifySupplierReturnReply(id(1),body,{...reply,...mismatch}),/retry the same request/);
 }
});

test('whole package supplier reply verifies exact pack IDs, all returned serials and loose identities',()=>{
 const input={...body,physicalPackIds:[id(8)],serialNumbers:['loose-original']};
 const result={...reply,physicalPackIds:[id(8)],serialNumbers:['LOOSE-ORIGINAL','PACKED-ORIGINAL']};
 assert.deepEqual(verifySupplierReturnReply(id(1),input,result),result);
 for(const mismatch of [{physicalPackIds:[]},{physicalPackIds:[id(9)]},{serialNumbers:['OTHER','PACKED-ORIGINAL']},{serialNumbers:['LOOSE-ORIGINAL']},{serialNumbers:['LOOSE-ORIGINAL','LOOSE-ORIGINAL']}])
   assert.throws(()=>verifySupplierReturnReply(id(1),input,{...result,...mismatch}),/retry the same request/);
});
test('moved pharmacy supplier return acknowledgement must match explicit current saleable source',()=>{
 const input={...body,pharmacySourceLocationId:id(5)};
 assert.deepEqual(verifySupplierReturnReply(id(1),input,reply),reply);
 for(const location of [id(9),undefined])assert.throws(()=>verifySupplierReturnReply(id(1),input,{...reply,returnedLocationId:location}),/retry the same request/);
});
test('damaged supplier return acknowledgement must match witnessed quarantine source and evidence',()=>{
 const input={...body,damagedQuarantineLocationId:id(5),damageInspectionEvidence:'Original damage and handover independently confirmed',serialNumbers:['A-001','A-002']};
 const result={...reply,damagedQuarantineLocationId:id(5),damageInspectionEvidence:input.damageInspectionEvidence,serialNumbers:input.serialNumbers};
 assert.deepEqual(verifySupplierReturnReply(id(1),input,result),result);
 for(const mismatch of [{returnedLocationId:id(9)},{damagedQuarantineLocationId:undefined},{damageInspectionEvidence:undefined},{damageInspectionEvidence:'Different evidence'}])
   assert.throws(()=>verifySupplierReturnReply(id(1),input,{...result,...mismatch}),/retry the same request/);
});
