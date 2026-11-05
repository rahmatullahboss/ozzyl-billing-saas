import {test} from 'node:test';
import assert from 'node:assert/strict';

test('Resend mail provider uses mock API with idempotency and no outbound network',async()=>{
  process.env.EMAIL_PROVIDER='resend';
  process.env.RESEND_API_KEY=['re','synthetic','qa'].join('_');
  process.env.RESEND_FROM='Ozzyl QA <no-reply@ozzyl.com>';
  const originalFetch=globalThis.fetch;
  const calls:{uri:string;headers:Headers;payload:Record<string,unknown>}[]=[];
  globalThis.fetch=async(input,init)=>{
    const uri=typeof input==='string'?input:input instanceof URL?input.href:input.url;
    const headers=new Headers(init?.headers);
    const payload=JSON.parse(String(init?.body||'{}')) as Record<string,unknown>;
    calls.push({uri,headers,payload});
    return new Response(JSON.stringify({id:'mock_email_id'}),{
      status:200,headers:{'content-type':'application/json'}
    });
  };
  try{
    const {sendIdentityMail}=await import('../src/mail.js');
    await sendIdentityMail('synthetic@example.invalid','A'.repeat(43),'verify');
    assert.equal(calls.length,1);
    assert.equal(calls[0].uri,'https://api.resend.com/emails');
    assert.equal(calls[0].payload.from,'Ozzyl QA <no-reply@ozzyl.com>');
    assert.deepEqual(calls[0].payload.to,['synthetic@example.invalid']);
    assert.match(String(calls[0].payload.text),/#verify=/);
    assert.match(String(calls[0].headers.get('idempotency-key')),/^[a-f0-9]{64}$/);
    assert.equal(calls[0].headers.get('authorization'),'Bearer '+process.env.RESEND_API_KEY);
  }finally{
    globalThis.fetch=originalFetch;
    delete process.env.EMAIL_PROVIDER;
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_FROM;
  }
});
