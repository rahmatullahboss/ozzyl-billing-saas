import {test,expect,type Page} from '@playwright/test';
const base='http://127.0.0.1:5188';
const shopId='11111111-1111-4111-8111-111111111111';
const merchantId='22222222-2222-4222-8222-222222222222';
const shop=(role:'OWNER'|'CASHIER')=>({
 id:shopId,name:'CP83 Isolated Shop',role,
 activeUntil:'2027-12-01T00:00:00.000Z',
 createdAt:'2026-11-01T00:00:00.000Z',trialDaysGranted:15,
 subscriptionMode:'ONGOING',subscriptionKind:'MANAGED',subscriptionDisabledAt:null
});
const owner=(role:'OWNER'|'CASHIER')=>({
 user:{id:merchantId,name:'CP83 '+role,email:'cp83@example.invalid'},
 shops:[shop(role)],isPlatformAdmin:false
});
async function syntheticSession(page:Page,role:'OWNER'|'CASHIER'){
 const calls:string[]=[];
 await page.route('**/api/**',async route=>{
   const url=new URL(route.request().url());calls.push(url.pathname);
   const reply=(status:number,data:unknown)=>route.fulfill({
     status,contentType:'application/json',body:JSON.stringify(data),
     headers:{'cache-control':'no-store'}
   });
   if(url.pathname==='/api/me')return reply(200,owner(role));
   if(url.pathname==='/api/public-config')return reply(200,{trialDays:15});
   if(url.pathname.endsWith('/walk-in-policy'))return reply(200,{enabled:false});
   if(url.pathname.endsWith('/tax-policy'))return reply(200,{enabled:false});
   // Fail-closed analytics API messages are sufficient to prove the actual
   // built Owner panel is mounted; real money/tenant checks run in PostgreSQL.
   return reply(503,{code:'QA_ONLY_UNAVAILABLE',message:'CP83 synthetic API unavailable'});
 });
 return calls;
}
test('CP83 actual built Owner Catalog mounts Product Intelligence on same Shop scope',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const requests=await syntheticSession(page,'OWNER');
 await page.goto(base+'/app/catalog');
 await expect(page.getByRole('heading',{name:'পণ্য বিক্রির গতি ও স্টক'})).toBeVisible();
 await expect(page.getByText('মালিকের জন্য · শুধু সক্রিয়, স্টক-ট্র্যাক করা পণ্য')).toBeVisible();
 await expect(page.getByText('পণ্যের তথ্য লোড হয়নি')).toBeVisible();
 expect(requests).toContain('/api/shops/'+shopId+'/retail/product-intelligence');
 expect(requests).not.toContain('/api/dealer/me');
 expect(requests).not.toContain('/api/platform/saas-provider-auth-risk-readiness');
});
test('CP83 actual built Customer page mounts Owner-only Customer Intelligence',async({page})=>{
 const requests=await syntheticSession(page,'OWNER');
 await page.goto(base+'/app/customers');
 await expect(page.getByRole('heading',{name:'গ্রাহক ক্রয় বিশ্লেষণ'})).toBeVisible();
 await expect(page.getByText(/মোট বিল থেকে যাচাইকৃত রিটার্ন ক্রেডিট/)).toBeVisible();
 expect(requests).toContain('/api/shops/'+shopId+'/customers/intelligence');
 expect(requests).not.toContain('/api/dealer/me');
});
test('CP83 Cashier cannot open Owner Catalog Intelligence through deep URL',async({page})=>{
 const requests=await syntheticSession(page,'CASHIER');
 await page.goto(base+'/app/catalog');
 await expect(page.getByRole('heading',{name:'পণ্য বিক্রির গতি ও স্টক'})).toHaveCount(0);
 expect(requests).not.toContain('/api/shops/'+shopId+'/retail/product-intelligence');
});
test('CP83 Cashier Customer page omits private spend intelligence and never requests it',async({page})=>{
 const requests=await syntheticSession(page,'CASHIER');
 await page.goto(base+'/app/customers');
 await expect(page.getByRole('heading',{name:'গ্রাহক ক্রয় বিশ্লেষণ'})).toHaveCount(0);
 expect(requests).not.toContain('/api/shops/'+shopId+'/customers/intelligence');
});
