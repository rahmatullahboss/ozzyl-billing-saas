import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fetchMedexCandidates,parseMedexSearchHtml,medexFallbackEnabled} from '../src/pharmacy/medex-adapter.js';

const html='<div class="search-result-title"><a href="/brands/1">Calmed 500 mg (Tablet)</a></div><p><i>(Paracetamol)</i> is manufactured by Example Pharma</p>'+
 '<div class="search-result-title"><a>Calmed 500 mg (Tablet)</a></div><p><i>(Paracetamol)</i> is manufactured by Example Pharma</p>'+
 '<div class="search-result-title"><a>Broken (Tablet)</a></div><p><i>(Unknown)</i> by Other Pharma</p>';
test('HMS-compatible MedEx metadata parsing is bounded and rejects incomplete identities',()=>{
 const found=parseMedexSearchHtml(html);
 assert.equal(found.length,1);
 assert.deepEqual([found[0].brandName,found[0].genericName,found[0].strength,found[0].dosageForm,found[0].manufacturer],
 ['Calmed','Paracetamol','500mg','Tablet','Example Pharma']);
 assert.match(found[0].sourceKey,/^[a-f0-9]{64}$/);
});
test('licensed external lookup defaults disabled and never fetches with flag OFF',async()=>{
 const previous=process.env.OZZYL_MEDEX_FALLBACK_ALLOWED;
 delete process.env.OZZYL_MEDEX_FALLBACK_ALLOWED;
 try{
  assert.equal(medexFallbackEnabled(),false);
  const out=await fetchMedexCandidates('Calmed',(()=>{throw Error('should not call third-party')}) as typeof fetch);
  assert.deepEqual(out,[]);
 }finally{
  if(previous===undefined)delete process.env.OZZYL_MEDEX_FALLBACK_ALLOWED;
  else process.env.OZZYL_MEDEX_FALLBACK_ALLOWED=previous;
 }
});
test('licensed adapter uses fixed HTTPS MedEx host, no caller-controlled URL or redirect',async()=>{
 const previous=process.env.OZZYL_MEDEX_FALLBACK_ALLOWED;process.env.OZZYL_MEDEX_FALLBACK_ALLOWED='true';
 let uri='',called=0;
 try{
  const fake:typeof fetch=async(input,init)=>{uri=String(input);called++;
   assert.equal(init?.redirect,'error');return new Response(html,{status:200,headers:{'content-type':'text/html'}});
  };
  const found=await fetchMedexCandidates('Calmed',fake);
  assert.equal(found.length,1);assert.equal(new URL(uri).hostname,'medex.com.bd');
  assert.equal(new URL(uri).searchParams.get('search'),'Calmed');
  const repeat=await fetchMedexCandidates('Calmed',fake);
  assert.equal(repeat.length,1);assert.equal(called,1,'local 5min cache prevents repeated source calls');
 }finally{
  if(previous===undefined)delete process.env.OZZYL_MEDEX_FALLBACK_ALLOWED;
  else process.env.OZZYL_MEDEX_FALLBACK_ALLOWED=previous;
 }
});

test('unavailable HTTP or wrong content type is not a successful empty medicine search',async()=>{
 const previous=process.env.OZZYL_MEDEX_FALLBACK_ALLOWED;
 process.env.OZZYL_MEDEX_FALLBACK_ALLOWED='true';
 try{
  const outage:typeof fetch=async()=>new Response('Unavailable',{status:503,headers:{'content-type':'text/html'}});
  const wrongType:typeof fetch=async()=>new Response('{}',{status:200,headers:{'content-type':'application/json'}});
  await assert.rejects(fetchMedexCandidates('OutageExample',outage),/source unavailable/);
  await assert.rejects(fetchMedexCandidates('WrongTypeExample',wrongType),/source unavailable/);
  const empty:typeof fetch=async()=>new Response('<html></html>',{status:200,headers:{'content-type':'text/html'}});
  assert.deepEqual(await fetchMedexCandidates('EmptyExample',empty),[]);
 }finally{
  if(previous===undefined)delete process.env.OZZYL_MEDEX_FALLBACK_ALLOWED;
  else process.env.OZZYL_MEDEX_FALLBACK_ALLOWED=previous;
 }
});
