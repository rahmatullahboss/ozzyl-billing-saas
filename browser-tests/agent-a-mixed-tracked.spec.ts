import {test,expect} from '@playwright/test';import {ids,detail} from './agent-a-mixed-tracked-fixture.js';
test('mobile mixed tracked return rejects split damaged packs, accepts exact quote and retries same receipt',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.addInitScript(()=>localStorage.setItem('ozzyl.billing.ui.language','en'));
 let quotes=0;const posts:any[]=[];
 const effect={invoiceLineId:'line',releasedPieces:2,restockedPieces:2,returnedQuantity:'3',receivedQuantity:'2',creditMinor:'600'};
 await page.route('**/api/shops/shop/**',async route=>{
  const u=new URL(route.request().url()),path=u.pathname;
  if(path.endsWith('/cash-shifts/current'))return route.fulfill({json:{g16Active:true,shift:null}});
  if(path.endsWith('/return-emi'))return route.fulfill({json:{schemaReady:true,active:false}});
  if(path.endsWith('/branches'))return route.fulfill({json:{branches:[{id:'branch',name:'Branch',code:'B',active:true}]}});
  if(path.endsWith('/return-sources'))return route.fulfill({json:{invoiceId:'invoice',pharmacyLineIds:[],sources:[]}});
  if(path.endsWith('/sale-options'))return route.fulfill({json:{tracked:true,units:(u.searchParams.get('state')==='DELIVERED'?ids.slice(0,2):ids.slice(2)).map(id=>({id,serialNumber:id}))}});
  if(path.endsWith('/returns/preview')){
   quotes++;const body=route.request().postDataJSON();
   return route.fulfill({json:{scope:'PARTIAL_ITEMS',invoiceId:'invoice',orderUpdatedAt:detail.order.updatedAt,quotedAt:new Date().toISOString(),verified:true,expectedCreditBeforeMinor:0,expectedCreditMinor:600,refundAmountMinor:0,cumulativeCreditMinor:600,cumulativeRefundMinor:0,adjustedTotalMinor:0,netReceivedMinor:0,dueMinor:0,allReturned:true,items:body.items,effects:[quotes===1?{...effect,restockedPieces:4}:effect]}});
  }
  if(path.endsWith('/orders/invoice'))return route.fulfill({json:detail});
  if(path.endsWith('/orders/invoice/returns')){
   posts.push({key:route.request().headers()['idempotency-key'],body:route.request().postDataJSON()});
   if(posts.length===1)return route.fulfill({status:503,json:{code:'UNKNOWN',message:'Unknown outcome'}});
   const result={scope:'PARTIAL_ITEMS',invoiceId:'invoice',returnId:'return-id',recordedAt:new Date().toISOString(),creditMinor:600,refundAmountMinor:0,reference:null,method:null,refundId:null,externalReversalExecuted:false,recordedOnly:false,replayed:true,status:'REFUNDED',cumulativeCreditMinor:600,cumulativeRefundMinor:0,adjustedTotalMinor:0,netReceivedMinor:0,dueMinor:0,allReturned:true,returnLocationId:'shelf',effects:[posts.length===2?{...effect,restockedPieces:4}:effect]};
   return route.fulfill({json:result});
  }
  return route.fulfill({status:404,json:{}});
 });
 await page.goto('/browser-tests/agent-a-mixed-tracked-harness.html');
 await page.getByLabel('Original boxes Physically returned').fill('2');
 await page.getByLabel('Original boxes Cancel reservation').fill('1');
 for(const id of ids)await page.getByLabel(id,{exact:true}).check();
 await page.getByLabel('Returned item condition').selectOption('MIXED');
 await page.getByLabel('Original receiving location').selectOption('shelf');
 await page.getByLabel('Reason (at least 8 characters)').fill('Physical boxes inspected and counted');
 await page.getByLabel(/Physically received and inspected returned items/).check();
 const damaged=page.getByLabel(/Scan every original serial/);
 await damaged.fill('SERIAL-1\nSERIAL-3');
 const preview=page.getByRole('button',{name:'Verify return quote with server'});
 await preview.click();
 await expect(page.locator('.retail-refund-error')).toContainText('Scan complete damaged groups only');expect(quotes).toBe(0);
 await damaged.fill('SERIAL-3\nSERIAL-4');
 await preview.click();await expect(page.locator('.retail-refund-error')).toContainText('সার্ভারের যাচাইকৃত রিটার্ন quote');expect(quotes).toBe(1);
 await expect(page.getByRole('button',{name:'Record selected item return'})).toBeDisabled();
 await preview.click();
 await expect(page.getByLabel(/I have checked server credit/)).toBeEnabled();expect(quotes).toBe(2);await expect(page.getByText('2 / 2', {exact:false})).toBeVisible();
 await page.getByLabel(/I have checked server credit/).check();
 await page.getByRole('button',{name:'Record selected item return'}).click();
 await expect(page.getByRole('button',{name:'Retry same return'})).toBeVisible();
 await page.getByRole('button',{name:'Retry same return'}).click();
 await expect(page.getByRole('button',{name:'Retry same return'})).toBeVisible();
 await page.getByRole('button',{name:'Retry same return'}).click();
 await expect(page.getByText('All items returned — memo closed')).toBeVisible();
 expect(posts).toHaveLength(3);expect(posts[0]).toEqual(posts[1]);expect(posts[1]).toEqual(posts[2]);
 expect(posts[0].body.items[0]).toMatchObject({physicalPackIds:ids.slice(0,2),releasePhysicalPackIds:ids.slice(2),damagedPackSerialNumbers:['SERIAL-3','SERIAL-4'],intactSealsInspected:true,restockable:true});
});
