import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proveHistoricalProcurement} from '../src/branch/g16-historical-procurement.js';
import type {ClosedEvent} from '../src/branch/g16-historical-closed-reservation.js';
const grn={source_kind:'GRN' as const,source_id:'receipt-line',receipt_line_id:'receipt-line',movement_id:'purchase-1',product_id:'pcs',location_id:'a',actor_user_id:'owner',delta:'5',valid:true};
const returned={...grn,source_kind:'RETURN' as const,source_id:'ret-1',movement_id:'return-1',delta:'-2'};
const partial={...returned,source_id:'ret-2',movement_id:'return-2',delta:'-3'};
const receipt=(id:string,s:typeof grn|typeof returned):ClosedEvent=>({id,product_id:s.product_id,location_id:s.location_id,source_kind:s.source_kind,source_id:s.source_id,delta_physical_base:s.delta,delta_reserved_base:'0',actor_user_id:s.actor_user_id});
const sources=[grn,returned,partial],events=[receipt('event-1',grn),receipt('event-2',returned),receipt('event-3',partial)];
test('historical GRN and two original partial supplier returns prove exact physical receipt coverage',()=>{
 assert.equal(proveHistoricalProcurement(sources,events).size,3);
});
for(const [label,mutate] of [
 ['missing original GRN',(x:any)=>x.sources.shift()],
 ['missing location event',(x:any)=>x.events.pop()],
 ['duplicate source event',(x:any)=>x.events.push({...x.events[0],id:'duplicate'})],
 ['duplicate movement identity',(x:any)=>x.sources[2].movement_id='return-1'],
 ['wrong actor',(x:any)=>x.events[0].actor_user_id='foreign'],
 ['wrong receiving shelf',(x:any)=>{x.sources[1].location_id='b';x.events[1].location_id='b';}],
 ['wrong product identity',(x:any)=>{x.sources[1].product_id='other';x.events[1].product_id='other';}],
 ['over-return against original GRN',(x:any)=>{x.sources[2].delta='-4';x.events[2].delta_physical_base='-4';}],
 ['reserved stock mutation',(x:any)=>x.events[0].delta_reserved_base='1'],
 ['invalid source evidence',(x:any)=>x.sources[0].valid=false],
 ['false movement amount',(x:any)=>x.events[1].delta_physical_base='-1']
] as const){
 test('historical procurement denies '+label,()=>{
  const x={sources:structuredClone(sources),events:structuredClone(events)};mutate(x);
  assert.throws(()=>proveHistoricalProcurement(x.sources,x.events),/G16_OPENING_HISTORICAL_PROCUREMENT_HOLD/);
 });
}
