import type {OrderPaymentInput,TrackedOrderHandoverInput} from '../shared/order-delivery-contract.js';
import {trackedQuantityMilli,type CreateOrderReply,type TrackedOrderDetailResponse,type OrderCancelDraft} from './order-delivery-api.js';

export type OrderMutation={kind:'payment'|'handover'|'ready'|'cancel';key:string;body:unknown;orderId:string};
const fail=():never=>{throw Error('Committed order event could not be verified; retry the same request / একই অনুরোধ পুনরায় চেষ্টা করুন।');};

/** UI acknowledgment guard: event IDs must refer to new, matching original records.
 * This does not replace the server's transaction or certify branch/serial custody
 * fields not present in its read DTO.
 */
export function verifyOrderMutationReply(shopId:string,previous:TrackedOrderDetailResponse,pending:OrderMutation,reply:CreateOrderReply):void{
  if(!reply?.order||reply.order.shopId!==shopId||reply.order.invoiceId!==pending.orderId||
    previous.order.invoiceId!==pending.orderId||previous.order.shopId!==shopId||
    !Array.isArray(reply.payments)||!Array.isArray(reply.handovers)||!Array.isArray(reply.order.lineItems)||!Array.isArray(reply.audit))fail();
  function payment(expected:OrderPaymentInput){
    const id=reply.newPaymentId;
    const events=reply.payments.filter(p=>p.id===id);
    if(!id||events.length!==1||previous.payments.some(p=>p.id===id))fail();
    const p=events[0];
    if(p.invoiceId!==pending.orderId||p.amountMinor!==expected.amountMinor||p.method!==expected.method||
      p.receivedOn!==expected.receivedOn||p.reference!==(expected.reference?.trim()||null))fail();
  }
  if(pending.kind==='payment'){
    payment(pending.body as OrderPaymentInput);
  }else if(pending.kind==='handover'){
    const expected=pending.body as TrackedOrderHandoverInput;
    const id=reply.newHandoverId,events=reply.handovers.filter(h=>h.id===id);
    if(!id||events.length!==1||previous.handovers.some(h=>h.id===id))fail();
    const h=events[0];
    if(h.invoiceId!==pending.orderId||h.handedOverOn!==expected.handedOverOn||
      h.recipientName!==(expected.recipientName?.trim()||null)||!Array.isArray(h.items)||h.items.length!==expected.items.length)fail();
    const quantities=new Map(expected.items.map(l=>[l.invoiceLineId,trackedQuantityMilli(l.quantity)]));
    if(quantities.size!==expected.items.length)fail();
    for(const item of h.items){
      const qty=trackedQuantityMilli(item.quantity);
      if(qty===null||qty<=0n||quantities.get(item.invoiceLineId)!==qty)fail();
      quantities.delete(item.invoiceLineId);
    }
    if(quantities.size)fail();
    if(expected.payment)payment(expected.payment);
    else if(reply.newPaymentId)fail();
  }else if(pending.kind==='cancel'){
    const expected=pending.body as OrderCancelDraft;
    if(reply.order.status!=='VOIDED'||reply.order.deliveryStage!=='CANCELLED'||
      reply.order.receivedMinor!==0||reply.order.lineItems.some(l=>l.reservedPieces!==0)||
      !reply.audit.some(a=>a.action==='ORDER_CANCELLED'&&a.reason===expected.reason&&
        (!expected.expireReservation||(a.reservationExpired===true&&a.expiresOn===previous.order.reservationExpiresOn))))fail();
  }else if(reply.order.status!=='POSTED'||!['READY','PARTIAL','FULFILLED'].includes(reply.order.deliveryStage))fail();
}
