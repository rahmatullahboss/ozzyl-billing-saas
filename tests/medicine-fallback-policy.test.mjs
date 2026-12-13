import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveMedicineFallback} from '../src/pharmacy/medicine-fallback-policy.mjs';
const base={localCount:0,requested:true,allowed:true,query:'Example',fetchCandidates:async()=>{throw Error('unexpected external request')}};
test('a local hit always wins even when external lookup was requested',async()=>{
 assert.deepEqual(await resolveMedicineFallback({...base,localCount:1}),{externalCandidates:[],fallbackStatus:'not_needed'});
});
test('unapproved external lookup is disabled even after explicit request',async()=>{
 assert.deepEqual(await resolveMedicineFallback({...base,allowed:false}),{externalCandidates:[],fallbackStatus:'disabled'});
});
test('typing a local miss never sends an external query without a click',async()=>{
 assert.deepEqual(await resolveMedicineFallback({...base,requested:false}),{externalCandidates:[],fallbackStatus:'available'});
});
test('one explicit authorized miss calls the existing adapter once',async()=>{
 let calls=0;const candidate={source:'MEDEX',brandName:'Example'};
 const r=await resolveMedicineFallback({...base,fetchCandidates:async q=>{calls++;assert.equal(q,'Example');return [candidate];}});
 assert.equal(calls,1);assert.deepEqual(r,{externalCandidates:[candidate],fallbackStatus:'searched'});
});
test('source failure is distinct from a successful empty lookup',async()=>{
 assert.deepEqual(await resolveMedicineFallback(base),{externalCandidates:[],fallbackStatus:'unavailable'});
 assert.deepEqual(await resolveMedicineFallback({...base,fetchCandidates:async()=>[]}),{externalCandidates:[],fallbackStatus:'searched'});
});
