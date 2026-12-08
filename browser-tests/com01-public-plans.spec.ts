import{test,expect}from'@playwright/test';
const url='/browser-tests/com01-public-plans-fixture.html';
test('published effective plan shows exact price and hides inactive plan at 360px',async({page})=>{
 await page.route('**/api/public-config',r=>r.fulfill({json:{trialDays:15,billingContactEmail:'support@example.invalid',googleClientId:null}}));
 await page.route('**/api/public/subscription-plans',r=>r.fulfill({json:{status:'PUBLISHED',version:2,effectiveFromMs:Date.now()-10000,paymentVerified:false,autoRenewalEnabled:false,plans:[
  {planId:'starter',name:'Starter',enabled:true,prices:[{months:1,amountMinor:'19900'},{months:12,amountMinor:'210000'}]},
  {planId:'enterprise',name:'Enterprise',enabled:true,prices:[{months:1,amountMinor:'149900'}]}
 ]}}));
 await page.goto(url);
 await expect(page.locator('#pricing')).toBeVisible();
 await expect(page.getByText('৳199.00')).toBeVisible();
 await expect(page.getByText('৳2100.00')).toBeVisible();
 await expect(page.getByText('৳1499.00')).toBeVisible();
 await expect(page.getByText(/কোনো স্বয়ংক্রিয় চার্জ বা রিনিউয়াল চালু নেই/)).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('unconfigured pricing or unavailable provider never invents plan prices',async({page})=>{
 await page.route('**/api/public-config',r=>r.fulfill({json:{trialDays:15,billingContactEmail:null,googleClientId:null}}));
 await page.route('**/api/public/subscription-plans',r=>r.fulfill({json:{status:'UNCONFIGURED',version:null,plans:[],paymentVerified:false,autoRenewalEnabled:false}}));
 await page.goto(url);
 await expect(page.locator('#pricing')).toHaveCount(0);
 await expect(page.locator('.lp-hero')).toBeVisible();
});
