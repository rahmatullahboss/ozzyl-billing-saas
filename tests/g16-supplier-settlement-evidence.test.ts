import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {verifySupplierSettlementReply} from '../web/retail/supplier-settlement-evidence.js';
const id=randomUUID(),shift=randomUUID(),at='2026-11-21T04:00:00Z';
const req={amountMinor:200,method:'CASH',physicalCash:{shiftId:shift,confirmed:true as const}};
const good={paymentId:randomUUID(),payableId:id,paidMinor:'200',remainingDueMinor:'0',recordedOnly:true,recordedAt:at,drawerPosted:true,bankPosted:false,cashSettlement:{eventId:randomUUID(),branchId:randomUUID(),cashierUserId:randomUUID(),actorUserId:randomUUID(),amountMinor:'200',shiftId:shift,settledAt:at,bankSettlementVerified:false}};
test('supplier physical payment requires exact original record and shift receipt',()=>{
 assert.equal(verifySupplierSettlementReply(good,'PAYMENT',id,req),good);
 for(const changed of [{...good,paidMinor:'201'},{...good,drawerPosted:false},{...good,cashSettlement:{...good.cashSettlement,shiftId:randomUUID()}},{...good,cashSettlement:{...good.cashSettlement,amountMinor:'199'}},{...good,cashSettlement:{...good.cashSettlement,bankSettlementVerified:true}},{...good,cashSettlement:undefined},{...good,payableId:randomUUID()}])
   assert.throws(()=>verifySupplierSettlementReply(changed,'PAYMENT',id,req),/uncertain/);
});
test('manual records never acknowledge a drawer or bank posting',()=>{
 const manual={paymentId:good.paymentId,payableId:id,paidMinor:'200',remainingDueMinor:'0',recordedOnly:true,recordedAt:at};
 const input={amountMinor:200,method:'MANUAL_BANK'};
 assert.equal(verifySupplierSettlementReply(manual,'PAYMENT',id,input),manual);
 assert.throws(()=>verifySupplierSettlementReply({...manual,bankPosted:true},'PAYMENT',id,input));
 assert.throws(()=>verifySupplierSettlementReply(good,'PAYMENT',id,input));
});
test('recorded noncash settlement must preserve the selected branch without pretending to move money',()=>{
 const branch=randomUUID(),request={amountMinor:200,method:'MANUAL_BANK',settlementBranchId:branch};
 const reply={paymentId:good.paymentId,payableId:id,paidMinor:'200',remainingDueMinor:'0',recordedOnly:true,recordedAt:at,settlementBranchId:branch,drawerPosted:false,bankPosted:false};
 assert.equal(verifySupplierSettlementReply(reply,'PAYMENT',id,request),reply);
 for(const diff of [{settlementBranchId:randomUUID()},{settlementBranchId:undefined},{bankPosted:true},{drawerPosted:true},{bankPosted:undefined}])
    assert.throws(()=>verifySupplierSettlementReply({...reply,...diff},'PAYMENT',id,request),/uncertain/);
 assert.throws(()=>verifySupplierSettlementReply(reply,'PAYMENT',id,{amountMinor:200,method:'MANUAL_BANK'}),/uncertain/);
});
test('refund receipt exact claim, amount and drawer receipt',()=>{
 const {paymentId,payableId,paidMinor,remainingDueMinor,...evidence}=good;
 const claim={...evidence,refundReceiptId:paymentId,receivableId:id,receivedMinor:'200',remainingRefundDueMinor:'0'};
 assert.equal(verifySupplierSettlementReply(claim,'REFUND_RECEIPT',id,{...req,amountMinor:'200'}),claim);
 assert.throws(()=>verifySupplierSettlementReply({...claim,receivedMinor:'20'},'REFUND_RECEIPT',id,req));
});
