import {test,expect,type Page} from '@playwright/test';
async function open(page:Page,active=true){
 const calls:{body:any;key:string}[]=[];
 const snap={productId:'prod',name:'Synthetic PCS',unitCode:'PCS',physicalBaseUnits:'10',reservedBaseUnits:'2',availableBaseUnits:'8',stockRevision:'7'};
 await page.route('**/api/shops/fixture-shop/stock-counts**',async route=>{
  const url=new URL(route.request().url());
  const path=url.pathname;
  if(route.request().method()==='GET'){
   if(path.endsWith('/snapshot')){
    if(!active)return route.fulfill({json:snap});
    const locationId=url.searchParams.get('locationId');
    if(!locationId)return route.fulfill({json:{g16Active:true,locations:[{id:'a',name:'Warehouse A'},{id:'b',name:'Warehouse B'}]}});
    return route.fulfill({json:{...snap,locationId,locationName:'Warehouse '+locationId.toUpperCase(),g16Active:true}});
   }
   return route.fulfill({json:{counts:[],nextCursor:null}});
  }
  calls.push({body:route.request().postDataJSON(),key:route.request().headers()['idempotency-key']});
  if(active&&calls.length===1)return route.fulfill({status:503,json:{code:'UNCERTAIN'}});
  return route.fulfill({json:{countId:'count-1',status:'PENDING',replayed:calls.length>1,...(active?{locationId:'a'}:{})}});
 });
 await page.goto('/browser-tests/g16-cycle-count-harness.html');
 return calls;
}
test('mobile explicit location and uncertain approval submission retry preserve exact body',async({page})=>{
 await page.setViewportSize({width:390,height:844});const calls=await open(page);
 const dialog=page.getByRole('dialog',{name:'Cycle Count'});
 const location=dialog.getByLabel('Count location');await expect(location).toBeVisible();
 await expect(dialog.locator('input[type=number]')).toHaveCount(0);
 await location.selectOption('a');await dialog.locator('input[type=number]').fill('8');
 await dialog.locator('input[type=text],input:not([type])').first().fill('Physical recount QA');
 await dialog.locator('form button[type=submit]').click();
 await expect(dialog.getByRole('alert')).toBeVisible();await expect(location).toBeDisabled();
 await dialog.getByRole('button',{name:/Retry same request|একই অনুরোধ পুনরায় চেষ্টা করুন/}).click();
 await expect.poll(()=>calls.length).toBe(2);
 expect(calls[0]).toEqual(calls[1]);
 expect(calls[0].body).toMatchObject({locationId:'a',countedQuantity:'8',observedBaseUnits:'10',reservedBaseUnits:'2',observedStockRevision:'7'});
});
test('legacy desktop count omits location fields',async({page})=>{
 const calls=await open(page,false);const dialog=page.getByRole('dialog',{name:'Cycle Count'});
 await expect(dialog.locator('input[type=number]')).toHaveValue('10');
 await expect(dialog.getByLabel('Count location')).toHaveCount(0);
 await dialog.locator('form button[type=submit]').click();
 await expect.poll(()=>calls.length).toBe(1);expect(calls[0].body.locationId).toBeUndefined();
});
