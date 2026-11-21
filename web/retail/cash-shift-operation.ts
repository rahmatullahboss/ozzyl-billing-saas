export type ShiftPending={path:string;body:unknown;key:string;tag:'OPEN'|'CLOSE'|'ADJUST'|'PAYOUT';shiftId?:string};
/** A successful status code alone is not evidence of the original mutation. */
export function verifyShiftMutation(entry:ShiftPending,raw:unknown):void{
  if(!raw||typeof raw!=='object')throw Error('Cash shift outcome is not verified.');
  const r=raw as Record<string,unknown>,body=entry.body as Record<string,unknown>;
  const id=(v:unknown)=>typeof v==='string'&&v.length>0;
  const integer=(v:unknown)=>typeof v==='string'&&/^-?\d+$/.test(v);
  const timestamp=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
  let ok=false;
  if(entry.tag==='OPEN'){
    ok=id(r.shiftId)&&r.status==='OPEN'&&r.openingFloatMinor===body.openingFloatMinor&&
      (r.branchId??null)===(body.branchId??null)&&
      (r.handoverFromShiftId??null)===(body.handoverFromShiftId??null)&&timestamp(r.openedAt);
  }else if(entry.tag==='CLOSE'){
    ok=r.shiftId===entry.shiftId&&r.status==='CLOSED'&&r.countedCashMinor===body.countedCashMinor&&
      integer(r.expectedCashMinor)&&integer(r.varianceMinor)&&
      (r.handoverToUserId??null)===(body.handoverToUserId??null)&&timestamp(r.closedAt);
    if(ok)ok=BigInt(r.countedCashMinor as string)-BigInt(r.expectedCashMinor as string)===BigInt(r.varianceMinor as string);
  }else if(entry.tag==='PAYOUT'){
    ok=id(r.payoutId)&&id(r.drawerEventId)&&r.shiftId===entry.shiftId&&r.refundRecordId===body.refundRecordId&&
      r.amountMinor===body.amountMinor&&r.method==='CASH'&&r.cashPhysicallyDisbursed===true&&
      r.originalRefundRecordedOnly===true&&r.bankSettlementVerified===false&&r.expensePosted===false&&timestamp(r.physicallyDisbursedAt);
  }else{
    ok=id(r.eventId)&&r.shiftId===entry.shiftId&&r.kind===body.kind&&r.amountMinor===body.amountMinor&&
      r.recordedOnly===true&&timestamp(r.recordedAt);
  }
  if(!ok)throw Error('Cash shift outcome is not verified. Retry the same request.');
}
