import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proveHistoricalQuarantine} from '../src/branch/g16-historical-quarantine.js';
import type {ClosedEvent} from '../src/branch/g16-historical-closed-reservation.js';
const hold={id:'hold',product_id:'pcs',source_location_id:'a',destination_location_id:'q',action:'HOLD_DAMAGE',quantity_base:'3',origin_hold_id:null as string|null,origin_transfer_event_id:null as string|null,actor_user_id:'owner',stock_movement_id:null as string|null,recorded:'01',valid:true,movement_valid:false};
const release={...hold,id:'release',source_location_id:'q',destination_location_id:'a',action:'RELEASE',quantity_base:'1',origin_hold_id:hold.id,recorded:'02'};
const dispose={...hold,id:'dispose',source_location_id:'q',destination_location_id:'q',action:'DISPOSE',quantity_base:'2',origin_hold_id:hold.id,recorded:'03',stock_movement_id:'damage',movement_valid:true};
const transferDispose={...dispose,id:'transfer-dispose',origin_hold_id:null,origin_transfer_event_id:'receive',quantity_base:'1',recorded:'05',stock_movement_id:'transfer-damage'};
const origins=[{id:'receive',product_id:'pcs',location_id:'q',destination:'b',quantity:'1',recorded:'04'}];
const ev=(id:string,source_id:string,location_id:string,delta_physical_base:string):ClosedEvent=>({id,source_id,location_id,delta_physical_base,source_kind:'ADJUST',product_id:'pcs',delta_reserved_base:'0',actor_user_id:'owner'});
const receipts=[hold,release,dispose,transferDispose],events=[ev('h-','hold','a','-3'),ev('h+','hold','q','3'),ev('r-','release','q','-1'),ev('r+','release','a','1'),ev('d','dispose','q','-2'),ev('td','transfer-dispose','q','-1')];
test('original quarantine hold release and disposal including transfer receipt exact physical provenance',()=>{
 assert.equal(proveHistoricalQuarantine(receipts,events,origins).size,6);
});
for(const [label,mutate] of [
 ['missing hold',(x:any)=>x.receipts.shift()],
 ['missing transfer origin',(x:any)=>x.origins.pop()],
 ['missing disposal cost-quantity evidence',(x:any)=>x.receipts[2].movement_valid=false],
 ['duplicate movement',(x:any)=>x.receipts[3].stock_movement_id='damage'],
 ['expired release',(x:any)=>x.receipts[0].action='HOLD_EXPIRY'],
 ['over-disposition',(x:any)=>{x.receipts[2].quantity_base='3';x.events[4].delta_physical_base='-3';}],
 ['wrong release location',(x:any)=>{x.receipts[1].destination_location_id='b';x.events[3].location_id='b';}],
 ['wrong transfer quarantine location',(x:any)=>x.origins[0].location_id='other'],
 ['disposal before receipt',(x:any)=>x.receipts[3].recorded='03'],
 ['wrong event actor',(x:any)=>x.events[3].actor_user_id='other'],
 ['missing paired hold credit',(x:any)=>x.events.splice(1,1)],
 ['duplicate original event',(x:any)=>x.events.push({...x.events[0],id:'duplicate'})],
 ['unexpected reserved mutation',(x:any)=>x.events[0].delta_reserved_base='1']
] as const){
 test('historical quarantine denies '+label,()=>{
  const x={receipts:structuredClone(receipts),events:structuredClone(events),origins:structuredClone(origins)};
  mutate(x);assert.throws(()=>proveHistoricalQuarantine(x.receipts,x.events,x.origins),/G16_OPENING_HISTORICAL_QUARANTINE_HOLD/);
 });
}
