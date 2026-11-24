import test from 'node:test';
import assert from 'node:assert/strict';
import {FINANCE_EVENT_KINDS,validateFinancePeriod,reconcileFinancePeriodRows,reconcilePaymentMethods,g16FinancePeriodTx,g16HistoricalDueTx} from '../src/branch/g16-finance-period.js';
const base=()=>FINANCE_EVENT_KINDS.map(kind=>({kind,branchCount:'1',branchMinor:'9007199254740993',attributedCount:'2',attributedMinor:'9007199254740994',unknownCount:'1',unknownMinor:'7',shopCount:'3',shopMinor:'9007199254741001'}));
test('strict Dhaka period validation: real dates and bounded interval',()=>{
 assert.deepEqual(validateFinancePeriod('2024-02-29','2024-03-01'),{from:'2024-02-29',to:'2024-03-01'});
 for(const [a,b] of [['2026-02-29','2026-03-01'],['2026-11-22','2026-11-21'],['2025-01-01','2026-01-02'],['2026-1-01','2026-01-02']])
   assert.throws(()=>validateFinancePeriod(a,b),/G16_FIN_INVALID_DATE_RANGE/);
});
test('exact minor units and unattributed totals, never guesses branch',()=>{
 const rows=reconcileFinancePeriodRows(base());
 assert.equal(rows.length,11);
 assert.deepEqual(rows[0].unattributed,{count:'1',minor:'7'});
 assert.equal(rows[0].branch.minor,'9007199254740993');
});
test('reject drift, missing event kind, duplicate event kind and invalid totals',()=>{
 for(const patch of [{shopMinor:'10'},{shopCount:'4'},{branchCount:'3'},{unknownMinor:'-1'},{unknownMinor:'0.5'}]){
  const rows=base();Object.assign(rows[0],patch);assert.throws(()=>reconcileFinancePeriodRows(rows));
 }
 const missing=base();missing.pop();assert.throws(()=>reconcileFinancePeriodRows(missing));
 const duplicate=base();duplicate[0].kind=duplicate[1].kind;assert.throws(()=>reconcileFinancePeriodRows(duplicate));
});
test('signed noncash recorded corrections reconcile without inventing cash',()=>{
 const rows=base();
 const payment=rows.find(x=>x.kind==='MANUAL_NONCASH_COLLECTION_RECORDED')!;
 Object.assign(payment,{branchCount:'1',attributedCount:'1',unknownCount:'0',shopCount:'1',
  branchMinor:'-75',attributedMinor:'-75',unknownMinor:'0',shopMinor:'-75'});
 const events=reconcileFinancePeriodRows(rows);
 assert.equal(events.find(x=>x.kind==='MANUAL_NONCASH_COLLECTION_RECORDED')?.branch.minor,'-75');
 assert.equal(events.find(x=>x.kind==='CASH_COLLECTION_RECORDED')?.branch.minor,'9007199254740993');
});
test('payment channels reconcile every scope and keep internal credit separate',()=>{
 const events=reconcileFinancePeriodRows(base());
 const template=base()[0];
 const rows=(['COLLECTION','REFUND'] as const).flatMap(direction=>
  (['CASH','MANUAL_BANK','MANUAL_MOBILE','EXCHANGE_CREDIT'] as const).map(method=>({
   ...template,direction,method,...(method==='MANUAL_MOBILE'?{branchCount:'0',branchMinor:'0',attributedCount:'0',attributedMinor:'0',unknownCount:'0',unknownMinor:'0',shopCount:'0',shopMinor:'0'}:{})
  })));
 const result=reconcilePaymentMethods(rows,events);
 assert.equal(result.length,8);
 assert.equal(result.filter(x=>x.internal).length,2);
 assert.equal(result.find(x=>x.method==='MANUAL_BANK')!.branch.minor,'9007199254740993');
 assert.throws(()=>reconcilePaymentMethods(rows.slice(1),events),/G16_FIN_METHODS_INCOMPLETE/);
 assert.throws(()=>reconcilePaymentMethods([...rows.slice(1),rows[1]],events),/G16_FIN_METHODS_INCOMPLETE/);
 const drift=rows.map(x=>({...x}));
 drift[0].branchMinor='0';
 assert.throws(()=>reconcilePaymentMethods(drift,events),/G16_FIN_METHODS_RECONCILIATION_FAILED/);
});
test('cashier fails before finance SQL',async()=>{
 await assert.rejects(g16FinancePeriodTx({query:()=>{throw Error('unexpected SQL')}} as any,
 {actor:{role:'CASHIER'} as any,sessionHash:'test'},'b',{from:'2026-11-01',to:'2026-11-21'}),/G16_FIN_OWNER_ONLY/);
});

test('historical tracked refund with unlinked original payment is not exact due',async()=>{
 let historicalSql='';
 const tx={query:async(sql:string)=>{
   historicalSql=sql;
   return {rows:(['OPENING','CLOSING'] as const).flatMap(cutoff=>
     ['branch','attributed','unattributed','shop'].map(scope=>({
       cutoff,cutoffAt:new Date('2026-11-22T00:00:00.000Z'),completeDay:true,scope,
       knownDueMinor:'0',knownInvoices:'0',
       unknownInvoices:scope==='unattributed'?'0':'1',
       unknownOriginalMinor:scope==='unattributed'?'0':'120'
     })))};
 }} as any;
 const result=await g16HistoricalDueTx(tx,'11111111-1111-4111-8111-111111111111',
   '22222222-2222-4222-8222-222222222222',{from:'2026-11-21',to:'2026-11-22'});
 assert.match(historicalSql,/g16_refund_payment_allocations/);
 assert.match(historicalSql,/i\.tracked_order/);
 assert.match(historicalSql,/f\.recorded_at<b\.at/,'future refunds must not poison an earlier historical snapshot');
 assert.match(historicalSql,/a\.recorded_at<b\.at/,'late payment-source allocations must not certify an earlier historical snapshot');
 assert.equal(result.opening.shop.exactDueMinor,null);
 assert.equal(result.closing.branch.exactDueMinor,null);
 assert.equal(result.closing.attributed.unknownOriginalMinor,'120');
 assert.equal(result.closing.unattributed.unknownOriginalMinor,'0');
});
