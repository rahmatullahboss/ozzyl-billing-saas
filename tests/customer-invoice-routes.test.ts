import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {createInvoiceShareToken} from '../src/customer-invoice-token.js';
import {customerInvoiceUrl,registerCustomerInvoiceRoutes} from '../src/customer-invoice-routes.js';
// This isolated route test models a certified global deployment. Actual
// per-shop read authority is mocked below and independently PG18-tested.
process.env.OZZYL_CUSTOMER_INVOICE_ENABLED='true';

const SHOP=randomUUID(),OTHER=randomUUID(),BILL=randomUUID(),OWNER=randomUUID();
const NOW=new Date('2026-11-15T09:00:00Z');
type Link={id:string;shop:string;invoice:string;hash:string;expires:Date;revoked:boolean};
async function setup(opts:{status?:string;expired?:boolean;tracked?:boolean;refund?:boolean;membership?:boolean;exchange?:boolean;shopOptedIn?:boolean;pharmacy?:boolean;batchSchema?:boolean}={}){
 const seed=createInvoiceShareToken();
 const links:Link[]=[{id:randomUUID(),shop:SHOP,invoice:BILL,hash:seed.tokenHashHex,
  expires:new Date(NOW.getTime()+(opts.expired?-1000:60000)),revoked:false}];
 let reads=0;
 const rows=(a:Record<string,unknown>[])=>({rows:a,rowCount:a.length});
 const tx={async query(sql:string,p:unknown[]=[]) {
  if(sql.includes("to_regclass('public.commerce_shop_capabilities')"))return rows([{ready:true}]);
   if(sql.includes('commerce_shop_capability_active'))return rows([{active:opts.shopOptedIn!==false}]);
   if(sql.startsWith('SELECT role FROM memberships'))return rows(opts.membership===false?[]:[{role:'OWNER'}]);
  if(sql.includes('FROM invoices WHERE')&&(sql.includes('FOR UPDATE')||sql.includes('FOR SHARE')))return rows(
    p[0]===SHOP&&p[1]===BILL?[{cashier_user_id:OWNER,customer_id:OWNER,status:opts.status??'POSTED',created_at:NOW}]:[]);
  if(sql.startsWith('UPDATE customer_invoice_shares SET revoked_at')){
   links.forEach(l=>{if(l.shop===p[0]&&l.invoice===p[1])l.revoked=true;});return rows([]);
  }
  if(sql.startsWith('INSERT INTO customer_invoice_shares')){
   links.push({id:randomUUID(),shop:String(p[0]),invoice:String(p[1]),hash:String(p[2]),
    expires:p[5] as Date,revoked:false});return rows([]);
  }
  if(sql.startsWith('SELECT id,invoice_id,token_hash,expires_at,revoked_at')){
   const l=links.find(l=>l.shop===p[0]&&l.hash===p[1]);
   return rows(l?[{id:l.id,invoice_id:l.invoice,token_hash:l.hash,expires_at:l.expires,
    revoked_at:l.revoked?NOW:null}]:[]);
  }
  if(sql.includes('FROM invoice_tax_snapshots'))return rows([]);
  if(sql.includes('FROM invoices i JOIN shops s'))return rows([{
   invoice_no:'123',created_at:NOW,status:opts.status??'POSTED',total_minor:'20000',
   discount_minor:'0',discount_mode:'NONE',discount_rate_bps:0,
   customer_name:'Buyer',tracked_order:opts.tracked??false,
   name:'Showroom',receipt_address:'Market',receipt_phone:'Shop contact',
   receipt_footer:'Thank you',internal_note:'HIDDEN_VALUE'
  }]);
  if(sql.includes("to_regclass('public.pharmacy_batch_events')"))return rows([{ready:opts.batchSchema!==false}]);
  if(sql.includes('JOIN public.pharmacy_batch_events'))return rows(opts.pharmacy?[{invoiceLineId:'line-qa',batchNumber:'QA-LOT-01',expiresOn:'2027-01-10',manufacturer:'Synthetic manufacturer',soldBase:'1',handoverId:'HIDDEN_VALUE',locationId:'HIDDEN_VALUE',costMinor:'HIDDEN_VALUE'}]:[]);
  if(sql.includes('FROM invoice_lines WHERE'))return rows([{id:'line-qa',
   description:'Refrigerator',quantity:'1',unit_price_minor:'20000',
   total_minor:'20000',unit_code:'PCS',supplier_cost_minor:'HIDDEN_VALUE'
  }]);
  if(sql.includes('FROM invoice_payments')&&!sql.includes('JOIN'))return rows([
   {method:'CASH',amount_minor:'3000',received_at:null,reference:'HIDDEN_VALUE'},
   {method:'MANUAL_BANK',amount_minor:'5000',received_at:NOW,reference:'HIDDEN_VALUE'},
   ...(opts.exchange?[{method:'EXCHANGE_CREDIT',amount_minor:'2000',received_at:NOW,reference:'HIDDEN_VALUE'}]:[])
  ]);
  if(sql.includes('FROM refund_records'))
   return rows(opts.refund?[{amount_minor:'1000',method:'CASH'}]:[]);
  if(sql.includes('FROM invoice_order_returns'))
   return rows(opts.refund?[{credit_minor:'1000'}]:[]);
  if(sql.startsWith('UPDATE customer_invoice_shares SET last_accessed_at')){
   const l=links.find(l=>l.shop===p[0]&&l.id===p[1]&&l.hash===p[2]&&!l.revoked&&l.expires>NOW);
   return rows(l?[{id:l.id}]:[]);
  }
  if(sql.startsWith('INSERT INTO customer_invoice_share_access')){reads++;return rows([]);}
  throw new Error('Unexpected test SQL');
 }} as unknown as PoolClient;
 const app=Fastify({logger:false});
 await app.register(rateLimit,{global:false});
 registerCustomerInvoiceRoutes(app,{scopedTx:async(_shop,fn)=>fn(tx),
  authorize:async()=>({id:OWNER,role:'OWNER'}),appOrigin:'https://example.test/',now:()=>NOW});
 await app.ready();
 const view=(token:string,shop=SHOP)=>app.inject({method:'POST',
  url:'/api/public/customer-invoices/'+shop+'/view',payload:{token}});
 const issue=()=>app.inject({method:'POST',url:'/api/shops/'+SHOP+'/bills/'+BILL+'/customer-link',payload:{}});
 const revoke=()=>app.inject({method:'POST',url:'/api/shops/'+SHOP+'/bills/'+BILL+'/customer-link/revoke',payload:{}});
 return {app,seed,links,view,issue,revoke,get reads(){return reads;}};
}
test('capability is a URL fragment',()=>{
 const generated=createInvoiceShareToken();
 const parsed=new URL(customerInvoiceUrl('https://example.test/',SHOP,generated.token));
 assert.equal(parsed.pathname,'/invoice/'+SHOP);
 assert.equal(parsed.search,'');
});
test('valid public invoice is redacted, audited and non-cacheable',async()=>{
 const h=await setup({refund:true});
 try{
  const r=await h.view(h.seed.token);
  assert.equal(r.statusCode,200,r.body);
  const d=r.json();
  assert.equal(d.invoice.storeName,'Showroom');
  assert.equal(d.invoice.totalMinor,20000);
  assert.equal(d.original.initialPaidMinor,3000);
  assert.equal(d.current.collectedMinor,8000);
  assert.equal(d.current.refundedMinor,1000);
  assert.equal(d.current.creditMinor,1000);
  assert.equal(d.current.outstandingMinor,12000);
  assert.match(String(r.headers['cache-control']),/no-store/);
  assert.match(String(r.headers['x-robots-tag']),/noindex/);
  assert.equal(r.headers['referrer-policy'],'no-referrer');
  assert.equal(r.body.includes('HIDDEN_VALUE'),false);
  assert.equal(h.reads,1);
 }finally{await h.app.close();}
});
test('authorized customer invoice shares original batch print facts only; old schema remains compatible',async()=>{
 const h=await setup({pharmacy:true,refund:true});
 try{const r=await h.view(h.seed.token);assert.equal(r.statusCode,200,r.body);assert.deepEqual(r.json().invoice.lines[0].originalBatches,[{batchNumber:'QA-LOT-01',expiresOn:'2027-01-10',manufacturer:'Synthetic manufacturer',soldBase:'1'}]);assert.ok(!r.body.includes('HIDDEN_VALUE'));}
 finally{await h.app.close();}
 const legacy=await setup({pharmacy:true,batchSchema:false});
 try{const r=await legacy.view(legacy.seed.token);assert.equal(r.statusCode,200,r.body);assert.equal(r.json().invoice.lines[0].originalBatches,undefined);}finally{await legacy.app.close();}
});
test('forged, malformed, cross-shop and expired access fails closed',async()=>{
 const h=await setup();
 try{
  const wrong=await h.view(createInvoiceShareToken().token);
  const malformed=await h.view('bad');
  const other=await h.view(h.seed.token,OTHER);
  assert.equal(wrong.statusCode,404);
  assert.equal(malformed.body,wrong.body);
  assert.equal(other.body,wrong.body);
  h.links[0].expires=NOW;
  assert.equal((await h.view(h.seed.token)).statusCode,404);
  assert.equal(h.reads,0);
 }finally{await h.app.close();}
});
test('reissue preserves earlier valid link until explicit revoke or expiry',async()=>{
 const h=await setup();
 try{
  const issue=await h.issue();
  assert.equal(issue.statusCode,201,issue.body);
  const next=new URL(issue.json().url).hash.slice(1);
  assert.equal(h.links[0].revoked,false);
  assert.equal((await h.view(h.seed.token)).statusCode,200);
  assert.equal((await h.view(next)).statusCode,200);
  assert.equal((await h.revoke()).statusCode,200);
  assert.equal((await h.view(h.seed.token)).statusCode,404);
  assert.equal((await h.view(next)).statusCode,404);
 }finally{await h.app.close();}
});
test('shop revocation blocks NEW digital-invoice links but preserves old public read and explicit revoke',async()=>{
  const h=await setup({shopOptedIn:false});
  try{
    const forbidden=await h.issue();
    assert.equal(forbidden.statusCode,403,forbidden.body);
    assert.equal((await h.view(h.seed.token)).statusCode,200,
      'existing released customer link remains readable');
    assert.equal((await h.revoke()).statusCode,200,
      'owner can revoke old links even after disabling new issuance');
  }finally{await h.app.close();}
});
test('revoked membership and voided invoice cannot issue new link',async()=>{
 for(const opts of [{membership:false},{status:'VOIDED'}]){
  const h=await setup(opts);
  try{assert.equal((await h.issue()).statusCode,404);}finally{await h.app.close();}
 }
});
test('void and refund retain immutable original values and separate status',async()=>{
 for(const status of ['VOIDED','REFUNDED']){
  const h=await setup({status,refund:true});
  try{
   const r=await h.view(h.seed.token);
   assert.equal(r.statusCode,200,r.body);
   assert.equal(r.json().original.totalMinor,20000);
   assert.equal(r.json().current.status,status);
   assert.equal(r.json().current.outstandingMinor,0);
  }finally{await h.app.close();}
 }
});
test('tracked order does not invent original advance from mutable balance',async()=>{
 const h=await setup({tracked:true});
 try{
  const r=await h.view(h.seed.token);
  assert.equal(r.statusCode,200,r.body);
  assert.equal(r.json().original.initialPaidMinor,null);
  assert.equal(r.json().current.collectedMinor,8000);
 }finally{await h.app.close();}
});
test('public verification has a bounded per-IP rate limit',async()=>{
 const h=await setup();
 try{
  const outcomes=[];
  for(let i=0;i<13;i++)outcomes.push((await h.view(h.seed.token)).statusCode);
  assert.equal(outcomes.filter(code=>code===200).length,12);
  assert.equal(outcomes[12],429);
 }finally{await h.app.close();}
});
test('exchange credit is not reported as external cash collected',async()=>{
 const h=await setup({exchange:true});
 try{
  const r=await h.view(h.seed.token);
  assert.equal(r.statusCode,200,r.body);
  const d=r.json();
  assert.equal(d.current.collectedMinor,8000);
  assert.equal(d.current.internalCreditAppliedMinor,2000);
  assert.equal(d.current.outstandingMinor,10000);
  assert.equal(d.current.payments.length,2);
 }finally{await h.app.close();}
});
