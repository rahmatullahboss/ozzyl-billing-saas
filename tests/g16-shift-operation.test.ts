import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyShiftMutation,type ShiftPending} from '../web/retail/cash-shift-operation.js';
const date='2026-11-20T12:00:00Z';
const open:ShiftPending={tag:'OPEN',path:'/open',body:{branchId:'b',openingFloatMinor:'500'},key:'key'};
test('opening requires exact branch, float and shift identity',()=>{
 const result={shiftId:'shift',status:'OPEN',branchId:'b',openingFloatMinor:'500',openedAt:date};
 verifyShiftMutation(open,result);
 for(const bad of [{branchId:'other'},{branchId:null},{openingFloatMinor:'501'},{shiftId:''},{openedAt:'invalid'}])
  assert.throws(()=>verifyShiftMutation(open,{...result,...bad}));
 verifyShiftMutation({...open,body:{openingFloatMinor:'500'}},{...result,branchId:null});
});
test('closing requires the original shift, exact count and mathematically correct variance',()=>{
 const entry:ShiftPending={...open,tag:'CLOSE',shiftId:'shift',body:{countedCashMinor:'470',closingNote:'test close'}};
 const result={shiftId:'shift',status:'CLOSED',countedCashMinor:'470',expectedCashMinor:'500',varianceMinor:'-30',closedAt:date};
 verifyShiftMutation(entry,result);
 for(const bad of [{shiftId:'other'},{countedCashMinor:'471'},{varianceMinor:'0'},{status:'OPEN'},{expectedCashMinor:'invalid'}])
  assert.throws(()=>verifyShiftMutation(entry,{...result,...bad}));
});
test('drawer adjustment requires recorded-only event and exact original amount, kind and shift',()=>{
 const entry:ShiftPending={...open,tag:'ADJUST',shiftId:'shift',body:{kind:'CASH_PAID_OUT',amountMinor:'30'}};
 const result={shiftId:'shift',eventId:'event',kind:'CASH_PAID_OUT',amountMinor:'30',recordedOnly:true,recordedAt:date};
 verifyShiftMutation(entry,result);
 for(const bad of [{shiftId:'other'},{eventId:''},{kind:'CASH_TOPUP'},{amountMinor:'31'},{recordedOnly:false}])
  assert.throws(()=>verifyShiftMutation(entry,{...result,...bad}));
 assert.throws(()=>verifyShiftMutation(entry,null));
});

test('physical refund requires matching restricted payout and drawer evidence, never bank or expense posting',()=>{
 const entry:ShiftPending={...open,tag:'PAYOUT',shiftId:'shift',body:{refundRecordId:'refund',amountMinor:'3000',confirmed:true}};
 const result={payoutId:'payout',drawerEventId:'drawer',shiftId:'shift',refundRecordId:'refund',amountMinor:'3000',method:'CASH',physicallyDisbursedAt:date,cashPhysicallyDisbursed:true,originalRefundRecordedOnly:true,bankSettlementVerified:false,expensePosted:false};
 verifyShiftMutation(entry,result);
 for(const bad of [{shiftId:'wrong'},{refundRecordId:'wrong'},{drawerEventId:''},{payoutId:''},{method:'MANUAL_BANK'},{amountMinor:'3001'},{cashPhysicallyDisbursed:false},{originalRefundRecordedOnly:false},{bankSettlementVerified:true},{expensePosted:true}])
  assert.throws(()=>verifyShiftMutation(entry,{...result,...bad}));
});

test('handover response must acknowledge exact original source and assigned receiver',()=>{
 const e={...open,body:{branchId:'b',openingFloatMinor:'500',handoverFromShiftId:'original'}};
 const r={shiftId:'new',status:'OPEN',branchId:'b',openingFloatMinor:'500',openedAt:date,handoverFromShiftId:'original'};
 verifyShiftMutation(e,r);
 assert.throws(()=>verifyShiftMutation(e,{...r,handoverFromShiftId:undefined}));
 assert.throws(()=>verifyShiftMutation(e,{...r,handoverFromShiftId:'wrong'}));
 const c:ShiftPending={...open,tag:'CLOSE',shiftId:'shift',body:{countedCashMinor:'500',closingNote:'QA close',handoverToUserId:'receiver'}};
 const result={shiftId:'shift',status:'CLOSED',countedCashMinor:'500',expectedCashMinor:'500',varianceMinor:'0',closedAt:date,handoverToUserId:'receiver'};
 verifyShiftMutation(c,result);
 assert.throws(()=>verifyShiftMutation(c,{...result,handoverToUserId:undefined}));
 assert.throws(()=>verifyShiftMutation(c,{...result,handoverToUserId:'foreign'}));
});
