// Public deployment smoke: browser-only, read-only, no account or invoice writes.
import {chromium} from '@playwright/test';

const origin=process.env.BILLING_PUBLIC_ORIGIN??'https://billing.ozzyl.com';
if(!origin.startsWith('https://'))throw new Error('Public origin must use HTTPS');
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  const page=await browser.newPage();
  const response=await page.goto(origin+'/',{waitUntil:'networkidle',timeout:30000});
  if(!response?.ok())throw new Error('Public homepage status '+response?.status());
  const title=await page.title();
  if(!title.includes('Ozzyl Billing'))throw new Error('Unexpected landing title');
  const config=await page.evaluate(async()=>{
    const response=await fetch('/api/public-config');
    if(!response.ok)throw new Error('Public config status '+response.status);
    return response.json();
  });
  if(config.signupAvailable!==true)throw new Error('Public signup is not enabled yet');
  await page.getByRole('button',{name:'নতুন দোকান খুলুন'}).click();
  await page.getByRole('heading',{name:'নতুন দোকান তৈরি করুন'}).waitFor({state:'visible'});
  await page.goto(origin+'/#signup',{waitUntil:'networkidle'});
  await page.getByRole('heading',{name:'নতুন দোকান তৈরি করুন'}).waitFor({state:'visible'});
  console.log(JSON.stringify({
    status:'PASS',
    host:new URL(origin).host,
    homepage:response.status(),
    publicSignup:config.signupAvailable,
    trialDays:config.trialDays,
    signupForm:'visible',
    directSignupLink:'visible',
    note:'No account, email, invoice or payment was created'
  }));
}finally{
  await browser.close();
}
