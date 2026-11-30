import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {registerDocumentAIRoutes,ocrPrivateConfiguration} from '../src/document-ai-routes.js';
import {extractDocumentCandidates} from '../web/document-ai-fields.js';
import type {ShopActor} from '../src/auth.js';

const SHOP='11111111-1111-4111-8111-111111111111';
const OTHER='22222222-2222-4222-8222-222222222222';
const ACTOR='33333333-3333-4333-8333-333333333333';
const TOKEN='a'.repeat(48);
const JOB='z'.repeat(32);
function validWebp(){
 const b=Buffer.alloc(100);b.write('RIFF',0,'ascii');b.write('WEBP',8,'ascii');
 return 'data:image/webp;base64,'+b.toString('base64');
}
function newApp(){
 const app=Fastify({logger:false,bodyLimit:256*1024});
 registerDocumentAIRoutes(app,{
   requireShop:async (_request,shopId)=>{
     if(shopId!==SHOP)throw Object.assign(new Error('Forbidden'),{statusCode:403});
     return {id:ACTOR,shopId,role:'OWNER',subscriptionMode:'ONGOING',activeUntil:new Date(Date.now()+86400000)} as ShopActor;
   },
   requireActive:()=>{}
 });
 return app;
}
function withEnv<T>(f:()=>Promise<T>):Promise<T>{
 const prev={url:process.env.POS_DOCUMENT_AI_URL,token:process.env.POS_DOCUMENT_AI_TOKEN};
 process.env.POS_DOCUMENT_AI_URL='http://127.0.0.1:8798';
 process.env.POS_DOCUMENT_AI_TOKEN=TOKEN;
 return f().finally(()=>{
   if(prev.url===undefined)delete process.env.POS_DOCUMENT_AI_URL;else process.env.POS_DOCUMENT_AI_URL=prev.url;
   if(prev.token===undefined)delete process.env.POS_DOCUMENT_AI_TOKEN;else process.env.POS_DOCUMENT_AI_TOKEN=prev.token;
 });
}

test('POS OCR only permits explicitly configured private loopback endpoints',()=>{
 const old=process.env.POS_DOCUMENT_AI_URL,token=process.env.POS_DOCUMENT_AI_TOKEN;
 try{
   process.env.POS_DOCUMENT_AI_TOKEN=TOKEN;
   process.env.POS_DOCUMENT_AI_URL='https://example.com';
   assert.equal(ocrPrivateConfiguration(),null);
   process.env.POS_DOCUMENT_AI_URL='http://127.0.0.1:8798';
   assert.equal(ocrPrivateConfiguration()?.origin,'http://127.0.0.1:8798');
   process.env.POS_DOCUMENT_AI_URL='http://10.253.191.5:8799';
   assert.equal(ocrPrivateConfiguration()?.origin,'http://10.253.191.5:8799');
   process.env.POS_DOCUMENT_AI_URL='http://10.253.191.9:8799';
   assert.equal(ocrPrivateConfiguration(),null);
 }finally{
   if(old===undefined)delete process.env.POS_DOCUMENT_AI_URL;else process.env.POS_DOCUMENT_AI_URL=old;
   if(token===undefined)delete process.env.POS_DOCUMENT_AI_TOKEN;else process.env.POS_DOCUMENT_AI_TOKEN=token;
 }
});

test('POS OCR rejects unreviewed secret file paths instead of loading them',()=>{
 const previous={
   file:process.env.POS_DOCUMENT_AI_TOKEN_FILE,
   url:process.env.POS_DOCUMENT_AI_URL,
   token:process.env.POS_DOCUMENT_AI_TOKEN,
 };
 try{
   process.env.POS_DOCUMENT_AI_URL='http://10.253.191.5:8799';
   process.env.POS_DOCUMENT_AI_TOKEN=TOKEN;
   process.env.POS_DOCUMENT_AI_TOKEN_FILE='/etc/passwd';
   assert.equal(ocrPrivateConfiguration(),null);
 }finally{
   for(const [key,value] of Object.entries(previous)){
     const env=key==='file'?'POS_DOCUMENT_AI_TOKEN_FILE':key==='url'?'POS_DOCUMENT_AI_URL':'POS_DOCUMENT_AI_TOKEN';
     if(value===undefined)delete process.env[env];else process.env[env]=value;
   }
 }
});

test('POS OCR route fails closed when private credentials are not configured',async()=>{
 const app=newApp();
 try{
   const r=await app.inject({method:'POST',url:'/api/shops/'+SHOP+'/document-ai/jobs',
     headers:{'content-type':'application/json'},
     payload:JSON.stringify({imageDataUrl:validWebp()})});
   assert.equal(r.statusCode,503);
 }finally{await app.close();}
});

test('POS OCR rejects malformed image before reaching inference',()=>withEnv(async()=>{
 const app=newApp();
 try{
   const r=await app.inject({method:'POST',url:'/api/shops/'+SHOP+'/document-ai/jobs',
     headers:{'content-type':'application/json'},
     payload:JSON.stringify({imageDataUrl:'data:image/webp;base64,'+Buffer.alloc(100,120).toString('base64')})});
   assert.equal(r.statusCode,422);
 }finally{await app.close();}
}));

test('POS OCR denies other shops without calling OCR engine',()=>withEnv(async()=>{
 const old=globalThis.fetch;
 let forwarded=0;
 globalThis.fetch=(async()=>{forwarded++;return new Response(null,{status:202});}) as typeof fetch;
 const app=newApp();
 try{
   const r=await app.inject({method:'POST',url:'/api/shops/'+OTHER+'/document-ai/jobs',
     headers:{'content-type':'application/json'},
     payload:JSON.stringify({imageDataUrl:validWebp()})});
   assert.equal(r.statusCode,403);
   assert.equal(forwarded,0);
 }finally{globalThis.fetch=old;await app.close();}
}));

test('POS OCR creates isolated private job and returns review-only OCR results',()=>withEnv(async()=>{
 const old=globalThis.fetch;
 const calls:Array<{url:string;tenant:string|null;actor:string|null;authorization:string|null;redirect:string|undefined}>=[];
 globalThis.fetch=(async(request:RequestInfo|URL,init?:RequestInit)=>{
   const url=String(request);
   const h=new Headers(init?.headers);
   calls.push({url,tenant:h.get('x-ocr-tenant'),actor:h.get('x-ocr-actor'),authorization:h.get('authorization'),redirect:init?.redirect});
   if(url.endsWith('/v1/jobs'))
     return new Response(JSON.stringify({version:1,status:'processing',jobId:JOB}),{status:202});
   return new Response(JSON.stringify({version:1,status:'ready',result:{
     version:1,text:'Product: Test Product\nUnit Price: BDT 150.00',
     suggestions:{productName:'Test Product',unitPrice:'150.00',unsafe:'reject'},
     reviewRequired:true,authoritative:false,
   }}),{status:200});
 }) as typeof fetch;
 const app=newApp();
 try{
   const started=await app.inject({method:'POST',url:'/api/shops/'+SHOP+'/document-ai/jobs',
     headers:{'content-type':'application/json'},
     payload:JSON.stringify({imageDataUrl:validWebp()})});
   assert.equal(started.statusCode,202);
   assert.equal(started.json().jobId,JOB);
   const result=await app.inject({method:'GET',url:'/api/shops/'+SHOP+'/document-ai/jobs/'+JOB});
   assert.equal(result.statusCode,200);
   assert.equal(result.json().authoritative,false);
   assert.equal(result.json().reviewRequired,true);
   assert.deepEqual(result.json().suggestions,{productName:'Test Product',unitPrice:'150.00'});
   assert.equal(result.headers['cache-control'],'private, no-store');
   assert.equal(calls.length,2);
   assert.equal(calls[0].tenant,SHOP);
   assert.equal(calls[0].actor,ACTOR);
   assert.equal(calls[0].authorization,'Bearer '+TOKEN);
   assert.equal(calls[0].redirect,'manual');
   assert.equal(calls[1].redirect,'manual');
 }finally{globalThis.fetch=old;await app.close();}
}));

test('OCR form mapping recognizes Bangla digits and labelled fields only',()=>{
 const draft=extractDocumentCandidates('Product: Notebook\nSKU: NB-001\nUnit Price: ১,২৫০.৫০\nQuantity: ২',
  {},['name','sku','price','quantity']);
 assert.deepEqual(draft,{name:'Notebook',sku:'NB-001',price:'1250.50',quantity:'2'});
 assert.deepEqual(extractDocumentCandidates('1234 5555 1000',{},['amount','sku']),{});
});

test('Server amount and labelled amount agree after normalization',()=>{
  assert.deepEqual(extractDocumentCandidates('Amount: BDT ৭৫,০০০.০০',{amount:'75000.00'},['amount']),{amount:'75000.00'});
  assert.deepEqual(extractDocumentCandidates('Amount: BDT ৫০০.০০',{amount:'800.00'},['amount']),{});
});
test('Ambiguous money candidates must not be applied',()=>{
 assert.deepEqual(extractDocumentCandidates('Amount: 500\nAmount: 800',{},['amount']),{});
});

test('OCR upstream redirect responses fail closed on creation and polling',()=>withEnv(async()=>{
 const old=globalThis.fetch;
 const calls:string[]=[];
 globalThis.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{
   calls.push(String(input));
   assert.equal(init?.redirect,'manual');
   return new Response(null,{status:init?.method==='POST'?307:302,
      headers:{location:'https://example.invalid/redirect-denied'}});
 }) as typeof fetch;
 const app=newApp();
 try{
   const started=await app.inject({method:'POST',url:'/api/shops/'+SHOP+'/document-ai/jobs',
     headers:{'content-type':'application/json'},payload:JSON.stringify({imageDataUrl:validWebp()})});
   const poll=await app.inject({method:'GET',url:'/api/shops/'+SHOP+'/document-ai/jobs/'+JOB});
   for(const response of [started,poll]){
     assert.equal(response.statusCode,503);
     assert.equal(response.json().code,'OCR_UNAVAILABLE');
     assert.equal(response.headers['cache-control'],'private, no-store');
   }
   assert.deepEqual(calls,['http://127.0.0.1:8798/v1/jobs','http://127.0.0.1:8798/v1/jobs/'+JOB]);
 }finally{globalThis.fetch=old;await app.close();}
}));
