import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {buildApp} from '../src/app.js';
import {parseG11MetaEvents,isG11MetaCSRFExemptUrl} from
  '../src/g11-meta-webhook-routes.js';
import {isG11SmsCSRFExemptUrl} from '../src/g11-sms-webhook-routes.js';

const metaSecret='M'.repeat(48),smsSecret='S'.repeat(48);
const sample=JSON.stringify({object:'whatsapp_business_account',entry:[
  {id:'test_account',changes:[{field:'messages',value:{
    messaging_product:'whatsapp',metadata:{phone_number_id:'unbound_phone_01'},
    messages:[{from:'8801712345501',id:'wamid.TEST_INBOUND_001',
      type:'text',text:{body:'STOP'}}],
    statuses:[{id:'wamid.TEST_STATUS_123',status:'delivered',timestamp:'1794576000'}]
  }}]}]});
test('signed Meta parser supports batched inbound and provider statuses',()=>{
  const parsed=parseG11MetaEvents(Buffer.from(sample));
  assert.equal(parsed.inbound.length,1);
  assert.equal(parsed.statuses.length,1);
  assert.equal(parsed.inbound[0].body,'STOP');
  assert.equal(parsed.statuses[0].status,'delivered');
});
test('browser CSRF bypass is exact and limited to the two signed routes',()=>{
  assert.equal(isG11MetaCSRFExemptUrl('/api/g11/marketing/whatsapp/webhook'),true);
  assert.equal(isG11SmsCSRFExemptUrl('/api/g11/marketing/sms/webhook'),true);
  for(const path of ['/api/shops/1/bills','/api/g11/marketing/whatsapp/webhook/x',
    '/api/g11/marketing/sms/webhook/anything']){
    assert.equal(isG11MetaCSRFExemptUrl(path)||isG11SmsCSRFExemptUrl(path),false);
  }
});
test('real Fastify: signed webhook rejects tampering and unbound account, no SMS fallback',async()=>{
  const prev={
    wa:process.env.G11_WHATSAPP_APP_SECRET,
    binding:process.env.G11_WHATSAPP_ACCOUNT_BINDINGS,
    sms:process.env.G11_SMS_WEBHOOK_SECRET,
    smsProtocol:process.env.G11_SMS_PROVIDER_PROTOCOL,
    smsBinding:process.env.G11_SMS_ACCOUNT_BINDINGS,
    verify:process.env.G11_WHATSAPP_WEBHOOK_VERIFY_TOKEN
  };
  process.env.G11_WHATSAPP_APP_SECRET=metaSecret;
  process.env.G11_WHATSAPP_ACCOUNT_BINDINGS='[]';
  process.env.G11_WHATSAPP_WEBHOOK_VERIFY_TOKEN='V'.repeat(36);
  process.env.G11_SMS_WEBHOOK_SECRET=smsSecret;
  process.env.G11_SMS_PROVIDER_PROTOCOL='HMAC_SHA256_TIMESTAMP_V1';
  process.env.G11_SMS_ACCOUNT_BINDINGS='[]';
  const app=await buildApp();
  try{
    const url='/api/g11/marketing/whatsapp/webhook';
    const raw=Buffer.from(sample);
    const signature='sha256='+createHmac('sha256',metaSecret)
      .update(raw).digest('hex');
    const bad=await app.inject({method:'POST',url,
      headers:{'content-type':'application/json',
        'x-hub-signature-256':'sha256='+'0'.repeat(64)},
      payload:raw});
    assert.equal(bad.statusCode,401);
    const good=await app.inject({method:'POST',url,
      headers:{'content-type':'application/json','x-hub-signature-256':signature},
      payload:raw});
    assert.equal(good.statusCode,403);
    assert.equal(good.json().code,'G11_PROVIDER_ACCOUNT_UNBOUND');
    const challenge='abcd12345';
    const confirm=await app.inject({method:'GET',
      url:url+'?hub.mode=subscribe&hub.verify_token='+('V'.repeat(36))+
        '&hub.challenge='+challenge});
    assert.equal(confirm.statusCode,200);
    assert.equal(confirm.body,challenge);
    const denied=await app.inject({method:'GET',
      url:url+'?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=123'});
    assert.equal(denied.statusCode,403);
    const smsUrl='/api/g11/marketing/sms/webhook';
    const body=Buffer.from(JSON.stringify({accountId:'sms_acct_1',eventId:'event0123456789',
      from:'+8801712345501',text:'STOP',kind:'inbound'}));
    const timestamp=Math.floor(Date.now()/1000).toString();
    const smsSig='sha256='+createHmac('sha256',smsSecret)
      .update(timestamp).update('.').update(body).digest('hex');
    const signedSms=await app.inject({method:'POST',url:smsUrl,
      headers:{'content-type':'application/json','x-g11-signature':smsSig,
        'x-g11-timestamp':timestamp},payload:body});
    assert.equal(signedSms.statusCode,403);
    assert.equal(signedSms.json().code,'G11_SMS_ACCOUNT_UNBOUND');
    const deniedSms=await app.inject({method:'POST',url:smsUrl,
      headers:{'content-type':'application/json','x-g11-signature':'sha256='+'0'.repeat(64),
        'x-g11-timestamp':timestamp},payload:body});
    assert.equal(deniedSms.statusCode,401);
  }finally{
    await app.close();
    for(const [k,v] of Object.entries(prev)){
      const name={wa:'G11_WHATSAPP_APP_SECRET',binding:'G11_WHATSAPP_ACCOUNT_BINDINGS',
        sms:'G11_SMS_WEBHOOK_SECRET',smsProtocol:'G11_SMS_PROVIDER_PROTOCOL',
        smsBinding:'G11_SMS_ACCOUNT_BINDINGS',
        verify:'G11_WHATSAPP_WEBHOOK_VERIFY_TOKEN'}[k as keyof typeof prev];
      if(v===undefined)delete process.env[name];else process.env[name]=v;
    }
  }
});
