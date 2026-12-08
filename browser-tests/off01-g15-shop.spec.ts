import{test,expect}from'@playwright/test';
const url='/browser-tests/off01-g15-shop-fixture.html';
const endpoint='**/api/shops/*/g15-offline-draft-setting';
const status=(enabled=false,version=0,deploymentReady=true)=>({
 enabled,version,deploymentReady,draftOnly:true,offlineFinancialPosting:false,automaticSync:false
});
test('owner toggles opt-in after lost HTTP response with same request ID and no financial UI at 360px',async({page})=>{
 const attempts:unknown[]=[];let lost=true;
 await page.route(endpoint,route=>{
  if(route.request().method()==='GET')
   return route.fulfill({json:status()});
  attempts.push(route.request().postDataJSON());
  if(lost){lost=false;return route.abort('failed');}
  return route.fulfill({json:status(true,1)});
 });
 await page.goto(url);
 await expect(page.getByText('এই দোকানে Offline Draft ব্যবহার করব')).toBeVisible();
 await page.getByRole('checkbox').click();
 await expect(page.getByRole('button',{name:'একই Request Retry'})).toBeVisible();
 await page.getByRole('button',{name:'একই Request Retry'}).click();
 await expect(page.getByText(/শুধু Offline Draft চালু হয়েছে/)).toBeVisible();
 expect(attempts).toHaveLength(2);
 expect(attempts[0]).toEqual(attempts[1]);
 expect(JSON.stringify(attempts)).not.toMatch(/invoice|payment|stock|money|cash/i);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('production feature not authorized keeps switch disabled, no write',async({page})=>{
 let posted=0;
 await page.route(endpoint,route=>{
  if(route.request().method()==='POST')posted++;
  return route.fulfill({json:status(false,0,false)});
 });
 await page.goto(url);
 await expect(page.getByRole('checkbox')).toBeDisabled();
 await expect(page.getByText(/Server-side G12\/G15 Release অনুমোদিত হয়নি/)).toBeVisible();
 expect(posted).toBe(0);
});
test('shop gate hides local draft panel when disabled or read response forged',async({page})=>{
 await page.route(endpoint,route=>route.fulfill({json:status(false,0,true)}));
 await page.goto(url+'?gate');
 await expect(page.locator('[data-g15-enabled]')).toHaveCount(0);
 await page.route(endpoint,route=>route.fulfill({json:{...status(true,1,true),offlineFinancialPosting:true}}));
 await page.reload();
 await expect(page.locator('[data-g15-enabled]')).toHaveCount(0);
});
test('verified local draft remains accessible in airplane mode, then revoked online permission hides it',async({page,context})=>{
 let allowed=true;
 await page.route(endpoint,r=>allowed?r.fulfill({json:status(true,1,true)}):
  r.fulfill({status:403,json:{code:'FORBIDDEN'}}));
 await page.goto(url+'?gate');
 await expect(page.locator('[data-g15-enabled="explicit-opt-in"]')).toBeVisible();
 await context.setOffline(true);
 await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await expect(page.locator('[data-g15-enabled="explicit-opt-in"]')).toBeVisible();
 allowed=false;
 await context.setOffline(false);
 await expect(page.locator('[data-g15-enabled]')).toHaveCount(0);
});

test('shop gate mounts item-only offline draft after authorized shop opt-in',async({page})=>{
 await page.route(endpoint,route=>route.fulfill({json:status(true,1,true)}));
 await page.goto(url+'?gate');
 await expect(page.locator('[data-g15-enabled="explicit-opt-in"]')).toBeVisible();
 await expect(page.getByText('Save item-only offline draft (no sale)')).toBeVisible();
 await expect(page.getByText(/Customer, discounts, prices and payments must be re-entered/)).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
