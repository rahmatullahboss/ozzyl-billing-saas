import type {OrderPaymentMethod} from '../shared/order-delivery-contract.js';
import {orderApi} from './order-delivery-api.js';

/** UI DTOs mirror POS-EMI-01's owner-only server contract; no client ledger. */
export type EmiFrequency='WEEKLY'|'MONTHLY';
export type EmiTerms={frequency:EmiFrequency;firstDueOn:string;installmentCount:number};
export type EmiInstallment={
  installmentNo:number;dueOn:string;dueMinor:number;paidMinor:number;
  remainingMinor:number;status:string;paymentState:'PAID'|'PARTIAL'|'UNPAID';overdueDays:number;
};
export type EmiDetail={
  planId:string;invoiceId:string;revisionNo:number;
  original:{invoiceTotalMinor:number;paidMinor:number;financedMinor:number;terms:EmiTerms};
  current:{terms:EmiTerms;principalMinor:number;paidBaselineMinor:number};
  planStatus:'ACTIVE'|'CANCELLED';
  effectiveStatus:'ACTIVE'|'CANCELLED'|'VOIDED'|'RETURNED'|'SETTLED'|'REVIEW_REQUIRED';
  finances:{
    invoiceId:string;invoiceStatus:string;invoiceTotalMinor:number;invoicePaidMinor:number;
    paymentsSumMinor:number;returnCreditMinor:number;refundMinor:number;
    adjustedTotalMinor:number;netPaidMinor:number;remainingDueMinor:number;
  };
  installments:EmiInstallment[];overdueMinor:number;remainingMinor:number;reminderEligible:boolean;
  customer?:{customerId:string|null;name:string;phone:string;invoiceNumber:string};
};
export type EmiList={items:EmiDetail[];limit:number;offset:number;total:number;hasNext:boolean;query:string};
export type EmiMoneyHistory={invoiceId:string;
  payments:Array<{id:string;on:string|null;method:string;amountMinor:number}>;
  corrections?:Array<{id:string;sourcePaymentId:string;reviewId:string;on:string|null;method:string;adjustmentMinor:number}>;
  returns:Array<{id:string;kind:'FULL'|'PARTIAL';at:string;creditMinor:number}>;
  refunds:Array<{id:string;at:string;method:string;amountMinor:number}>;
  originalExchange:null|{allocationId:string;replacementInvoiceId:string;internalCreditMinor:number};
  replacementExchange:null|{allocationId:string;originalInvoiceId:string;internalCreditMinor:number};
  totals:{paymentMinor:number;grossPaymentMinor?:number;physicalCollectedMinor:number;
    recordedCorrectionMinor?:number;netRecordedExternalMinor?:number;noncashExchangeReceivedMinor:number;
    returnCreditMinor:number;refundMinor:number;physicalRefundMinor:number;noncashExchangeRefundMinor:number;
    remainingDueMinor:number};
};
export type EmiHistory={planId:string;money?:EmiMoneyHistory;revisions:Array<{
  revisionNo:number;frequency:EmiFrequency;firstDueOn:string;installmentCount:number;
  principalMinor:number;paidBaselineMinor:number;reason:string;createdAt:string;
  installments:Array<{installmentNo:number;dueOn:string;dueMinor:number}>;
}>;events:Array<{action:string;reason:string;createdAt:string}>};
export type EmiReport={
  asOf:string;scope:'ALL_PLANS'|'FIRST_100_PLANS';totalPlans:number;planCount:number;partial:boolean;
  dueTodayMinor:number;overdueMinor:number;upcoming30Minor:number;receivableMinor:number;
  reviewRequiredMinor?:number;
  aging:{days1To7Minor:number;days8To30Minor:number;days31To60Minor:number;days61PlusMinor:number};
};
export type EmiPreview={
  invoiceId:string;terms:EmiTerms;
  finances:EmiDetail['finances'];
  schedule:{invoiceTotalMinor:number;alreadyPaidMinor:number;financedMinor:number;
    installments:Array<{installmentNo:number;dueOn:string;dueMinor:number}>};
};
const base='/showroom-emi';
export const fetchEmiList=(shopId:string,offset=0,limit=25,q='')=>
  orderApi<EmiList>(shopId,base+'?limit='+limit+'&offset='+offset+'&q='+encodeURIComponent(q));
export const fetchInvoiceEmi=(shopId:string,invoiceId:string)=>
  orderApi<{items:EmiDetail[]}>(shopId,'/invoices/'+encodeURIComponent(invoiceId)+base);
export const fetchEmiHistory=(shopId:string,planId:string)=>
  orderApi<EmiHistory>(shopId,base+'/'+encodeURIComponent(planId)+'/history');
export const fetchEmiReport=(shopId:string)=>
  orderApi<EmiReport>(shopId,base+'/report');
export const fetchEmiDetail=(shopId:string,planId:string)=>
  orderApi<EmiDetail>(shopId,base+'/'+encodeURIComponent(planId));
export const previewEmi=(shopId:string,invoiceId:string,terms:EmiTerms)=>
  orderApi<EmiPreview>(shopId,'/invoices/'+encodeURIComponent(invoiceId)+base+'/preview',
    {method:'POST',body:terms});
export const createEmi=(shopId:string,invoiceId:string,terms:EmiTerms,key:string)=>
  orderApi<EmiDetail&{replayed?:boolean}>(shopId,
    '/invoices/'+encodeURIComponent(invoiceId)+base,{method:'POST',body:terms,key});
export const collectEmi=(shopId:string,planId:string,
  body:{amountMinor:number;method:OrderPaymentMethod;receivedOn:string;reference?:string},key:string)=>
  orderApi<{paymentId:string;invoiceId:string;emi:EmiDetail;replayed?:boolean}>(
    shopId,base+'/'+encodeURIComponent(planId)+'/collections',{method:'POST',body,key});
export const rescheduleEmi=(shopId:string,planId:string,terms:EmiTerms,reason:string,key:string)=>
  orderApi<EmiDetail&{replayed?:boolean}>(shopId,base+'/'+encodeURIComponent(planId)+'/reschedule',
    {method:'POST',body:{...terms,reason},key});

export const cancelEmi=(shopId:string,planId:string,reason:string,key:string)=>
  orderApi<EmiDetail&{replayed?:boolean}>(shopId,base+'/'+encodeURIComponent(planId)+'/cancel',
    {method:'POST',body:{reason},key});

export function validateEmiTerms(terms:EmiTerms):string|null{
  if(terms.frequency!=='WEEKLY'&&terms.frequency!=='MONTHLY')return 'frequency';
  if(!Number.isInteger(terms.installmentCount)||terms.installmentCount<1||terms.installmentCount>60)return 'count';
  if(!/^\d{4}-\d{2}-\d{2}$/.test(terms.firstDueOn))return 'date';
  const parsed=new Date(terms.firstDueOn+'T00:00:00Z');
  if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==terms.firstDueOn)return 'date';
  return null;
}
export function validateCollectionMinor(amount:number,remaining:number):boolean{
  return Number.isSafeInteger(amount)&&amount>0&&Number.isSafeInteger(remaining)&&
    remaining>0&&amount<=remaining;
}
