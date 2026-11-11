import {test,expect,type Page} from '@playwright/test';
const base='http://127.0.0.1:5188';
const merchant={
 user:{id:'33333333-3333-4333-8333-333333333333',
   name:'CP82 Synthetic Merchant',email:'merchant@example.invalid'},
 shops:[],isPlatformAdmin:false
};
async function mockAllApi(page:Page,authenticated=false){
 const calls:string[]=[];
 await page.route('**/api/**',async route=>{
   const url=new URL(route.request().url());
   calls.push(url.pathname);
   const json=(status:number,body:unknown)=>route.fulfill({
     status,contentType:'application/json',
     headers:{'cache-control':'no-store'},body:JSON.stringify(body)
   });
   if(url.pathname==='/api/me')
     return json(authenticated?200:401,authenticated?merchant:{code:'NOT_AUTHENTICATED'});
   if(url.pathname==='/api/public-config')
     return json(200,{trialDays:15,billingContactEmail:null,googleClientId:null});
   if(url.pathname==='/api/dealer/me')
     return json(503,{code:'DEALER_NOT_AVAILABLE',message:'QA-only Dealer backend disabled'});
   return json(503,{code:'QA_DENIED',message:'No other API enabled'});
 });
 return calls;
}
test('CP82 actual built POSNEXT homepage links Dealer information, not an application form',async({page})=>{
 const calls=await mockAllApi(page);
 await page.goto(base+'/');
 await expect(page.getByRole('heading',{level:1})).toBeVisible();
 await expect(page.getByRole('link',{name:'ডিলার প্রোগ্রাম',exact:true}).first())
   .toHaveAttribute('href','/dealers');
 await page.getByText('স্টক, বারকোড ও অটোমেটিক পেমেন্ট আছে?').click();
 await expect(page.getByText(/অনলাইন পেমেন্টের স্বয়ংক্রিয় যাচাই এখনো চালু হয়নি/))
   .toBeVisible();
 expect(calls).not.toContain('/api/public/dealer-applications');
});
test('CP82 actual React router displays Dealer information at 360px, no private API',async({page})=>{
 await page.setViewportSize({width:360,height:780});
 const calls=await mockAllApi(page);
 await page.goto(base+'/dealers');
 await expect(page.getByRole('heading',{level:1,name:/ডিলারশিপ নিন/})).toBeVisible();
 await expect(page.getByText(/কোনো নির্দিষ্ট আয় বা কমিশন পরিশোধের নিশ্চয়তা নেই/))
   .toBeVisible();
 await expect(page.locator('form')).toHaveCount(0);
 expect(calls).not.toContain('/api/dealer/me');
 expect(calls).not.toContain('/api/public/dealer-applications');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
});
test('CP82 actual React router keeps /dealers/apply and /privacy closed without legal approval',async({page})=>{
 const calls=await mockAllApi(page);
 await page.goto(base+'/dealers/apply');
 await expect(page.getByRole('heading',{name:'অনলাইন আবেদন এখনো চালু হয়নি'}))
   .toBeVisible();
 await expect(page.locator('form')).toHaveCount(0);
 await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content','noindex,nofollow');
 await page.goto(base+'/privacy');
 await expect(page.getByRole('heading',{name:'অনুমোদিত নীতিমালা এখনো প্রকাশিত হয়নি'}))
   .toBeVisible();
 expect(calls).not.toContain('/api/public/dealer-applications');
});
test('CP82 actual React dealer/login guide does not create a second auth system',async({page})=>{
 const calls=await mockAllApi(page);
 await page.goto(base+'/dealer/login');
 await expect(page.getByRole('heading',{name:/ডিলার প্রবেশ/})).toBeVisible();
 await expect(page.getByRole('link',{name:/লগইন করুন/})).toHaveAttribute('href','/login');
 expect(calls).not.toContain('/api/dealer/me');
});
test('CP82 actual React router never gives merchant-only session private Dealer access',async({page})=>{
 const calls=await mockAllApi(page,true);
 await page.goto(base+'/dealer');
 await expect(page.getByText(/ডিলার পোর্টাল এখনও প্রশাসনিকভাবে চালু করা হয়নি/))
   .toBeVisible();
 await expect(page.getByText(/দোকানের OWNER\/CASHIER পরিচয় দিয়ে এই তথ্য দেখা যাবে না/))
   .toBeVisible();
 expect(calls).toContain('/api/dealer/me');
 expect(calls).not.toContain('/api/dealer/leads');
 expect(calls).not.toContain('/api/dealer/shops');
});
test('CP82 actual React router never requests Dealer data when no session exists',async({page})=>{
 const calls=await mockAllApi(page);
 await page.goto(base+'/dealer');
 await expect(page.getByText(/ডিলার পরিচয় যাচাইয়ের জন্য আগে/)).toBeVisible();
 expect(calls).not.toContain('/api/dealer/me');
});
