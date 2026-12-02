import {test,expect,type Page} from '@playwright/test';
async function open(page:Page,active=true,shift=false,delivered=false,physical=false,multi=false,allocation=false){
 const calls:{key:string;body:any}[]=[];
 await page.route('**/api/shops/fixture-shop/**',route=>{
 const path=new URL(route.request().url()).pathname;
 if(path.endsWith('/cash-shifts/current'))return route.fulfill({json:{g16Active:active,shift:shift?{id:'drawer-b',branchId:'branch-b',status:'OPEN'}:null}});
 if(path.endsWith('/branches'))return route.fulfill({json:{branches:[{id:'branch-a',name:'Branch A',active:true},{id:'branch-b',name:'Branch B',active:true}]}});
 if(path.endsWith('/serial-options'))return route.fulfill({json:{tracked:false,units:[]}});
 if(path.endsWith('/return-emi'))return route.fulfill({json:{schemaReady:true,active:false}});
 if(path.endsWith('/returns')){
 const body=route.request().postDataJSON();calls.push({key:route.request().headers()['idempotency-key'],body});
 if(active&&calls.length===1)return route.fulfill({status:503,json:{message:'Synthetic uncertain'}});
 const result={scope:body.scope,invoiceId:'tracked-invoice',returnId:'return-a',refundId:'refund-a',status:'REFUNDED',creditMinor:body.expectedCreditMinor,refundAmountMinor:body.refundAmountMinor,method:body.method,reference:body.reference??null,recordedAt:new Date().toISOString(),recordedOnly:true,externalReversalExecuted:false,dueMinor:0,replayed:calls.length>1,physicalRestockedPieces:0,releasedByProduct:[{productId:'product-1',pieces:2}],...(active?{refundBranchId:!physical&&!multi&&calls.length===2?'wrong-branch':body.branchId}:{}),...(physical?{returnLocationId:calls.length===2?'wrong-shelf':'shelf-a',physicalRestockedPieces:calls.length===3?1:2,releasedByProduct:[],restockedByProduct:[{productId:'product-1',pieces:calls.length===3?1:2}]}:{}),...(multi?{physicalRestockedPieces:2,releasedByProduct:[],restockedByProduct:[{productId:'product-1',pieces:2}],returnLineLocations:body.receivedItems.map((l:any,i:number)=>({invoiceLineId:l.invoiceLineId,returnLocationId:calls.length===2&&i===1?'wrong-shelf':l.returnLocationId}))}:{})};
 if(allocation)Object.assign(result,{refundBranchId:body.branchId,refundPaymentAllocations:calls.length===2?[{paymentId:'wrong',amountMinor:10000}]:body.refundPaymentAllocations});
 return route.fulfill({json:result});
 }
 return route.fulfill({status:404,json:{message:'Synthetic route unavailable'}});
 });
 await page.goto('/browser-tests/g16-paid-return-harness.html'+(delivered?'?delivered=1'+(physical?'&physical=1':'')+(multi?'&multi=1':''):(allocation?'?allocation=1':'')));
 return calls;
}
test('mobile refund requires real noncash branch and retries malformed success with same key',async({page})=>{
 await page.setViewportSize({width:390,height:844});const calls=await open(page);
 const dialog=page.getByRole('dialog'),submit=dialog.locator('button[type=submit]');
 await expect(dialog.getByText(/authorized open branch cash shift/)).toBeVisible();
 await dialog.locator('select').first().selectOption('MANUAL_BANK');
 await dialog.locator('textarea').fill('Synthetic paid return');
 await dialog.locator('input[type=checkbox]').check();await expect(submit).toBeDisabled();
 await dialog.getByLabel('Refund branch').selectOption('branch-b');
 await dialog.locator('input[type=checkbox]').check();await submit.click();
 await expect(dialog.getByText(/Synthetic uncertain/)).toBeVisible();await submit.click();
 await expect.poll(()=>calls.length).toBe(2);await expect(submit).toBeEnabled();await submit.click();
 await expect.poll(()=>calls.length).toBe(3);expect(calls[0]).toEqual(calls[1]);expect(calls[0]).toEqual(calls[2]);
 expect(calls[0].body).toMatchObject({scope:'FULL_UNDELIVERED',branchId:'branch-b',method:'MANUAL_BANK'});
 await expect(dialog.getByRole('status')).toBeVisible();
});
test('legacy desktop unchanged, no G16 source',async({page})=>{
 const calls=await open(page,false);const dialog=page.getByRole('dialog');
 await dialog.locator('textarea').fill('Synthetic paid return');await dialog.locator('input[type=checkbox]').check();
 await dialog.locator('button[type=submit]').click();await expect.poll(()=>calls.length).toBe(1);
 expect(calls[0].body.branchId).toBeUndefined();expect(calls[0].body.cashShiftId).toBeUndefined();
 await expect(dialog.getByRole('status')).toBeVisible();
});
test('ACTIVE delivered return remains blocked',async({page})=>{
 const calls=await open(page,true,true,true);const dialog=page.getByRole('dialog');
 await expect(dialog.getByText(/delivered-item custody|পণ্য ফেরতের custody/)).toBeVisible();
 await expect(dialog.locator('button[type=submit]')).toBeDisabled();expect(calls).toHaveLength(0);
});

test('physical FULL_RETURN requires exact original receiving shelf and stock acknowledgement',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const calls=await open(page,true,true,true,true);
 const dialog=page.getByRole('dialog'),submit=dialog.locator('button[type=submit]');
 await dialog.getByLabel('Return receiving shelf').waitFor();
 await dialog.locator('textarea').fill('Synthetic physical inspected full return');
 await dialog.locator('fieldset input[type=checkbox]').check();
 await dialog.locator('form > label input[type=checkbox]').check();
 await expect(submit).toBeDisabled();
 await dialog.getByLabel('Return receiving shelf').selectOption('shelf-a');
 await dialog.locator('form > label input[type=checkbox]').check();
 await submit.click();
 await expect(dialog.getByText(/Synthetic uncertain/)).toBeVisible();await submit.click();
 await expect.poll(()=>calls.length).toBe(2);await expect(submit).toBeEnabled();await submit.click();
 await expect(dialog.getByText(/Physical return stock outcome is not verified/)).toBeVisible();await submit.click();
 await expect(dialog.getByRole('status')).toBeVisible();
 expect(calls).toHaveLength(4);for(const call of calls)expect(call).toEqual(calls[0]);
 expect(calls[0].body).toMatchObject({scope:'FULL_RETURN',returnLocationId:'shelf-a',branchId:'branch-b',cashShiftId:'drawer-b',receivedItems:[{invoiceLineId:'line-1',quantity:'2.000',inspected:true}]});
});

test('multi-location return verifies each actual receiving shelf and retries a wrong acknowledgement',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const calls=await open(page,true,true,true,false,true);
 const dialog=page.getByRole('dialog'),submit=dialog.locator('button[type=submit]');
 await expect(dialog.getByText(/Original shelf A/)).toBeVisible();
 await expect(dialog.getByText(/Original shelf B/)).toBeVisible();
 await dialog.locator('textarea').fill('Synthetic exact two shelf receipt');
 for(const checkbox of await dialog.locator('fieldset input[type=checkbox]').all())await checkbox.check();
 await dialog.locator('form > label input[type=checkbox]').check();
 await submit.click();await expect(dialog.getByText(/Synthetic uncertain/)).toBeVisible();
 await submit.click();await expect(dialog.getByText(/Original receiving shelf outcome not verified/)).toBeVisible();
 await submit.click();await expect(dialog.getByRole('status')).toBeVisible();
 expect(calls).toHaveLength(3);
 for(const call of calls)expect(call).toEqual(calls[0]);
 expect(calls[0].body.receivedItems).toEqual([{invoiceLineId:'line-1',quantity:'1.000',inspected:true,returnLocationId:'shelf-a'},{invoiceLineId:'line-2',quantity:'1.000',inspected:true,returnLocationId:'shelf-b'}]);
 expect(calls[0].body.returnLocationId).toBeUndefined();
});

test('actual full return dialog exposes exact payment selection, validates sum and retries frozen body on wrong allocation receipt',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const calls=await open(page,true,false,false,false,false,true);
 const dialog=page.getByRole('dialog'),submit=dialog.locator('button[type=submit]');
 await dialog.locator('select').first().selectOption('MANUAL_BANK');
 await dialog.getByLabel('Refund branch').selectOption('branch-b');
 await dialog.locator('textarea').fill('Synthetic payment allocation');
 const section=dialog.getByRole('group',{name:/মূল আদায়ের বিপরীতে রিফান্ড|Refund against original collections/});
 await section.getByRole('checkbox').check();
 const a=section.getByRole('textbox').nth(0),b=section.getByRole('textbox').nth(1);
 await a.fill('61');await b.fill('39');
 await dialog.locator('form > label input[type=checkbox]').check();await expect(submit).toBeDisabled();
 await a.fill('60');await b.fill('40');
 await dialog.locator('form > label input[type=checkbox]').check();
 await submit.click();await expect(dialog.getByText(/Synthetic uncertain/)).toBeVisible();
 await submit.click();await expect.poll(()=>calls.length).toBe(2);await expect(submit).toBeEnabled();
 await submit.click();await expect(dialog.getByRole('status')).toBeVisible();
 expect(calls).toHaveLength(3);
 expect(calls[0].body.refundPaymentAllocations).toEqual([{paymentId:'pay-one-0001',amountMinor:6000},{paymentId:'pay-two-0002',amountMinor:4000}]);
 expect(calls[0]).toEqual(calls[1]);expect(calls[0]).toEqual(calls[2]);
});
