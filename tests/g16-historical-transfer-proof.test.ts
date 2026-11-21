import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proveCompletedTransfers} from '../src/branch/g16-historical-transfer-proof.js';

const h={id:'transfer',source_location_id:'a',destination_location_id:'b',requested_by:'cashier',approved_by:'owner',status:'RECEIVED',revision:'5',reason:'Original physical transfer'};
const l={id:'line',transfer_id:h.id,product_id:'pcs',unit_code_snapshot:'PCS',requested_base:'5',approved_base:'4',dispatched_base:'4',accepted_base:'3',quarantined_base:'0',lost_base:'0',returned_base:'1',return_received_base:'1'};
const ev=(id:string,action:string,actor_user_id:string,event_detail:Record<string,unknown>,recorded:string)=>({id,transfer_id:h.id,action,actor_user_id,event_detail,recorded,request_key:'original-'+id});
const events=[
 ev('request','REQUEST','cashier',{sourceLocationId:'a',destinationLocationId:'b',reason:h.reason,lines:[{productId:'pcs',requestedBase:5}]},'01'),
 ev('approve','APPROVE','owner',{lines:[{lineId:l.id,approvedBase:4}]},'02'),
 ev('dispatch','DISPATCH','cashier',{lines:[{lineId:l.id,dispatchBase:4}]},'03'),
 ev('receive','RECEIVE','cashier',{lines:[{lineId:l.id,acceptedBase:3,returnedBase:1,lostBase:0,quarantinedBase:0}],inspectionEvidence:'Actual receiving evidence'},'04'),
 ev('return','RETURN_RECEIVE','owner',{lines:[{lineId:l.id,receivedBackBase:1}],sourceLocationId:'a',inspectionEvidence:'Actual return evidence'},'05')
];
const effect=(id:string,source_id:string,source_kind:string,location_id:string,actor_user_id:string,delta_physical_base:string)=>({id,source_id,source_kind,location_id,actor_user_id,delta_physical_base,delta_reserved_base:'0',product_id:'pcs'});
const effects=[effect('e1','dispatch','TRANSFER_DISPATCH','a','cashier','-4'),effect('e2','receive','TRANSFER_ACCEPT','b','cashier','3'),effect('e3','return','TRANSFER_RETURN','a','owner','1')];
const wanted=new Set(['pcs:a','pcs:b']);
test('original owner-recognized transfer loss requires exact original OUT movement',()=>{
 const es=structuredClone(events),fx=structuredClone(effects);
 const detail=es[3].event_detail.lines as any[];
 detail[0].acceptedBase=2;detail[0].lostBase=1;es[3].actor_user_id='owner';
 fx[1].actor_user_id='owner';fx[1].delta_physical_base='2';
 const ls=[{...l,accepted_base:'2',lost_base:'1'}];
 const loss={id:'loss-movement',reason:'G16 approved transfer loss receive',actor_user_id:'owner',product_id:'pcs',delta:'-1',valid:true};
 assert.equal(proveCompletedTransfers([h],ls,es,fx,wanted,new Set(),[loss]).size,3);
 for(const bad of [[],[{...loss,delta:'-2'}],[{...loss,actor_user_id:'cashier'}],[{...loss,valid:false}],[loss,{...loss,id:'duplicate'}],[{...loss,reason:'G16 approved transfer loss other'}]]){
   assert.throws(()=>proveCompletedTransfers([h],ls,es,fx,wanted,new Set(),bad),/G16_OPENING_HISTORICAL_TRANSFER_HOLD/);
 }
});
test('exact original completed lossless forward and reverse transfer replays every physical effect',()=>{
 assert.deepEqual([...proveCompletedTransfers([h],[l],events,effects,wanted)].sort(),['e1','e2','e3']);
});
for(const [name,change] of [
 ['pending reverse transit',(x:any)=>{x.lines[0].return_received_base='0';x.headers[0].status='PARTIALLY_RECEIVED';}],
 ['missing origin receipt',(x:any)=>{x.events.pop();x.effects.pop();}],
 ['self approval',(x:any)=>{x.headers[0].approved_by='cashier';x.events[1].actor_user_id='cashier';}],
 ['duplicate original line',(x:any)=>{x.events[2].event_detail.lines.push({lineId:l.id,dispatchBase:1});}],
 ['mismatched exact amount',(x:any)=>{x.events[3].event_detail.lines[0].acceptedBase=2;}],
 ['orphan posting',(x:any)=>{x.effects.push(effect('unknown','unknown','TRANSFER_ACCEPT','b','cashier','1'));}],
 ['substituted posting actor',(x:any)=>{x.effects[1].actor_user_id='owner';}],
 ['substituted receiving location',(x:any)=>{x.effects[1].location_id='a';}],
 ['replayed same location event',(x:any)=>{x.effects.push({...x.effects[1]});}],
 ['time order ambiguity',(x:any)=>{x.events[3].recorded='03';}],
 ['missing count location',(x:any)=>{x.wanted.delete('pcs:b');}],
 ['loss with matching balances',(x:any)=>{x.lines[0].lost_base='1';}],
 ['special serial custody',(x:any)=>{x.events[2].event_detail.lines[0].dispatchSerialIds=['serial'];}]
] as const){
 test('historical transfer rejects '+name,()=>{
  const x={headers:structuredClone([h]),lines:structuredClone([l]),events:structuredClone(events),effects:structuredClone(effects),wanted:new Set(wanted)};
  change(x);assert.throws(()=>proveCompletedTransfers(x.headers,x.lines,x.events,x.effects,x.wanted),/G16_OPENING_HISTORICAL_TRANSFER_HOLD/);
 });
}
