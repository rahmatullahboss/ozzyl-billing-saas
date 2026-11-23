import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {readOwnerEmiMoneyHistory} from '../src/showroom-emi-customer-read.js';

const shop=randomUUID(),invoice=randomUUID(),plan=randomUUID(),owner=randomUUID();
const paymentA=randomUUID(),paymentB=randomUUID(),refundA=randomUUID(),creditA=randomUUID(),exchangeA=randomUUID(),original=randomUUID();
const rows=(r:Record<string,unknown>[])=>({rows:r,rowCount:r.length});
type Case={isReplacement?:boolean;forgedCredit?:boolean;wrongShop?:boolean;drift?:boolean;missingAllocation?:boolean};
const stub=(opts:Case={})=>{
 const requests:Array<{sql:string;params:unknown[]}>=[];
 const replacement=opts.isReplacement===true;
 const tx={async query(sql:string,params:unknown[]=[]){
  requests.push({sql,params});
  if(sql.startsWith('SELECT invoice_id FROM showroom_emi_plans'))
   return rows(opts.wrongShop?[]:[{invoice_id:invoice}]);
  if(sql.includes('FROM invoices i WHERE i.shop_id=')){
   return rows([{id:invoice,total_minor:'1000',paid_minor:replacement?'500':'1000',
    status:'POSTED',tracked_order:true,delivery_stage:'FULFILLED',
    payment_sum:replacement?'500':'1000',legacy_credit:'0',
    partial_credit:replacement?'0':'400',refund_sum:replacement?'0':'400'}]);
  }
  if(sql.includes('FROM invoice_payments WHERE shop_id=')){
   return rows(replacement?[
    {id:paymentA,method:'EXCHANGE_CREDIT',amount:'400',day:'2026-11-20'},
    {id:paymentB,method:'MANUAL_BANK',amount:'100',day:'2026-11-20'}
   ]:[{id:paymentB,method:'CASH',amount:opts.drift?'900':'1000',day:'2026-11-01'}]);
  }
  if(sql.includes('FROM invoice_order_returns WHERE shop_id=')){
   return rows(replacement?[]:[{id:creditA,kind:'PARTIAL',amount:'400',recorded_at:'2026-11-23T00:00:00Z'}]);
  }
  if(sql.includes('FROM refund_records WHERE shop_id=')){
   return rows(replacement?[]:[{id:refundA,method:'EXCHANGE_CREDIT',amount:'400',recorded_at:'2026-11-23T01:00:00Z'}]);
  }
  if(sql.includes('to_regclass('))return rows([{available:!opts.missingAllocation}]);
  if(sql.includes('FROM g10_exchange_allocations')){
   return rows([{id:exchangeA,original_invoice_id:replacement?original:invoice,
     replacement_invoice_id:replacement?invoice:original,
     original_refund_id:opts.forgedCredit?randomUUID():refundA,
     replacement_payment_id:paymentA,allocated_minor:'400'}]);
  }
  throw new Error('Unexpected query '+sql);
 }} as unknown as PoolClient;
 return {tx,requests};
};
test('canonical EMI original exchange: 1000 actual receipts, 400 noncash return, no invented cash refund',async()=>{
 const {tx,requests}=stub();
 const result=await readOwnerEmiMoneyHistory(tx,shop,plan);
 assert.equal(result.originalExchange?.replacementInvoiceId,original);
 assert.equal(result.originalExchange?.internalCreditMinor,400);
 assert.equal(result.totals.paymentMinor,1000);
 assert.equal(result.totals.physicalCollectedMinor,1000);
 assert.equal(result.totals.noncashExchangeReceivedMinor,0);
 assert.equal(result.totals.returnCreditMinor,400);
 assert.equal(result.totals.refundMinor,400);
 assert.equal(result.totals.physicalRefundMinor,0);
 assert.equal(result.totals.noncashExchangeRefundMinor,400);
 assert.equal(result.totals.remainingDueMinor,0);
 assert.equal(result.returns[0].kind,'PARTIAL');
 for(const req of requests.filter(x=>x.params.length))assert.equal(req.params[0],shop);
});
test('canonical replacement with 400 exchange credit and 100 physical collection differentiates money',async()=>{
 const {tx}=stub({isReplacement:true});
 const result=await readOwnerEmiMoneyHistory(tx,shop,plan);
 assert.equal(result.replacementExchange?.originalInvoiceId,original);
 assert.equal(result.totals.paymentMinor,500);
 assert.equal(result.totals.noncashExchangeReceivedMinor,400);
 assert.equal(result.totals.physicalCollectedMinor,100);
 assert.equal(result.totals.remainingDueMinor,500);
 assert.equal(result.payments[0].method,'EXCHANGE_CREDIT');
});
test('reject forged exchange provenance, missing allocation and financial history drift',async()=>{
 for(const opts of [{forgedCredit:true},{missingAllocation:true},{drift:true}]){
  const {tx}=stub(opts);
  await assert.rejects(()=>readOwnerEmiMoneyHistory(tx,shop,plan),
   (e:any)=>['EMI_EXCHANGE_PROVENANCE_REQUIRED','EMI_HISTORY_DRIFT'].includes(e.code));
 }
});
test('other-shop read cannot infer EMI invoice identity',async()=>{
 const {tx,requests}=stub({wrongShop:true});
 await assert.rejects(()=>readOwnerEmiMoneyHistory(tx,randomUUID(),plan),(e:any)=>e.code==='EMI_NOT_FOUND');
 assert.equal(requests.length,1);
});
