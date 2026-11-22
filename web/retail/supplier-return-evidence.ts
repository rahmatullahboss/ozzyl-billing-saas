/** Client acknowledgement guard only; the locked original supplier-return
 * transaction remains the stock/AP authority. A malformed success is an
 * uncertain result, so callers must retain the original idempotency key.
 */
export type SupplierReturnRequest={
  purchaseReceiptLineId:string;returnBaseUnits:string;reason:string;reference:string|null;serialNumbers?:string[];physicalPackIds?:string[];damagedQuarantineLocationId?:string;damageInspectionEvidence?:string;pharmacySourceLocationId?:string
};
export type SupplierReturnReply={
  returnId:string;payableId:string;receiptLineId:string;returnedBaseUnits:string;
  creditMinor:string;apOffsetMinor:string;refundReceivableMinor:string;
  refundReceivableId:string|null;remainingDueMinor:string;receivedMoney:false;
  bankRefundRecorded:false;returnedLocationId?:string;serialNumbers?:string[];physicalPackIds?:string[];damagedQuarantineLocationId?:string;damageInspectionEvidence?:string;replayed:boolean
};
const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const minor=(value:unknown):value is string=>typeof value==='string'&&/^(0|[1-9][0-9]{0,17})$/.test(value);
export function verifySupplierReturnReply(payableId:string,body:SupplierReturnRequest,raw:unknown):SupplierReturnReply{
  const fail=():never=>{throw Error('Supplier return outcome could not be verified; retry the same request / একই সাপ্লায়ার রিটার্ন পুনরায় চেষ্টা করুন।');};
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail();
  const r=raw as Partial<SupplierReturnReply>;
  if(!uuid(r.returnId)||r.payableId!==payableId||r.receiptLineId!==body.purchaseReceiptLineId||
     r.returnedBaseUnits!==body.returnBaseUnits||!minor(r.creditMinor)||!minor(r.apOffsetMinor)||
     !minor(r.refundReceivableMinor)||!minor(r.remainingDueMinor)||
     r.receivedMoney!==false||r.bankRefundRecorded!==false||typeof r.replayed!=='boolean'||
     (r.returnedLocationId!==undefined&&!uuid(r.returnedLocationId)))return fail();
  if(body.pharmacySourceLocationId&&r.returnedLocationId!==body.pharmacySourceLocationId)return fail();
  if(body.damagedQuarantineLocationId&&(r.returnedLocationId!==body.damagedQuarantineLocationId||r.damagedQuarantineLocationId!==body.damagedQuarantineLocationId||r.damageInspectionEvidence!==body.damageInspectionEvidence))return fail();
  if(body.physicalPackIds?.length){
    if(!Array.isArray(r.physicalPackIds)||JSON.stringify([...r.physicalPackIds].sort())!==JSON.stringify([...body.physicalPackIds].sort())||!Array.isArray(r.serialNumbers)||String(r.serialNumbers.length)!==body.returnBaseUnits||new Set(r.serialNumbers).size!==r.serialNumbers.length||!body.serialNumbers?.every(x=>r.serialNumbers!.includes(x.trim().toUpperCase()))&&!!body.serialNumbers?.length)return fail();
  }else if(body.serialNumbers?.length&&(!Array.isArray(r.serialNumbers)||JSON.stringify([...r.serialNumbers].sort())!==JSON.stringify(body.serialNumbers.map(x=>x.trim().toUpperCase()).sort())))return fail();
  const claim=BigInt(r.refundReceivableMinor);
  if(BigInt(r.creditMinor)!==BigInt(r.apOffsetMinor)+claim||
     (claim>0n?!uuid(r.refundReceivableId):r.refundReceivableId!==null))return fail();
  return r as SupplierReturnReply;
}
