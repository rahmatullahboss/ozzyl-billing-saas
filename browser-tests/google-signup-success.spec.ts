import {test,expect} from '@playwright/test';

test('successful Google verification shows a green next-step notice, never an error', async ({page})=>{
  await page.route('**/api/public-config',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({signupAvailable:true,trialDays:15,billingContactEmail:'contact@ozzyl.com',
      googleClientId:'1234567890-testclient.apps.googleusercontent.com'})
  }));
  await page.route('**/api/auth/google/nonce',route=>route.fulfill({
    status:200,contentType:'application/json',body:JSON.stringify({nonce:'qa-nonce'})
  }));
  await page.route('**/api/auth/google',route=>route.fulfill({
    status:409,contentType:'application/json',
    body:JSON.stringify({code:'SHOP_NAME_REQUIRED',message:'নতুন দোকানের নাম দিন'})
  }));
  await page.route('https://accounts.google.com/gsi/client',route=>route.fulfill({
    status:200,contentType:'application/javascript',
    body:`window.google={accounts:{id:{
      initialize:function(settings){window.__qaGoogleSettings=settings},
      renderButton:function(container){
        const button=document.createElement('button');
        button.textContent='Continue with Google';
        button.onclick=function(){window.__qaGoogleSettings.callback({credential:'qa-credential'})};
        container.appendChild(button)
      },
      disableAutoSelect:function(){}
    }}};`
  }));
  await page.goto('/login');
  await page.getByRole('button',{name:'Continue with Google'}).click();
  await expect(page.getByRole('heading',{name:'Google দিয়ে দোকান তৈরি'})).toBeVisible();
  const notice=page.locator('.google-signup-confirmation');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('Google যাচাই সফল!');
  await expect(notice).toContainText('পরবর্তী ধাপ (২/২)');
  await expect(page.locator('.alert.error')).toHaveCount(0);
  await expect(page.getByLabel('দোকানের নাম')).toBeVisible();
  await expect(page.getByRole('button',{name:'দোকান তৈরি করুন'})).toBeEnabled();
  const bg=await notice.evaluate(el=>getComputedStyle(el).backgroundColor);
  expect(bg).toBe('rgb(239, 251, 243)');
  await page.setViewportSize({width:390,height:844});
  await expect(notice).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2)).toBe(false);
});
