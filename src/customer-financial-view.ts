import {reportMinor} from './report-money.js';

/** Customer statement projection, not a writer or a return-policy decision.
 * Original invoice/payment money remains intact. A credit is noncash; a refund
 * reverses collected value only when recorded, not on external payment rails.
 */
export function customerInvoiceFinancialView(input:{
  status:string;totalMinor:unknown;paidMinor:unknown;creditMinor:unknown;refundMinor:unknown;
}){
  const total=BigInt(reportMinor(input.totalMinor));
  const paid=BigInt(reportMinor(input.paidMinor));
  const credit=BigInt(reportMinor(input.creditMinor));
  const refund=BigInt(reportMinor(input.refundMinor));
  if(total<0n||paid<0n||credit<0n||refund<0n||credit>total||refund>paid)
    throw new Error('CUSTOMER_STATEMENT_INTEGRITY');
  const adjusted=total-credit,netReceived=paid-refund;
  // Closed invoices are never receivables; ordinary full refunds have no
  // credit adjustment, whereas tracked full returns have credit and refund.
  const due=input.status==='POSTED'?adjusted-netReceived:0n;
  if(due<0n)throw new Error('CUSTOMER_STATEMENT_INTEGRITY');
  return {creditAdjustedMinor:reportMinor(credit),refundedMinor:reportMinor(refund),
    adjustedTotalMinor:reportMinor(adjusted),netReceivedMinor:reportMinor(netReceived),
    dueMinor:reportMinor(due)};
}
