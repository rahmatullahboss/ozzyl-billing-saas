import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {findOwnerEmiPlans,findInvoiceEmiPlans,readOwnerEmiHistory} from '../src/showroom-emi-customer-read.js';
import {registerShowroomEmiRoutes} from '../src/showroom-emi-routes.js';

const SHOP=randomUUID(),INVOICE=randomUUID(),PLAN=randomUUID(),USER=randomUUID();
const rows=(r:Record<string,unknown>[])=>({rows:r,rowCount:r.length});
test('server EMI search is parameterized, bounded and shop-scoped',async()=>{
 const calls:Array<{sql:string;params:unknown[]}>= [];
 const tx={async query(sql:string,params:unknown[]=[]){
  calls.push({sql,params});
  if(sql.startsWith('SELECT COUNT('))return rows([{total:'0'}]);
  if(sql.startsWith('SELECT p.id,'))return rows([]);
  throw Error('Unexpected SQL');
 }} as unknown as PoolClient;
 const result=await findOwnerEmiPlans(tx,SHOP,{q:"100%'_",limit:25,offset:0});
 assert.equal(result.total,0);assert.deepEqual(result.items,[]);
 assert.equal(calls.length,2);
 for(const c of calls){
  assert(c.sql.includes('p.shop_id=$1'));
  assert(!c.sql.includes("100%'_"));
  assert.equal(c.params[0],SHOP);
  assert.equal(c.params[1],"100%'_");
 }
 assert.equal(calls[1].params[2],25);
 await assert.rejects(()=>findOwnerEmiPlans(tx,SHOP,{q:'x'.repeat(121)}),/Invalid EMI search/i);
 await assert.rejects(()=>findOwnerEmiPlans(tx,SHOP,{offset:-1}),/Invalid EMI search/i);
});
test('customer invoice plan lookup uses exact shop and invoice tuple',async()=>{
 let sql='',args:unknown[]=[];
 const tx={async query(q:string,p:unknown[]=[]){sql=q;args=p;return rows([])}} as unknown as PoolClient;
 const result=await findInvoiceEmiPlans(tx,SHOP,INVOICE);
 assert.deepEqual(result.items,[]);
 assert.match(sql,/p.shop_id=\$1 AND p.invoice_id=\$2/);
 assert.deepEqual(args,[SHOP,INVOICE]);
});
test('original agreement revisions and immutable event history reconcile',async()=>{
 const tx={async query(sql:string,p:unknown[]=[]){
  assert.deepEqual(p,[SHOP,PLAN]);
  if(sql.startsWith('SELECT id FROM showroom_emi_plans'))return rows([{id:PLAN}]);
  if(sql.includes('FROM showroom_emi_revisions'))return rows([
    {revision_no:1,frequency:'MONTHLY',first_due_on:'2026-12-16',
      installment_count:2,principal_minor:'10001',paid_baseline_minor:'2000',
      reason:'Original setup',created_at:new Date('2026-11-16T00:00:00Z')},
    {revision_no:2,frequency:'WEEKLY',first_due_on:'2027-01-01',
      installment_count:1,principal_minor:'2001',paid_baseline_minor:'10000',
      reason:'Owner revised',created_at:new Date('2026-12-16T00:00:00Z')}
  ]);
  if(sql.includes('FROM showroom_emi_installments'))return rows([
    {revision_no:1,installment_no:1,due_on:'2026-12-16',due_minor:'5001'},
    {revision_no:1,installment_no:2,due_on:'2027-01-16',due_minor:'5000'},
    {revision_no:2,installment_no:1,due_on:'2027-01-01',due_minor:'2001'}
  ]);
  if(sql.includes('FROM showroom_emi_events'))return rows([
    {action:'CREATED',reason:'Original setup',created_at:new Date('2026-11-16T00:00:00Z')},
    {action:'RESCHEDULED',reason:'Owner revised',created_at:new Date('2026-12-16T00:00:00Z')}
  ]);
  throw Error('Unexpected SQL '+sql);
 }} as unknown as PoolClient;
 const result=await readOwnerEmiHistory(tx,SHOP,PLAN);
 assert.equal(result.revisions.length,2);
 assert.equal(result.revisions[0].installments[0].dueMinor,5001);
 assert.equal(result.revisions[0].principalMinor,10001);
 assert.equal(result.revisions[1].paidBaselineMinor,10000);
 assert.equal(result.events[1].action,'RESCHEDULED');
});
test('EMI history fails closed when revisions are inconsistent',async()=>{
 const tx={async query(sql:string){
  if(sql.startsWith('SELECT id FROM showroom_emi_plans'))return rows([{id:PLAN}]);
  if(sql.includes('FROM showroom_emi_revisions'))return rows([{
    revision_no:1,frequency:'MONTHLY',first_due_on:'2026-12-16',
    installment_count:1,principal_minor:'9000',paid_baseline_minor:'0',
    reason:'Original setup',created_at:new Date()
  }]);
  if(sql.includes('FROM showroom_emi_installments'))return rows([
    {revision_no:1,installment_no:1,due_on:'2026-12-16',due_minor:'1000'}
  ]);
  if(sql.includes('FROM showroom_emi_events'))return rows([]);
  return rows([]);
 }} as unknown as PoolClient;
 await assert.rejects(()=>readOwnerEmiHistory(tx,SHOP,PLAN),/reconcile/i);
});
test('owner-scoped EMI search, invoice plan and history deny cashier before PostgreSQL',async()=>{
 const app=Fastify({logger:false});
 registerShowroomEmiRoutes(app,{
  requireShop:async()=>({id:USER,shopId:SHOP,role:'CASHIER'} as never),
  requireActive:()=>{}
 });
 await app.ready();
 try{
  for(const path of ['/showroom-emi?q=test',
    '/invoices/'+INVOICE+'/showroom-emi',
    '/showroom-emi/'+PLAN+'/history']){
    const response=await app.inject({method:'GET',url:'/api/shops/'+SHOP+path});
    assert.equal(response.statusCode,403,response.body);
  }
 }finally{await app.close();}
});
