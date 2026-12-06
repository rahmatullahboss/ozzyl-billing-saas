import {test,expect} from '@playwright/test';

test('Owner inventory settings fail closed without writer and retry same CAS/idempotency request',async({page})=>{
  const shop='11111111-1111-4111-8111-111111111111';
  let writerConfigured=false,enabled=false,version=0,failOnce=true;
  const keys:string[]=[],events:{module:string;enabled:boolean;version:string;reason:string;recorded_at:string}[]=[];
  await page.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    const send=(body:unknown,status=200)=>route.fulfill({status,json:body});
    if(path==='/api/me')return send({
      user:{id:'11111111-1111-4111-8111-111111111112',
        name:'Fixture Owner',email:'owner@example.invalid',
        hasPassword:true,googleConnected:false},
      shops:[{id:shop,name:'Pilot fixture',role:'OWNER',
        activeUntil:'2099-01-01T00:00:00Z',createdAt:'2026-01-01T00:00:00Z',
        trialDaysGranted:15,subscriptionMode:'ONGOING',subscriptionKind:'MANAGED',
        subscriptionDisabledAt:null}],isPlatformAdmin:false
    });
    const settings='/api/shops/'+shop+'/inventory/pilot-modules/settings';
    const modules=[
      {id:'G07',name:'Stock Count',enabled,version,
        operatorEligible:true,available:enabled},
      {id:'G08',name:'Size / Color Variants',enabled:false,version:0,
        operatorEligible:false,available:false}
    ];
    if(path===settings&&req.method()==='GET')
      return send({schemaReady:true,writerConfigured,modules});
    if(path===settings+'/history'&&req.method()==='GET')
      return send({events});
    if(path===settings+'/G07'&&req.method()==='PUT'){
      const value=req.postDataJSON() as {enabled:boolean;expectedVersion:number;reason:string};
      const key=req.headers()['idempotency-key']??'';
      keys.push(key);
      if(!writerConfigured)return send({code:'INVENTORY_OWNER_WRITER_UNAVAILABLE'},503);
      if(failOnce){failOnce=false;return send({code:'INVENTORY_OWNER_WRITER_UNAVAILABLE'},503);}
      if(value.expectedVersion!==version)return send({code:'INVENTORY_OWNER_STALE_VERSION'},409);
      if(key!==keys[0])return send({code:'INVENTORY_OWNER_IDEMPOTENCY_CONFLICT'},409);
      enabled=value.enabled;version++;
      events.unshift({module:'G07',enabled,version:String(version),
        reason:value.reason,recorded_at:'2026-12-06T08:00:00.000Z'});
      return send({module:'G07',enabled,version,replayed:false});
    }
    if(req.method()!=='GET')return send({code:'UNEXPECTED_WRITE'},405);
    if(path.endsWith('/walk-in-policy'))return send({enabled:false});
    if(path.endsWith('/commerce/capabilities'))return send({schemaReady:true,capabilities:[]});
    if(path.endsWith('/commerce/capabilities/history'))return send({events:[]});
    if(path.endsWith('/onboarding/business-focus'))
      return send({focus:'GENERAL',version:0,advisoryOnly:true});
    return send({code:'FIXTURE_NOT_DEFINED'},404);
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto('/app/settings');
  const region=page.getByRole('region',{name:'ইনভেন্টরি ফিচার সেটিংস'});
  await expect(region).toBeVisible();
  await expect(region.getByRole('status').filter({hasText:'নিরাপদ Settings writer'})).toBeVisible();
  await expect(region.getByRole('checkbox')).toHaveCount(2);
  await expect(region.getByRole('checkbox').first()).toBeDisabled();
  expect(keys).toEqual([]);
  writerConfigured=true;
  await page.reload();
  await expect(region.getByRole('checkbox').first()).toBeEnabled();
  await expect(region.getByRole('checkbox').last()).toBeDisabled();
  await region.getByPlaceholder('যেমন: অনুমোদিত স্টক গণনা পরীক্ষা').fill('Owner approved restricted stock count pilot');
  await region.getByRole('checkbox').first().click(); // server rejected first write; controlled input stays OFF
  await expect(region.getByRole('alert')).toContainText('INVENTORY_OWNER_WRITER_UNAVAILABLE');
  await expect(region.getByRole('button',{name:'একই অনুরোধ আবার পাঠান'})).toBeVisible();
  await region.getByRole('button',{name:'একই অনুরোধ আবার পাঠান'}).click();
  await expect(region.getByText('অডিটসহ সংরক্ষিত হয়েছে')).toBeVisible();
  await expect(region.getByRole('checkbox').first()).toBeChecked();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
  expect(events).toHaveLength(1);
  await region.getByText(/ইনভেন্টরি সেটিংস অডিট/).click();
  await expect(region.getByText('Owner approved restricted stock count pilot')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
