import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {proveHistoricalReturns} from '../src/branch/g16-historical-customer-return.js';
import type {ClosedEvent} from '../src/branch/g16-historical-closed-reservation.js';
const l={id:'line',invoice_id:'invoice',product_id:'pcs',location_id:'shelf',cashier_user_id:'cashier',required:'3',delivered:'1',status:'REFUNDED',valid:true};
const hand={id:'handover',invoice_line_id:l.id,actor_user_id:'cashier',quantity:'1',movement_id:'sale',valid:true};
const full={id:'full',invoice_id:l.invoice_id,kind:'FULL' as const,valid:true,refund_id:'refund',credit:'300',refund:'100'};
const r={return_id:full.id,invoice_id:l.invoice_id,invoice_line_id:l.id,actor_user_id:'owner',kind:full.kind,quantity:'3',released:'2',restored:'1',movement_id:'restock',valid:true};
const ev=(id:string,source_kind:string,source_id:string,actor_user_id:string,delta_physical_base:string,delta_reserved_base:string):ClosedEvent=>({id,source_kind,source_id,actor_user_id,delta_physical_base,delta_reserved_base,location_id:l.location_id,product_id:l.product_id});
const events=[ev('reserve','RESERVE',l.id,'cashier','0','3'),ev('hand','HANDOVER',hand.id,'cashier','-1','-1'),ev('release','RELEASE',l.id,'owner','0','-2'),ev('return','RETURN','restock','owner','1','0')];
test('full original return matches handover, release and received item exactly',()=>assert.equal(proveHistoricalReturns([l],[hand],[r],[full],events).size,4));
test('two terminal partial events use original distinct immutable release key',()=>{
 const a={...full,id:'partial-a',kind:'PARTIAL' as const,refund_id:null,credit:'100',refund:'0'};
 const b={...a,id:'partial-b',credit:'200',refund:'100',refund_id:'refund-b'};
 const rest={...r,kind:a.kind,return_id:a.id,quantity:'1',released:'0'};
 const rel={...r,kind:b.kind,return_id:b.id,quantity:'2',restored:'0',movement_id:null};
 const releaseKey=createHash('md5').update(b.id+':'+l.id).digest('hex').replace(/^(........)(....)(....)(....)(............)$/,'$1-$2-$3-$4-$5');
 assert.equal(proveHistoricalReturns([l],[hand],[rest,rel],[a,b],events.map(e=>e.id==='release'?{...e,source_id:releaseKey}:e)).size,4);
});
for(const [label,change] of [
 ['missing handover',(x:any)=>x.handovers=[]],
 ['missing release',(x:any)=>x.events.splice(2,1)],
 ['missing original restock',(x:any)=>x.returns[0].movement_id=null],
 ['duplicate return receipt',(x:any)=>x.returns.push({...x.returns[0]})],
 ['duplicate source event',(x:any)=>x.events.push({...x.events[3],id:'duplicate'})],
 ['wrong return actor',(x:any)=>x.events[3].actor_user_id='cashier'],
 ['wrong original shelf',(x:any)=>x.events[3].location_id='other'],
 ['wrong release quantity',(x:any)=>x.events[2].delta_reserved_base='-1'],
 ['unproven header',(x:any)=>x.headers[0].valid=false],
 ['missing refund identity',(x:any)=>x.headers[0].refund_id=null],
 ['refund exceeds credit',(x:any)=>x.headers[0].refund='301'],
 ['wrong source line',(x:any)=>x.returns[0].invoice_line_id='other'],
 ['return exceeds delivered',(x:any)=>{x.returns[0].restored='2';x.returns[0].released='1';}],
 ['wrong invoice',(x:any)=>x.returns[0].invoice_id='foreign'],
 ['unsupported custody',(x:any)=>x.returns[0].valid=false]
] as const)test('historical customer return denies '+label,()=>{
 const x={lines:structuredClone([l]),handovers:structuredClone([hand]),returns:structuredClone([r]),headers:structuredClone([full]),events:structuredClone(events)};change(x);
 assert.throws(()=>proveHistoricalReturns(x.lines,x.handovers,x.returns,x.headers,x.events),/G16_OPENING_HISTORICAL_CUSTOMER_RETURN_HOLD/);
});
