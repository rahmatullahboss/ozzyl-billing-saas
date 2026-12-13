import {test,expect} from '@playwright/test';

test('shop-selected restaurant/pharmacy workspaces render safely on desktop and mobile',async({page})=>{
 const shopId='20000000-0000-4000-8000-000000000001';
 let focus='GENERAL',version=0,role:'OWNER'|'CASHIER'='OWNER';
 const writes:string[]=[];
 await page.route('**/api/**',route=>{
  const request=route.request(),path=new URL(request.url()).pathname;
  const reply=(json:unknown,status=200)=>route.fulfill({status,json});
  if(path==='/api/me')return reply({user:{id:'20000000-0000-4000-8000-000000000002',name:'Business QA',email:'business@example.invalid',hasPassword:true,googleConnected:false},
   shops:[{id:shopId,name:'Business QA Store',role,activeUntil:'2099-01-01T00:00:00Z',createdAt:'2026-01-01T00:00:00Z',trialDaysGranted:15,subscriptionMode:'ONGOING',subscriptionKind:'MANAGED',subscriptionDisabledAt:null}],isPlatformAdmin:false});
  if(path===`/api/shops/${shopId}/onboarding/workspace`)
    return reply({focus,version,presentationOnly:true});
  if(path===`/api/shops/${shopId}/onboarding/business-focus`){
   if(role!=='OWNER')return reply({code:'FORBIDDEN'},403);
   if(request.method()==='GET')return reply({focus,version,advisoryOnly:true});
   if(request.method()==='PUT'){
    const payload=request.postDataJSON() as {focus:string;expectedVersion:number};
    if(payload.expectedVersion!==version)return reply({code:'STALE_BUSINESS_FOCUS'},409);
    writes.push(payload.focus);
    focus=payload.focus;version++;
    return reply({focus,version,advisoryOnly:true,changed:true});
   }
  }
  if(path===`/api/shops/${shopId}/restaurant-setting`)
   return reply({enabled:false,version:0,deploymentReady:false,restaurantPostingEnabled:false,kitchenRoutingEnabled:false});
  if(request.method()!=='GET')return reply({code:'NO_UNEXPECTED_WRITES'},405);
  if(path.endsWith('/walk-in-policy'))return reply({enabled:false});
  return reply({code:'UNAVAILABLE_MOCK'},404);
 });
 await page.setViewportSize({width:1366,height:768});
 await page.goto('/app/settings');
 const guide=page.getByRole('region',{name:'ব্যবসার ধরনভিত্তিক সেটআপ গাইড'});
 await expect(guide).toBeVisible();
 await guide.getByRole('button',{name:'রেস্টুরেন্ট / ক্যাফে'}).click();
 await guide.getByRole('button',{name:'দোকানের ধরন সংরক্ষণ'}).click();
 await expect(page.locator('.sidebar')).toContainText('রেস্টুরেন্ট ও ক্যাফে');
 await page.locator('.sidebar').getByRole('button',{name:'টেবিল ও KOT'}).click();
 await expect(page).toHaveURL(/\/app\/restaurant$/);
 await expect(page.getByRole('heading',{name:'রেস্টুরেন্ট পরিচালনা'})).toBeVisible();
 await expect(page.getByText('Restaurant টিকিট মডিউল এখন বন্ধ')).toBeVisible();
 await expect(page.locator('.restaurant-workspace-page')).not.toContainText('Ticket #1');
 await page.locator('.sidebar').getByRole('button',{name:'বিলিং'}).click();
 await expect(page.locator('.business-checkout-strip')).toContainText('রেস্টুরেন্ট ও ক্যাফে');
 await page.getByRole('button',{name:'ড্যাশবোর্ডে ফিরুন'}).click();
 await page.locator('.sidebar').getByRole('button',{name:'সেটিংস'}).click();
 await guide.getByRole('button',{name:'ফার্মেসি'}).click();
 await guide.getByRole('button',{name:'দোকানের ধরন সংরক্ষণ'}).click();
 await expect(page.locator('.sidebar').getByRole('button',{name:'Medicine Master ও DGDA'})).toBeVisible();
 await page.locator('.sidebar').getByRole('button',{name:'Medicine Master ও DGDA'}).click();
 await expect(page).toHaveURL(/\/app\/catalog$/);
 await expect(page.getByRole('button',{name:'ওষুধের ডাটাবেজ'})).toHaveAttribute('aria-pressed','true');
 await page.reload();
 await expect(page.locator('.sidebar')).toContainText('ফার্মেসি');
 await expect(page.locator('.sidebar').getByRole('button',{name:'Medicine Master ও DGDA'})).toBeVisible();
 await page.setViewportSize({width:390,height:844});
 await expect(page.locator('.mobile-bottom-nav')).toBeVisible();
 await expect(page.locator('.mobile-bottom-nav')).toContainText('পণ্য তালিকা');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBeTruthy();
 role='CASHIER';await page.reload();
 await expect(page.locator('.mobile-bottom-nav')).not.toContainText('পণ্য তালিকা');
 await page.getByRole('button',{name:'মেনু খুলুন'}).click();
 await expect(page.locator('.mobile-drawer')).not.toContainText('টেবিল ও KOT');
 await expect(page.locator('.mobile-drawer')).toContainText('নতুন বিল');
 expect(writes).toEqual(['RESTAURANT','PHARMACY']);
});
