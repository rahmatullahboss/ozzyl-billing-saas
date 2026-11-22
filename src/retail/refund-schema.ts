import {z} from 'zod';

export const RefundShopParams=z.object({shopId:z.string().uuid()});
export const RefundBillParams=RefundShopParams.extend({billId:z.string().uuid()});
export const RefundMethod=z.enum(['CASH','MANUAL_MOBILE','MANUAL_BANK']);
export type RefundMethodType=z.infer<typeof RefundMethod>;

/** Expected amount is a confirmation snapshot, NEVER the authority for money. */
export const RefundInput=z.strictObject({
  confirmed:z.literal(true),
  reason:z.string().trim().min(4).max(300),
  method:RefundMethod,
  expectedAmountMinor:z.number().int().safe().positive(),
  receivedSerials:z.array(z.strictObject({invoiceLineId:z.string().uuid(),
    serialNumbers:z.array(z.string().trim().min(4).max(120)).max(50),
    inspected:z.literal(true)})).max(50).optional(),
  branchId:z.string().uuid().optional(),cashShiftId:z.string().uuid().optional(),
  receivedItems:z.array(z.strictObject({invoiceLineId:z.string().uuid(),returnLocationId:z.string().uuid(),inspected:z.literal(true),serialNumbers:z.array(z.string().trim().min(4).max(120)).max(500).optional(),physicalPackIds:z.array(z.string().uuid()).min(1).max(500).optional(),intactSealsInspected:z.literal(true).optional(),damagedPackSerialNumbers:z.array(z.string().trim().min(4).max(120)).min(1).max(500).optional()})).min(1).max(50).optional(),
  reference:z.string().trim().min(1).max(120).optional()
});
export type RefundRequest=z.infer<typeof RefundInput>;

export const RefundPolicyInput=z.strictObject({
  cashierRefundsEnabled:z.boolean(),
  reason:z.string().trim().min(4).max(300)
});
export type RefundPolicyRequest=z.infer<typeof RefundPolicyInput>;

export const RefundIdempotencyKey=z.string().uuid();
export type RefundActor={id:string;shopId:string;role:'OWNER'|'CASHIER'};
export type RefundResult={
  id:string;invoiceId:string;status:'REFUNDED';amountMinor:number;
  method:RefundMethodType;reason:string;reference:string|null;
  recordedAt:string;recordedOnly:true;externalReversalExecuted:false;
  paymentAllocations?:{paymentId:string;amountMinor:number}[];
  paymentAllocationStatus?:'COMPLETE'|'UNKNOWN_OR_INCOMPLETE';
  replayed?:boolean;
};
export class RefundError extends Error{
  constructor(public statusCode:number,public code:string,message:string){super(message);}
}
