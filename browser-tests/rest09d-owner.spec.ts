import {test,expect} from '@playwright/test';
const url='/browser-tests/rest09d-owner-fixture.html';
const endpoint='**/api/shops/*/restaurant-finance-activation';
const base={version:0,preparedEnabled:false,refundEnabled:false,
 restaurantEnabled:true,g16Active:true,platformPreparedAvailable:true,
 platformRefundAvailable:true};
test('mobile Owner activation confirmed, failed response retry reuses the exact request key',async({page})=>{
 const writes:any[]=[];let failFirst=true;let state={...base};
 await page.route(endpoint,route=>{
  if(route.request().method()==='GET')return route.fulfill({json:state});
  const payload=route.request().postDataJSON();writes.push(payload);
  if(failFirst){failFirst=false;return route.abort('failed');}
  state={...state,version:1,preparedEnabled:true};
  return route.fulfill({json:{version:1,preparedEnabled:true,refundEnabled:false,exactReplay:false}});
 });
 page.on('dialog',dialog=>dialog.accept());
 await page.goto(url);
 await expect(page.getByRole('heading',{name:/Restaurant Financial Activation/})).toBeVisible();
 const prepared=page.getByRole('checkbox').first();
 await expect(prepared).toBeEnabled();
 await prepared.click();
 await expect(page.getByRole('button',{name:'একই Request Retry'})).toBeVisible();
 await page.getByRole('button',{name:'একই Request Retry'}).click();
 await expect(prepared).toBeChecked();
 expect(writes).toHaveLength(2);
 expect(writes[0]).toEqual(writes[1]);
 expect(writes[0]).toMatchObject({kind:'PREPARED',enabled:true,expectedVersion:0});
 expect(writes[0].requestKey).toMatch(/^[a-f0-9]{32}$/);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('OFF server release and G16/shop gate prevent POST',async({page})=>{
 let count=0;await page.route(endpoint,route=>{
  if(route.request().method()==='POST'){count++;return route.fulfill({status:503,json:{code:'DISABLED'}});}
  return route.fulfill({json:{...base,platformPreparedAvailable:false,platformRefundAvailable:false,g16Active:false}});
 });
 await page.goto(url);
 await expect(page.getByRole('checkbox').first()).toBeDisabled();
 await expect(page.getByRole('checkbox').nth(1)).toBeDisabled();
 expect(count).toBe(0);
});
test('Owner may disable existing Shop refund even when global release gate is OFF',async({page})=>{
 const writes:any[]=[];
 const state={...base,version:6,refundEnabled:true,platformRefundAvailable:false};
 await page.route(endpoint,route=>{
  if(route.request().method()==='GET')return route.fulfill({json:state});
  writes.push(route.request().postDataJSON());
  return route.fulfill({json:{version:7,preparedEnabled:false,refundEnabled:false,exactReplay:false}});
 });
 await page.goto(url);
 const refund=page.getByRole('checkbox').nth(1);
 await expect(refund).toBeEnabled();
 await refund.click();
 expect(writes).toHaveLength(1);
 expect(writes[0]).toMatchObject({kind:'REFUND',enabled:false,expectedVersion:6});
});
test('untrusted GET state fails closed without mutation controls',async({page})=>{
 await page.route(endpoint,route=>route.fulfill({json:{...base,refundEnabled:'on'}}));
 await page.goto(url);
 await expect(page.getByRole('alert')).toBeVisible();
 await expect(page.getByRole('checkbox')).toHaveCount(0);
});
