import {test,expect,type Page} from '@playwright/test';
import {fullReturnDetail} from './fixtures/refund-responses.js';
async function open(page:Page,shift=true,service=false){
 const detail=fullReturnDetail('PARTIAL_UNDELIVERED');
 if(service){Object.assign(detail.order,{paymentStatus:'UNPAID',receivedMinor:0,netReceivedMinor:0,dueMinor:10000,deliveryStatus:'NOT_REQUIRED',deliveryStage:'FULFILLED'});Object.assign(detail.order.lineItems[0],{productId:null,requiresDelivery:false,reservedPieces:0});detail.payments=[];}
 const calls:Array<{key:string;body:any;path:string}>=[];
 await page.route('**/api/shops/fixture-shop/**',route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/cash-shifts/current'))return route.fulfill({json:{g16Active:true,shift:shift?{id:'open-shift',branchId:'branch-b',status:'OPEN'}:null}});
  if(path.endsWith('/branches'))return route.fulfill({json:{branches:[{id:'branch-a',code:'A',name:'Issue branch',active:true},{id:'branch-b',code:'B',name:'Collection branch',active:true}]}});
  if(path.endsWith('/receipt-settings'))return route.fulfill({json:{defaultPaper:'POS80'}});
  if(path.endsWith('/summary'))return route.fulfill({json:{invoicedMinor:10000,receivedMinor:3000,outstandingMinor:7000,overdueOutstandingMinor:0,awaitingDeliveryCount:1,overdueDeliveryCount:0,partiallyDeliveredCount:0,deliveredWithDueCount:0}});
  if(path.endsWith('/orders'))return route.fulfill({json:{items:[detail.order],page:1,limit:25,total:1,hasNext:false}});
  if(path.endsWith('/orders/tracked-invoice'))return route.fulfill({json:detail});
  if(path.endsWith('/serial-options'))return route.fulfill({json:{tracked:false,units:[]}});
  if(path.endsWith('/payments')||path.endsWith('/handovers')||path.endsWith('/cancel')){
    calls.push({key:route.request().headers()['idempotency-key'],body:route.request().postDataJSON(),path});
    if(calls.length===1)return route.fulfill({status:503,json:{message:'Synthetic unknown outcome'}});
    const body=calls[calls.length-1].body;
    if(calls.length===2)return route.fulfill({json:{...detail,replayed:true}});
    const result=structuredClone(detail);
    const eventIds:{newPaymentId?:string;newHandoverId?:string}={};
    if(path.endsWith('/cancel')){
      Object.assign(result.order,{status:'VOIDED',deliveryStage:'CANCELLED'});
      result.audit.push({id:'cancel-audit',action:'ORDER_CANCELLED',actorUserId:'owner-1',createdAt:new Date().toISOString(),reason:body.reason});
    }else{
      const payment=path.endsWith('/payments')?body:body.payment;
      if(payment){
        eventIds.newPaymentId='payment-new';
        result.payments.push({id:'payment-new',invoiceId:result.order.invoiceId,amountMinor:payment.amountMinor,method:payment.method,
          receivedOn:payment.receivedOn,reference:payment.reference??null,receivedAt:new Date().toISOString(),recordedAt:new Date().toISOString(),receivedByUserId:'owner-1'});
        result.order.receivedMinor+=payment.amountMinor;result.order.dueMinor-=payment.amountMinor;
      }
      if(path.endsWith('/handovers')){
        eventIds.newHandoverId='handover-new';
        result.handovers.push({id:'handover-new',invoiceId:result.order.invoiceId,items:body.items,handedOverOn:body.handedOverOn,
          recipientName:body.recipientName??null,note:null,actorUserId:'owner-1',recordedAt:new Date().toISOString()});
        Object.assign(result.order,{deliveryStage:'FULFILLED',deliveryStatus:'DELIVERED'});
        for(const line of result.order.lineItems){line.deliveredQuantity=line.quantity;line.reservedPieces=0;}
      }
    }
    return route.fulfill({json:{...result,...eventIds,replayed:true}});
  }
  return route.fulfill({status:404,json:{message:'Unknown synthetic route'}});
 });
 await page.goto('/browser-tests/g16-collection-harness.html');
 await page.locator('.tracked-list-item').click();
 await expect(page.getByRole('region',{name:'Collection source'})).toBeVisible();
 return calls;
}
test('desktop cash collection preserves exact frozen request on uncertain retry',async({page})=>{
 const calls=await open(page);
 const panels=page.locator('form.tracked-action-panel');
 const payment=panels.nth(0);
 await expect(page.getByRole('region',{name:'Collection source'})).toContainText('open-shi');
 await payment.locator('input[type=number]').fill('20');
 await payment.locator('button[type=submit]').click();
 await expect(page.getByText(/Synthetic unknown outcome/)).toBeVisible();
 await payment.locator('button[type=submit]').click();
 await expect(page.getByText(/Committed order event could not be verified/)).toBeVisible();
 await payment.locator('button[type=submit]').click();
 await expect.poll(()=>calls.length).toBe(3);
 expect(calls[0]).toEqual(calls[1]);expect(calls[0]).toEqual(calls[2]);
 expect(calls[0].body).toMatchObject({amountMinor:2000,branchId:'branch-b',cashShiftId:'open-shift',method:'CASH'});
});
test('mobile handover uses selected actual noncash branch and one atomic request; missing cash shift denied',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const calls=await open(page,false);
 const panels=page.locator('form.tracked-action-panel'),payment=panels.nth(0),handover=panels.nth(1);
 const field=page.getByLabel('Handover payment');
 await field.fill('15');
 await handover.locator('button[type=submit]').click();
 await expect(page.getByText(/authorized open branch cash shift/)).toBeVisible();
 expect(calls).toHaveLength(0);
 await payment.locator('select').selectOption('MANUAL_BANK');
 await page.getByLabel('Collection branch').selectOption('branch-a');
 await handover.locator('button[type=submit]').click();
 await expect(page.getByText(/Synthetic unknown outcome/)).toBeVisible();
 await handover.locator('button[type=submit]').click();
 await expect(page.getByText(/Committed order event could not be verified/)).toBeVisible();
 await handover.locator('button[type=submit]').click();
 await expect.poll(()=>calls.length).toBe(3);
 expect(calls[0]).toEqual(calls[1]);expect(calls[0]).toEqual(calls[2]);
 expect(calls[0].body.payment).toMatchObject({amountMinor:1500,branchId:'branch-a',method:'MANUAL_BANK'});
 expect(calls[0].body.payment.cashShiftId).toBeUndefined();
 expect(calls[0].body.items[0]).toMatchObject({invoiceLineId:'line-1'});
});
test('unpaid service cancellation requires explicit actual branch and replays the same body',async({page})=>{
 const calls=await open(page,false,true);
 const cancel=page.locator('.tracked-cancel-btn');
 page.on('dialog',dialog=>dialog.accept('Synthetic service cancellation'));
 await cancel.click();
 await expect(page.getByText(/Select the actual cancellation branch/)).toBeVisible();
 expect(calls).toHaveLength(0);
 await page.getByLabel('Cancellation branch').selectOption('branch-b');
 await cancel.click();
 await expect(page.getByText(/Synthetic unknown outcome/)).toBeVisible();
 await cancel.click();
 await expect(page.getByText(/Committed order event could not be verified/)).toBeVisible();
 await cancel.click();
 await expect.poll(()=>calls.length).toBe(3);
 expect(calls[0]).toEqual(calls[1]);expect(calls[0]).toEqual(calls[2]);
 expect(calls[0].body).toEqual({reason:'Synthetic service cancellation',branchId:'branch-b'});
});
