import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {CustomerPublicInvoice} from '../src/customer-invoice-routes.js';
import {registerCustomerInvoiceRoutes} from '../src/customer-invoice-routes.js';
import {canIssueCustomerLink} from '../web/customer-invoice-link-policy.js';
import {customerInvoicePdfLines} from '../web/customer-invoice-pdf.js';

async function appFor(invoiceStatus:'POSTED'|'VOIDED'|'REFUNDED',member=true){
 const shop=randomUUID(),invoice=randomUUID(),user=randomUUID();
 const rows=(values:Record<string,unknown>[])=>({rows:values,rowCount:values.length});
 const tx={async query(sql:string,params:unknown[]=[]){
   if(sql.startsWith('SELECT role FROM memberships'))return rows(member?[{role:'OWNER'}]:[]);
   if(sql.startsWith('SELECT id,cashier_user_id,created_at,status FROM invoices'))
      return rows(params[0]===shop&&params[1]===invoice?[{id:invoice,
        status:invoiceStatus,cashier_user_id:user,created_at:new Date('2026-11-16T02:00:00Z')}]:[]);
   if(sql.startsWith('SELECT expires_at,revoked_at,created_at,last_accessed_at,access_count::text'))
     return rows([{expires_at:new Date('2026-11-17T02:00:00Z'),
       revoked_at:null,created_at:new Date('2026-11-16T01:00:00Z'),
       last_accessed_at:null,access_count:'4'}]);
   if(sql.startsWith('UPDATE customer_invoice_shares SET revoked_at'))
     return rows([]);
   throw Error('Unexpected SQL: '+sql.slice(0,50));
 }} as unknown as PoolClient;
 const app=Fastify({logger:false});await app.register(rateLimit,{global:false});
 registerCustomerInvoiceRoutes(app,{scopedTx:async(_s,fn)=>fn(tx),
   authorize:async()=>({role:'OWNER',id:user}),appOrigin:'https://example.test/',
   now:()=>new Date('2026-11-16T03:00:00Z')});
 await app.ready();
 return {app,shop,invoice};
}
test('merchant invoice status is tenant-scoped and excludes bearer URL/hash',async()=>{
 const h=await appFor('POSTED');
 try{
   const r=await h.app.inject({method:'GET',
     url:'/api/shops/'+h.shop+'/bills/'+h.invoice+'/customer-link/status'});
   assert.equal(r.statusCode,200,r.body);
   const data=r.json();
   assert.equal(data.status,'ACTIVE');assert.equal(data.accessCount,4);
   assert.equal(data.urlAvailable,false);
   assert.equal(r.body.includes('token'),false);
   assert.equal(r.body.includes('https://'),false);
   assert.match(String(r.headers['cache-control']),/no-store/);
   assert.equal((await h.app.inject({method:'GET',
     url:'/api/shops/'+randomUUID()+'/bills/'+h.invoice+'/customer-link/status'})).statusCode,404);
 }finally{await h.app.close();}
});
test('revoked owner denied; refunded and voided invoices can revoke but not issue',async()=>{
 const h=await appFor('REFUNDED',false);
 try{
   const status=await h.app.inject({method:'GET',
     url:'/api/shops/'+h.shop+'/bills/'+h.invoice+'/customer-link/status'});
   assert.equal(status.statusCode,404);
 }finally{await h.app.close();}
 for(const state of ['REFUNDED','VOIDED'] as const){
   const f=await appFor(state);
   try{
     const revoke=await f.app.inject({method:'POST',
       url:'/api/shops/'+f.shop+'/bills/'+f.invoice+'/customer-link/revoke',payload:{}});
     assert.equal(revoke.statusCode,200,revoke.body);
     const issue=await f.app.inject({method:'POST',
       url:'/api/shops/'+f.shop+'/bills/'+f.invoice+'/customer-link',payload:{}});
     assert.equal(issue.statusCode,404);
   }finally{await f.app.close();}
 }
});
test('merchant link UI blocks creation after refunds, voids or disabled shop',()=>{
 assert.equal(canIssueCustomerLink('POSTED',true),true);
 for(const state of ['VOIDED','REFUNDED','DRAFT']){
   assert.equal(canIssueCustomerLink(state,true),false);
 }
 assert.equal(canIssueCustomerLink('POSTED',false),false);
});
test('PDF lines preserve immutable original vs current returned/voided positions',()=>{
 const sample={invoice:{storeName:'Showroom',number:'000021',issuedAt:'2026-11-16T00:00:00Z',
    status:'REFUNDED',customerName:'Buyer',lines:[{description:'Fan',quantity:'1',lineTotalMinor:60000}]},
   original:{totalMinor:60000,initialPaidMinor:30000},
   current:{status:'REFUNDED',collectedMinor:30000,refundedMinor:30000,creditMinor:30000,
     internalCreditAppliedMinor:0,internalCreditReleasedMinor:0,outstandingMinor:0,
     payments:[{receivedAt:'2026-11-16T00:00:00Z',method:'CASH',amountMinor:30000}]},
   installments:[]} as unknown as CustomerPublicInvoice;
 const lines=customerInvoicePdfLines(sample,'en');
 assert(lines.some(x=>x.label==='Original total'&&x.value?.includes('600')));
 assert(lines.some(x=>x.label==='Recorded refunds'&&x.value?.includes('300')));
 assert(lines.some(x=>x.label==='Current outstanding'&&x.value?.includes('0')));
 assert(lines.some(x=>x.label==='Original invoice status'&&x.value==='REFUNDED'));
 sample.invoice.lines[0].originalBatches=[{batchNumber:'LOT-01',expiresOn:'2027-01-10',manufacturer:'Maker',soldBase:'1'}];
  assert(customerInvoicePdfLines(sample,'en').some(x=>x.label==='Original batch: LOT-01 · Expiry: 2027-01-10 · 1 pcs'));
  assert(customerInvoicePdfLines(sample,'bn').some(x=>x.label==='প্রস্তুতকারক: Maker'));
  sample.current.status='VOIDED';
 assert(customerInvoicePdfLines(sample,'bn').some(x=>x.value==='VOIDED'));
});
