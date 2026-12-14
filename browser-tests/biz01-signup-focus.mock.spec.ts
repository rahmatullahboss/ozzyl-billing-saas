import {test,expect,type Page} from '@playwright/test';
const cfg={signupAvailable:true,trialDays:15,billingContactEmail:'contact@ozzyl.com'};
async function mockConfig(page:Page,google=false){
 await page.route('**/api/public-config',r=>r.fulfill({status:200,json:{
  ...cfg,googleClientId:google?'1234567890-testclient.apps.googleusercontent.com':''
 }}));
}
test('email signup sends Restaurant focus, does not enable billing/stock',async({page})=>{
 await page.setViewportSize({width:390,height:844});await mockConfig(page);
 let posted:Record<string,unknown>|undefined;
 await page.route('**/api/auth/register',r=>{
  posted=r.request().postDataJSON() as Record<string,unknown>;
  return r.fulfill({status:201,json:{ok:true}});
 });
 await page.goto('/signup');
 const focus=page.getByRole('combobox',{name:'দোকানের ধরন'});
 await expect(focus).toBeVisible();await expect(focus.locator('option')).toHaveCount(8);
 await expect(focus).toHaveValue('GENERAL');await focus.selectOption('RESTAURANT');
 await expect(page.getByText('মেনু ও সেটআপ গাইড সাজাতে ব্যবহৃত হবে।',{exact:false})).toBeVisible();
 await page.getByLabel('দোকানের নাম').fill('Restaurant QA');
 await page.getByLabel('নাম',{exact:true}).fill('QA Owner');
 await page.locator('input[type=email]').fill('owner@example.invalid');
 await page.locator('#account-password').fill('SafeTest1234');
 await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
 await expect.poll(()=>posted?.businessFocus).toBe('RESTAURANT');
 expect(posted).toMatchObject({shopName:'Restaurant QA',email:'owner@example.invalid',displayName:'QA Owner'});
 await expect(focus).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(2);
});
test('legacy default GENERAL, no focus selector in login',async({page})=>{
 await mockConfig(page);
 let posted:Record<string,unknown>|undefined;
 await page.route('**/api/auth/register',r=>{
  posted=r.request().postDataJSON() as Record<string,unknown>;
  return r.fulfill({status:201,json:{ok:true}});
 });
 await page.goto('/login');
 await expect(page.getByRole('combobox',{name:'দোকানের ধরন'})).toHaveCount(0);
 await page.getByRole('button',{name:'নতুন দোকান খুলুন'}).click();
 await expect(page.getByRole('combobox',{name:'দোকানের ধরন'})).toHaveValue('GENERAL');
 await page.getByLabel('দোকানের নাম').fill('General QA');
 await page.getByLabel('নাম',{exact:true}).fill('QA Owner');
 await page.locator('input[type=email]').fill('general@example.invalid');
 await page.locator('#account-password').fill('SafeTest1234');
 await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
 await expect.poll(()=>posted?.businessFocus).toBe('GENERAL');
});
test('Google new shop preserves chosen Pharmacy focus through two-step identity',async({page})=>{
 await page.setViewportSize({width:390,height:844});await mockConfig(page,true);
 await page.route('**/api/auth/google/nonce',r=>r.fulfill({status:200,json:{nonce:'qa-nonce'}}));
 await page.route('https://accounts.google.com/gsi/client',r=>r.fulfill({
  status:200,contentType:'application/javascript',
  body:"window.google={accounts:{id:{initialize:function(s){window.__qaGoogleSettings=s},renderButton:function(c){const b=document.createElement('button');b.textContent='Continue with Google';b.onclick=function(){window.__qaGoogleSettings.callback({credential:'qa-credential'})};c.appendChild(b)},disableAutoSelect:function(){}}}};"
 }));
 const calls:Record<string,unknown>[]=[];
 await page.route('**/api/auth/google',r=>{
  calls.push(r.request().postDataJSON() as Record<string,unknown>);
  return calls.length===1?
   r.fulfill({status:409,json:{code:'SHOP_NAME_REQUIRED',message:'নতুন দোকানের নাম দিন'}}):
   r.fulfill({status:200,json:{requiresVerification:true,email:'owner@example.invalid'}});
 });
 await page.goto('/login');
 await page.getByRole('button',{name:'Continue with Google'}).click();
 const focus=page.getByRole('combobox',{name:'দোকানের ধরন'});
 await expect(focus).toBeVisible();await focus.selectOption('PHARMACY');
 await page.getByLabel('দোকানের নাম').fill('Pharmacy QA');
 await page.getByRole('button',{name:'দোকান তৈরি করুন'}).click();
 await expect.poll(()=>calls.length).toBe(2);
 expect(calls[0]).not.toHaveProperty('businessFocus');
 expect(calls[1]).toMatchObject({credential:'qa-credential',shopName:'Pharmacy QA',businessFocus:'PHARMACY'});
 await expect(focus).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(2);
});
