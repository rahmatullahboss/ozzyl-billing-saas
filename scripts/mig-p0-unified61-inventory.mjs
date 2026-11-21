/** Exact historical quarantine proof delta. No production enrollment. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {unified59} from './mig-p0-unified59-inventory.mjs';
import {pendingBytes} from './mig-p0-pending-agent-batches.mjs';
const D='401925c2de639310e4c568e23d10f4ea06c40292',F='c4a31271854f2ac35e792a5ca73fe67502fa6ad4',C='d0ff05566201576949f6ecbec3bd5f194d5b4ed2';
const show=(r,p)=>execFileSync('git',['show',r+':'+p],{maxBuffer:20*1024*1024});
export function unified61(){
 const prior=unified59();
 pendingBytes({...prior.appended.at(-1),source:D});
 const delta={source:D,filename:'g16_historical_quarantine_proof_read_UNNUMBERED.sql',sha256:'a95bb2cee14eb37d48333bb6eadd1600ad0a4913afc34c23508b26c11b6f23e7',admitted:false};
 assert.equal(pendingBytes(delta).toString().split('\n').filter(x=>!/^\s*--/.test(x)).join(' ').trim().replace(/\s+/g,' '),'GRANT SELECT(shop_id,stock_movement_id,product_id,physical_base,on_hand_before,on_hand_after) ON public.cogs_stock_events TO ozzyl_g16_executor;');
 const sequence=[...prior.extended,delta];assert.equal(new Set(sequence.map(x=>x.filename)).size,63);
 const fReport='docs/coordination/tasks/AGENT-F-INDEPENDENT-57-CANDIDATE-20261121.md', cReport='docs/coordination/tasks/FIN-P0-G16-AGENT-C-REPORT-PRECISION-UI-20261121.md';
 const f=show(F,fReport).toString(),c=show(C,cReport).toString();
 assert.ok(f.includes(prior.next.slice(0,8))&&f.includes('Full independent adjudication')&&f.includes('HOLD'));
 assert.ok(c.includes('No new migration')&&c.includes('ACTIVE G10'));
 return {decision:'HOLD',source:prior.next,registered:87,D,F,C,sequence,delta,independent:{report:fReport,scope:'57 candidate delta PASS; full adjudication not certified'},finance:{report:cReport,scope:'report precision/UI; no SQL; ACTIVE G10 HOLD'},note:'57 A00 + 4 B/D proposed + G10 pair, derivative QA only; no admission.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(unified61(),null,2));
