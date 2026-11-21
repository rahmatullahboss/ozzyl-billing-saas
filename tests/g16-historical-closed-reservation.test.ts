import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proveClosedReservations,type ClosedEvent} from '../src/branch/g16-historical-closed-reservation.js';
const delivered={id:'sold',invoice_id:'sale',product_id:'pcs',location_id:'a',required_base:'3',delivered_base:'3',status:'POSTED',cashier_user_id:'cashier',voided_by:null,valid:true};
const canceled={...delivered,id:'cancel',invoice_id:'void',required_base:'2',delivered_base:'0',status:'VOIDED',voided_by:'owner'};
const handovers=[{id:'h1',invoice_line_id:'sold',actor_user_id:'cashier',quantity_base:'1',movement_id:'sale-1',valid:true},
{id:'h2',invoice_line_id:'sold',actor_user_id:'owner',quantity_base:'2',movement_id:'sale-2',valid:true}];
const ev=(id:string,source_kind:string,source_id:string,actor_user_id:string,delta_physical_base:string,delta_reserved_base:string):ClosedEvent=>({id,product_id:'pcs',location_id:'a',source_kind,source_id,actor_user_id,delta_physical_base,delta_reserved_base});
const eventList=[ev('r1','RESERVE','sold','cashier','0','3'),ev('r2','RESERVE','cancel','cashier','0','2'),
ev('s1','HANDOVER','h1','cashier','-1','-1'),ev('s2','HANDOVER','h2','owner','-2','-2'),ev('v','RELEASE','cancel','owner','0','-2')];
test('exact original completed and canceled reservations consume all immutable event receipts',()=>{
 assert.equal(proveClosedReservations([delivered,canceled],handovers,eventList).size,5);
});
for(const [name,mutate] of [
 ['missing reserve',(x:any)=>x.events.shift()],
 ['missing release',(x:any)=>x.events.pop()],
 ['duplicate event',(x:any)=>x.events.push({...x.events[0],id:'duplicate'})],
 ['missing handover',(x:any)=>x.handovers.pop()],
 ['duplicate sale movement',(x:any)=>x.handovers[1].movement_id=x.handovers[0].movement_id],
 ['wrong release actor',(x:any)=>x.events[4].actor_user_id='cashier'],
 ['wrong receiving shelf',(x:any)=>x.events[3].location_id='foreign'],
 ['incorrect exact quantity',(x:any)=>x.events[3].delta_physical_base='-3'],
 ['physical effect on release',(x:any)=>x.events[4].delta_physical_base='-2'],
 ['return or other unsupported source',(x:any)=>x.lines[0].valid=false],
 ['incomplete delivered quantity',(x:any)=>x.lines[0].delivered_base='2'],
 ['unexpected canceled handover',(x:any)=>x.handovers[0].invoice_line_id='cancel']
] as const){
 test('closed reservation rejection: '+name,()=>{
  const x={lines:structuredClone([delivered,canceled]),handovers:structuredClone(handovers),events:structuredClone(eventList)};
  mutate(x);assert.throws(()=>proveClosedReservations(x.lines,x.handovers,x.events),/G16_OPENING_HISTORICAL_CLOSED_RESERVATION_HOLD/);
 });
}
