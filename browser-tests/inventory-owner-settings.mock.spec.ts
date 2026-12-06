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
  await expect(region.getByPlaceholder('যেমন: অনুমোদিত স্টক গণনা পরীক্ষা')).toBeDisabled();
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

test('ambiguous committed write preserves immutable retry and failed discard stays fail closed',async({page})=>{
  const shop='22222222-2222-4222-8222-222222222222';
  let enabled=false,version=0,failReads=0,committedKey='',payload:unknown=null;
  let eventCount=0;
  const writes:{key:string,body:unknown}[]=[];
  await page.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    const send=(body:unknown,status=200)=>route.fulfill({status,json:body});
    if(path==='/api/me')return send({user:{id:'22222222-2222-4222-8222-222222222223',name:'QA Owner',email:'owner@example.invalid',hasPassword:true,googleConnected:false},shops:[{id:shop,name:'QA fixture',role:'OWNER',activeUntil:'2099-01-01T00:00:00Z',createdAt:'2026-01-01T00:00:00Z',trialDaysGranted:15,subscriptionMode:'ONGOING',subscriptionKind:'MANAGED',subscriptionDisabledAt:null}],isPlatformAdmin:false});
    const root='/api/shops/'+shop+'/inventory/pilot-modules/settings';
    if(path===root&&req.method()==='GET'){
      if(failReads>0){failReads--;return send({code:'READBACK_UNAVAILABLE'},503);}
      return send({schemaReady:true,writerConfigured:true,modules:[
        {id:'G07',name:'Stock Count',enabled,version,operatorEligible:true,available:enabled},
        {id:'G08',name:'Variants',enabled:false,version:0,operatorEligible:true,available:false}]});
    }
    if(path===root+'/history')return send({events:[]});
    if(path===root+'/G07'&&req.method()==='PUT'){
      const body=req.postDataJSON(),key=req.headers()['idempotency-key'];
      writes.push({key,body});
      if(committedKey===key){
        expect(body).toEqual(payload);
        return send({module:'G07',enabled,version,replayed:true});
      }
      expect(body.expectedVersion).toBe(version);
      committedKey=key;payload=body;enabled=body.enabled;version++;eventCount++;
      // Commit succeeded but response was lost. First discard/readback also fails.
      failReads=1;
      return send({code:'RESPONSE_LOST'},503);
    }
    if(req.method()!=='GET')return send({code:'UNEXPECTED_WRITE'},405);
    if(path.endsWith('/walk-in-policy'))return send({enabled:false});
    if(path.endsWith('/commerce/capabilities'))return send({schemaReady:true,capabilities:[]});
    if(path.endsWith('/commerce/capabilities/history'))return send({events:[]});
    if(path.endsWith('/onboarding/business-focus'))return send({focus:'GENERAL',version:0,advisoryOnly:true});
    return send({code:'FIXTURE_NOT_DEFINED'},404);
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto('/app/settings');
  const region=page.getByRole('region',{name:'ইনভেন্টরি ফিচার সেটিংস'});
  const reason=region.getByPlaceholder('যেমন: অনুমোদিত স্টক গণনা পরীক্ষা');
  await reason.fill('Approved stock count test');
  await region.getByRole('checkbox').first().click();
  await expect(region.getByRole('alert')).toContainText('RESPONSE_LOST');
  await expect(reason).toBeDisabled();
  await region.getByRole('button',{name:'বাতিল করে পুনরায় লোড'}).click();
  await expect(region.getByRole('alert')).toContainText('READBACK_UNAVAILABLE');
  await expect(region.getByRole('checkbox')).toHaveCount(0);
  await region.getByRole('button',{name:'একই অনুরোধ আবার পাঠান'}).click();
  await expect(region.getByText('আগের অনুরোধ নিশ্চিত হয়েছে')).toBeVisible();
  await expect(region.getByRole('checkbox').first()).toBeChecked();
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual(writes[0]);
  expect(eventCount).toBe(1);
});
