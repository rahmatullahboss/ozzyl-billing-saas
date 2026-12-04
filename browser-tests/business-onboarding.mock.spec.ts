import {test,expect} from '@playwright/test';
test('owner business guide scopes preference to shop and never activates a module',async({page})=>{
  const shopA='10000000-0000-4000-8000-000000000001';
  const shopB='10000000-0000-4000-8000-000000000003';
  let merchant=shopA,role:'OWNER'|'CASHIER'='OWNER';
  const writes:string[]=[];
  await page.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    const send=(body:unknown,status=200)=>route.fulfill({status,json:body});
    if(req.method()!=='GET'){
      writes.push(path);
      return send({message:'No writes permitted in onboarding fixture'},405);
    }
    if(path==='/api/me')return send({
      user:{id:'10000000-0000-4000-8000-000000000002',name:'Fixture Owner',email:'fixture@example.invalid',hasPassword:true,googleConnected:false},
      shops:[{id:merchant,name:'Fixture shop',role,activeUntil:'2099-01-01T00:00:00Z',createdAt:'2026-01-01T00:00:00Z',
        trialDaysGranted:15,subscriptionMode:'ONGOING',subscriptionKind:'MANAGED',subscriptionDisabledAt:null}],
      isPlatformAdmin:false
    });
    if(path.endsWith('/walk-in-policy'))return send({enabled:false});
    if(path.endsWith('/commerce/capabilities'))return send({schemaReady:true,capabilities:[]});
    if(path.endsWith('/commerce/capabilities/history'))return send({events:[]});
    if(path.endsWith('/storefront/settings'))return send({slug:'fixture',enabled:false,autoPublish:false,tagline:''});
    if(path.endsWith('/storefront/products'))return send({products:[],hasMore:false,page:1,totalCount:0,publishedCount:0});
    if(path.endsWith('/storefront/requests'))return send({requests:[]});
    if(path.endsWith('/storefront/courier'))return send({provider:'STEADFAST',autoBook:false,configured:false});
    if(path.endsWith('/storefront/courier/shipments'))return send({shipments:[]});
    if(path.endsWith('/storefront/domain'))return send(null);
    return send({message:'No synthetic fixture'},404);
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto('/app/settings');
  const guide=page.getByRole('region',{name:'ব্যবসার ধরনভিত্তিক সেটআপ গাইড'});
  await expect(guide).toBeVisible();
  await expect(guide.getByRole('button',{name:'সাধারণ দোকান'})).toHaveAttribute('aria-pressed','true');
  await guide.getByRole('button',{name:'ফার্মেসি'}).click();
  await expect(guide.getByText('ওষুধের ডাটাবেজ')).toBeVisible();
  expect(await page.evaluate(id=>localStorage.getItem('ozzyl.billing.business-guide.v1:'+id),shopA)).toBe('PHARMACY');
  await page.reload();
  await expect(guide.getByRole('button',{name:'ফার্মেসি'})).toHaveAttribute('aria-pressed','true');
  merchant=shopB;
  await page.reload();
  await expect(guide.getByRole('button',{name:'সাধারণ দোকান'})).toHaveAttribute('aria-pressed','true');
  expect(await page.evaluate(id=>localStorage.getItem('ozzyl.billing.business-guide.v1:'+id),shopB)).toBeNull();
  await guide.getByRole('button',{name:'অনলাইন স্টোর'}).click();
  await guide.getByRole('button',{name:'খুলুন'}).last().click();
  await expect(page).toHaveURL(/\/app\/online-store$/);
  expect(writes).toEqual([]);
  role='CASHIER';
  await page.goto('/app/settings');
  await page.reload();
  await expect(guide).toHaveCount(0);
  expect(writes).toEqual([]);
});
