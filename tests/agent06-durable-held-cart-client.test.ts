import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {
  createHeldCartClient,HeldCartClientError,type DurableCartDto
} from '../web/commerce/durable-held-cart-client.js';

const shop=randomUUID(),secondShop=randomUUID(),draftId=randomUUID(),actorId=randomUUID();
const editor=()=>({
  rows:[{id:randomUUID(),description:'Catalogue item',quantity:'1',price:'120.00',
    productId:randomUUID()}],
  customer:{name:'Test Customer',phone:'01712345678',address:''},
  discountMode:'NONE' as const,discountValue:'',method:'CASH' as const
});
const serverDraft=(data:ReturnType<typeof editor>,overrides:Partial<DurableCartDto>={}):DurableCartDto=>({
  shopId:shop,id:draftId,ownerUserId:actorId,
  revision:1,editor:data,createdAt:'2026-11-11T12:00:00.000Z',
  updatedAt:'2026-11-11T12:00:00.000Z',expiresAt:'2026-11-18T12:00:00.000Z',
  financialState:'DRAFT_ONLY',postingAllowed:false,...overrides
});
type Sent={url:string;init:RequestInit};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'content-type':'application/json'}});
const harness=(answer:(url:string,init:RequestInit)=>Promise<Response>|Response)=>{
  const sent:Sent[]=[];
  const http=(async (url:RequestInfo|URL,init:RequestInit={})=>{
    const path=String(url);
    sent.push({url:path,init});
    return answer(path,init);
  }) as typeof fetch;
  return {client:createHeldCartClient(http),sent};
};
const expectKind=async(p:Promise<unknown>,kind:string)=>{
  await assert.rejects(p,(error:unknown)=>
    error instanceof HeldCartClientError&&error.kind===kind);
};

test('G12 client POST sends only strict editor, authenticated relative URL and no-store, no posting',async()=>{
  const data=editor();
  const h=harness(()=>json({draft:serverDraft(data),replayed:false},201));
  const saved=await h.client.create(shop,draftId,data);
  assert.equal(saved.draft.financialState,'DRAFT_ONLY');
  assert.equal(saved.draft.postingAllowed,false);
  assert.equal(saved.replayed,false);
  assert.equal(h.sent.length,1);
  assert.equal(h.sent[0].url,'/api/shops/'+shop+'/held-carts');
  assert.equal(h.sent[0].init.method,'POST');
  assert.equal(h.sent[0].init.credentials,'same-origin');
  assert.equal(h.sent[0].init.cache,'no-store');
  assert.equal((h.sent[0].init.headers as Record<string,string>)['x-ozzyl-client'],'1');
  assert.deepEqual(JSON.parse(String(h.sent[0].init.body)),{id:draftId,editor:data});
  assert.doesNotMatch(JSON.stringify(h.sent[0].init.body),/paidMinor|invoiceId|stockMovement|receiptStatus/);
});

test('G12 200 duplicate-create response is a verified replay with stable UUID',async()=>{
  const data=editor(),h=harness(()=>json({draft:serverDraft(data),replayed:true}));
  const replay=await h.client.create(shop,draftId,data);
  assert.equal(replay.replayed,true);
  assert.equal(replay.draft.id,draftId);
});

test('G12 timeout is uncertain, not success; manual retry uses identical ID + body',async()=>{
  const data=editor();let called=0;
  const h=harness(async()=>{
    called++;
    if(called===1)throw new TypeError('Failed to fetch');
    return json({draft:serverDraft(data),replayed:true});
  });
  await expectKind(h.client.create(shop,draftId,data),'OFFLINE_OR_NETWORK');
  const again=await h.client.create(shop,draftId,data);
  assert.equal(again.replayed,true);
  assert.equal(again.draft.postingAllowed,false);
  assert.equal(JSON.stringify(JSON.parse(String(h.sent[0].init.body))),
    JSON.stringify(JSON.parse(String(h.sent[1].init.body))));
});

test('G12 no batch silent cross-tenant leak from server response, no cached owner data',async()=>{
  const data=editor();
  const h=harness(()=>json({
    drafts:[serverDraft(data),serverDraft(data,{id:randomUUID(),shopId:secondShop})],
    financialState:'DRAFT_ONLY',postingAllowed:false
  }));
  await expectKind(h.client.list(shop),'BAD_RESPONSE');
  assert.equal(h.sent[0].init.method,'GET');
  assert.equal(h.sent[0].init.cache,'no-store');
});

test('G12 get rejects mismatched draft identity despite HTTP 200',async()=>{
  const h=harness(()=>json({draft:serverDraft(editor(),{id:randomUUID()})}));
  await expectKind(h.client.get(shop,draftId),'BAD_RESPONSE');
});


test('G12 restore-review accepts only server-scoped current product proof',async()=>{
  const data=editor(),productId=data.rows[0].productId;
  const products=[{shopId:shop,id:productId,name:'Catalogue item',active:true,
    unitCode:'PCS',unitPriceMinor:12000,trackStock:true,stockOnHand:3,
    reservedPieces:1,availableBaseUnits:2}];
  const review={postingAllowed:false,requiresFreshCheckoutQuote:true,
    issues:[{code:'CHECKOUT_SERVER_QUOTE_REQUIRED'}]};
  const h=harness(()=>json({draft:serverDraft(data),products,review}));
  const restored=await h.client.restore(shop,draftId);
  assert.equal(restored.review.postingAllowed,false);
  assert.equal(restored.products[0].availableBaseUnits,2);
  assert.equal(h.sent[0].url,
    '/api/shops/'+shop+'/held-carts/'+draftId+'/restore-review');
  assert.equal(h.sent[0].init.cache,'no-store');
  await expectKind(harness(()=>json({
    draft:serverDraft(data),products:products.map(p=>({...p,shopId:secondShop})),review
  })).client.restore(shop,draftId),'BAD_RESPONSE');
  await expectKind(harness(()=>json({
    draft:serverDraft(data),products:products.map(p=>({...p,id:randomUUID()})),review
  })).client.restore(shop,draftId),'BAD_RESPONSE');
  await expectKind(harness(()=>json({
    draft:serverDraft(data),products,review:{...review,postingAllowed:true}
  })).client.restore(shop,draftId),'BAD_RESPONSE');
});

test('G12 successful list reads only same-shop nonfinancial entries',async()=>{
  const h=harness(()=>json({
    drafts:[serverDraft(editor())],financialState:'DRAFT_ONLY',postingAllowed:false
  }));
  const rows=await h.client.list(shop);
  assert.equal(rows.length,1);
  assert.equal(rows[0].shopId,shop);
  assert.equal(rows[0].postingAllowed,false);
});

test('G12 PUT requires new revision exactly expected + 1 and changed server editor proof',async()=>{
  const data=editor();
  const h=harness(()=>json({draft:serverDraft(data,{revision:2})}));
  const next=await h.client.update(shop,draftId,1,data);
  assert.equal(next.revision,2);
  assert.equal(JSON.parse(String(h.sent[0].init.body)).expectedRevision,1);
  assert.equal(h.sent[0].init.method,'PUT');
  assert.equal(h.sent[0].url,'/api/shops/'+shop+'/held-carts/'+draftId);
});

test('G12 stale second device 409 requires reload, never marks its edit saved',async()=>{
  const h=harness(()=>json({code:'DRAFT_STALE_VERSION',message:'Conflict'},409));
  await expectKind(h.client.update(shop,draftId,1,editor()),'STALE_VERSION');
  assert.equal(h.sent.length,1);
});

test('G12 stale/unverified server success cannot overwrite local draft',async()=>{
  const data=editor();
  await expectKind(harness(()=>json({draft:serverDraft(data,{revision:4})})).client.update(shop,draftId,1,data),'BAD_RESPONSE');
  await expectKind(harness(()=>json({draft:serverDraft(editor(),{revision:2})})).client.update(shop,draftId,1,data),'BAD_RESPONSE');
});

test('G12 DELETE requires same id and version, no success from arbitrary 200',async()=>{
  const h=harness(()=>json({discarded:true,draftId,revision:3}));
  assert.deepEqual(await h.client.discard(shop,draftId,3),{discarded:true,draftId,revision:3});
  const sent=JSON.parse(String(h.sent[0].init.body));
  assert.deepEqual(sent,{expectedRevision:3});
  assert.equal(h.sent[0].init.method,'DELETE');
  await expectKind(harness(()=>json({discarded:true,draftId:randomUUID(),revision:3}))
    .client.discard(shop,draftId,3),'BAD_RESPONSE');
  await expectKind(harness(()=>json({discarded:false,draftId,revision:3}))
    .client.discard(shop,draftId,3),'BAD_RESPONSE');
});

test('G12 reject attempts to put invoice/payment/stock or posted state into editor before HTTP',async()=>{
  const h=harness(()=>{throw Error('Should not call HTTP');});
  for(const input of [
    {...editor(),paidMinor:10000},
    {...editor(),invoiceId:randomUUID()},
    {...editor(),stockReserved:true},
    {...editor(),rows:[{...editor().rows[0],stockMovementId:randomUUID()}]}
  ]){
    await expectKind(h.client.create(shop,randomUUID(),input),'INVALID_INPUT');
  }
  assert.equal(h.sent.length,0);
});

test('G12 2xx response cannot forge a posted sale, financial settlement or unknown fields',async()=>{
  const data=editor();
  const valid=serverDraft(data);
  for(const fake of [
    {...valid,financialState:'POSTED'},
    {...valid,postingAllowed:true},
    {...valid,paidMinor:50000},
    {...valid,editor:{...data,status:'PAID'}}
  ]){
    await expectKind(harness(()=>json({draft:fake,replayed:false},201))
      .client.create(shop,draftId,data),'BAD_RESPONSE');
  }
});

test('G12 403/401/404/410/503 errors are distinct and safe',async()=>{
  const cases:[number,string|null,string][]=[
    [401,null,'SESSION'],[403,'FORBIDDEN','FORBIDDEN'],
    [404,'DRAFT_NOT_FOUND','NOT_FOUND'],[404,null,'UNAVAILABLE'],
    [410,'DRAFT_EXPIRED','EXPIRED'],[503,null,'UNAVAILABLE']
  ];
  for(const [status,code,kind] of cases){
    const h=harness(()=>json(code?{code}:{message:'Not Found'},status));
    await expectKind(h.client.get(shop,draftId),kind);
  }
});

test('G12 malformed JSON or successful 200 with invalid body cannot confirm success',async()=>{
  const data=editor();
  const malformed=harness(()=>new Response('not-json',{status:200}));
  await expectKind(malformed.client.create(shop,draftId,data),'BAD_RESPONSE');
  const empty=harness(()=>json({}));
  await expectKind(empty.client.create(shop,draftId,data),'BAD_RESPONSE');
});

test('G12 user-aborted request is not treated as server save or offline sync',async()=>{
  const data=editor(),h=harness(async()=>{
    const error=new Error('aborted');error.name='AbortError';throw error;
  });
  await expectKind(h.client.create(shop,draftId,data),'ABORTED');
});

test('G12 invalid shop/draft identifiers and stale unsafe revisions never reach HTTP',async()=>{
  const h=harness(()=>{throw Error('Should not call HTTP');});
  await expectKind(h.client.get('wrong-shop',draftId),'INVALID_INPUT');
  await expectKind(h.client.get(shop,'../../../api/bills'),'INVALID_INPUT');
  await expectKind(h.client.update(shop,draftId,0,editor()),'INVALID_INPUT');
  await expectKind(h.client.update(shop,draftId,Number.MAX_SAFE_INTEGER,editor()),'INVALID_INPUT');
  await expectKind(h.client.discard(shop,draftId,-1),'INVALID_INPUT');
  assert.equal(h.sent.length,0);
});

test('G12 client supports cross-platform cancellation signal and no browser storage dependency',async()=>{
  const data=editor(),controller=new AbortController();
  const h=harness(()=>json({draft:serverDraft(data),replayed:false},201));
  await h.client.create(shop,draftId,data,{signal:controller.signal});
  assert.equal(h.sent[0].init.signal,controller.signal);
  assert.equal(h.sent[0].init.credentials,'same-origin');
  assert.equal(h.sent[0].init.cache,'no-store');
});
