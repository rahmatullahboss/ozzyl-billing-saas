/** Exact poisha allocation. Physical return credit is NOT a supplier payment. */
const MAX=9007199254740991n;
export function checkedSupplierMoney(raw:string):bigint{
  if(typeof raw!=='string'||!/^(0|[1-9][0-9]*)$/.test(raw))throw Error('INVALID_SUPPLIER_AMOUNT');
  const amount=BigInt(raw);
  if(amount>MAX)throw Error('SUPPLIER_AMOUNT_OVERFLOW');
  return amount;
}
export function splitSupplierReturnCredit(input:{
  originalMinor:string;paidMinor:string;apOffsetBeforeMinor:string;creditMinor:string;
}){
  const original=checkedSupplierMoney(input.originalMinor);
  const paid=checkedSupplierMoney(input.paidMinor);
  const prior=checkedSupplierMoney(input.apOffsetBeforeMinor);
  const credit=checkedSupplierMoney(input.creditMinor);
  if(paid+prior>original)throw Error('INVALID_SUPPLIER_AP_LEDGER');
  const due=original-paid-prior;
  const apOffset=credit<due?credit:due;
  const receivable=credit-apOffset;
  return {dueBeforeMinor:due.toString(),apOffsetMinor:apOffset.toString(),
    refundReceivableMinor:receivable.toString(),remainingDueMinor:(due-apOffset).toString()};
}
export function remainingSupplierRefund(input:{claimMinor:string;receivedMinor:string;newReceiptMinor:string}){
  const claim=checkedSupplierMoney(input.claimMinor);
  const received=checkedSupplierMoney(input.receivedMinor);
  const amount=checkedSupplierMoney(input.newReceiptMinor);
  if(amount===0n||received>claim||amount>claim-received)throw Error('SUPPLIER_REFUND_OVER_RECEIPT');
  return (claim-received-amount).toString();
}
