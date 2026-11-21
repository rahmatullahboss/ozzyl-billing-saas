import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {ShopActor} from '../src/auth.js';
import type {OrderTx} from '../src/order-delivery-repository.js';
import {returnUndeliveredOrder} from '../src/order-return-repository.js';
import {orderReturnInput} from '../src/order-delivery-schema.js';

// Rejection tests only. SQL fixtures do not certify native locking, RLS or rollback.
const body=orderReturnInput.parse({confirmed:true,scope:'FULL_UNDELIVERED',
  reason:'Synthetic customer cancellation',expectedCreditMinor:9000,refundAmountMinor:9000,method:'CASH'}) as Extract<Parameters<typeof returnUndeliveredOrder>[3],{scope:'FULL_UNDELIVERED'}>;
const actor={shopId:'shop',id:'owner',role:'OWNER'} as ShopActor;
function fixture(){
  return {
    member:{role:'OWNER',active:true,active_until:new Date(Date.now()+86400000),subscription_mode:'FIXED',subscription_disabled_at:null},
    invoice:{id:'invoice',status:'POSTED',tracked_order:true,delivery_stage:'PENDING',total_minor:'9000',paid_minor:'9000',discount_minor:'1000',cashier_user_id:'cashier'},
    lines:[{id:'line',quantity:'2.000',delivered_quantity:'0.000',reserved_pieces:'2',requires_delivery:true,total_minor:'10000'}],
    evidence:{collected:'9000',refunded:false,handed:false,moved:false}
  };
}
type Fixture=ReturnType<typeof fixture>;
const cases:Array<{name:string;code:string;change:(f:Fixture)=>void;input?:Partial<typeof body>}>= [
  {name:'part-paid',code:'TRACKED_RETURN_UNSUPPORTED',change:f=>{f.invoice.paid_minor='1000';}},
  {name:'delivered quantity',code:'TRACKED_RETURN_UNSUPPORTED',change:f=>{f.lines[0].delivered_quantity='1.000';}},
  {name:'service line',code:'TRACKED_RETURN_UNSUPPORTED',change:f=>{f.lines[0].requires_delivery=false;}},
  {name:'missing lines',code:'TRACKED_RETURN_UNSUPPORTED',change:f=>{f.lines=[];}},
  {name:'payment cache mismatch',code:'RETURN_HISTORY_MISMATCH',change:f=>{f.evidence.collected='8999';}},
  {name:'prior refund',code:'RETURN_HISTORY_MISMATCH',change:f=>{f.evidence.refunded=true;}},
  {name:'prior handover',code:'RETURN_HISTORY_MISMATCH',change:f=>{f.evidence.handed=true;}},
  {name:'prior stock evidence',code:'RETURN_HISTORY_MISMATCH',change:f=>{f.evidence.moved=true;}},
  {name:'discount snapshot mismatch',code:'RETURN_HISTORY_MISMATCH',change:f=>{f.invoice.discount_minor='999';}},
  {name:'overrefund',code:'TRACKED_RETURN_AMOUNT_MISMATCH',change:()=>{},input:{refundAmountMinor:9001}},
  {name:'overcredit',code:'TRACKED_RETURN_AMOUNT_MISMATCH',change:()=>{},input:{expectedCreditMinor:9001}},
  {name:'closed invoice',code:'ORDER_CLOSED',change:f=>{f.invoice.status='REFUNDED';}},
  {name:'cancelled delivery with posted status',code:'TRACKED_RETURN_UNSUPPORTED',change:f=>{f.invoice.delivery_stage='CANCELLED';}},
  {name:'fulfilled delivery with missing evidence',code:'TRACKED_RETURN_UNSUPPORTED',change:f=>{f.invoice.delivery_stage='FULFILLED';}},
  {name:'ordinary invoice',code:'NOT_FOUND',change:f=>{f.invoice.tracked_order=false;}},
  {name:'revoked membership',code:'FORBIDDEN',change:f=>{f.member.active=false;}},
  {name:'cashier membership despite owner-shaped caller',code:'FORBIDDEN',change:f=>{f.member.role='CASHIER';}},
  {name:'expired subscription',code:'SUBSCRIPTION_EXPIRED',change:f=>{f.member.active_until=new Date(0);}},
  {name:'money overflow',code:'AMOUNT_OVERFLOW',change:f=>{f.invoice.total_minor=f.invoice.paid_minor='9007199254740992';}}
];
for(const scenario of cases)test('tracked return refuses '+scenario.name+' before money or stock writes',async()=>{
  const f=fixture();scenario.change(f);
  let writes=0;
  const tx={query:async(sql:string)=>{
    const result=(rows:unknown[])=>({rows,rowCount:rows.length});
    if(sql.includes('FROM shops s JOIN memberships m'))return result([f.member]);
    if(sql.startsWith('SELECT id,status,tracked_order'))return result([f.invoice]);
    if(sql.startsWith('SELECT id,quantity::text'))return result(f.lines);
    if(sql.includes('AS collected'))return result([f.evidence]);
    writes++;throw Error('Unexpected mutation or stock lock in rejection: '+sql);
  }} as unknown as OrderTx;
  await assert.rejects(()=>returnUndeliveredOrder(tx,actor,'invoice',{...body,...scenario.input}),
    (error:unknown)=>(error as {code?:string}).code===scenario.code);
  assert.equal(writes,0);
});
