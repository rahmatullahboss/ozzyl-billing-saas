import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reserveTrackedOrderStock,applyReservationAwareImmediateSale,getLockedStockAvailability} from '../src/order-stock-engine.js';
import type {OrderStockTransaction} from '../src/order-stock-types.js';

/** Serialized fake transactions model the per-row FOR UPDATE critical section.
 * Real PostgreSQL parallel verification is the Agent 00 + migration 021 gate. */
type I={id:string;status:string;tracked_order:boolean;paid_minor:string;delivery_stage:string};
type L={id:string;invoice_id:string;product_id:string;description:string;quantity:string;delivered_quantity:string;reserved_pieces:string;requires_delivery:boolean};
type P={id:string;name:string;active:boolean;track_stock:boolean;stock_on_hand:string;reserved_pieces:string};
class ConcurrentFixture {
  invoices:Record<string,I>={};
  lines:Record<string,L>={};
  products:Record<string,P>={};
  movementCount=0;
  lockOrder:string[]=[];
  lineLocks=new Set<string>();
  private prior:Promise<void>=Promise.resolve();
  createOrder(id:string,qty='5',productId='p'){
    this.invoices[id]={id,status:'POSTED',tracked_order:true,paid_minor:'0',delivery_stage:'PENDING'};
    this.lines[id+'-line']={id:id+'-line',invoice_id:id,product_id:productId,description:'Goods '+productId,
      quantity:qty,delivered_quantity:'0',reserved_pieces:'0',requires_delivery:true};
  }
  product(id:string,physical:number){
    this.products[id]={id,name:'Goods '+id,active:true,track_stock:true,
      stock_on_hand:String(physical),reserved_pieces:'0'};
  }
  async atomic<T>(operation:(tx:OrderStockTransaction)=>Promise<T>):Promise<T>{
    let finish!:()=>void;
    const current=new Promise<void>(resolve=>{finish=resolve;});
    const prev=this.prior;this.prior=current;await prev;
    const before=structuredClone({invoices:this.invoices,lines:this.lines,products:this.products,movementCount:this.movementCount});
    try{
      const query=async(sql:string,vals:unknown[]=[])=>{
        const tag=/\/\*order-stock:([^*]+)\*\//.exec(sql)?.[1];
        const [,id,a,b]=vals;
        const row=(obj:unknown)=>({rows:obj==null?[]:[obj],rowCount:obj==null?0:1});
        const none=()=>({rows:[],rowCount:0});
        switch(tag){
          // The reservation helper now obtains line-row UPDATE locks using its
          // existing column grant before reading line snapshots.
          case 'lock-lines':this.lineLocks.add(String(id));return none();
          case 'invoice':return row(this.invoices[String(id)]);
          case 'lines':{
            assert.ok(this.lineLocks.has(String(id)),'line snapshots require the reservation-column row lock first');
            const rows=Object.values(this.lines).filter(l=>l.invoice_id===id);
            return {rows,rowCount:rows.length};}
          case 'product':this.lockOrder.push(String(id));return row(this.products[String(id)]);
          case 'reserve-product':{
            const p=this.products[String(id)],qty=Number(a);
            if(!p||Number(p.stock_on_hand)-Number(p.reserved_pieces)<qty)return none();
            p.reserved_pieces=String(Number(p.reserved_pieces)+qty);return row({id});
          }
          case 'reserve-line':{
            const l=this.lines[String(a)];
            if(!l||l.invoice_id!==id||Number(l.reserved_pieces))return none();
            l.reserved_pieces=String(b);return row({id:a});
          }
          case 'legacy-sale':{
            const p=this.products[String(id)],qty=Number(a);
            if(!p||Number(p.stock_on_hand)-Number(p.reserved_pieces)<qty)return none();
            p.stock_on_hand=String(Number(p.stock_on_hand)-qty);return row({id});
          }
          default:
            if(sql.startsWith('INSERT INTO stock_movements')){this.movementCount++;return row({id:'m'});}
            throw new Error('unhandled SQL '+sql);
        }
      };
      return await operation({query} as unknown as OrderStockTransaction);
    }catch(e){
      this.invoices=before.invoices;this.lines=before.lines;this.products=before.products;
      this.movementCount=before.movementCount;
      throw e;
    }finally{this.lineLocks.clear();finish();}
  }
}

test('two concurrent cashiers cannot both reserve the last five pieces',async()=>{
  const f=new ConcurrentFixture();f.product('p',5);f.createOrder('first');f.createOrder('second');
  const results=await Promise.allSettled([
    f.atomic(tx=>reserveTrackedOrderStock(tx,'shop','first')),
    f.atomic(tx=>reserveTrackedOrderStock(tx,'shop','second'))
  ]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(results.filter(x=>x.status==='rejected').length,1);
  assert.equal(f.products.p.stock_on_hand,'5');
  assert.equal(f.products.p.reserved_pieces,'5');
  assert.equal(Object.values(f.lines).filter(l=>l.reserved_pieces==='5').length,1);
  const available=await f.atomic(tx=>getLockedStockAvailability(tx,'shop','p'));
  assert.equal(available.availablePieces,0);
});

test('legacy cashier cannot resell the last unit after a competing reservation',async()=>{
  const f=new ConcurrentFixture();f.product('p',1);f.createOrder('reserved','1');
  const results=await Promise.allSettled([
    f.atomic(tx=>reserveTrackedOrderStock(tx,'shop','reserved')),
    f.atomic(tx=>applyReservationAwareImmediateSale(tx,'shop','actor',[
      {invoiceLineId:'old-sale',productId:'p',description:'Goods p',quantity:'1'}
    ]))
  ]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(results.filter(x=>x.status==='rejected').length,1);
  const p=f.products.p;
  assert.equal(Number(p.stock_on_hand)-Number(p.reserved_pieces),0);
  assert.equal(Number(p.stock_on_hand)+f.movementCount,1);
});

test('product locks are acquired in canonical sorted order, preventing A/B inversion',async()=>{
  const f=new ConcurrentFixture();f.product('a',1);f.product('b',1);
  f.createOrder('order','1','b');
  f.lines['second-product']={...f.lines['order-line'],id:'second-product',product_id:'a',description:'Goods a'};
  await f.atomic(tx=>reserveTrackedOrderStock(tx,'shop','order'));
  assert.deepEqual(f.lockOrder.slice(0,2),['a','b']);
});
