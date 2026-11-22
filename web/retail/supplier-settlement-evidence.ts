type SettlementRequest={amountMinor:number|string;method:string;settlementBranchId?:string;physicalCash?:{shiftId:string;confirmed:true}};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const unsigned=(v:unknown):v is string=>typeof v==='string'&&/^(0|[1-9]\d*)$/.test(v);
const time=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
export function verifySupplierSettlementReply(raw:unknown,kind:'PAYMENT'|'REFUND_RECEIPT',targetId:string,request:SettlementRequest){
  if(!raw||typeof raw!=='object')throw Error('Supplier settlement outcome uncertain. Retry the same request.');
  const r=raw as Record<string,unknown>;
  const payment=kind==='PAYMENT';
  const invalid=()=>{throw Error('Supplier settlement outcome uncertain. Retry the same request.');};
  if(!uuid(r[payment?'paymentId':'refundReceiptId'])||
    r[payment?'payableId':'receivableId']!==targetId||
    r[payment?'paidMinor':'receivedMinor']!==String(request.amountMinor)||
    !unsigned(r[payment?'remainingDueMinor':'remainingRefundDueMinor'])||
    r.recordedOnly!==true||!time(r.recordedAt)||r.bankPosted===true)invalid();
  if(request.settlementBranchId&&(r.settlementBranchId!==request.settlementBranchId||r.bankPosted!==false||r.drawerPosted!==false))invalid();
  if(!request.settlementBranchId&&r.settlementBranchId!=null)invalid();
  if(request.physicalCash){
    if(!r.cashSettlement||typeof r.cashSettlement!=='object'||r.drawerPosted!==true||r.bankPosted!==false)invalid();
    const v=r.cashSettlement as Record<string,unknown>;
    if(v.shiftId!==request.physicalCash.shiftId||v.amountMinor!==String(request.amountMinor)||
      !uuid(v.eventId)||!uuid(v.branchId)||!uuid(v.cashierUserId)||!uuid(v.actorUserId)||
      !time(v.settledAt)||v.bankSettlementVerified!==false)invalid();
  }else if(r.drawerPosted===true||r.cashSettlement!=null)invalid();
  return r;
}
