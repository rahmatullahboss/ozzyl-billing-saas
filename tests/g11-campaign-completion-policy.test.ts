import assert from 'node:assert/strict';
import {test} from 'node:test';
import {g11CheckDispatchPolicy} from '../shared/g11-dispatch-policy.js';
import {sendG11OfficialWhatsApp,g11OfficialMetaAccountBound,
  g11OfficialMetaReady,g11OfficialSmsOrEmailDisabled} from
  '../src/g11-official-provider-adapters.js';

const shop='11111111-1111-4111-8111-111111111111';
const other='22222222-2222-4222-8222-222222222222';
const phoneId='123456789101112';
const validPolicy={enabled:true,sendStartMinute:540,sendEndMinute:1200,
  maxAttemptsPerMinute:5,dailyBudgetMinor:'1000'};
const at=(utc:string)=>new Date(utc);
const decide=(over:Record<string,unknown>={})=>g11CheckDispatchPolicy({
  policy:validPolicy,now:at('2026-11-15T05:00:00Z'),
  attemptsLastMinute:1,reservedTodayMinor:'300',nextReservationMinor:'100',...over
});
test('G11 shop policy starts OFF even with a due queue',()=>{
  assert.equal(decide({policy:{...validPolicy,enabled:false}}).reason,'PAUSED');
});
test('Dhaka quiet hours enforce opening inclusive and closing exclusive',()=>{
  assert.equal(decide({now:at('2026-11-15T02:59:59Z')}).reason,'QUIET_HOURS');
  assert.equal(decide({now:at('2026-11-15T03:00:00Z')}).reason,'OK');
  assert.equal(decide({now:at('2026-11-15T14:00:00Z')}).reason,'QUIET_HOURS');
});
test('G11 shop rate is bounded across all channels',()=>{
  assert.equal(decide({attemptsLastMinute:4}).allowed,true);
  assert.equal(decide({attemptsLastMinute:5}).reason,'RATE_LIMIT');
});
test('Exact poisha daily budget excludes the next job without float rounding',()=>{
  assert.equal(decide({reservedTodayMinor:'900',nextReservationMinor:'100'}).allowed,true);
  assert.equal(decide({reservedTodayMinor:'901',nextReservationMinor:'100'}).reason,'DAILY_BUDGET');
  assert.equal(decide({reservedTodayMinor:'1000',nextReservationMinor:'0'}).allowed,true);
});
test('Fail closed on invalid rate, unsafe monetary values or corrupt windows',()=>{
  for(const value of ['1.25','-1','01','9007199254740992'])
    assert.throws(()=>decide({reservedTodayMinor:value}),/POLICY_INVALID/);
  assert.throws(()=>decide({attemptsLastMinute:-1}),/POLICY_INVALID/);
  assert.throws(()=>decide({policy:{...validPolicy,sendStartMinute:1200}}),/POLICY_INVALID/);
});
test('Official provider gate ignores a historical phone and requires explicit bindings',()=>{
  const env={NODE_ENV:'production',G11_REAL_MARKETING_SEND:'true',
    G11_WHATSAPP_ACCESS_TOKEN:'t'.repeat(40),
    G11_WHATSAPP_APP_SECRET:'s'.repeat(40)};
  assert.equal(g11OfficialMetaReady(env),true);
  assert.equal(g11OfficialMetaReady({...env,G11_REAL_MARKETING_SEND:'false'}),false);
  const binding=JSON.stringify([{shopId:shop,phoneNumberId:phoneId}]);
  assert.equal(g11OfficialMetaAccountBound(shop,phoneId,binding),true);
  assert.equal(g11OfficialMetaAccountBound(other,phoneId,binding),false);
  assert.equal(g11OfficialMetaAccountBound(shop,phoneId,'[]'),false);
  assert.equal(g11OfficialMetaAccountBound(shop,phoneId,JSON.stringify([
    {shopId:shop,phoneNumberId:phoneId},{shopId:shop,phoneNumberId:phoneId}
  ])),false);
  assert.equal(g11OfficialSmsOrEmailDisabled().kind,'DEFINITIVE_REJECTED');
});
test('Mocked Meta official adapter: template receipt only, no real network',async()=>{
  const env={NODE_ENV:'production',G11_REAL_MARKETING_SEND:'true',
    G11_WHATSAPP_ACCESS_TOKEN:'t'.repeat(40),
    G11_WHATSAPP_APP_SECRET:'s'.repeat(40),
    G11_WHATSAPP_ACCOUNT_BINDINGS:JSON.stringify([{shopId:shop,phoneNumberId:phoneId}])};
  const req={shopId:shop,accountId:phoneId,recipientPhone:'+8801712345678',
    deliveryKey:'SYNTHETIC_DELIVERY_123',locale:'bn' as const,templateName:'offer_2026'};
  let count=0;
  const fakeFetch:typeof fetch=async (url,init)=>{
    count++;
    assert.equal(url,'https://graph.facebook.com/v26.0/'+phoneId+'/messages');
    const json=JSON.parse(String(init?.body)) as {
      messaging_product:string;to:string;type:string;template:{name:string};
      biz_opaque_callback_data:string
    };
    assert.equal(json.messaging_product,'whatsapp');
    assert.equal(json.type,'template');
    assert.equal(json.to,'8801712345678');
    assert.equal(json.template.name,'offer_2026');
    assert.equal(json.biz_opaque_callback_data,req.deliveryKey);
    return new Response(JSON.stringify({messages:[{id:'wamid.MOCK_PROVIDER_123456789'}]}),
      {status:200});
  };
  const ok=await sendG11OfficialWhatsApp(req,env,fakeFetch);
  assert.equal(ok.kind,'ACCEPTED');assert.equal(count,1);
  const denied=await sendG11OfficialWhatsApp({...req,shopId:other},env,fakeFetch);
  assert.equal(denied.kind,'DEFINITIVE_REJECTED');assert.equal(count,1);
  const off=await sendG11OfficialWhatsApp(req,{
    ...env,G11_REAL_MARKETING_SEND:'false'},fakeFetch);
  assert.equal(off.kind,'UNKNOWN_ACCEPTANCE');assert.equal(count,1);
});
test('Meta transport retry/replay semantics never auto retry uncertain acceptance',async()=>{
  const env={NODE_ENV:'production',G11_REAL_MARKETING_SEND:'true',
    G11_WHATSAPP_ACCESS_TOKEN:'t'.repeat(40),
    G11_WHATSAPP_APP_SECRET:'s'.repeat(40),
    G11_WHATSAPP_ACCOUNT_BINDINGS:JSON.stringify([{shopId:shop,phoneNumberId:phoneId}])};
  const req={shopId:shop,accountId:phoneId,recipientPhone:'+8801712345678',
    deliveryKey:'SYNTHETIC_DELIVERY_123',locale:'en' as const,templateName:'offer_2026'};
  const retry=await sendG11OfficialWhatsApp(req,env,
    async()=>new Response('',{status:429}));
  assert.deepEqual(retry,{kind:'RETRYABLE_REJECTED',code:'HTTP_429'});
  const ambiguous=await sendG11OfficialWhatsApp(req,env,
    async()=>new Response('',{status:408}));
  assert.deepEqual(ambiguous,{kind:'UNKNOWN_ACCEPTANCE',code:'HTTP_408_AMBIGUOUS'});
  const unknown=await sendG11OfficialWhatsApp(req,env,
    async()=>{throw Error('timeout with possibly accepted request');});
  assert.deepEqual(unknown,{kind:'UNKNOWN_ACCEPTANCE',code:'NETWORK_UNKNOWN'});
  const bad=await sendG11OfficialWhatsApp(req,env,
    async()=>new Response('',{status:403}));
  assert.deepEqual(bad,{kind:'DEFINITIVE_REJECTED',code:'HTTP_403'});
});
