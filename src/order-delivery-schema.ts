import {z} from 'zod';
import {ORDER_PAYMENT_METHODS} from '../shared/order-delivery-contract.js';
import {checkoutCustomer} from './customer-schema.js';
export {orderPhone} from './customer-schema.js';

export const orderUuid=z.string().uuid();
export const orderDate=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value=>{
  const [y,m,d]=value.split('-').map(Number);
  return y>=1900&&y<=9999&&m>=1&&m<=12&&d>=1&&d<=31&&
    new Date(Date.UTC(y,m-1,d)).toISOString().slice(0,10)===value;
},'Invalid calendar date');
export const orderMinor=z.number().int().safe().min(1).max(1_000_000_000_000);
export const orderNonnegativeMinor=z.number().int().safe().min(0).max(10_000_000_000);
export const orderQuantity=z.string().regex(/^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/).refine(v=>Number(v)>0);
const nullableText=(max:number)=>z.string().trim().max(max).nullable().optional().transform(x=>x||null);
export const createOrderInput=z.strictObject({
  customer:checkoutCustomer.extend({note:nullableText(500)}),
  lines:z.array(z.strictObject({
    description:z.string().trim().min(1).max(200),
    quantity:orderQuantity,unitPriceMinor:orderNonnegativeMinor,
    productId:orderUuid.optional(),requiresDelivery:z.boolean()
  })).min(1).max(50),
  handoverMethod:z.enum(['TAKE_NOW','PICKUP_LATER','SHIP_LATER']),
  expectedDeliveryOn:orderDate.nullable().optional(),
  paymentDueOn:orderDate.nullable().optional(), // Explicit receivable due date; NEVER inferred from delivery date.
  discount:z.discriminatedUnion('mode',[
    z.strictObject({mode:z.literal('FIXED'),amountMinor:z.number().int().nonnegative().safe()}),
    z.strictObject({mode:z.literal('PERCENT'),rateBps:z.number().int().min(0).max(10000)})
  ]).optional(),
  initialPayments:z.array(z.strictObject({
    amountMinor:orderMinor,method:z.enum(ORDER_PAYMENT_METHODS),
    receivedOn:orderDate,reference:nullableText(160)
  })).max(3),
  deliveryNote:nullableText(500)
}).superRefine((x,ctx)=>{
  for(const [index,line] of x.lines.entries())
    if(line.productId&&!line.requiresDelivery)
      ctx.addIssue({code:'custom',path:['lines',index,'requiresDelivery'],message:'Catalog product must have physical delivery'});
  if(x.handoverMethod!=='TAKE_NOW'&&!x.expectedDeliveryOn)
    ctx.addIssue({code:'custom',path:['expectedDeliveryOn'],message:'Expected delivery date required'});
  if(x.handoverMethod==='TAKE_NOW'&&x.expectedDeliveryOn)
    ctx.addIssue({code:'custom',path:['expectedDeliveryOn'],message:'Date must be omitted for immediate delivery'});
});
export const laterPaymentInput=z.strictObject({
  amountMinor:orderMinor,method:z.enum(ORDER_PAYMENT_METHODS),
  receivedOn:orderDate,reference:nullableText(160)
});
export const handoverInput=z.strictObject({
  items:z.array(z.strictObject({invoiceLineId:orderUuid,quantity:orderQuantity})).min(1).max(50),
  handedOverOn:orderDate,
  recipientName:nullableText(120),recipientPhone:nullableText(24),note:nullableText(500)
}).refine(x=>new Set(x.items.map(i=>i.invoiceLineId)).size===x.items.length,
  {message:'Duplicate invoice line in handover'});
export const readyInput=z.strictObject({});
export const cancelInput=z.strictObject({reason:z.string().trim().min(8).max(300)});
/** V1: entire prepaid, wholly unhanded order only. No physical receipt/restock. */
export const orderReturnInput=z.strictObject({
  confirmed:z.literal(true),
  scope:z.literal('FULL_UNDELIVERED'),
  reason:z.string().trim().min(8).max(300),
  // Full order totals can exceed the per-installment orderMinor limit;
  // both historical invoice money and refund_records allow safe integers.
  expectedCreditMinor:z.number().int().safe().min(1),
  refundAmountMinor:z.number().int().safe().min(1),
  method:z.enum(ORDER_PAYMENT_METHODS),
  reference:z.string().trim().min(1).max(120).optional()
});
export const orderListQuery=z.strictObject({
  q:z.string().trim().max(120).optional(),
  attention:z.enum(['DUE','DELIVERY','OVERDUE','COMPLETED']).optional(),
  paymentStatus:z.enum(['UNPAID','PARTIAL','PAID']).optional(),
  deliveryStatus:z.enum(['NOT_REQUIRED','NOT_DELIVERED','PARTIAL','DELIVERED']).optional(),
  stage:z.enum(['PENDING','READY','PARTIAL','FULFILLED','CANCELLED']).optional(),
  expectedFrom:orderDate.optional(),expectedTo:orderDate.optional(),
  page:z.coerce.number().int().min(1).max(100000).default(1),
  limit:z.coerce.number().int().min(1).max(100).default(25)
});
export const orderReportQuery=z.strictObject({from:orderDate,to:orderDate});
export function validateOrderRange(from?:string,to?:string){
  if(!from||!to)return;
  const f=Date.parse(from+'T00:00:00Z'),t=Date.parse(to+'T00:00:00Z');
  if(t<f||t-f>366*86400000)
    throw new OrderValidationError('INVALID_RANGE','তারিখের সর্বোচ্চ পরিসর ৩৬৭ দিন');
}
export class OrderValidationError extends Error {
  readonly statusCode=422;
  readonly code:string;
  constructor(code:string,message:string){super(message);this.code=code;}
}
