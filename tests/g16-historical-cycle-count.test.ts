import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proveHistoricalCounts} from '../src/branch/g16-historical-cycle-count.js';
const count={id:'count',product_id:'pcs',location_id:'shelf',resolved_by:'owner',stock_movement_id:'correction',quantity:'2',local_before:'3',local_after:'5',reserved:'1',valid:true};
const effect={id:'event',source_id:'count',source_kind:'ADJUST',product_id:'pcs',location_id:'shelf',actor_user_id:'owner',delta_physical_base:'2',delta_reserved_base:'0',before_physical_base:'3',after_physical_base:'5',before_reserved_base:'1',after_reserved_base:'1'};
test('exact original witnessed positive correction is accepted',()=>{
 assert.deepEqual([...proveHistoricalCounts([count],[effect])],['event']);
});
test('exact negative correction above reservation is accepted',()=>{
 assert.deepEqual([...proveHistoricalCounts([{...count,quantity:'-2',local_before:'5',local_after:'3'}],[{...effect,delta_physical_base:'-2',before_physical_base:'5',after_physical_base:'3'}])],['event']);
});
for(const [label,mutate] of [
 ['missing event',(x:any)=>x.events.pop()],
 ['duplicate event',(x:any)=>x.events.push({...effect,id:'again'})],
 ['duplicate count',(x:any)=>x.counts.push({...count})],
 ['duplicate original correction movement',(x:any)=>x.counts.push({...count,id:'second'})],
 ['wrong approving actor',(x:any)=>x.events[0].actor_user_id='cashier'],
 ['wrong local stock baseline',(x:any)=>x.events[0].before_physical_base='2'],
 ['wrong location',(x:any)=>x.events[0].location_id='another'],
 ['wrong movement evidence',(x:any)=>x.counts[0].valid=false],
 ['wrong local delta',(x:any)=>x.events[0].delta_physical_base='1'],
 ['changed reservation',(x:any)=>x.events[0].after_reserved_base='0'],
 ['reservation violation',(x:any)=>x.counts[0].reserved='4'],
 ['wrong source kind',(x:any)=>x.events[0].source_kind='RETURN']
] as const){
 test('historical count denies '+label,()=>{
  const x={counts:structuredClone([count]),events:structuredClone([effect])};mutate(x);
  assert.throws(()=>proveHistoricalCounts(x.counts,x.events),/G16_OPENING_HISTORICAL_COUNT_HOLD/);
 });
}
