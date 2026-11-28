import test from 'node:test';
import assert from 'node:assert/strict';
import {persistWarrantyExchangeBeforePost} from '../web/warranty-exchange-pending.js';
const claim='11111111-1111-4111-8111-111111111111';
const key='e17b4dba-b3bd-44b6-a121-949b51540495';
const pointerKey='ozzyl:warranty-exchange:shop-1';
const pointer={claimId:claim,key};
const storage=()=>{
 const data=new Map<string,string>();
 return {
  data,
  getItem:(k:string)=>data.get(k)??null,
  setItem:(k:string,v:string)=>{data.set(k,v);}
 };
};
test('persist exact claim+idempotency key and read it back before allowing POST',()=>{
 const s=storage();
 assert.deepEqual(persistWarrantyExchangeBeforePost(s,pointerKey,pointer),pointer);
 assert.deepEqual(JSON.parse(s.data.get(pointerKey)!),pointer);
 assert.throws(()=>persistWarrantyExchangeBeforePost(s,pointerKey,{claimId:claim,key:'98242413-dbee-43de-ab63-23a8952f72d4'}),/PREVIOUS_OUTCOME_UNRESOLVED/);
 assert.deepEqual(JSON.parse(s.data.get(pointerKey)!),pointer);
});
test('storage write exception or silently ignored writes reject POST',()=>{
 const blocked={getItem:()=>null,setItem:()=>{throw Error('QuotaExceededError')}};
 assert.throws(()=>persistWarrantyExchangeBeforePost(blocked,pointerKey,pointer),/RECOVERY_STORAGE_UNAVAILABLE/);
 const noop={getItem:()=>null,setItem:()=>{}};
 assert.throws(()=>persistWarrantyExchangeBeforePost(noop,pointerKey,pointer),/RECOVERY_STORAGE_UNAVAILABLE/);
});
test('storage read denial and malformed old pointer reject, never overwrite an unknown prior outcome',()=>{
 assert.throws(()=>persistWarrantyExchangeBeforePost({getItem:()=>{throw Error('SecurityError')},setItem:()=>{}},pointerKey,pointer),/RECOVERY_STORAGE_UNAVAILABLE/);
 const s=storage();s.data.set(pointerKey,'{broken');
 assert.throws(()=>persistWarrantyExchangeBeforePost(s,pointerKey,pointer),/PREVIOUS_OUTCOME_UNRESOLVED/);
 assert.equal(s.data.get(pointerKey),'{broken');
});
test('invalid claim or key cannot be stored',()=>{
 const s=storage();
 assert.throws(()=>persistWarrantyExchangeBeforePost(s,pointerKey,{...pointer,key:'not-safe'}),/RECOVERY_POINTER_INVALID/);
 assert.throws(()=>persistWarrantyExchangeBeforePost(s,pointerKey,{...pointer,claimId:'invalid'}),/RECOVERY_POINTER_INVALID/);
 assert.equal(s.data.size,0);
});
