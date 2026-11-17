import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import type {PoolClient} from 'pg';
import {registerPosSmsSignedCallbackRoutes} from '../src/pos-sms-provider-callback-routes.js';
import {createSandboxSmsSignatureVerifier} from '../src/pos-sms-sandbox-signature.js';

const shopId=randomUUID(),other=randomUUID(),jobId=randomUUID();
const account='approved-fake-account',messageId='fake-msg-1234';
const secret='non-production-signature-secret-at-least-32-characters';
const NOW=Date.parse('2026-11-16T06:00:00.000Z');
const previous={node:process.env.NODE_ENV,sandbox:process.env.POS_SMS_SANDBOX};
process.env.NODE_ENV='test';process.env.POS_SMS_SANDBOX='YES';
process.on('exit',()=>{
 if(previous.node===undefined)delete process.env.NODE_ENV;
 else process.env.NODE_ENV=previous.node;
 if(previous.sandbox===undefined)delete process.env.POS_SMS_SANDBOX;
 else process.env.POS_SMS_SANDBOX=previous.sandbox;
});
function setup(){
 const receipts=new Map<string,{payload_digest:string;provider_status:string}>();
 const job={id:jobId,state:'AWAITING_RECEIPT',provider_account_ref:account};
 const settings={enabled:true,language:'en',sender_identity:'QA_ONLY',
   approved_provider_account:account,provider_approved_at:new Date(),
   sender_approved_at:new Date(),shop_authorized_at:new Date(),
   max_per_hour:5,max_per_day:10,monthly_cost_cap_minor:'10000',template_overrides:{}};
 const tx={query:async(sql:string,args:unknown[]=[])=>{
   const rows=(x:unknown[])=>({rowCount:x.length,rows:x});
   if(sql.startsWith('SELECT * FROM pos_sms_settings'))return rows([settings]);
   if(sql.startsWith('SELECT id,state,provider_account_ref'))return rows(
     args[0]===shopId&&args[1]===messageId?[job]:[]);
   if(sql.startsWith('INSERT INTO pos_sms_delivery_receipts')){
     const k=args[2]+':'+args[3];
     if(receipts.has(k))return rows([]);
     receipts.set(String(k),{payload_digest:String(args[4]),provider_status:String(args[5])});
     return rows([{id:randomUUID()}]);
   }
   if(sql.startsWith('SELECT payload_digest,provider_status FROM pos_sms_delivery_receipts')){
     const entry=receipts.get(String(args[1])+':'+String(args[2]));
     return rows(entry?[entry]:[]);
   }
   if(sql.startsWith("UPDATE pos_sms_outbox SET state='DELIVERED'")){
     job.state='DELIVERED';return rows([{}]);
   }
   if(sql.startsWith("UPDATE pos_sms_outbox SET state='FAILED'")){
     job.state='FAILED';return rows([{}]);
   }
   throw Error('Unexpected signed callback SQL: '+sql.slice(0,90));
 }} as unknown as PoolClient;
 const api=Fastify({logger:false});
 const verifier=createSandboxSmsSignatureVerifier(secret,{[account]:shopId},()=>NOW);
 const ready=(async()=>{
   await api.register(rateLimit,{global:false});
   registerPosSmsSignedCallbackRoutes(api,{
     verify:verifier,
     now:()=>NOW,
     dispatchTx:async(shop,fn)=>{
       assert.equal(shop,shopId,'provider account MUST select its trusted shop');
       return fn(tx);
     }
   });
   await api.ready();
 })();
 async function send(payload:object,mode:'correct'|'unsigned'|'tampered'|'stale'='correct'){
   await ready;
   const raw=JSON.stringify(payload);
   const stamp=String(NOW+(mode==='stale'?-600000:0));
   const sig=createHmac('sha256',secret).update(stamp).update('.').update(raw).digest('hex');
   return api.inject({
     method:'POST',url:'/api/pos-sms/provider/callback',payload:raw,
     headers:{'content-type':'application/json',
       'x-pos-sms-sandbox-ts':stamp,
       'x-pos-sms-sandbox-signature':mode==='unsigned'?'':
         mode==='tampered'?'a'.repeat(64):sig}
   });
 }
 return {api,send,receipts,job};
}
test('unsigned and forged provider callbacks cannot confirm delivery',async()=>{
 const f=setup();
 try{
   const p={accountRef:account,messageId,eventId:'a',status:'DELIVERED'};
   for(const mode of ['unsigned','tampered','stale'] as const){
     const r=await f.send(p,mode);
     assert.equal(r.statusCode,401,r.body);
   }
   assert.equal(f.receipts.size,0);
   assert.equal(f.job.state,'AWAITING_RECEIPT');
 }finally{await f.api.close();}
});
test('signed SENT is not delivered; signed DELIVERED is idempotent',async()=>{
 const f=setup();
 try{
   const p={accountRef:account,messageId,eventId:'signed-1',status:'SENT',shopId:other};
   const sent=await f.send(p);
   assert.equal(sent.statusCode,200,sent.body);
   assert.deepEqual(sent.json(),{recorded:true,delivered:false});
   assert.equal(f.job.state,'AWAITING_RECEIPT');
   const delivered={...p,eventId:'signed-2',status:'DELIVERED'};
   const good=await f.send(delivered);
   assert.equal(good.statusCode,200,good.body);
   assert.deepEqual(good.json(),{recorded:true,delivered:true});
   assert.equal(f.job.state,'DELIVERED');
   const duplicate=await f.send(delivered);
   assert.equal(duplicate.statusCode,200,duplicate.body);
   assert.deepEqual(duplicate.json(),{recorded:false,delivered:true});
   assert.equal(f.receipts.size,2);
 }finally{await f.api.close();}
});
test('authenticated callback for unbound provider cannot target another shop',async()=>{
 const f=setup();
 try{
   const forged={accountRef:'not-bound-to-shop',messageId,
     eventId:'cross-shop-event',status:'DELIVERED',shopId:other};
   assert.equal((await f.send(forged)).statusCode,401);
   assert.equal(f.receipts.size,0);
 }finally{await f.api.close();}
});
