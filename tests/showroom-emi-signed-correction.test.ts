import test from 'node:test';
import assert from 'node:assert/strict';
import type {PoolClient} from 'pg';
import {randomUUID} from 'node:crypto';
import {readOwnerEmiMoneyHistory} from '../src/showroom-emi-customer-read.js';
import {createEmiAgingAccumulator} from '../src/showroom-emi-report.js';

const shop=randomUUID(),invoice=randomUUID(),plan=randomUUID(),source=randomUUID();
const correction=randomUUID(),reviewId=randomUUID(),actor=randomUUID();
const rows=(r:Record<string,unknown>[])=>({rows:r,rowCount:r.length});
type Setup={forged?:boolean;noAudit?:boolean;wrongMethod?:boolean;noSource?:boolean;overCorrected?:boolean};
function mock(opts:Setup={}){
 const requests:Array<{sql:string;params:unknown[]}>= [];
 const amount=opts.overCorrected?'-250':'-75';
 const expected=opts.overCorrected?'0':'125';
 const tx={async query(sql:string,params:unknown[]=[]){
  requests.push({sql,params});
  if(sql.startsWith('SELECT invoice_id FROM showroom_emi_plans'))return rows([{invoice_id:invoice}]);
  if(sql.includes('FROM invoices i WHERE i.shop_id='))return rows([{
   id:invoice,total_minor:'1000',paid_minor:expected,payment_sum:expected,
   legacy_credit:'0',partial_credit:'0',refund_sum:'0',status:'POSTED',
   tracked_order:true,delivery_stage:'FULFILLED'}]);
  if(sql.includes('FROM invoice_payments WHERE shop_id='))return rows([
   {id:source,amount:'200',method:'MANUAL_BANK',day:'2026-11-20',
    correction_source:null,correction_review:null},
   {id:correction,amount,method:opts.wrongMethod?'CASH':'MANUAL_BANK',
    day:'2026-11-23',correction_source:opts.noSource?null:source,
    correction_review:reviewId}
  ]);
  if(sql.includes('FROM invoice_order_returns WHERE shop_id='))return rows([]);
  if(sql.includes('FROM refund_records WHERE shop_id='))return rows([]);
  if(sql.includes("to_regclass('g10_exchange_allocations')"))return rows([{available:false}]);
  if(sql.includes('FROM audit_events'))return rows(opts.noAudit?[]:[
   {id:reviewId,user_id:actor,action:'ORDER_PAYMENT_CORRECTION_REVIEW_REQUESTED',
    detail:{paymentId:source,requestedMinor:opts.overCorrected?250:75}},
   {id:randomUUID(),user_id:actor,action:'ORDER_PAYMENT_CORRECTION_POSTED',
    detail:{compensatingPaymentId:correction,sourcePaymentId:source,reviewId,
     reversedRecordedMinor:opts.overCorrected?250:75,recordedOnly:true,
     externalReversalExecuted:false,physicalCashDisbursed:opts.forged?true:false}}
  ]);
  throw Error('Unexpected query '+sql);
 }} as unknown as PoolClient;
 return {tx,requests};
}
test('signed original correction is not a refund; gross receipts and audited net amounts remain distinct',async()=>{
 const {tx,requests}=mock();
 const history=await readOwnerEmiMoneyHistory(tx,shop,plan);
 assert.equal(history.payments.length,1,'negative correction must not become customer receipt');
 assert.equal(history.corrections.length,1);
 assert.equal(history.corrections[0].sourcePaymentId,source);
 assert.equal(history.corrections[0].adjustmentMinor,75);
 assert.equal(history.totals.grossPaymentMinor,200);
 assert.equal(history.totals.paymentMinor,125);
 assert.equal(history.totals.physicalCollectedMinor,200);
 assert.equal(history.totals.recordedCorrectionMinor,75);
 assert.equal(history.totals.netRecordedExternalMinor,125);
 assert.equal(history.totals.physicalRefundMinor,0);
 assert.equal(history.totals.remainingDueMinor,875);
 const audit=requests.find(x=>x.sql.includes('FROM audit_events'));
 assert(audit);
 assert.deepEqual(audit.params,[shop,invoice,[correction],[reviewId]]);
});
test('missing audit, mismatched signed method/source and fake physical cash are never presented',async()=>{
 for(const variation of [{noAudit:true},{wrongMethod:true},{noSource:true},{forged:true}]){
  await assert.rejects(()=>readOwnerEmiMoneyHistory(mock(variation).tx,shop,plan),
   (e:any)=>e.code==='EMI_CORRECTION_PROVENANCE_REQUIRED');
 }
});
test('signed correction never exceeds original source even with fake invoice aggregate',async()=>{
 await assert.rejects(()=>readOwnerEmiMoneyHistory(mock({overCorrected:true}).tx,shop,plan),
  (e:any)=>e.code==='EMI_CORRECTION_SOURCE_EXCEEDED');
});
test('review-required receivable stays in owner totals without inventing overdue aging',()=>{
 const acc=createEmiAgingAccumulator('2026-11-23');
 acc.add({effectiveStatus:'REVIEW_REQUIRED',remainingMinor:875,overdueMinor:0,
  installments:[{dueOn:'2026-11-20',remainingMinor:0,status:'REVIEW_REQUIRED',overdueDays:0}]});
 acc.add({effectiveStatus:'ACTIVE',remainingMinor:50,overdueMinor:30,
  installments:[{dueOn:'2026-11-22',remainingMinor:30,status:'OVERDUE',overdueDays:1},
   {dueOn:'2026-11-24',remainingMinor:20,status:'UPCOMING',overdueDays:0}]});
 const r=acc.finish();
 assert.equal(r.receivableMinor,925);
 assert.equal(r.reviewRequiredMinor,875);
 assert.equal(r.overdueMinor,30);
 assert.equal(r.upcoming30Minor,20);
 assert.equal(r.aging.days1To7Minor,30);
});
