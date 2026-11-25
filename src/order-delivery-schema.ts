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
  branchId:orderUuid.optional(),
  customer:checkoutCustomer.extend({note:nullableText(500)}),
  lines:z.array(z.strictObject({
    description:z.string().trim().min(1).max(200),
    quantity:orderQuantity,unitPriceMinor:orderNonnegativeMinor,
    productId:orderUuid.optional(),requiresDelivery:z.boolean(),
    sellingUnitId:orderUuid.optional(),sellingPriceMode:z.enum(['RETAIL','WHOLESALE']).optional(),
    bundleRecipeId:orderUuid.optional(),bundleRecipeVersion:z.string().regex(/^[1-9][0-9]{0,9}$/).optional(),
    bundleQuantity:z.string().regex(/^[1-9][0-9]{0,5}$/).optional(),
    scaleBarcode:z.string().regex(/^[0-9]{13}$/).optional(),
    serialNumbers:z.array(z.string().trim().min(4).max(120)).max(50).optional(),
    physicalPackIds:z.array(orderUuid).min(1).max(500).optional()
  })).min(1).max(50),
  sourceLocationId:orderUuid.optional(), // G16 ACTIVE: original SALEABLE stock source, never inferred.
  lineSources:z.array(z.strictObject({lineNo:z.number().int().min(1).max(50),sourceLocationId:orderUuid})).min(1).max(50).optional(),
  lineAllocations:z.array(z.strictObject({lineNo:z.number().int().min(1).max(50),
    allocations:z.array(z.strictObject({sourceLocationId:orderUuid,quantity:z.string().regex(/^[1-9][0-9]{0,6}$/)})).min(2).max(50)})).min(1).max(25).optional(),
  handoverMethod:z.enum(['TAKE_NOW','PICKUP_LATER','SHIP_LATER']),
  expectedDeliveryOn:orderDate.nullable().optional(),
  reservationExpiresOn:orderDate.optional(),
  autoReleaseReservation:z.literal(true).optional(),
  paymentDueOn:orderDate.nullable().optional(), // Explicit receivable due date; NEVER inferred from delivery date.
  discount:z.discriminatedUnion('mode',[
    z.strictObject({mode:z.literal('FIXED'),amountMinor:z.number().int().nonnegative().safe()}),
    z.strictObject({mode:z.literal('PERCENT'),rateBps:z.number().int().min(0).max(10000)})
  ]).optional(),
  initialPayments:z.array(z.strictObject({
    amountMinor:orderMinor,method:z.enum(ORDER_PAYMENT_METHODS),
    receivedOn:orderDate,reference:nullableText(160),
    branchId:orderUuid.optional(),cashShiftId:orderUuid.optional()
  })).max(3),
  deliveryNote:nullableText(500)
}).superRefine((x,ctx)=>{
  if(x.autoReleaseReservation&&!x.reservationExpiresOn)ctx.addIssue({code:'custom',path:['autoReleaseReservation'],message:'Automatic release requires explicit reservation deadline'});
  if(x.reservationExpiresOn&&(!x.sourceLocationId||x.handoverMethod==='TAKE_NOW'||x.initialPayments.length))
    ctx.addIssue({code:'custom',path:['reservationExpiresOn'],message:'Expiry requires an unpaid delayed original reservation'});
  if(x.lineSources){
    if(!x.sourceLocationId||x.lines.some(l=>l.bundleRecipeId)||
      new Set(x.lineSources.map(l=>l.lineNo)).size!==x.lineSources.length||
      x.lineSources.some(l=>!x.lines[l.lineNo-1]?.productId||!x.lines[l.lineNo-1]?.requiresDelivery))
      ctx.addIssue({code:'custom',path:['lineSources'],message:'Explicit original product line and issuing location required'});
  }
  if(x.lineAllocations){
    const groups=x.lineAllocations;
    if(!x.sourceLocationId||x.handoverMethod==='TAKE_NOW'||new Set(groups.map(g=>g.lineNo)).size!==groups.length||
      groups.some(g=>!x.lines[g.lineNo-1]?.productId||x.lineSources?.some(s=>s.lineNo===g.lineNo)||
        new Set(g.allocations.map(a=>a.sourceLocationId.toLowerCase())).size!==g.allocations.length)||
      x.lines.length+groups.reduce((n,g)=>n+g.allocations.length-1,0)>50)
      ctx.addIssue({code:'custom',path:['lineAllocations'],message:'Explicit unique delayed original allocation locations required'});
  }
  for(const [index,line] of x.lines.entries())
    if((line.productId||line.bundleRecipeId)&&!line.requiresDelivery)
      ctx.addIssue({code:'custom',path:['lines',index,'requiresDelivery'],message:'Catalog product must have physical delivery'});
  if(x.handoverMethod!=='TAKE_NOW'&&!x.expectedDeliveryOn)
    ctx.addIssue({code:'custom',path:['expectedDeliveryOn'],message:'Expected delivery date required'});
  if(x.handoverMethod==='TAKE_NOW'&&x.expectedDeliveryOn)
    ctx.addIssue({code:'custom',path:['expectedDeliveryOn'],message:'Date must be omitted for immediate delivery'});
});
export const laterPaymentInput=z.strictObject({
  amountMinor:orderMinor,method:z.enum(ORDER_PAYMENT_METHODS),
  receivedOn:orderDate,reference:nullableText(160),
  branchId:orderUuid.optional(),cashShiftId:orderUuid.optional()
});
export const handoverInput=z.strictObject({
  items:z.array(z.strictObject({invoiceLineId:orderUuid,quantity:orderQuantity,
    serialNumbers:z.array(z.string().trim().min(4).max(120)).max(50).optional(),
    physicalPackIds:z.array(orderUuid).min(1).max(500).optional()})).min(1).max(50),
  handedOverOn:orderDate,
  payment:laterPaymentInput.optional(),
  recipientName:nullableText(120),recipientPhone:nullableText(24),note:nullableText(500)
}).refine(x=>new Set(x.items.map(i=>i.invoiceLineId)).size===x.items.length,
  {message:'Duplicate invoice line in handover'});
export const readyInput=z.strictObject({});
export const cancelInput=z.strictObject({reason:z.string().trim().min(8).max(300),
  branchId:orderUuid.optional(),expireReservation:z.literal(true).optional()});
export const expireReservationBatchInput=z.strictObject({
  confirmed:z.literal(true),reason:cancelInput.shape.reason,
  orders:z.array(z.strictObject({invoiceId:orderUuid.transform(id=>id.toLowerCase()),expiresOn:orderDate})).min(1).max(10)
}).refine(x=>new Set(x.orders.map(o=>o.invoiceId)).size===x.orders.length,{message:'Duplicate reservation',path:['orders']});
export const originalReturnEmiReconciliation=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('RESCHEDULE'),planId:orderUuid,
    expectedRevision:z.number().int().safe().min(1),ownerConfirmed:z.literal(true),
    expectedRemainingDueMinor:z.number().int().safe().min(1),
    terms:z.strictObject({frequency:z.enum(['WEEKLY','MONTHLY']),
      firstDueOn:orderDate,installmentCount:z.number().int().min(1).max(60),
      reason:z.string().trim().min(8).max(300)})}),
  z.strictObject({action:z.literal('CANCEL'),planId:orderUuid,
    expectedRevision:z.number().int().safe().min(1),ownerConfirmed:z.literal(true),
    expectedRemainingDueMinor:z.literal(0),
    reason:z.string().trim().min(8).max(300)})
]);
const fullReturnBase={
  confirmed:z.literal(true),
  emiReconciliation:originalReturnEmiReconciliation.optional(),
  reason:z.string().trim().min(8).max(300),
  // Historic invoice totals may exceed a single installment's upper bound.
  expectedCreditMinor:z.number().int().safe().min(1),
  refundAmountMinor:z.number().int().safe().min(0),
  method:z.enum(ORDER_PAYMENT_METHODS).optional(),
  reference:z.string().trim().min(1).max(120).optional(),
  branchId:orderUuid.optional(),cashShiftId:orderUuid.optional(),
  refundPaymentAllocations:z.array(z.strictObject({paymentId:orderUuid,amountMinor:z.number().int().safe().min(1)})).min(1).max(50)
    .refine(x=>new Set(x.map(a=>a.paymentId)).size===x.length,'Duplicate original payment').optional()
};
/** Preserve the already approved prepaid-undelivered request exactly.
 * FULL_RETURN additionally requires evidence for every previously handed-over line.
 * Never infer physical receipt from an earlier handover.
 */
export const orderReturnInput=z.discriminatedUnion('scope',[
  z.strictObject({...fullReturnBase,scope:z.literal('FULL_UNDELIVERED'),method:z.enum(ORDER_PAYMENT_METHODS),
    refundAmountMinor:z.number().int().safe().min(1)}),
  z.strictObject({...fullReturnBase,scope:z.literal('FULL_RETURN'),returnLocationId:orderUuid.optional(),
    receivedItems:z.array(z.strictObject({
      invoiceLineId:orderUuid,quantity:orderQuantity,inspected:z.literal(true),returnLocationId:orderUuid.optional(),
      serialNumbers:z.array(z.string().trim().min(4).max(120)).max(50).optional(),
      physicalPackIds:z.array(orderUuid).min(1).max(500).optional(),intactSealsInspected:z.literal(true).optional()
    })).max(50)
  }).refine(x=>new Set(x.receivedItems.map(i=>i.invoiceLineId)).size===x.receivedItems.length,
    {message:'Duplicate received invoice line',path:['receivedItems']}),
  z.strictObject({...fullReturnBase,scope:z.literal('PARTIAL_ITEMS'),returnLocationId:orderUuid.optional(),
    expectedCreditBeforeMinor:z.number().int().safe().min(0),
    items:z.array(z.strictObject({
      invoiceLineId:orderUuid,
      quantity:orderQuantity,
      receivedQuantity:z.string().regex(/^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/),
      // Pharmacy: exact original physical SALE/handover source (immutable).
      originalSaleMovementId:orderUuid.optional(),
      originalBatchSaleEventId:orderUuid.optional(),
      inspected:z.boolean().optional(),
      restockable:z.boolean(),
      serialNumbers:z.array(z.string().trim().min(4).max(120)).max(50).optional(),
      releaseSerialNumbers:z.array(z.string().trim().min(4).max(120)).max(50).optional(),
      physicalPackIds:z.array(orderUuid).min(1).max(500).optional(),releasePhysicalPackIds:z.array(orderUuid).min(1).max(500).optional(),intactSealsInspected:z.literal(true).optional(),damagedPackSerialNumbers:z.array(z.string().trim().min(4).max(120)).min(1).max(500).optional()
    })).min(1).max(50)
  }).superRefine((x,ctx)=>{
    if(new Set(x.items.map(i=>i.invoiceLineId)).size!==x.items.length)
      ctx.addIssue({code:'custom',message:'Duplicate returned line',path:['items']});
    for(const [i,item] of x.items.entries()){
      if(Number(item.receivedQuantity)>0&&item.inspected!==true)
        ctx.addIssue({code:'custom',message:'Physical receipt requires inspection',path:['items',i,'inspected']});
      if(Number(item.receivedQuantity)===0&&item.restockable)
        ctx.addIssue({code:'custom',message:'Cannot restock goods not received',path:['items',i,'restockable']});
    }
  })
]);
/** Strict draft for read-only PARTIAL_ITEMS server quote, not a posting request. */
export const partialReturnPreviewInput=z.strictObject({
  scope:z.literal('PARTIAL_ITEMS'),
  refundAmountMinor:z.number().int().safe().min(0),
  items:z.array(z.strictObject({
    invoiceLineId:orderUuid,quantity:orderQuantity,
    receivedQuantity:z.string().regex(/^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/),
    inspected:z.boolean(),restockable:z.boolean(),
    originalSaleMovementId:orderUuid.optional(),
      originalBatchSaleEventId:orderUuid.optional(),
    serialNumbers:z.array(z.string().trim().min(4).max(120)).max(50).optional(),
    releaseSerialNumbers:z.array(z.string().trim().min(4).max(120)).max(50).optional(),
      physicalPackIds:z.array(orderUuid).min(1).max(500).optional(),releasePhysicalPackIds:z.array(orderUuid).min(1).max(500).optional(),intactSealsInspected:z.literal(true).optional(),damagedPackSerialNumbers:z.array(z.string().trim().min(4).max(120)).min(1).max(500).optional()
  })).min(1).max(50)
}).superRefine((v,ctx)=>{
  if(new Set(v.items.map(i=>i.invoiceLineId)).size!==v.items.length)
    ctx.addIssue({code:'custom',path:['items'],message:'Duplicate returned line'});
  for(const [i,item] of v.items.entries()){
    if(Number(item.receivedQuantity)>0&&!item.inspected)
      ctx.addIssue({code:'custom',path:['items',i,'inspected'],message:'Physical receipt requires inspection'});
    if(Number(item.receivedQuantity)===0&&item.restockable)
      ctx.addIssue({code:'custom',path:['items',i,'restockable'],message:'Cannot restock unreceived goods'});
  }
});
export const orderListQuery=z.strictObject({
  q:z.string().trim().max(120).optional(),
  attention:z.enum(['DUE','DELIVERY','OVERDUE','COMPLETED','RESERVATION_EXPIRED']).optional(),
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
