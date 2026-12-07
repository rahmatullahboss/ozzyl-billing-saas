import test from 'node:test';
import assert from 'node:assert/strict';
import type {ControlTx} from '../src/dealer/dealer-repository.js';
import {configuredCommissionPublishInput,configuredCommissionPreviewInput} from '../src/dealer/configured-commission-schema.js';
import {readConfiguredCommissionSettings,publishConfiguredCommissionSettings,previewStoredCommissionSettings} from '../src/dealer/configured-commission-repository.js';
import {dealerAdminRequest} from '../web/platform-dealers/dealer-admin-api.js';
const partnerId='33333333-3333-4333-8333-333333333333';
const identity={actorId:'11111111-1111-4111-8111-111111111111',tokenHash:'a'.repeat(64)};
const rules=[{policyId:'global',rounding:'HALF_UP',terms:{mode:'PERCENT',rateBps:5000}},{policyId:'partner',partnerId,rounding:'HALF_UP',terms:{mode:'PERCENT',rateBps:1250}}];
const input=configuredCommissionPublishInput.parse({expectedVersion:0,effectiveFromMs:1000,requestKey:'commission_request_123',reason:'Synthetic policy only',rules});
const preview=configuredCommissionPreviewInput.parse({partnerId,groupIds:[],planId:'business',event:'RENEWAL',settledAtMs:1000,eligibleMinor:'149900'});
const mock=(handler:(sql:string,args:unknown[])=>unknown[])=>({query:async(sql:string,args:unknown[])=>({rows:handler(sql,args)})}) as unknown as ControlTx;

test('strict settings contract rejects forged identity, invalid rates and unknown fields',()=>{
 for(const bad of [{...input,actorId:identity.actorId},{...input,earningPosted:true},{...input,rules:[{...rules[0],terms:{mode:'PERCENT',rateBps:10001}}]},{...input,rules:[{...rules[0],terms:{mode:'FIXED',fixedMinor:'-1'}}]}]){
  assert.equal(configuredCommissionPublishInput.safeParse(bad).success,false);
 }
 assert.equal(configuredCommissionPreviewInput.safeParse({...preview,payoutAuthorized:true}).success,false);
});
test('current and scheduled head read in one statement with server identity',async()=>{
 const tx=mock((sql,args)=>{assert.match(sql,/dealer_read_commission_policy_set/);assert.deepEqual(args,[identity.actorId,identity.tokenHash,900,Number.MAX_SAFE_INTEGER]);return [{active:null,head:{version:'1',effective_from_ms:'1000',rules}}];});
 const result=await readConfiguredCommissionSettings(tx,identity,900);
 assert.equal(result.active,null);assert.equal(result.head?.version,1);assert.equal(result.earningPosted,false);
});
test('publish forwards exact version, effective time, policy and request key; validates response',async()=>{
 const tx=mock((sql,args)=>{assert.match(sql,/dealer_publish_commission_policy_set/);assert.deepEqual(args,[identity.actorId,identity.tokenHash,0,1000,input.requestKey,input.reason,JSON.stringify(input.rules)]);return [{version:'1'}];});
 const result=await publishConfiguredCommissionSettings(tx,identity,input);assert.equal(result.version,1);assert.equal(result.payoutAuthorized,false);
 await assert.rejects(publishConfiguredCommissionSettings(mock(()=>[{version:'2'}]),identity,input),/INVALID_COMMISSION_PUBLISH_READBACK/);
});
test('stored version resolves exact partner override with no financial posting',async()=>{
 const result=await previewStoredCommissionSettings(mock((sql,args)=>{assert.match(sql,/dealer_read_commission_policy_set/);assert.deepEqual(args,[identity.actorId,identity.tokenHash,1000]);return [{version:'1',effective_from_ms:'1000',rules}];}),identity,preview);
 assert.equal(result.status,'PREVIEW');if(result.status==='PREVIEW'){assert.equal(result.commissionMinor,'18738');assert.equal(result.snapshot.policyId,'partner');}
 assert.equal(result.collectionVerified,false);assert.equal(result.payoutAuthorized,false);
 assert.equal((await previewStoredCommissionSettings(mock(()=>[]),identity,preview)).status,'UNCONFIGURED');
});
test('invalid database readback never becomes a usable setting',async()=>{
 await assert.rejects(readConfiguredCommissionSettings(mock(()=>[{active:{version:'0',effective_from_ms:'1000',rules},head:null}]),identity,1000),/INVALID_COMMISSION_POLICY_VERSION/);
 await assert.rejects(previewStoredCommissionSettings(mock(()=>[{version:'1',effective_from_ms:'1000',rules:[{...rules[0],terms:{mode:'PERCENT',rateBps:10001}}]}]),identity,preview));
});
test('browser client uses same-origin no-store and exact path allowlist',async()=>{
 const original=globalThis.fetch;let calls=0;
 globalThis.fetch=async(url,init)=>{calls++;assert.equal(String(url),'/api/platform/dealer-commission-settings/preview');assert.equal(init?.credentials,'same-origin');assert.equal(init?.cache,'no-store');assert.equal(new Headers(init?.headers).get('x-ozzyl-client'),'1');return new Response(JSON.stringify({status:'UNCONFIGURED'}),{status:200});};
 try{
  await dealerAdminRequest('/dealer-commission-settings/preview',{method:'POST',body:JSON.stringify(preview)});
  for(const bad of ['/dealer-commission-settings/preview?actorId=x','/dealer-commission-settings/../dealer-analytics','/dealer-commission-settings/extra'])await assert.rejects(dealerAdminRequest(bad,{method:'POST',body:'{}'}));
  assert.equal(calls,1);
 }finally{globalThis.fetch=original;}
});
