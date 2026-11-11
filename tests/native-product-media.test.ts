import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertProductScope,nativeMediaAvailable,webpToBase64} from '../web/native-product-media.js';

const shop='a5b8ccef-ef13-44d0-ac0e-c59feb1ba319';
const product='1a55900c-e9a4-4cdf-9328-ce92ba0728da';
function fakeWebp(length=40){
  const result=new Uint8Array(length);
  result.set(new TextEncoder().encode('RIFF'),0);
  result.set(new TextEncoder().encode('WEBP'),8);
  result[length-1]=255;
  return result;
}
test('Android media bridge is shop- and product-UUID scoped',()=>{
  assert.equal(nativeMediaAvailable(),false);
  assert.doesNotThrow(()=>assertProductScope(shop,product));
  assert.throws(()=>assertProductScope('../admin',product));
  assert.throws(()=>assertProductScope(shop,product+'/image'));
});
test('only bounded WebP binary is accepted for mobile upload',()=>{
  const valid=fakeWebp();
  assert.deepEqual(Buffer.from(webpToBase64(valid),'base64'),Buffer.from(valid));
  for(const candidate of [
    new Uint8Array(5),new Uint8Array(512*1024+1),
    new TextEncoder().encode('GIF89a a photo'),
    (()=>{const b=fakeWebp();b[0]=0;return b;})()
  ])assert.throws(()=>webpToBase64(candidate));
});
test('large valid WebP is converted in chunks without blowing JS call stack',()=>{
  const valid=fakeWebp(512*1024);
  assert.deepEqual(Buffer.from(webpToBase64(valid),'base64'),Buffer.from(valid));
});
