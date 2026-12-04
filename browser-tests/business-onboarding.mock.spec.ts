import {test,expect} from '@playwright/test';

test('owner focus is server-synced by shop, rejects stale edits, and cannot activate modules',async({page})=>{
  const shopA='10000000-0000-4000-8000-000000000001';
  const shopB='10000000-0000-4000-8000-000000000003';
  let merchant=shopA,role:'OWNER'|'CASHIER'='OWNER';
  const values=new Map([
    [shopA,{focus:'GENERAL',version:0,advisoryOnly:true}],
    [shopB,{focus:'GENERAL',version:0,advisoryOnly:true}]
  ]);
  const writes:string[]=[];
  await page.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    const send=(body:unknown,status=200)=>route.fulfill({status,json:body});
    if(path==='/api/me')return send({
      user:{id:'10000000-0000-4000-8000-000000000002',name:'Fixture Owner',email:'fixture@example.invalid',hasPassword:true,googleConnected:false},
      shops:[{id:merchant,name:'Fixture shop',role,activeUntil:'2099-01-01T00:00:00Z',createdAt:'2026-01-01T00:00:00Z',
        trialDaysGranted:15,subscriptionMode:'ONGOING',subscriptionKind:'MANAGED',subscriptionDisabledAt:null}],
      isPlatformAdmin:false
    });
    const matching=path.match(/^\/api\/shops\/([^/]+)\/onboarding\/business-focus$/);
    if(matching){
      const id=matching[1];
      if(role!=='OWNER'||id!==merchant)return send({code:'FORBIDDEN'},403);
      if(req.method()==='GET')return send(values.get(id));
      if(req.method()==='PUT'){
        const payload=req.postDataJSON() as {focus:string;expectedVersion:number};
        if(req.headers()['x-ozzyl-client']!=='1')return send({code:'INVALID_CLIENT'},403);
        const saved=values.get(id)!;
        if(payload.expectedVersion!==saved.version)return send({code:'STALE_BUSINESS_FOCUS'},409);
        const changed=payload.focus!==saved.focus;
        const updated={focus:payload.focus,version:saved.version+Number(changed),advisoryOnly:true};
        values.set(id,updated);
        writes.push(id+':'+payload.focus);
        return send({...updated,changed});
      }
    }
    if(req.method()!=='GET'){
      writes.push('UNEXPECTED:'+path);
      return send({message:'Unrelated writes forbidden'},405);
    }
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
  const save=guide.getByRole('button',{name:'দোকানের ধরন সংরক্ষণ'});
  await expect(guide).toBeVisible();
  await expect(guide.getByRole('button',{name:'সাধারণ দোকান'})).toHaveAttribute('aria-pressed','true');
  await expect(save).toBeDisabled();
  await guide.getByRole('button',{name:'ফার্মেসি'}).click();
  await expect(guide.getByText('ওষুধের ডাটাবেজ')).toBeVisible();
  expect(writes).toEqual([]);
  await save.click();
  await expect(guide.getByText('দোকানের ধরন সব ডিভাইসের জন্য সংরক্ষিত হয়েছে।')).toBeVisible();
  expect(values.get(shopA)).toEqual({focus:'PHARMACY',version:1,advisoryOnly:true});
  await page.reload();
  await expect(guide.getByRole('button',{name:'ফার্মেসি'})).toHaveAttribute('aria-pressed','true');
  // Simulate second-device update while first device still has version 1.
  values.set(shopA,{focus:'WHOLESALE',version:2,advisoryOnly:true});
  await guide.getByRole('button',{name:'ইলেকট্রনিক্স'}).click();
  await save.click();
  await expect(guide.getByText('অন্য ডিভাইস থেকে সেটিংস পরিবর্তিত হয়েছে। বর্তমান অবস্থা আবার লোড করুন।')).toBeVisible();
  expect(writes).toEqual([shopA+':PHARMACY']);
  await guide.getByRole('button',{name:'রিফ্রেশ'}).click();
  await expect(guide.getByRole('button',{name:'পাইকারি'})).toHaveAttribute('aria-pressed','true');
  await guide.getByRole('button',{name:'ইলেকট্রনিক্স'}).click();
  await save.click();
  await expect(save).toBeDisabled();
  expect(values.get(shopA)?.version).toBe(3);
  merchant=shopB;
  await page.reload();
  await expect(guide.getByRole('button',{name:'সাধারণ দোকান'})).toHaveAttribute('aria-pressed','true');
  await guide.getByRole('button',{name:'অনলাইন স্টোর'}).click();
  await save.click();
  await expect(guide.getByRole('button',{name:'অনলাইন স্টোর'})).toHaveAttribute('aria-pressed','true');
  await guide.getByRole('button',{name:'খুলুন'}).last().click();
  await expect(page).toHaveURL(/\/app\/online-store$/);
  expect(writes).toEqual([shopA+':PHARMACY',shopA+':ELECTRONICS',shopB+':ONLINE']);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBeTruthy();
  role='CASHIER';
  await page.goto('/app/settings');
  await page.reload();
  await expect(guide).toHaveCount(0);
  expect(writes.every(x=>!x.startsWith('UNEXPECTED:'))).toBe(true);
});
