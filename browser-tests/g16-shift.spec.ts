import {test,expect,type Page} from '@playwright/test';
const at='2026-11-20T12:00:00Z';
async function setup(page:Page,startOpen=false,authority=true,refund=false){
 let paid=false;
 let state=startOpen?'OPEN':'NONE';
 const calls:Array<{key:string;body:any;path:string}>=[];
 const row=()=>({id:'shift-1',branchId:'b',cashierUserId:'cashier-1',status:state==='CLOSED'?'CLOSED':'OPEN',openedAt:at,closedAt:state==='CLOSED'?at:null,
 openingFloatMinor:'10000',expectedCashMinor:'10000',countedCashMinor:state==='CLOSED'?'10000':null,varianceMinor:state==='CLOSED'?'0':null,collectedCashMinor:'0',cashRefundsMinor:'0',cashPaidOutMinor:'0',cashTopupsMinor:'0',eventCount:'0',closingNote:'Synthetic close'});
 await page.route('**/api/shops/fixture-shop/**',route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/cash-refunds/physical-status'))return route.fulfill({json:{refunds:refund?[{refundRecordId:'refund-1',invoiceId:'invoice-1',invoiceNo:'INV-1',amountMinor:'3000',method:'CASH',recordedAt:at,payoutId:paid?'payout-1':null,paidShiftId:paid?'shift-1':null,paidAt:paid?at:null,recordedOnly:true,cashPhysicallyDisbursed:paid}]:[]}});
  if(path.endsWith('/refund-payouts')){
    calls.push({key:route.request().headers()['idempotency-key'],body:route.request().postDataJSON(),path});
    paid=true;
    if(calls.length===1)return route.fulfill({status:503,json:{message:'Synthetic payout committed but reply lost'}});
    return route.fulfill({json:{payoutId:'payout-1',drawerEventId:calls.length===2?'':'drawer-1',shiftId:'shift-1',refundRecordId:'refund-1',amountMinor:'3000',method:'CASH',physicallyDisbursedAt:at,cashPhysicallyDisbursed:true,originalRefundRecordedOnly:true,bankSettlementVerified:false,expensePosted:false,replayed:true}});
  }
  if(path.endsWith('/branches'))return route.fulfill({json:{branches:[{id:'b',name:'Actual branch',code:'B',active:true}]}});
  if(path.endsWith('/current'))return route.fulfill({json:{...(authority?{g16Active:true}:{}),shift:state==='OPEN'?row():null,events:[]}});
  if(path.endsWith('/cash-shifts'))return route.fulfill({json:{shifts:state==='NONE'?[]:[row()]}});
  if(path.endsWith('/shift-1'))return route.fulfill({json:{shift:row(),events:[]}});
  if(path.endsWith('/open')||path.endsWith('/close')){
    calls.push({key:route.request().headers()['idempotency-key'],body:route.request().postDataJSON(),path});
    state=path.endsWith('/open')?'OPEN':'CLOSED';
    if(calls.length===1)return route.fulfill({status:503,json:{message:'Synthetic committed but reply lost'}});
    if(path.endsWith('/open'))return route.fulfill({json:{shiftId:'shift-1',branchId:calls.length===2?'wrong':'b',status:'OPEN',openingFloatMinor:'10000',openedAt:at,replayed:true}});
    return route.fulfill({json:{shiftId:'shift-1',status:'CLOSED',countedCashMinor:'10000',expectedCashMinor:'10000',varianceMinor:'0',closedAt:at,replayed:true}});
  }
  return route.fulfill({status:404,json:{message:'Unknown fixture route'}});
 });
 await page.goto('/browser-tests/g16-shift-harness.html');
 return calls;
}
test('open replay survives committed state refresh; wrong branch 2xx remains uncertain',async({page})=>{
 const calls=await setup(page);
 await page.getByLabel('Shift branch').selectOption('b');
 await page.getByLabel('Shift Opening Float').fill('100');
 await page.locator('form.cash-shift-form button.primary').click();
 const retry=page.getByLabel('Retry original cash shift operation');
 await expect(retry).toBeVisible();
 await page.getByRole('button',{name:/^(Refresh|রিফ্রেশ)$/}).click();
 await expect(page.getByLabel('Shift branch identity')).toContainText('Actual branch');
 await expect(retry).toBeVisible();
 await retry.click();
 await expect(page.getByText(/Cash shift outcome is not verified/)).toBeVisible();
 await retry.click();
 await expect(retry).toHaveCount(0);
 expect(calls).toHaveLength(3);
 expect(calls[0]).toEqual(calls[1]);expect(calls[0]).toEqual(calls[2]);
 expect(calls[0].body).toEqual({branchId:'b',openingFloatMinor:'10000'});
});
test('390px close replay remains available after current shift disappears',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const calls=await setup(page,true);
 await page.getByLabel('Shift Counted Cash').fill('100');
 await page.getByLabel('Shift Close Note').fill('Synthetic close');
 await page.locator('form.cash-shift-form button.primary').click();
 const retry=page.getByLabel('Retry original cash shift operation');
 await expect(retry).toBeVisible();
 await page.getByRole('button',{name:/^(Refresh|রিফ্রেশ)$/}).click();
 await expect(page.getByLabel('Shift branch')).toHaveCount(0);
 await retry.click();
 await expect(retry).toHaveCount(0);
 expect(calls).toHaveLength(2);expect(calls[0]).toEqual(calls[1]);
 await expect(page.getByLabel('Shift branch identity')).toContainText('Actual branch');
});
test('unknown authority cannot expose legacy opening or send mutation',async({page})=>{
 const calls=await setup(page,false,false);
 await expect(page.getByText('Cash shift authority is unavailable.')).toBeVisible();
 await expect(page.getByLabel('Shift Opening Float')).toHaveCount(0);
 expect(calls).toHaveLength(0);
});

test('physical payout locks other shift actions and replays same evidence after lost reply',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const calls=await setup(page,true,true,true);
 await page.getByLabel('Physical Cash Refund Source').selectOption('refund-1');
 await page.getByLabel('Physical Refund Reason').fill('Cash physically returned');
 await page.getByLabel('Confirm Physical Cash Handout').check();
 await page.locator('form.cash-shift-form').filter({has:page.getByLabel('Physical Cash Refund Source')}).locator('button').first().click();
 const retry=page.getByLabel('Retry original cash shift operation');
 await expect(retry).toBeVisible();
 await expect(page.getByLabel('Shift Counted Cash')).toHaveCount(0);
 await expect(page.getByLabel('Cash Drawer Movement Amount')).toHaveCount(0);
 await page.getByRole('button',{name:/^(Refresh|রিফ্রেশ)$/}).click();
 await expect(retry).toBeVisible();
 await retry.click();
 await expect(page.getByText(/Cash shift outcome is not verified/)).toBeVisible();
 await retry.click();
 await expect(retry).toHaveCount(0);
 expect(calls).toHaveLength(3);expect(calls[0]).toEqual(calls[1]);expect(calls[0]).toEqual(calls[2]);
 expect(calls[0].body).toEqual({refundRecordId:'refund-1',amountMinor:'3000',reason:'Cash physically returned',reference:null,confirmed:true});
 await expect(page.getByLabel('Physical Cash Refund Source').locator('option[value="refund-1"]')).toHaveCount(0);
});

test('mobile accepts counted cash from exact previous shift, wrong acknowledgement is not success',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 let state=false;const posts:any[]=[];
 await page.route('**/api/shops/fixture-shop/**',route=>{
  const path=new URL(route.request().url()).pathname;
  const shift={id:'destination',branchId:'b',cashierUserId:'receiver',status:'OPEN',openedAt:at,closedAt:null,openingFloatMinor:'500',expectedCashMinor:'500',countedCashMinor:null,varianceMinor:null,collectedCashMinor:'0',cashRefundsMinor:'0',cashPaidOutMinor:'0',cashTopupsMinor:'0',eventCount:'0',closingNote:null};
  const handover={sourceShiftId:'original',receiverUserId:'receiver',countedMinor:'500',offeredAt:at,destinationShiftId:'destination',acceptedAt:at};
  if(path.endsWith('/branches'))return route.fulfill({json:{branches:[{id:'b',name:'Actual branch',code:'B',active:true}]}});
  if(path.endsWith('/current'))return route.fulfill({json:{g16Active:true,handoverEnabled:true,shift:state?shift:null,events:[],pendingHandovers:state?[]:[{sourceShiftId:'original',branchId:'b',countedMinor:'500',offeredAt:at}],handover:state?[handover]:[]}});
  if(path.endsWith('/cash-shifts'))return route.fulfill({json:{shifts:state?[shift]:[]}});
  if(path.endsWith('/cash-refunds/physical-status'))return route.fulfill({json:{refunds:[]}});
  if(path.endsWith('/open')){
   posts.push({body:route.request().postDataJSON(),key:route.request().headers()['idempotency-key']});
   state=true;return route.fulfill({json:{shiftId:'destination',branchId:'b',status:'OPEN',openingFloatMinor:'500',openedAt:at,handoverFromShiftId:posts.length===1?'wrong':'original',replayed:posts.length>1}});
  }
  return route.fulfill({status:404,json:{message:'Unknown fixture'}});
 });
 await page.goto('/browser-tests/g16-shift-harness.html');
 await page.getByLabel('Pending cash handover').selectOption('original');
 await expect(page.getByLabel('Shift branch')).toBeDisabled();
 await expect(page.getByLabel('Shift Opening Float')).toHaveValue('');
 await page.getByLabel('Shift Opening Float').fill('4.99');
 await page.locator('form.cash-shift-form button.primary').click();
 await expect(page.getByRole('alert')).toBeVisible();expect(posts).toHaveLength(0);
 await page.getByLabel('Shift Opening Float').fill('5');
 await page.locator('form.cash-shift-form button.primary').click();
 await expect(page.getByLabel('Retry original cash shift operation')).toBeVisible();
 await page.getByLabel('Retry original cash shift operation').click();
 await expect(page.getByLabel('Retry original cash shift operation')).toHaveCount(0);
 expect(posts).toHaveLength(2);expect(posts[0]).toEqual(posts[1]);
 expect(posts[0].body).toEqual({openingFloatMinor:'500',branchId:'b',handoverFromShiftId:'original'});
 await expect(page.getByText(/Cash handover record|ক্যাশ হস্তান্তরের রেকর্ড/)).toBeVisible();
});
