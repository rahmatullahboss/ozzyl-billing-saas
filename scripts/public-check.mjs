/**
 * Public HTTPS smoke (read-only): no signup, session, invoice or email writes.
 * Use DOM readiness + explicit React UI selectors instead of 'networkidle':
 * analytics/beacons and long-lived requests can keep the page network busy.
 */
import {chromium} from '@playwright/test';

const origin=process.env.BILLING_PUBLIC_ORIGIN??'https://billing.ozzyl.com';
const url=new URL(origin);
if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)
  throw new Error('Public origin must be a bare HTTPS origin');
const browser=await chromium.launch({channel:'chrome',headless:true});
const appTitle='Ozzyl Billing';
const createStore='নতুন দোকান তৈরি করুন';
try{
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  const homepage=await page.goto(origin+'/',{waitUntil:'domcontentloaded',timeout:20000});
  if(!homepage?.ok())throw new Error('Public homepage failed: HTTP '+(homepage?.status()??'no response'));
  const title=await page.title();
  if(!title.includes(appTitle))throw new Error('Unexpected public landing page');
  // Verify React has mounted, rather than just returning an HTML shell with HTTP 200.
  const start=page.getByRole('link',{name:/দিন ফ্রি শুরু করুন/});
  await start.waitFor({state:'visible',timeout:15000});
  const config=await page.evaluate(async()=>{
    const res=await fetch('/api/public-config',{credentials:'same-origin',cache:'no-store'});
    if(!res.ok)throw new Error('Public config failed: HTTP '+res.status);
    return res.json();
  });
  if(config.signupAvailable!==true||!Number.isInteger(config.trialDays)||config.trialDays<1||config.trialDays>90)
    throw new Error('Public signup/trial configuration differs from expected live SaaS');
  await page.getByRole('link',{name:new Intl.NumberFormat('bn-BD').format(config.trialDays)+' দিন ফ্রি শুরু করুন'}).waitFor({state:'visible',timeout:15000});
  await start.click();
  await page.getByRole('heading',{name:createStore}).waitFor({state:'visible',timeout:15000});
  const clickedRoute=page.url();
  if(!new URL(clickedRoute).pathname.startsWith('/signup'))
    throw new Error('Landing signup CTA did not open signup route');
  // A fresh tab guarantees that this is a true direct HTTP navigation, not a
  // same-document #hash change (which returns null from Playwright page.goto).
  const directPage=await browser.newPage({viewport:{width:390,height:844}});
  const direct=await directPage.goto(origin+'/signup#signup',{waitUntil:'domcontentloaded',timeout:20000});
  if(!direct?.ok())throw new Error('Direct signup HTTP '+(direct?.status()??'no response'));
  await directPage.getByRole('heading',{name:createStore}).waitFor({state:'visible',timeout:15000});
  console.log(JSON.stringify({
    status:'PASS',host:url.host,homepage:homepage.status(),directSignup:direct.status(),
    publicSignup:config.signupAvailable,trialDays:config.trialDays,
    landingCTA:'visible and navigates',signupForm:'visible on desktop/mobile',
    note:'Read-only public smoke: no account, invoice, email or payment was created'
  }));
}finally{
  await browser.close();
}
