import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHmac} from 'node:crypto';
import {
  verifyG11MetaWebhookSignature,verifyG11ConfiguredSmsWebhook,
  assertG11WebhookBinding,checkG11ProviderActivation
} from '../shared/g11-provider-webhooks.js';

test('Official Meta body HMAC verifies without trusting parsed JSON',()=>{
  const rawBody=Buffer.from('{"entry":[{"id":"official"}]}');
  const metaAppSecret='X'.repeat(48);
  const signatureHeader='sha256='+createHmac('sha256',metaAppSecret).update(rawBody).digest('hex');
  const valid={rawBody,metaAppSecret,signatureHeader};
  assert.equal(verifyG11MetaWebhookSignature(valid),true);
  assert.equal(verifyG11MetaWebhookSignature({...valid,rawBody:Buffer.from('tampered')}),false);
  assert.equal(verifyG11MetaWebhookSignature({...valid,metaAppSecret:undefined}),false);
  assert.equal(verifyG11MetaWebhookSignature({...valid,signatureHeader:'sha256=123'}),false);
});
test('Approved SMS HMAC protocol requires fresh signed raw bytes',()=>{
  const rawBody=Buffer.from('DELIVERED'),timestamp='1794576000',secret='Y'.repeat(48);
  const signature='sha256='+createHmac('sha256',secret).update(timestamp).update('.')
    .update(rawBody).digest('hex');
  const valid={rawBody,timestamp,secret,signature,nowEpochSeconds:1794576050};
  assert.equal(verifyG11ConfiguredSmsWebhook(valid),true);
  assert.equal(verifyG11ConfiguredSmsWebhook({...valid,nowEpochSeconds:1794580000}),false);
  assert.equal(verifyG11ConfiguredSmsWebhook({...valid,rawBody:Buffer.from('FAIL')}),false);
  assert.equal(verifyG11ConfiguredSmsWebhook({...valid,secret:undefined}),false);
  assert.equal(verifyG11ConfiguredSmsWebhook({...valid,timestamp:'abc'}),false);
});
test('Signed webhook from a different shop/provider/message is rejected',()=>{
  const event={shopId:'s1',providerAccountId:'whatsapp-1',
    providerMessageId:'wamid.valid1234',eventId:'event-123456',
    status:'DELIVERED' as const};
  const expected={shopId:'s1',providerAccountId:'whatsapp-1',
    providerMessageId:'wamid.valid1234'};
  assert.doesNotThrow(()=>assertG11WebhookBinding(event,expected));
  assert.throws(()=>assertG11WebhookBinding({...event,shopId:'s2'},expected));
  assert.throws(()=>assertG11WebhookBinding({...event,providerAccountId:'another'},expected));
  assert.throws(()=>assertG11WebhookBinding({...event,providerMessageId:'different'},expected));
});
test('No provider configuration can open send switch by itself',()=>{
  const ready={operatorApproved:true,verifiedTemplate:true,
    verifiedConsentTransport:true,dedicatedWriterReady:true,
    officialTokenConfigured:true,providerAccountBound:true,sendKillSwitch:false};
  assert.equal(checkG11ProviderActivation(ready).enabled,true);
  for(const k of ['operatorApproved','verifiedTemplate','verifiedConsentTransport',
    'dedicatedWriterReady','officialTokenConfigured','providerAccountBound'] as const){
    assert.equal(checkG11ProviderActivation({...ready,[k]:false}).enabled,false);
  }
  assert.equal(checkG11ProviderActivation({...ready,sendKillSwitch:true}).enabled,false);
});
