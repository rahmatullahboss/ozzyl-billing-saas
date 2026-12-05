import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {assessCogsSource,loadCogsSourceAdmissionTx,
 type CogsInvoice,type CogsLine,type CogsEvent} from '../src/retail/gl-cogs-source-admission.js';
const shop=randomUUID(),invoiceId=randomUUID(),product=randomUUID(),lineId=randomUUID();
const invoice:CogsInvoice={id:invoiceId,shop_id:shop,status:'POSTED',tracked_order:false,
 created_at:'2026-12-04T05:00:00Z',refund_count:'0',return_count:'0',correction_count:'0'};
const line:CogsLine={id:lineId,product_id:product,tracked:true,pending:false,quantity:'2',
 unit_code:'PCS',selling_unit_id:null,selling_factor:null,base_stock_units:null,
 bundle_base_factor:null,scale_base_units:null};
const event:CogsEvent={id:randomUUID(),invoice_line_id:lineId,kind:'SALE',delta_pieces:'-2',
 before_pieces:'10',after_pieces:'8',created_at:'2026-12-04T05:01:00Z',
 movement_product_id:product,evidence_id:randomUUID(),evidence_product_id:product,
 evidence_line_id:lineId,physical_base:'-2',asset_before:'100',asset_after:'70',
 cost_minor:'30',unknown_reason:null,
 source_evidence:[{kind:'VERIFIED_RECEIPT',referenceId:randomUUID(),sourceVersion:'2'}],
 source_verified:true};
function check(i:CogsInvoice|null=invoice,lines:readonly CogsLine[]=[line],ev:readonly CogsEvent[]=[event]){
 return assessCogsSource(i,lines,ev,invoiceId);
}
test('GL05K exact original stock movement, integer poisha and purchase provenance is admission-only',()=>{
 const r=check();assert.equal(r.status,'SOURCE_VERIFIED');
 assert.equal(r.sourceCostMinor,'30');
 assert.deepEqual(r.blockers,[]);
 assert.equal(r.canPostJournal,false);assert.equal(r.invoiceJournalConfirmed,false);
 assert.equal(r.inventoryLedgerReconciled,false);assert.equal(r.returnsCovered,false);
});
test('missing or unknown original movement and cost never become zero',()=>{
 for(const e of [[],[{...event,cost_minor:null,unknown_reason:'NO_PURCHASE'}],
 [{...event,source_verified:false}],[{...event,source_evidence:[]}]]){
  const r=check(invoice,[line],e);assert.equal(r.status,'BLOCKED');
  assert.equal(r.sourceCostMinor,null);
 }
});
test('return, refund, correction, tracked and voided invoice source blocked',()=>{
 for(const x of [
  {...invoice,refund_count:'1'}, {...invoice,return_count:'1'},
  {...invoice,correction_count:'1'}, {...invoice,tracked_order:true},
  {...invoice,status:'REFUNDED'},null
 ]){
  assert.equal(check(x).status,'BLOCKED');
  assert.equal(check(x).sourceCostMinor,null);
 }
});
test('forged product, wrong line, asset mismatch, direction and physical mismatch blocked',()=>{
 for(const x of [
  {...event,movement_product_id:randomUUID()},
  {...event,evidence_product_id:randomUUID()},
  {...event,evidence_line_id:randomUUID()},
  {...event,asset_after:'69'},
  {...event,delta_pieces:'2'},
  {...event,physical_base:'-1'},
  {...event,before_pieces:'7'},
  {...event,kind:'RETURN'}
 ]){
  const r=check(invoice,[line],[x]);assert.equal(r.status,'BLOCKED',JSON.stringify(x));
 }
});
test('quantities are per-line rather than only a total; missing or duplicate events block',()=>{
 const other={...line,id:randomUUID(),product_id:randomUUID(),quantity:'1'};
 const ev2={...event,id:randomUUID(),invoice_line_id:other.id,
  movement_product_id:other.product_id,evidence_product_id:other.product_id,
  evidence_line_id:other.id,delta_pieces:'-1',physical_base:'-1',
  before_pieces:'4',after_pieces:'3',cost_minor:'10',asset_before:'60',asset_after:'50'};
 const ok=check(invoice,[line,other],[event,ev2]);
 assert.equal(ok.sourceCostMinor,'40');
 assert.equal(check(invoice,[line,other],[event]).sourceCostMinor,null);
 assert.equal(check(invoice,[line,other],[event,ev2,ev2]).sourceCostMinor,null);
 assert.equal(check(invoice,[line],[event,ev2]).sourceCostMinor,null);
});
test('no fabricated original unit conversion: untracked, delivered pending, malformed MUS fail',()=>{
 for(const l of [
  {...line,tracked:false}, {...line,pending:true},{...line,unit_code:'PCS',bundle_base_factor:'2'},
  {...line,quantity:'2.5'}, {...line,quantity:'2',selling_unit_id:'x',selling_factor:'10',base_stock_units:'20'}
 ]){
  assert.equal(check(invoice,[l]).status,'BLOCKED');
 }
});
test('no silent partial account/report from overflow or zero costs',()=>{
 const z={...event,cost_minor:'0',asset_after:'100'};
 assert.equal(check(invoice,[line],[z]).sourceCostMinor,null);
 const a={...event,asset_before:'9007199254740991',asset_after:'0',cost_minor:'9007199254740991'};
 const b={...a,id:randomUUID(),before_pieces:'8',after_pieces:'6'};
 const over=check(invoice,[{...line,quantity:'4'}],[a,b]);
 assert.equal(over.status,'BLOCKED');
 assert.ok(over.blockers.includes('COST_AGGREGATE_OVERFLOW'));
});
test('source reader scopes all queries to the shop and reuses SQL055 original proof',async()=>{
 const sqls:string[]=[];
 const q={
  query:async (sql:string,params:string[])=>{
   sqls.push(sql);
   assert.deepEqual(params,[shop,invoiceId]);
   const rows=sqls.length===1?[invoice]:sqls.length===2?[line]:[event];
   return {rows,rowCount:rows.length};
  }
 } as unknown as PoolClient;
 const r=await loadCogsSourceAdmissionTx(q,shop,invoiceId);
 assert.equal(r.sourceCostMinor,'30');
 assert.equal(sqls.length,3);
 assert.ok(sqls.every(s=>s.includes('shop_id=$1::uuid')));
 assert.match(sqls[2],/source_purchase_receipt_line_id/);
 assert.match(sqls[2],/VERIFIED_RECEIPT/);
 assert.match(sqls[2],/stock_movements m/);
});
test('missing invoice yields blocked response without scanning any movements',async()=>{
 let called=0;
 const tx={query:async()=>{called++;return {rows:[],rowCount:0};}} as unknown as PoolClient;
 const r=await loadCogsSourceAdmissionTx(tx,shop,randomUUID());
 assert.equal(r.status,'BLOCKED');assert.equal(called,1);
});
