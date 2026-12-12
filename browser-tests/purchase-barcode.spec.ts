import {test,expect,type Page} from '@playwright/test';
const product={id:'medicine',name:'Synthetic medicine',sku:'MED',active:true,trackStock:true,unitCode:'PCS'};
const box={id:'unit-box',productId:product.id,code:'BOX',label:'Box',baseUnitsPerUnit:'10',retailPriceMinor:'1000',wholesalePriceMinor:null,wholesaleMinQuantity:null,wholesaleAvailable:false,parentCode:null,parentUnitId:null,barcode:null,active:true,isDefault:false,version:3};
async function open(page:Page){
 const calls:{path:string;body:unknown}[]=[];let linked=false;
 await page.route('**/api/shops/fixture-shop/**',route=>{
   const path=new URL(route.request().url()).pathname;
   const method=route.request().method();
   if(method==='POST'||method==='PATCH')calls.push({path,body:route.request().postDataJSON()});
   if(path.endsWith('/suppliers'))return route.fulfill({json:{suppliers:[{id:'supplier',name:'Supplier',active:true}]}});
   if(path.endsWith('/purchases'))return route.fulfill({json:{orders:[]}});
   if(path.endsWith('/products'))return route.fulfill({json:{products:[product]}});
   if(path.endsWith('/serial-capability'))return route.fulfill({json:{enabled:false}});
   if(path.endsWith('/selling-units'))return route.fulfill({json:{units:[box]}});
   if(path.endsWith('/selling-units/unit-box')&&method==='PATCH'){linked=true;return route.fulfill({json:{unit:{...box,barcode:'4006381333931',version:4}}});}
   if(path.endsWith('/selling-units/scan/036000291452')||(linked&&path.endsWith('/selling-units/scan/4006381333931')))
     return route.fulfill({json:{product,sellingUnit:{sellingUnitCode:'BOX',sellingFactor:'10'}}});
   if(path.endsWith('/products/scan/00000096385074'))return route.fulfill({json:{product}});
   if(path.endsWith('/purchases/barcode-link'))return route.fulfill({json:{product}});
   return route.fulfill({status:404,json:{message:'Unknown barcode'}});
 });
 await page.goto('/browser-tests/g16-receipt-harness.html');
 return calls;
}
async function scan(page:Page,code:string){
 const input=page.getByLabel('Purchase barcode');await input.fill(code);await input.press('Enter');
}
test('mobile known box scan sets exact pack quantity without automatic cost or purchase posting',async({page})=>{
 const calls=await open(page);await scan(page,'036000291452');
 await expect(page.locator('.purchase-line select')).toHaveValue(product.id);
 await expect(page.getByLabel('প্যাকেটের ভেতর পরিমাণ')).toHaveValue('10');
 await expect(page.getByLabel('প্রতি প্যাকেট ক্রয়মূল্য')).toHaveValue('');
 expect(calls).toHaveLength(0);
 await scan(page,'96385074');
 await expect(page.locator('.purchase-line')).toHaveCount(2);
 await expect(page.getByLabel('প্যাকেটের ভেতর পরিমাণ').last()).toHaveValue('');
 expect(calls).toHaveLength(0);
});
test('unknown code links only after explicit product and base unit confirmation',async({page})=>{
 const calls=await open(page);await scan(page,'4006381333931');
 await page.getByLabel('Barcode link product').selectOption(product.id);
 await page.getByLabel('Barcode link unit').selectOption('base');
 const link=page.locator('button').filter({hasText:/Link barcode and add|বারকোড লিংক ও যোগ করুন/});
 await expect(link).toBeDisabled();
 await page.locator('.purchase-plan-handoff input[type=checkbox]').check();
 await link.click();
 await expect(page.locator('.purchase-line select')).toHaveValue(product.id);
 expect(calls).toEqual([{path:'/api/shops/fixture-shop/purchases/barcode-link',body:{productId:product.id,code:'4006381333931',confirmedBaseUnit:true}}]);
});
test('unknown box barcode uses existing versioned unit editor, preserving price and factor',async({page})=>{
 const calls=await open(page);await scan(page,'4006381333931');
 await page.getByLabel('Barcode link product').selectOption(product.id);
 await page.getByLabel('Barcode link unit').selectOption('unit-box');
 await page.locator('.purchase-plan-handoff input[type=checkbox]').check();
 await page.locator('button').filter({hasText:/Link barcode and add|বারকোড লিংক ও যোগ করুন/}).click();
 await expect(page.getByLabel('প্যাকেটের ভেতর পরিমাণ')).toHaveValue('10');
 expect(calls).toHaveLength(1);
 expect(calls[0]).toEqual({path:'/api/shops/fixture-shop/retail/products/medicine/selling-units/unit-box',body:{code:'BOX',label:'Box',baseUnitsPerUnit:'10',retailPriceMinor:'1000',wholesalePriceMinor:null,wholesaleMinQuantity:null,parentCode:null,barcode:'4006381333931',active:true,expectedVersion:3,reason:'PURCHASE_BARCODE_LINK'}});
});
