import test from 'node:test';
import assert from 'node:assert/strict';
import {FINANCE_EVENT_KINDS,validateFinancePeriod,reconcileFinancePeriodRows,g16FinancePeriodTx} from '../src/branch/g16-finance-period.js';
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
 for(const patch of [{shopMinor:'10'},{shopCount:'4'},{branchCount:'3'},{branchMinor:'9007199254740995'},{unknownMinor:'-1'},{unknownMinor:'0.5'}]){
  const rows=base();Object.assign(rows[0],patch);assert.throws(()=>reconcileFinancePeriodRows(rows));
 }
 const missing=base();missing.pop();assert.throws(()=>reconcileFinancePeriodRows(missing));
 const duplicate=base();duplicate[0].kind=duplicate[1].kind;assert.throws(()=>reconcileFinancePeriodRows(duplicate));
});
test('cashier fails before finance SQL',async()=>{
 await assert.rejects(g16FinancePeriodTx({query:()=>{throw Error('unexpected SQL')}} as any,
 {actor:{role:'CASHIER'} as any,sessionHash:'test'},'b',{from:'2026-11-01',to:'2026-11-21'}),/G16_FIN_OWNER_ONLY/);
});
