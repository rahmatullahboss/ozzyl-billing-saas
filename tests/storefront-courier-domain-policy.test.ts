import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {sealCourierKeys,openCourierKeys,encodeTaka,steadfastPhone,steadfastTrackingLink} from '../src/storefront-courier.js';
import {normalizedStorefrontHostname,canonicalHost} from '../src/storefront-custom-domains.js';
import {customHostAllowsMutation,storefrontPath} from '../src/storefront-host-guard.js';

test('courier amounts preserve exact Bangladesh poisha, with no floating point rounding',()=>{
  assert.equal(encodeTaka(3198),'31.98');
  assert.equal(encodeTaka(101),'1.01');
  assert.equal(encodeTaka(100),'1.00');
  assert.equal(encodeTaka(0),'0.00');
  assert.throws(()=>encodeTaka(1.5));
  assert.throws(()=>encodeTaka(-1));
  assert.throws(()=>encodeTaka(Number.MAX_SAFE_INTEGER));
});
test('Steadfast phone and tracking URL are validated without leaking arbitrary URL',()=>{
  assert.equal(steadfastPhone('+8801712345678'),'01712345678');
  assert.equal(steadfastPhone('01712345678'),'01712345678');
  assert.throws(()=>steadfastPhone('javascript:alert(1)'));
  assert.equal(steadfastTrackingLink('ABC_123'),'https://steadfast.com.bd/t/ABC_123');
  assert.equal(steadfastTrackingLink('not valid'),null);
});
test('shop AES-256-GCM envelope is tenant-bound, authenticated and not plaintext',()=>{
  const before=process.env.OZZYL_COURIER_CREDENTIAL_KEY_B64;
  const shopA=randomUUID(),shopB=randomUUID();
  process.env.OZZYL_COURIER_CREDENTIAL_KEY_B64=randomBytes(32).toString('base64');
  try{
    const payload={apiKey:'demo-api-not-live',secretKey:'demo-secret-not-live'};
    const encrypted=sealCourierKeys(shopA,payload);
    assert.ok(encrypted.startsWith('v1.'));
    assert.ok(!encrypted.includes(payload.apiKey));
    assert.deepEqual(openCourierKeys(shopA,encrypted),payload);
    assert.throws(()=>openCourierKeys(shopB,encrypted));
    const split=encrypted.split('.');
    split[2]=split[2].replace(/^./,split[2].startsWith('A')?'B':'A');
    assert.throws(()=>openCourierKeys(shopA,split.join('.')));
  }finally{
    if(before===undefined)delete process.env.OZZYL_COURIER_CREDENTIAL_KEY_B64;
    else process.env.OZZYL_COURIER_CREDENTIAL_KEY_B64=before;
  }
});
test('domain must be public DNS subdomain; never protocol, port, IP or Ozzyl reserved hostname',()=>{
  assert.equal(normalizedStorefrontHostname('Shop.Example.Com'),'shop.example.com');
  for(const name of ['https://shop.example.com','shop.example.com:443','example.com','billing.ozzyl.com',
    'x.ozzyl.com','*.example.com','localhost','127.0.0.1','shop.test.local',
    'evil.com/path','a..example.com']){
    assert.throws(()=>normalizedStorefrontHostname(name),name);
  }
  assert.equal(canonicalHost('Shop.Example.com:443'),'shop.example.com');
  assert.equal(canonicalHost('shop.example.com,attacker.example.com'),null);
  assert.equal(canonicalHost('user@shop.example.com'),null);
});
test('custom hosts allow ONLY same-slug public checkout mutation',()=>{
  assert.equal(storefrontPath('/api/storefront/safe/orders?ref=x'),'/api/storefront/safe/orders');
  assert.equal(customHostAllowsMutation('/api/storefront/safe/orders','POST','safe'),true);
  assert.equal(customHostAllowsMutation('/api/storefront/other/orders','POST','safe'),false);
  assert.equal(customHostAllowsMutation('/api/storefront/safe/orders','PATCH','safe'),false);
  assert.equal(customHostAllowsMutation('/api/shops/id/invoices','POST','safe'),false);
});
