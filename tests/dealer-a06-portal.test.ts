import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {
  dealerRead,DealerPortalError,loadDealerMe,loadDealerMembershipChoices,loadDealerPage,
  loadUnavailableFinance
} from '../web/dealer-portal/dealer-portal-api.js';

const id='11111111-1111-4111-8111-111111111111';
const response=(status:number,body:unknown)=>new Response(JSON.stringify(body),{
  status,headers:{'content-type':'application/json'}
});
async function withFetch<T>(
  mocked:(url:string,options:RequestInit)=>Promise<Response>,run:()=>Promise<T>
){
  const old=globalThis.fetch;
  globalThis.fetch=async(url,options)=>mocked(String(url),options??{});
  try{return await run();}finally{globalThis.fetch=old;}
}
test('member choices strictly reject PII and duplicate IDs; selector remains reauthorized server-side',async()=>{
 const other='22222222-2222-4222-8222-222222222222';
 await withFetch(async(url,init)=>{
  assert.equal(url,'/api/dealer/memberships');
  assert.equal((init.headers as Record<string,string>)['x-dealer-id'],undefined);
  return response(200,{choices:[{dealerId:id,name:'First'},{dealerId:other,name:'Second'}]});
 },async()=>{
  const rows=await loadDealerMembershipChoices();
  assert.deepEqual(rows.map(x=>x.dealerId),[id,other]);
 });
 for(const choices of [
  [{dealerId:id,name:'Valid',customerPhone:'PRIVATE'}],
  [{dealerId:id,name:'Valid'},{dealerId:id,name:'Duplicate'}],
  [{dealerId:'invalid',name:'Rejected'}]
 ]){
  await withFetch(async()=>response(200,{choices}),
   async()=>assert.rejects(loadDealerMembershipChoices(),
    e=>e instanceof DealerPortalError&&e.code==='INVALID_RESPONSE'));
 }
 await assert.rejects(dealerRead('/me','not-a-uuid'),/selector/);
 await withFetch(async(url,init)=>{
  assert.equal(url,'/api/dealer/me');
  assert.equal((init.headers as Record<string,string>)['x-dealer-id'],id);
  return response(200,{dealerId:id,name:'Own',user:{id,name:'Member'},status:'ACTIVE',revoked:false});
 },async()=>assert.equal((await loadDealerMe(id)).dealerId,id));
});

test('read-only API uses current same-origin cookie and no cache',async()=>{
  await withFetch(async(url,init)=>{
    assert.equal(url,'/api/dealer/me');
    assert.equal(init.credentials,'same-origin');
    assert.equal(init.cache,'no-store');
    assert.equal(init.redirect,'error');
    assert.equal((init.headers as Record<string,string>)['x-ozzyl-client'],'1');
    return response(200,{dealerId:id,name:'Sample Dealer',user:{id,name:'Sample User'},
      status:'ACTIVE',revoked:false});
  },async()=>assert.equal((await loadDealerMe()).dealerId,id));
});
test('reject unregistered path and no public/merchant API call',async()=>{
  await assert.rejects(dealerRead('/shops/../../api/shops'));
  await assert.rejects(dealerRead('//example.com'));
  await assert.rejects(dealerRead('/admin/dealers'));
});
test('shop list is minimal and no fake verified-paid status is added',async()=>{
  await withFetch(async(url)=>{assert.equal(url,'/api/dealer/shops?limit=20');
    return response(200,{shops:[{
      id,shop_id:id,shop_name:'Approved Synthetic Shop',
      effective_from:'2026-11-08T00:00:00Z',subscription_indicator:'ACTIVE_UNVERIFIED'
    }],hasNext:false,nextCursor:null});
  },async()=>{
    const result=await loadDealerPage('shops');
    if(!('shops' in result))assert.fail('shops not returned');
    assert.equal(result.shops[0].subscription_indicator,'ACTIVE_UNVERIFIED');
    assert.equal(Object.hasOwn(result.shops[0],'customer_phone'),false);
  });
});
test('reject leaked POS customer, revenue or cost fields in dealer shops',async()=>{
  await withFetch(async()=>response(200,{
    shops:[{id,shop_id:id,shop_name:'Synthetic',
      effective_from:'2026-11-08T00:00:00Z',
      subscription_indicator:'ACTIVE_UNVERIFIED',customer_phone:'01700000000'}],
    hasNext:false,nextCursor:null
  }),async()=>assert.rejects(loadDealerPage('shops'),
    e=>e instanceof DealerPortalError&&e.code==='INVALID_RESPONSE'));
});
test('reject unbounded cursor pagination and malformed identity responses',async()=>{
  await withFetch(async()=>response(200,{shops:[],hasNext:true,nextCursor:null}),
    async()=>assert.rejects(loadDealerPage('shops'),
      e=>e instanceof DealerPortalError&&e.status===502));
  await withFetch(async()=>response(200,{dealerId:id,name:'Synthetic',user:{id,name:'Synthetic'},
    status:'SUSPENDED',revoked:true}),async()=>assert.rejects(loadDealerMe(),
    e=>e instanceof DealerPortalError&&e.code==='INVALID_RESPONSE'));
});
test('401,403,409,503 display safe denial and never leak backend message',async()=>{
  for(const status of [401,403,409,503]){
    await withFetch(async()=>response(status,{code:'DENIED',message:'private backend detail'}),
      async()=>assert.rejects(loadDealerMe(),
        e=>e instanceof DealerPortalError&&e.status===status&&
          !e.message.includes('private backend detail')));
  }
});
test('commission and payout remain unavailable rather than inventing zeros',async()=>{
  for(const route of ['commissions','payouts'] as const){
    await withFetch(async(url)=>{assert.ok(url.startsWith('/api/dealer/'+route+'?'));
      return response(200,{available:false,
        reason:route==='commissions'?'VERIFIED_COLLECTION_NOT_CERTIFIED':'PAYOUT_DISABLED',
        items:[],nextCursor:null});
    },async()=>assert.equal((await loadUnavailableFinance(route)).available,false));
  }
  await withFetch(async()=>response(200,{available:true,reason:'OK',items:[{minor:5000}]}),
    async()=>assert.rejects(loadUnavailableFinance('commissions'),
      e=>e instanceof DealerPortalError&&e.status===502));
});
test('source-only: portal and login never activate payment, lead writes or dealer selection',()=>{
  const src=readFileSync('web/dealer-portal/DealerDashboard.tsx','utf8');
  assert.match(src,/authorized=false,sessionScope,enabled=false/);
  assert.match(src,/key=\{sessionScope\+':'\+selectedDealerId\}/);
  assert.doesNotMatch(src,/\/api\/shops\/|\/api\/invoices/);
  assert.doesNotMatch(src,/dealerAdminCommands|createLead\(|transfer\(/);
  assert.match(src,/কমিশন হিসাব, পেআউট এবং স্টেটমেন্ট চালু নয়/);
  assert.match(src,/href="\/login"/);
  const api=readFileSync('web/dealer-portal/dealer-portal-api.ts','utf8');
  assert.doesNotMatch(api,/fetch\('\/api\/shops/);
  assert.match(api,/cache:'no-store'/);
});


test('A06 security: reject unknown merchant-related fields on any dealer projection',async()=>{
  const validShop={id,shop_id:id,shop_name:'Synthetic',effective_from:'2026-11-08T00:00:00Z',
    subscription_indicator:'TRIAL'};
  for(const [kind,items] of [
    ['shops',[{...validShop,merchantSalesMinor:1000}]],
    ['territories',[{id,code:'DHK',display_name:'Dhaka',effective_from:'2026-11-08T00:00:00Z',
      effective_to:null,exclusive:false,merchantSecret:'forbidden'}]],
    ['leads',[{id,prospect_name:'Synthetic',preferred_area:'Dhaka',business_name:null,
      status:'PENDING',created_at:'2026-11-08T00:00:00Z',prospectPhone:'private'}]]
  ] as const){
    await withFetch(async()=>response(200,{[kind]:items,hasNext:false,nextCursor:null}),
      async()=>assert.rejects(loadDealerPage(kind),
        e=>e instanceof DealerPortalError&&e.code==='INVALID_RESPONSE',kind));
  }
  await withFetch(async()=>response(200,{dealerId:id,name:'Synthetic',
    user:{id,name:'User',email:'private@example.com'},status:'ACTIVE',revoked:false}),
    async()=>assert.rejects(loadDealerMe(),
      e=>e instanceof DealerPortalError&&e.code==='INVALID_RESPONSE'));
});

test('A06 security: unknown subscription codes and malformed cursor fail closed',async()=>{
  await withFetch(async()=>response(200,{shops:[{id,shop_id:id,shop_name:'Shop',
    effective_from:'2026-11-08T00:00:00Z',subscription_indicator:'PAID_VERIFIED'}],
    hasNext:false,nextCursor:null}),
    async()=>assert.rejects(loadDealerPage('shops'),
      e=>e instanceof DealerPortalError&&e.status===502));
  await assert.rejects(loadDealerPage('shops','not-a-valid-uuid'));
});

test('A06 UI source has a safe identity retry after 503 but not a local authority bypass',()=>{
  const src=readFileSync('web/dealer-portal/DealerDashboard.tsx','utf8');
  assert.match(src,/identityRetry/);
  assert.match(src,/loadDealerMe\(selectedDealerId\)/);
  assert.match(src,/setIdentityBusy\(false\)/);
  assert.match(src,/ডিলার পরিচয় পুনরায় যাচাই/);
  assert.match(src,/authorized=false,sessionScope,enabled=false/);
});


test('A06 security: client refuses forged dealer selectors and out-of-range query',async()=>{
  for(const bad of [
    '/me?dealerId=11111111-1111-4111-8111-111111111111',
    '/shops?dealerId=11111111-1111-4111-8111-111111111111',
    '/leads?shopId=11111111-1111-4111-8111-111111111111',
    '/shops?limit=51','/shops?limit=0','/shops?limit=20&limit=20',
    '/territories?cursor=unverified'
  ])await assert.rejects(dealerRead(bad),/not allowed/i,bad);
});


test('A06 pagination requires server cursor to match the last returned row',async()=>{
  const other='22222222-2222-4222-8222-222222222222';
  const item={id,shop_id:other,shop_name:'Synthetic Shop',
    effective_from:'2026-11-08T00:00:00Z',subscription_indicator:'TRIAL'};
  for(const payload of [
    {shops:[item],hasNext:true,nextCursor:other},
    {shops:[item],hasNext:true,nextCursor:'not-a-uuid'},
    {shops:[item],hasNext:false,nextCursor:id},
    {shops:[],hasNext:true,nextCursor:id}
  ]){
    await withFetch(async()=>response(200,payload),async()=>assert.rejects(
      loadDealerPage('shops'),
      e=>e instanceof DealerPortalError&&e.code==='INVALID_RESPONSE'
    ));
  }
  await withFetch(async()=>response(200,{shops:[item],hasNext:true,nextCursor:id}),
    async()=>{
      const page=await loadDealerPage('shops');
      assert.equal(page.hasNext,true);
      assert.equal(page.nextCursor,id);
    });
});


test('A06 refuses normalized path aliases and arbitrary error codes',async()=>{
  for(const forged of ['/shops/../me','/shops/%2e%2e/me','/leads/../shops',
    '/%6de','/me#fragment','//evil.invalid/me'])
    await assert.rejects(dealerRead(forged),/Invalid dealer path|Dealer API path not allowed/);
  await withFetch(async()=>response(500,{code:'LEAKED_PG_AUTH_SECRET',
    message:'password-from-provider'}),async()=>assert.rejects(
    loadDealerMe(),
    (e:unknown)=>e instanceof DealerPortalError&&e.status===500&&
      e.code==='HTTP_500'&&!e.message.includes('password-from-provider')
  ));
  await withFetch(async()=>response(409,{code:'DEALER_CONTEXT_REQUIRED'}),
    async()=>assert.rejects(loadDealerMe(),
      (e:unknown)=>e instanceof DealerPortalError&&e.code==='DEALER_CONTEXT_REQUIRED'));
});


test('A06 rejects malformed identity UUIDs and out-of-contract oversized pages',async()=>{
  const other='22222222-2222-4222-8222-222222222222';
  for(const data of [
    {dealerId:'not-a-uuid',name:'Synthetic',user:{id,name:'User'},status:'ACTIVE',revoked:false},
    {dealerId:id,name:'Synthetic',user:{id:'not-a-uuid',name:'User'},status:'ACTIVE',revoked:false},
  ]){
    await withFetch(async()=>response(200,data),async()=>assert.rejects(loadDealerMe(),
      e=>e instanceof DealerPortalError&&e.code==='INVALID_RESPONSE'));
  }
  const item={id,shop_id:other,shop_name:'Synthetic',effective_from:'2026-11-08T00:00:00Z',
    subscription_indicator:'TRIAL'};
  for(const responseBody of [
    {shops:Array.from({length:51},()=>item),hasNext:false,nextCursor:null},
    {shops:[{...item,id:'malformed'}],hasNext:false,nextCursor:null},
    {shops:[{...item,shop_id:'malformed'}],hasNext:false,nextCursor:null},
  ]){
    await withFetch(async()=>response(200,responseBody),
      async()=>assert.rejects(loadDealerPage('shops'),
        e=>e instanceof DealerPortalError&&e.code==='INVALID_RESPONSE'));
  }
  await withFetch(async()=>response(200,{shops:[item],hasNext:false,nextCursor:null}),
    async()=>assert.equal((await loadDealerPage('shops')).shops.length,1));
});


test('A06 finance requires exact endpoint-specific disabled reason and no data',async()=>{
  for(const [kind,expected] of [
    ['commissions','VERIFIED_COLLECTION_NOT_CERTIFIED'],
    ['payouts','PAYOUT_DISABLED']
  ] as const){
    await withFetch(async()=>response(200,{available:false,reason:expected,
      items:[],nextCursor:null}),async()=>{
        const response=await loadUnavailableFinance(kind);
        assert.equal(response.available,false);
        assert.equal(response.reason,expected);
      });
    for(const payload of [
      {available:false,reason:'INTERNAL_BANK_ACCOUNT:secret',items:[],nextCursor:null},
      {available:false,reason:'NOT_CERTIFIED',items:[],nextCursor:null},
      {available:false,reason:expected,items:[{balance:100}],nextCursor:null},
      {available:false,reason:expected,items:[],nextCursor:id},
      {available:false,reason:expected,items:[],nextCursor:null,privateFeeMinor:'5000'}
    ]){
      await withFetch(async()=>response(200,payload),
        async()=>assert.rejects(loadUnavailableFinance(kind),
          e=>e instanceof DealerPortalError&&e.code==='INVALID_RESPONSE'));
    }
  }
});
