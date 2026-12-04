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

test('owner capability activation uses audited explicit opt-in, scoped version and provider block on mobile',async({page})=>{
  const shopA='10000000-0000-4000-8000-000000000001';
  const shopB='10000000-0000-4000-8000-000000000003';
  let selectedShop=shopA,role:'OWNER'|'CASHIER'='OWNER';
  const defs=[
    ['INSTALLMENTS','Installment payments',true,false],
    ['SERIAL_TRACKING','Serial / IMEI inventory',false,false],
    ['WARRANTY','Warranty',false,false],
    ['DIGITAL_INVOICE','Digital invoices',true,false],
    ['TRANSACTIONAL_SMS','Transactional SMS',false,true]
  ] as const;
  const rows=new Map([shopA,shopB].map(id=>[id,defs.map(([capId,name,deploy,provider])=>({
    id:capId,name,enabled:false,version:0,available:false,
    deploymentEnabled:deploy,providerRequiresIndependentApproval:provider
  }))]));
  const events=new Map([shopA,shopB].map(id=>[id,[] as Array<{
    capability:string;enabled:boolean;version:string;actor_id:string;reason:string;recorded_at:string
  }>]));
  const writes:Array<{shop:string;capability:string;key:string}>=[];
  await page.route('**/api/**',async route=>{
    const request=route.request(),path=new URL(request.url()).pathname;
    const send=(json:unknown,status=200)=>route.fulfill({status,json});
    if(path==='/api/me')return send({
      user:{id:'10000000-0000-4000-8000-000000000002',name:'Fixture Owner',
        email:'fixture@example.invalid',hasPassword:true,googleConnected:false},
      shops:[{id:selectedShop,name:'QA shop',role,activeUntil:'2099-01-01T00:00:00Z',
        createdAt:'2026-01-01T00:00:00Z',trialDaysGranted:15,subscriptionMode:'ONGOING',
        subscriptionKind:'MANAGED',subscriptionDisabledAt:null}],isPlatformAdmin:false
    });
    const match=path.match(/^\/api\/shops\/([^/]+)\/commerce\/capabilities(?:\/(history|[A-Z_]+))?$/);
    if(match){
      const shop=match[1],suffix=match[2];
      if(shop!==selectedShop||role!=='OWNER')return send({code:'COMMERCE_OWNER_REQUIRED'},403);
      if(request.method()==='GET'&&suffix==='history')return send({events:events.get(shop)});
      if(request.method()==='GET'&&!suffix)return send({
        schemaReady:true,capabilities:rows.get(shop)
      });
      if(request.method()==='PUT'&&suffix){
        const input=request.postDataJSON() as {enabled:boolean;expectedVersion:number;reason:string};
        const key=request.headers()['idempotency-key']??'';
        if(key.length<16||input.reason.trim().length<8)return send({code:'INVALID'},422);
        const item=rows.get(shop)!.find(x=>x.id===suffix);
        if(!item||!item.deploymentEnabled||item.providerRequiresIndependentApproval)
          return send({code:'NOT_CERTIFIED'},409);
        if(input.expectedVersion!==item.version)return send({code:'COMMERCE_CAPABILITY_STALE_VERSION'},409);
        item.enabled=input.enabled;item.version+=1;item.available=item.enabled;
        writes.push({shop,capability:suffix,key});
        events.get(shop)!.unshift({capability:suffix,enabled:input.enabled,version:String(item.version),
          actor_id:'10000000-0000-4000-8000-000000000002',reason:input.reason,recorded_at:new Date().toISOString()});
        return send({capability:suffix,enabled:input.enabled,version:item.version,replayed:false});
      }
    }
    if(request.method()!=='GET')return send({code:'UNEXPECTED_WRITE'},405);
    if(path.endsWith('/onboarding/business-focus'))return send({focus:'GENERAL',version:0,advisoryOnly:true});
    if(path.endsWith('/walk-in-policy'))return send({enabled:false});
    return send({code:'UNNEEDED_FIXTURE'},404);
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto('/app/settings');
  const panel=page.getByRole('region',{name:'দোকানের ফিচার সেটিংস'});
  await expect(panel).toBeVisible();
  const option=(label:string)=>panel.locator('.commerce-cap-item').filter({hasText:label}).getByRole('checkbox');
  await expect(option('কিস্তিতে বিক্রয়')).not.toBeChecked();
  await expect(option('Serial / IMEI স্টক')).toBeDisabled();
  await expect(option('ওয়ারেন্টি ও সার্ভিস')).toBeDisabled();
  await expect(option('লেনদেনের SMS')).toBeDisabled();
  await expect(option('গ্রাহকের ডিজিটাল ইনভয়েস')).toBeEnabled();
  await panel.getByPlaceholder('যেমন: মালিকের অনুমোদিত পরীক্ষামূলক ব্যবহার')
    .fill('Owner approved pilot trial');
  await option('কিস্তিতে বিক্রয়').click();
  await expect(option('কিস্তিতে বিক্রয়')).toBeChecked();
  await expect(panel.getByText('পরিবর্তন অডিটসহ সংরক্ষিত হয়েছে')).toBeVisible();
  await page.reload();
  await expect(option('কিস্তিতে বিক্রয়')).toBeChecked();
  expect(writes).toHaveLength(1);
  expect(events.get(shopA)?.length).toBe(1);
  expect(events.get(shopB)?.length).toBe(0);
  selectedShop=shopB;
  await page.reload();
  await expect(option('কিস্তিতে বিক্রয়')).not.toBeChecked();
  expect(writes).toHaveLength(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
  role='CASHIER';await page.reload();
  await expect(panel).toHaveCount(0);
  expect(writes.every(w=>w.shop===shopA&&w.capability==='INSTALLMENTS')).toBe(true);
});
