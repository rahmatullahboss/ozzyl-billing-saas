import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {buildApp} from '../src/app.js';
import {registerG11CampaignDraftRoutes} from '../src/g11-campaign-draft-routes.js';
import {G11CampaignStoreError} from '../src/g11-campaign-store.js';
import type {G11CampaignDraftReview} from '../shared/g11-campaign-draft.js';

const uuid=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const shopId=uuid(1),userId=uuid(2),requestKey=uuid(3);
const draft:G11CampaignDraftReview={
  previewOnly:true,sendingEnabled:false,approvalStatus:'NOT_REQUESTED',
  shopId,kind:'SEASONAL',channel:'SMS',purpose:'PROMOTIONAL_OFFERS',
  segment:'repeat',windowDays:30,language:'bn',
  title:'নতুন বছরের বিশেষ অফার',body:'নিয়মিত ক্রেতাদের জন্য বিশেষ ডিসকাউন্ট',
  productId:null,startsAt:'2026-11-14T10:00:00+06:00',
  endsAt:'2026-11-19T10:00:00+06:00',
  estimatedUnitCostMinor:'50',budgetMinor:'50000'
};
function fixture(){
  const app=Fastify();
  let actor=true,role='OWNER',csrf=true,calls=0,simulateNotReady=false;
  registerG11CampaignDraftRoutes(app,{
    actor:async()=>actor?{id:userId}:null,
    membership:async()=>role?{role}:null,
    csrf:async()=>{if(!csrf)throw new G11CampaignStoreError(403,'G11_CSRF_DENIED');},
    create:async(shop,user,checked,key)=>{
      calls++;
      assert.equal(shop,shopId);assert.equal(user,userId);assert.equal(key,requestKey);
      assert.equal(checked.sendingEnabled,false);
      if(simulateNotReady)throw new G11CampaignStoreError(503,'G11_CAMPAIGN_SCHEMA_NOT_REGISTERED');
      if(checked.kind==='BIRTHDAY')throw new G11CampaignStoreError(422,'G11_BIRTHDAY_PROOF_NOT_READY');
      return {created:true,campaign:{
        id:uuid(4),shopId,kind:checked.kind,channel:checked.channel,
        title:checked.title,state:'DRAFT',startsAt:new Date(checked.startsAt).toISOString(),
        endsAt:new Date(checked.endsAt).toISOString(),budgetMinor:checked.budgetMinor,
        reservedMinor:'0',spentMinor:'0',killSwitch:true
      },sendingEnabled:false,providerConfigured:false};
    },
    list:async()=>({campaigns:[],sendingEnabled:false})
  });
  const url='/api/shops/'+shopId+'/g11/campaigns/drafts';
  const post=(payload:unknown={requestKey,draft})=>app.inject({
    method:'POST',url,payload:JSON.stringify(payload),
    headers:{'x-ozzyl-client':'1','content-type':'application/json'}
  });
  return {app,url,post,calls:()=>calls,auth:(v:boolean)=>{actor=v;},
    role:(v:string)=>{role=v;},csrf:(v:boolean)=>{csrf=v;},
    notReady:(v:boolean)=>{simulateNotReady=v;}};
}
test('Owner may save an inactive draft; zero sent contacts and provider OFF',async()=>{
  const f=fixture();
  try{
    const r=await f.post();assert.equal(r.statusCode,201);
    const data=r.json();
    assert.equal(data.campaign.state,'DRAFT');
    assert.equal(data.campaign.killSwitch,true);
    assert.equal(data.sendingEnabled,false);
    assert.equal(data.providerConfigured,false);
    assert.equal(f.calls(),1);
    assert.equal(r.headers['cache-control'],'private, no-store');
    for(const forbidden of ['phone','recipient','address','token','providerSecret'])
      assert.equal(r.body.includes('"'+forbidden+'"'),false);
  }finally{await f.app.close();}
});
test('No anonymous/cashier/CSRF cross trust',async()=>{
  const f=fixture();
  try{
    f.auth(false);assert.equal((await f.post()).statusCode,401);
    f.auth(true);f.role('CASHIER');assert.equal((await f.post()).statusCode,403);
    f.role('OWNER');f.csrf(false);assert.equal((await f.post()).statusCode,403);
    assert.equal(f.calls(),0);
  }finally{await f.app.close();}
});
test('Cross-shop draft, unauthorized activation, phone injection and invalid poisha blocked',async()=>{
  const f=fixture();
  try{
    for(const payload of [
      {requestKey,draft:{...draft,shopId:uuid(99)}},
      {requestKey,draft:{...draft,sendingEnabled:true}},
      {requestKey,draft:{...draft,approvalStatus:'APPROVED'}},
      {requestKey,draft:{...draft,customers:[{phone:'01700000000'}]}},
      {requestKey,draft:{...draft,estimatedUnitCostMinor:'0.5'}},
      {requestKey,draft:{...draft,channel:'personal_whatsapp'}},
      {requestKey,draft:{...draft,kind:'BIRTHDAY'}}
    ]){
      const r=await f.post(payload);
      assert.ok([403,422].includes(r.statusCode));
    }
    assert.equal(f.calls(),1,'Only birthday is passed to domain until denied by store');
  }finally{await f.app.close();}
});
test('WhatsApp draft allowed with no outbound delivery credential',async()=>{
  const f=fixture();
  try{
    const r=await f.post({requestKey,draft:{...draft,channel:'WHATSAPP'}});
    assert.equal(r.statusCode,201);
    assert.equal(r.json().campaign.channel,'WHATSAPP');
    assert.equal(r.json().sendingEnabled,false);
  }finally{await f.app.close();}
});
test('Missing schema or credential returns 503, not 201',async()=>{
  const f=fixture();
  try{
    f.notReady(true);
    const r=await f.post();assert.equal(r.statusCode,503);
    assert.equal(r.json().code,'G11_CAMPAIGN_SCHEMA_NOT_REGISTERED');
  }finally{await f.app.close();}
});
test('Draft GET is restricted owner and no recipient data returned',async()=>{
  const f=fixture();
  try{
    f.role('CASHIER');assert.equal((await f.app.inject({method:'GET',url:f.url})).statusCode,403);
    f.role('OWNER');const r=await f.app.inject({method:'GET',url:f.url});
    assert.equal(r.statusCode,200);
    assert.deepEqual(r.json(),{campaigns:[],sendingEnabled:false});
  }finally{await f.app.close();}
});
test('Routes registered in actual Fastify; unauthorized receives 401 without DB access',async()=>{
  const app=await buildApp();
  try{
    const url='/api/shops/'+shopId+'/g11/campaigns/drafts';
    const r=await app.inject({method:'GET',url});
    assert.equal(r.statusCode,401);
    const p=await app.inject({method:'POST',url,headers:{'x-ozzyl-client':'1'},
      payload:{requestKey,draft}});
    assert.equal(p.statusCode,401);
  }finally{await app.close();}
});
