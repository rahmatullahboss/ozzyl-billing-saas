import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nativeApiUrl,nativeJsonApiFetch,nativeLaunchPath,NATIVE_BILLING_API_ORIGIN} from '../web/native-api-bridge.js';
const local='https://localhost';
test('Android starts on login without changing public website and token/deep-link routes',()=>{
  assert.equal(nativeLaunchPath('/', '', true),'/login');
  assert.equal(nativeLaunchPath('/index.html', '', true),'/login');
  assert.equal(nativeLaunchPath('/', '', false),null);
  assert.equal(nativeLaunchPath('/', '#verify=token', true),null);
  assert.equal(nativeLaunchPath('/login','',true),null);
  assert.equal(nativeLaunchPath('/app/billing','',true),null);
});

test('native API bridge only targets the pinned Ozzyl HTTPS origin',()=>{
  assert.equal(nativeApiUrl('/api/ready',local),NATIVE_BILLING_API_ORIGIN+'/api/ready');
  assert.equal(nativeApiUrl('/api/shops/a?search=rice',local),NATIVE_BILLING_API_ORIGIN+'/api/shops/a?search=rice');
  for(const input of ['//evil.example/api/shops','https://evil.example/api/auth','/api/../auth','/products',
    '/api/\\evil','/api/%2e%2e/outside']){
    assert.equal(nativeApiUrl(input,local),null,input);
  }
});

test('native API transport carries shop scope and idempotency, never leaks Set-Cookie to JS',async()=>{
  let actual:any;
  const res=await nativeJsonApiFetch('/api/shops/shop-1/bills',{method:'POST',
    headers:{'content-type':'application/json','x-ozzyl-client':'1','idempotency-key':'unique-key'},
    body:JSON.stringify({lines:[]})},local,async options=>{
    actual=options;
    return {status:201,data:'{"ok":true}',headers:{'content-type':'application/json; charset=utf-8','set-cookie':'ozzyl_session=secret'}};
  });
  assert.equal(actual.url,NATIVE_BILLING_API_ORIGIN+'/api/shops/shop-1/bills');
  assert.equal(actual.method,'POST');
  assert.equal(actual.headers['idempotency-key'],'unique-key');
  assert.equal(actual.headers['x-ozzyl-client'],'1');
  assert.deepEqual(await res.json(),{ok:true});
  assert.equal(res.status,201);
  assert.equal(res.headers.get('set-cookie'),null);
});

test('native API refuses binary downloads and non-JSON uploads',async()=>{
  await assert.rejects(nativeJsonApiFetch('/api/export',{method:'GET'},local,
    async()=>({status:200,data:'raw',headers:{'content-type':'application/pdf'}})),/binary download/);
  await assert.rejects(nativeJsonApiFetch('/api/upload',{method:'POST',body:new FormData()},local,
    async()=>{throw Error('must not be called');}),/JSON\/text bodies only/);
});

test('native API cancellation does not automatically replay financial writes',async()=>{
  const ctl=new AbortController();ctl.abort();
  let calls=0;
  await assert.rejects(nativeJsonApiFetch('/api/shops/a/bills',{method:'POST',signal:ctl.signal},local,
    async()=>{calls++;return {status:200,data:'{}',headers:{'content-type':'application/json'}};}),/aborted/);
  assert.equal(calls,0);
});

test('native API supports empty 204 response without invalid Response constructor',async()=>{
  const r=await nativeJsonApiFetch('/api/logout',{method:'DELETE'},local,
    async()=>({status:204,data:'',headers:{'content-type':'application/json'}}));
  assert.equal(r.status,204);
  assert.equal(await r.text(),'');
});
