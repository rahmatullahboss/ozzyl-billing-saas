import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {buildApp} from '../src/app.js';
import {registerG11CampaignPreviewRoutes} from '../src/g11-campaign-preview-routes.js';
import type {G11CampaignDraftReview} from '../shared/g11-campaign-draft.js';
import type {CampaignDraftPreview} from '../shared/g11-campaign-preview.js';
import {G11PreviewError} from '../src/g11-campaign-preview-service.js';

const uuid=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const shopId=uuid(1);
const draft:G11CampaignDraftReview={
  previewOnly:true,sendingEnabled:false,approvalStatus:'NOT_REQUESTED',
  shopId,kind:'SEASONAL',channel:'SMS',purpose:'PROMOTIONAL_OFFERS',
  segment:'repeat',windowDays:30,language:'bn',
  title:'উৎসবের বিশেষ ছাড়',body:'নির্বাচিত পণ্যে ১০ শতাংশ ছাড় পাবেন',
  productId:null,startsAt:'2026-11-12T00:00:00+06:00',
  endsAt:'2026-11-21T00:00:00+06:00',
  estimatedUnitCostMinor:'50',budgetMinor:'10000'
};
const suppressed:CampaignDraftPreview={
  previewOnly:true,sendingEnabled:false,activationAllowed:false,
  source:'RI03_ONLY_NO_VERIFIED_CONSENT',selectedCount:'4',
  eligibleCount:'0',suppressedCount:'4',estimatedCostMinor:'0',
  budgetMinor:'10000',budgetExceeded:false,killSwitchEngaged:true,
  deliveredCount:null,actualProviderCostMinor:null,attributedConversionCount:null
};

function fixture(){
  const app=Fastify();
  let role='OWNER',authenticated=true,csrf=true,called=0;
  registerG11CampaignPreviewRoutes(app,{
    currentActor:async()=>authenticated?{id:uuid(2)}:null,
    currentMember:async()=>role?{role}:null,
    assertCsrf:async()=>{if(!csrf)throw new G11PreviewError(403,'G11_CSRF_DENIED');},
    preview:async(_shop,user,checked)=>{
      called++;
      assert.equal(user,uuid(2));
      assert.equal(_shop,shopId);
      assert.equal(checked.previewOnly,true);
      return suppressed;
    }
  });
  const url='/api/shops/'+shopId+'/g11/campaigns/preview';
  const post=(value:unknown=draft)=>app.inject({method:'POST',url,payload:JSON.stringify(value),
    headers:{'x-ozzyl-client':'1','content-type':'application/json'}});
  return {app,post,getCalled:()=>called,setRole:(v:string)=>{role=v;},
    setAuth:(v:boolean)=>{authenticated=v;},setCsrf:(v:boolean)=>{csrf=v;},url};
}
test('M2 server route: approved owner sees only suppressed aggregate, no contacts',async()=>{
  const f=fixture();try{
    const response=await f.post();
    assert.equal(response.statusCode,200);
    const out=response.json() as CampaignDraftPreview;
    assert.equal(out.eligibleCount,'0');assert.equal(out.suppressedCount,'4');
    assert.equal(out.source,'RI03_ONLY_NO_VERIFIED_CONSENT');
    assert.equal(out.activationAllowed,false);assert.equal(out.sendingEnabled,false);
    assert.equal(response.headers['cache-control'],'private, no-store');
    for(const forbidden of ['phone','customerId','recipientId','email','name','token','address'])
      assert.equal(response.body.includes('"' + forbidden + '"'),false,forbidden);
    assert.equal(f.getCalled(),1);
  }finally{await f.app.close();}
});
test('M2 server route: unauthenticated 401, cashier 403, no preview invocation',async()=>{
  const f=fixture();try{
    f.setAuth(false);assert.equal((await f.post()).statusCode,401);
    f.setAuth(true);f.setRole('CASHIER');
    assert.equal((await f.post()).statusCode,403);
    assert.equal(f.getCalled(),0);
  }finally{await f.app.close();}
});
test('M2 server route: cross-shop URL and forged draft denied',async()=>{
  const f=fixture();try{
    const r=await f.post({...draft,shopId:uuid(99)});
    assert.equal(r.statusCode,403);
    assert.equal(f.getCalled(),0);
  }finally{await f.app.close();}
});
test('M2 server route: additional customer list, send flag or provider auth denied',async()=>{
  const f=fixture();try{
    for(const body of [
      {...draft,customers:[{phone:'01800000000'}]},
      {...draft,sendingEnabled:true},
      {...draft,providerCredential:'stolen'},
      {...draft,channel:'PERSONAL_WHATSAPP'},
      {...draft,activationAllowed:true}
    ]){
      assert.equal((await f.post(body)).statusCode,422);
    }
    assert.equal(f.getCalled(),0);
  }finally{await f.app.close();}
});
test('M3 WhatsApp owner preview is zero eligible, no provider sending or contact export',async()=>{
  const f=fixture();try{
    const r=await f.post({...draft,channel:'WHATSAPP'});
    assert.equal(r.statusCode,200);
    const out=r.json() as CampaignDraftPreview;
    assert.equal(out.eligibleCount,'0');
    assert.equal(out.sendingEnabled,false);
    assert.equal(out.activationAllowed,false);
    assert.equal(out.killSwitchEngaged,true);
    assert.equal(r.body.includes('phone'),false);
    assert.equal(f.getCalled(),1);
  }finally{await f.app.close();}
});
test('M2 server route: invalid money/time and missing product refused',async()=>{
  const f=fixture();try{
    for(const body of [
      {...draft,estimatedUnitCostMinor:'0'},
      {...draft,estimatedUnitCostMinor:'1.5'},
      {...draft,startsAt:'2026-02-30T00:00:00+06:00'},
      {...draft,kind:'NEW_ARRIVAL',productId:null}
    ])assert.equal((await f.post(body)).statusCode,422);
    assert.equal(f.getCalled(),0);
  }finally{await f.app.close();}
});
test('M2 server route: isolated CSRF fails before owner callback',async()=>{
  const f=fixture();try{
    f.setCsrf(false);
    const r=await f.post();
    assert.equal(r.statusCode,403);
    assert.equal(f.getCalled(),0);
  }finally{await f.app.close();}
});
test('M2 server route: GET cannot be used as recipient export endpoint',async()=>{
  const f=fixture();try{
    const r=await f.app.inject({method:'GET',url:f.url});
    assert.equal(r.statusCode,404);
    assert.equal(f.getCalled(),0);
  }finally{await f.app.close();}
});

test('M2 is registered in the real Fastify app; no anonymous activation or GET export',async()=>{
  const app=await buildApp();
  const path='/api/shops/'+shopId+'/g11/campaigns/preview';
  try{
    const response=await app.inject({
      method:'POST',url:path,
      headers:{'x-ozzyl-client':'1'},payload:draft
    });
    assert.equal(response.statusCode,401,
      'actual app must register route and reject anonymous preview');
    assert.equal(response.json().code,'NOT_AUTHENTICATED');
    const get=await app.inject({method:'GET',url:path});
    assert.equal(get.statusCode,404,'GET must never expose recipient export');
  }finally{await app.close();}
});
