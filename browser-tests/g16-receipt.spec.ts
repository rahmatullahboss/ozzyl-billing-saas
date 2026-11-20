import {test,expect,type Page} from '@playwright/test';
async function open(page:Page){
 const location={id:'loc',name:'Warehouse',code:'WH'};
 const phone={purchaseOrderLineId:'line-phone',productId:'phone',productName:'Phone',lineNo:1,packQuantity:'2',baseUnitsPerPack:'2',orderedBaseUnits:'4',receivedBaseUnits:'0',saleUnitCode:'PCS',packageLabel:'Box',lineTotalMinor:'4000',pharmacyBatchRequired:false,serialPackRequired:true};
 const medicine={...phone,purchaseOrderLineId:'line-med',productId:'med',productName:'Medicine',lineNo:2,baseUnitsPerPack:'10',orderedBaseUnits:'20',pharmacyBatchRequired:true,serialPackRequired:false};
 const order={id:'po',supplierId:'supplier',supplierName:'Synthetic Supplier',status:'ORDERED',reference:'PO-1',totalMinor:'8000',createdAt:'2026-11-20T00:00:00Z',note:null,receiving:{locations:[location],packRequired:true,packReady:true},lines:[phone,medicine]};
 const calls:Array<{key:string;body:any}>=[];
 await page.route('**/api/shops/fixture-shop/**',route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/suppliers'))return route.fulfill({json:{suppliers:[{id:'supplier',name:'Synthetic Supplier',active:true}]}});
  if(path.endsWith('/purchases'))return route.fulfill({json:{orders:[order,{...order,id:'other',reference:'PO-2'}]}});
  if(path.endsWith('/products'))return route.fulfill({json:{products:[]}});
  if(path.endsWith('/serial-capability'))return route.fulfill({json:{enabled:true}});
  if(path.endsWith('/payables'))return route.fulfill({json:{payables:[]}});
  if(path.endsWith('/purchases/po'))return route.fulfill({json:{order}});
  if(path.endsWith('/receipts')){
    calls.push({key:route.request().headers()['idempotency-key'],body:route.request().postDataJSON()});
    if(calls.length===1)return route.fulfill({status:503,json:{message:'Synthetic uncertain receipt'}});
    if(calls.length===2)return route.fulfill({json:{receiptId:'wrong',orderId:'wrong',status:'PART_RECEIVED',totalMinor:'2000',payableRecorded:true,payableId:'ap'}});
    return route.fulfill({json:{receiptId:'receipt',orderId:'po',status:'PART_RECEIVED',totalMinor:'2000',payableRecorded:true,payableId:'ap',replayed:true}});
  }
  return route.fulfill({status:404,json:{message:'Unknown fixture route'}});
 });
 await page.goto('/browser-tests/g16-receipt-harness.html');
 await page.locator('.purchase-record-button').filter({hasText:'PO-1'}).click();
 return calls;
}
test('desktop partial mixed receipt requires exact serials and freezes source/request on uncertain or malformed success',async({page})=>{
 const calls=await open(page);
 const receipt=page.locator('.purchase-details form').first();
 await expect(receipt.locator('input[aria-label$=" 1"]')).toBeVisible();
 await receipt.locator('input[aria-label$=" 1"]').fill('1');
 await expect(receipt.getByText('Batch / Lot number')).toHaveCount(0);
 await page.getByLabel('Receiving location').selectOption('loc');
 await receipt.locator('textarea').last().fill('IMEI-01');
 await receipt.locator('button[type=submit]').click();
 await expect(page.getByText(/Exact serial count/)).toBeVisible();
 expect(calls).toHaveLength(0);
 await receipt.locator('textarea').last().fill('IMEI-01\nIMEI-02');
 await receipt.locator('button[type=submit]').click();
 await expect(page.getByText('Synthetic uncertain receipt')).toBeVisible();
 await expect(page.getByLabel('Receiving location')).toBeDisabled();
 await expect(page.locator('.purchase-record-button').filter({hasText:'PO-2'})).toBeDisabled();
 await receipt.locator('button[type=submit]').click();
 await expect(page.getByText(/Receipt outcome is not verified/)).toBeVisible();
 await receipt.locator('button[type=submit]').click();
 await expect.poll(()=>calls.length).toBe(3);
 expect(calls[0]).toEqual(calls[1]);expect(calls[0]).toEqual(calls[2]);
 expect(calls[0].body.destinationLocationId).toBe('loc');
 expect(calls[0].body.lines).toHaveLength(1);
 expect(calls[0].body.lines[0].physicalPack.looseSerialNumbers).toEqual(['IMEI-01','IMEI-02']);
});
test('390px pharmacy receipt accepts only received medicine and requires actual lot evidence',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const calls=await open(page);
 const receipt=page.locator('.purchase-details form').first();
 await receipt.locator('input[aria-label$=" 2"]').fill('0.5');
 await expect(receipt.getByText('Batch / Lot number')).toBeVisible();
 await expect(receipt.getByText(/Actual sealed cartons|প্রকৃত sealed carton/)).toHaveCount(0);
 await page.getByLabel('Receiving location').selectOption('loc');
 await receipt.locator('button[type=submit]').click();
 expect(calls).toHaveLength(0);
 await receipt.getByLabel('Batch / Lot number').fill('LOT-A');
 await receipt.getByLabel('Expiry date').fill('2027-01-01');
 await receipt.getByLabel('Supplier Lot / Invoice Reference').fill('SUPPLIER-01');
 await receipt.locator('button[type=submit]').click();
 await expect.poll(()=>calls.length).toBe(1);
 expect(calls[0].body.lines).toEqual([{purchaseOrderLineId:'line-med',receivePacks:'0.5',pharmacyBatch:{batchNumber:'LOT-A',expiresOn:'2027-01-01',sourceReference:'SUPPLIER-01'},serialNumbers:[]}]);
});
