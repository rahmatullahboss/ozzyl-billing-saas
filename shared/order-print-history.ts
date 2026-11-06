/** Historical event-specific receipts use committed event order, not the current
 * payment/delivery snapshot. The backend queries events by recorded timestamp +
 * stable ID. Quantities are integer thousandths; money is integer poisha.
 */
import {quantityMills} from '../src/money.js';
import type {TrackedOrderDetailResponse} from './order-delivery-contract.js';

export function paymentReceiptAtEvent(detail:TrackedOrderDetailResponse,eventId:string){
  const index=detail.payments.findIndex(p=>p.id===eventId);
  if(index<0)return null;
  let earlier=0n;
  for(const payment of detail.payments.slice(0,index))earlier+=BigInt(payment.amountMinor);
  const payment=detail.payments[index];
  const paid=earlier+BigInt(payment.amountMinor);
  const total=BigInt(detail.order.totalMinor);
  if(paid>total||paid<0n||paid>BigInt(Number.MAX_SAFE_INTEGER))return null;
  return {payment,earlierMinor:Number(earlier),paidAtEventMinor:Number(paid),
    dueAfterEventMinor:Number(total-paid)};
}
const formatMills=(value:bigint)=>{
  const int=value/1000n;
  const dec=(value%1000n).toString().padStart(3,'0').replace(/0+$/,'');
  return dec?int+'.'+dec:String(int);
};
export function handoverReceiptAtEvent(detail:TrackedOrderDetailResponse,eventId:string){
  const index=detail.handovers.findIndex(h=>h.id===eventId);
  if(index<0)return null;
  const handover=detail.handovers[index];
  const delivered=new Map<string,bigint>();
  for(const h of detail.handovers.slice(0,index+1)){
    for(const line of h.items){
      delivered.set(line.invoiceLineId,
        (delivered.get(line.invoiceLineId)??0n)+quantityMills(line.quantity));
    }
  }
  const lines=new Map(detail.order.lineItems.map(line=>[line.id,line]));
  const items=[];
  for(const item of handover.items){
    const line=lines.get(item.invoiceLineId);
    if(!line)return null;
    const remaining=quantityMills(line.quantity)-(delivered.get(item.invoiceLineId)??0n);
    if(remaining<0n)return null;
    items.push({invoiceLineId:item.invoiceLineId,description:line.description,
      quantity:item.quantity,remainingQuantity:formatMills(remaining)});
  }
  return {handover,items};
}
