import {test,expect} from '@playwright/test';
const base='/api/shops/00000000-0000-4000-8000-000000000001';
test('an unresolved financial activation keeps its exact retry key across a verified setting refresh',async({page})=>{
 const requests:any[]=[];let posted=false;let getCount=0;
 const current=()=>({version:posted?2:1,preparedEnabled:posted,refundEnabled:false,
  restaurantEnabled:true,g16Active:true,platformPreparedAvailable:true,platformRefundAvailable:true});
 await page.route('**/api/shops/*/restaurant-finance-activation',route=>{
  const req=route.request();
  if(req.method()==='GET'){getCount++;return route.fulfill({json:current()});}
  if(req.method()==='POST'){
   const p=req.postDataJSON();requests.push(p);
   if(requests.length===1)return route.fulfill({status:503,json:{code:'UNKNOWN_COMMIT'}});
   posted=true;
   return route.fulfill({json:{version:2,preparedEnabled:true,
    refundEnabled:false,exactReplay:true}});
  }
  return route.fulfill({status:405,json:{code:'METHOD_NOT_ALLOWED'}});
 });
 await page.goto('/browser-tests/rest09i-finance-refresh-fixture.html');
 const checkbox=page.getByRole('checkbox',{name:/Prepared Ingredient Posting/});
 await expect(checkbox).toBeEnabled();
 page.on('dialog',dialog=>dialog.accept());
 await checkbox.click(); // Server may reject: the controlled checkbox must stay OFF until confirmed.
 await expect(page.getByRole('button',{name:'একই Request Retry'})).toBeVisible();
 expect(requests).toHaveLength(1);
 const original=requests[0];
 expect(original).toMatchObject({kind:'PREPARED',enabled:true,expectedVersion:1});
 expect(original.requestKey).toMatch(/^[a-f0-9]{32}$/);
 await page.getByRole('button',{name:'Verified Restaurant setting saved'}).click();
 await expect(page.getByRole('button',{name:'একই Request Retry'})).toBeVisible();
 await page.getByRole('button',{name:'একই Request Retry'}).click();
 await expect(checkbox).toBeChecked();
 await expect(page.locator('#saved-count')).toHaveText('1');
 expect(requests).toHaveLength(2);
 expect(requests[1]).toEqual(original);
 expect(getCount).toBeGreaterThanOrEqual(3);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});