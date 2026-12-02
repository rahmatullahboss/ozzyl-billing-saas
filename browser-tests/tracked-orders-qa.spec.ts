import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mailLink} from '../tests/mailpit.js';

test('order independent QA: 320px deferred delivery, exact payment replay, overpayment, tenant denial',async({page})=>{
  test.setTimeout(90_000);
  const tag=randomUUID().slice(0,9),email='order-qa-'+tag+'@example.invalid';
  await page.setViewportSize({width:320,height:700});
  await page.goto('/signup#signup');
  await page.getByLabel('নাম',{exact:true}).fill('Order QA Owner');
  await page.getByLabel('দোকানের নাম').fill('Order QA Shop '+tag);
  await page.getByLabel('ইমেইল').fill(email);
  await page.getByLabel('পাসওয়ার্ড').fill(['QA','Order','Pass','2026'].join(''));
  await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
  await page.goto(await mailLink(email,'verify'));
  await page.getByLabel('পণ্যের নাম').fill('QA Credit Item');
  await page.getByLabel('দাম').fill('200');
  await page.locator('.pos-mobile-checkout').getByRole('button',{name:'বাকি / পরে ডেলিভারি'}).click();
  const dialog=page.getByRole('dialog',{name:'বাকি / পরে ডেলিভারির বিল'});
  await dialog.getByLabel('গ্রাহকের নাম').fill('QA Debtor');
  await dialog.getByLabel('মোবাইল নম্বর').fill('01712345678');
  await dialog.getByRole('radio',{name:'বাকি বিক্রি',exact:true}).check();
  await dialog.getByRole('radio',{name:'পরে নেবে'}).check();
  const pickup=new Date(Date.now()+6*3600_000+4*86400_000).toISOString().slice(0,10);
  await dialog.getByLabel('পণ্য দেওয়ার তারিখ').fill(pickup);
  const bounds=await dialog.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(-1);
  expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(321);
  await dialog.getByRole('button',{name:'মেমো তৈরি করুন'}).click();
  await expect(dialog.getByText('বিল সফলভাবে তৈরি হয়েছে')).toBeVisible();
  await dialog.getByRole('button',{name:'বাকি / ডেলিভারি দেখুন'}).click();
  await expect(page.getByRole('heading',{name:'বাকি টাকা ও ডেলিভারি'})).toBeVisible();
  const view=await page.evaluate(()=>({w:document.documentElement.clientWidth,full:document.documentElement.scrollWidth}));
  expect(view.full).toBeLessThanOrEqual(view.w+1);
  const status=await page.evaluate(async()=>{
    const me=await fetch('/api/me').then(r=>r.json()),shop=me.shops[0].id;
    const orders=await fetch('/api/shops/'+shop+'/orders').then(r=>r.json());
    const id=orders.items[0].invoiceId;
    const wrongShop=await fetch('/api/shops/'+crypto.randomUUID()+'/orders');
    const endpoint='/api/shops/'+shop+'/orders/'+id+'/payments';
    const today=new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
    const payload={amountMinor:10000,method:'CASH',receivedOn:today};
    const key=crypto.randomUUID();
    const send=(body:object,k:string)=>fetch(endpoint,{method:'POST',headers:{
      'content-type':'application/json','x-ozzyl-client':'1','idempotency-key':k
    },body:JSON.stringify(body)}).then(async r=>({status:r.status,data:await r.json()}));
    const first=await send(payload,key),again=await send(payload,key);
    const excess=await send({...payload,amountMinor:10001},crypto.randomUUID());
    const handoverBad=await fetch('/api/shops/'+shop+'/orders/'+id+'/handovers',{method:'POST',
      headers:{'content-type':'application/json','x-ozzyl-client':'1','idempotency-key':crypto.randomUUID()},
      body:JSON.stringify({items:[{invoiceLineId:orders.items[0].lineItems[0].id,quantity:'2'}],handedOverOn:today})});
    return{wrongShop:wrongShop.status,first,again,excess,handoverBad:handoverBad.status};
  });
  expect([403,404]).toContain(status.wrongShop);
  expect(status.first.status).toBe(200);
  expect(status.again.status).toBe(200);
  expect(status.again.data.replayed).toBe(true);
  expect(status.first.data.newPaymentId).toBe(status.again.data.newPaymentId);
  expect(status.first.data.order.dueMinor).toBe(10000);
  expect(status.excess.status).toBe(409);
  expect(status.handoverBad).toBe(409);
});
