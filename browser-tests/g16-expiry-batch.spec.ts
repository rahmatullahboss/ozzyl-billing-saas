import {test,expect} from '@playwright/test';
import {fullReturnDetail} from './fixtures/refund-responses.js';
test('owner batch expiry shows only eligible invoices, requires reason and replays exact request on mobile',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.addInitScript(()=>localStorage.setItem('ozzyl.billing.ui.language','en'));
 const base=fullReturnDetail('PARTIAL_UNDELIVERED').order;
 const day='2026-01-01';
 const rows=Array.from({length:12},(_,i)=>({...base,invoiceId:'order-'+i,invoiceNumber:'EX-'+i,receivedMinor:0,netReceivedMinor:0,paymentStatus:'UNPAID',deliveryStage:'PENDING',status:'POSTED',reservationExpiryDue:true,reservationExpiryEligible:i<11,reservationExpiresOn:day}));
 const calls:{key:string;body:any}[]=[];let released=false;
 await page.route('**/api/shops/fixture-shop/**',route=>{
   const path=new URL(route.request().url()).pathname;
   if(path.endsWith('/cash-shifts/current'))return route.fulfill({json:{g16Active:true,shift:null}});
   if(path.endsWith('/branches'))return route.fulfill({json:{branches:[]}});
   if(path.endsWith('/receipt-settings'))return route.fulfill({json:{defaultPaper:'POS80'}});
   if(path.endsWith('/summary'))return route.fulfill({json:{invoicedMinor:0,receivedMinor:0,outstandingMinor:0,overdueOutstandingMinor:0,awaitingDeliveryCount:12,overdueDeliveryCount:0,partiallyDeliveredCount:0,deliveredWithDueCount:0}});
   if(path.endsWith('/orders'))return route.fulfill({json:{items:released?[]:rows,page:1,limit:25,total:released?0:12,hasNext:false}});
   if(path.endsWith('/expire-reservations')){
     const body=route.request().postDataJSON();calls.push({key:route.request().headers()['idempotency-key'],body});
     if(calls.length===1)return route.fulfill({status:503,json:{message:'Unknown batch outcome'}});
     if(calls.length===2)return route.fulfill({json:{released:[],stockQuantityChanged:false,moneyPosted:false,replayed:true}});
     released=true;
     return route.fulfill({json:{released:body.orders.map((o:any)=>({...o,status:'VOIDED'})),stockQuantityChanged:false,moneyPosted:false,replayed:true}});
   }
   return route.fulfill({status:404,json:{message:'Unknown fixture route'}});
 });
 await page.goto('/browser-tests/g16-collection-harness.html');
 await page.getByRole('button',{name:'Expired reservations',exact:true}).click();
 await expect(page.getByRole('checkbox')).toHaveCount(11);
 for(let i=0;i<10;i++)await page.getByRole('checkbox',{name:'Select #EX-'+i,exact:true}).check();
 await expect(page.getByRole('checkbox',{name:'Select #EX-10',exact:true})).toBeDisabled();
 await expect(page.getByRole('button',{name:'Release 10 selected'})).toBeDisabled();
 await page.getByRole('checkbox',{name:'Select #EX-9',exact:true}).uncheck();
 await page.getByRole('checkbox',{name:'Select #EX-8',exact:true}).uncheck();
 await page.getByLabel('Cancellation reason').fill('Owner reviewed original reservation expiry');
 page.on('dialog',d=>d.accept());
 await page.getByRole('button',{name:'Release 8 selected'}).click();
 await expect(page.getByText(/Unknown batch outcome/)).toBeVisible();
 await expect(page.getByRole('button',{name:'Expired reservations',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'Retry same batch'}).click();
 await expect(page.getByText(/Original reservation release outcome not verified/)).toBeVisible();
 await page.getByRole('button',{name:'Retry same batch'}).click();
 await expect(page.getByText(/8 reservations released/)).toBeVisible();
 expect(calls).toHaveLength(3);expect(calls[0]).toEqual(calls[1]);expect(calls[1]).toEqual(calls[2]);
 expect(calls[0].body.orders).toHaveLength(8);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
});
