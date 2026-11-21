import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconcileLocationValue} from '../src/retail/cogs-historical-branch-valuation.js';
const loc=(branchId:string|null,qty:string,reserved='0')=>({branchId,historicalPhysical:qty,historicalReserved:reserved,currentPhysical:qty,currentReserved:reserved,allDeltaPhysical:qty,allDeltaReserved:reserved,invalid:false});
const run=(locations:ReturnType<typeof loc>[],globalPhysical='6',globalAssetMinor:string|null='241')=>reconcileLocationValue({globalPhysical,globalAssetMinor,locations,branchId:'a'});
test('whole and empty cost pool are exactly assigned without rounding',()=>{
 assert.equal(run([loc('a','6','2')]).exactAssetMinor,'241');
 assert.equal(run([loc('b','6')]).exactAssetMinor,'0');
});
test('split and shared location preserve rational indicative value only',()=>{
 const r=run([loc('a','4','1'),loc(null,'2')]);
 assert.equal(r.status,'SPLIT_POOL');assert.equal(r.exactAssetMinor,null);assert.equal(r.sharedPhysicalBase,'2');
 assert.deepEqual(r.indicativeShare,{numeratorMinor:'964',denominator:'6'});
});
test('transit or unknown cost never becomes certified branch value',()=>{
 assert.equal(run([loc('a','4')]).reason,'GLOBAL_LOCATION_GAP');
 assert.equal(run([loc('a','6')],'6',null).exactAssetMinor,null);
 assert.equal(run([loc('a','7')]).reason,'LOCATION_EXCEEDS_GLOBAL_PHYSICAL');
});
test('bad current ledger, negative snapshot or impossible reserved balance fails closed',()=>{
 assert.equal(run([{...loc('a','6'),allDeltaPhysical:'5'}]).reason,'LOCATION_LEDGER_NOT_RECONCILED');
 assert.equal(run([loc('a','6','7')]).exactAssetMinor,null);
 assert.equal(run([{...loc('a','6'),historicalPhysical:'-1'}]).exactAssetMinor,null);
});
