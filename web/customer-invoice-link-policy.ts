/** Never issue a new customer bearer capability for an inactive/voided/refunded sale. */
export function canIssueCustomerLink(invoiceStatus:string,active:boolean):boolean{
  return active&&invoiceStatus==='POSTED';
}
