import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  reserveTrackedOrderStock,handoverTrackedOrderStock,releaseUnpaidUndeliveredOrderStock,
  getLockedStockAvailability,applyReservationAwareImmediateSale,assertPhysicalStockAdjustmentAllowed
} from '../src/order-stock-engine.js';
import type {OrderStockTransaction} from '../src/order-stock-types.js';

type Product={id:string;name:string;active:boolean;track_stock:boolean;stock_on_hand:string;reserved_pieces:string};
type Line={id:string;invoice_id:string;product_id:string|null;description:string;quantity:string;delivered_quantity:string;reserved_pieces:string;requires_delivery:boolean};
type Invoice={id:string;status:string;tracked_order:boolean;paid_minor:string;delivery_stage:string};
type HandoverLine={id:string;handover_id:string;invoice_line_id:string;quantity:string};
type Movement={id:string;product_id:string;invoice_line_id:string;handover_line_id:string|null;kind:string;delta_pieces:number;before_pieces:number;after_pieces:number};
type State={products:Record<string,Product>;lines:Record<string,Line>;invoices:Record<string,Invoice>;parents:Record<string,string>;handoverLines:HandoverLine[];movements:Movement[];nextId:number};

export class FakeStockDb {
  state:State={products:{},lines:{},invoices:{},parents:{},handoverLines:[],movements:[],nextId:1};
  private tail:Promise<void>=Promise.resolve();
  invoice(id:string,paid='0'){this.state.invoices[id]={id,status:'POSTED',tracked_order:true,paid_minor:paid,delivery_stage:'PENDING'};}
  product(id:string,physical=5,track=true){this.state.products[id]={id,name:'পণ্য '+id,active:true,track_stock:track,stock_on_hand:String(physical),reserved_pieces:'0'};}
  line(invoiceId:string,id:string,productId:string|null,qty:string,requiresDelivery=true){
    this.state.lines[id]={id,invoice_id:invoiceId,product_id:productId,
      description:productId?this.state.products[productId].name:'ফ্রি পণ্য',quantity:qty,
      delivered_quantity:'0',reserved_pieces:'0',requires_delivery:requiresDelivery};
  }
  event(handoverId:string,invoiceId:string){this.state.parents[handoverId]=invoiceId;}
  async tx<T>(operation:(tx:OrderStockTransaction)=>Promise<T>):Promise<T>{
    let unlock!:()=>void;
    const mine=new Promise<void>(resolve=>{unlock=resolve;});
    const prior=this.tail;
    this.tail=mine;
    await prior;
    const old=structuredClone(this.state);
    try{
      const fake={query:async(sql:string,values:unknown[]=[])=>{
        const mark=/\/\*order-stock:([^*]+)\*\//.exec(sql)?.[1]??'';
        const [shop,id,a,b,c,d,e,f,g]=values;
        const row=(value:unknown)=>({rows:value==null?[]:[value],rowCount:value==null?0:1});
        const no=()=>({rows:[],rowCount:0});
        const p=(id:string)=>this.state.products[id];
        const l=(id:string)=>this.state.lines[id];
        switch(mark){
          case 'lock-lines':return no();
          case 'invoice':return row(this.state.invoices[String(id)]);
          case 'lines':return {rows:Object.values(this.state.lines).filter(x=>x.invoice_id===id).sort((x,y)=>x.id.localeCompare(y.id)),rowCount:0};
          case 'product':return row(p(String(id)));
          case 'reserve-product':{
            const product=p(String(id)),n=Number(a);
            if(!product||Number(product.stock_on_hand)-Number(product.reserved_pieces)<n)return no();
            product.reserved_pieces=String(Number(product.reserved_pieces)+n);return row({id});
          }
          case 'reserve-line':{
            const line=l(String(a));
            if(!line||line.invoice_id!==id||Number(line.reserved_pieces)||Number(line.delivered_quantity))return no();
            line.reserved_pieces=String(b);return row({id:a});
          }
          case 'handover-parent':return row(this.state.parents[String(id)]?{invoice_id:this.state.parents[String(id)]}:null);
          // Legacy synthetic fixtures have no partial-return history.
          case 'handover-returns':return no();
          case 'handover-previous':{
            const rows=this.state.handoverLines.filter(x=>x.handover_id===id).sort((x,y)=>x.invoice_line_id.localeCompare(y.invoice_line_id));
            return {rows,rowCount:rows.length};
          }
          case 'handover-line':{
            const hit=this.state.handoverLines.find(x=>x.handover_id===id&&x.invoice_line_id===a);
            if(hit)throw new Error('duplicate handover line');
            const n='hl-'+this.state.nextId++;
            this.state.handoverLines.push({id:n,handover_id:String(id),invoice_line_id:String(a),quantity:String(b)});
            return row({id:n});
          }
          case 'deliver-line':{
            const line=l(String(a)),qty=Number(b),stock=Number(c);
            if(!line||line.invoice_id!==id||Number(line.delivered_quantity)+qty>Number(line.quantity)||Number(line.reserved_pieces)<stock)return no();
            line.delivered_quantity=String(Number(line.delivered_quantity)+qty);
            line.reserved_pieces=String(Number(line.reserved_pieces)-stock);
            return row({id:a});
          }
          case 'deliver-product':{
            const product=p(String(id)),n=Number(a);
            if(!product||Number(product.stock_on_hand)<n||Number(product.reserved_pieces)<n)return no();
            product.stock_on_hand=String(Number(product.stock_on_hand)-n);
            product.reserved_pieces=String(Number(product.reserved_pieces)-n);
            return row({id});
          }
          case 'movement':{
            const handoverLineId=String(g);
            if(this.state.movements.some(m=>m.handover_line_id===handoverLineId))throw new Error('duplicate movement identity');
            const n='m-'+this.state.nextId++;
            this.state.movements.push({id:n,product_id:String(id),invoice_line_id:String(f),handover_line_id:handoverLineId,kind:'SALE',delta_pieces:Number(b),before_pieces:Number(c),after_pieces:Number(d)});
            return row({id:n});
          }
          case 'release-product':{
            const product=p(String(id)),n=Number(a);
            if(!product||Number(product.reserved_pieces)<n)return no();
            product.reserved_pieces=String(Number(product.reserved_pieces)-n);return row({id});
          }
          case 'release-line':{
            const line=l(String(a));
            if(!line||line.invoice_id!==id||Number(line.reserved_pieces)!==Number(b))return no();
            line.reserved_pieces='0';return row({id:a});
          }
          case 'legacy-sale':{
            const product=p(String(id)),n=Number(a);
            if(!product||Number(product.stock_on_hand)-Number(product.reserved_pieces)<n)return no();
            product.stock_on_hand=String(Number(product.stock_on_hand)-n);return row({id});
          }
          default:
            if(sql.startsWith('INSERT INTO stock_movements')){
              const n='m-'+this.state.nextId++;
              this.state.movements.push({id:n,product_id:String(id),invoice_line_id:String(f),handover_line_id:null,kind:'SALE',delta_pieces:Number(b),before_pieces:Number(c),after_pieces:Number(d)});
              return row({id:n});
            }
            throw new Error('Unmocked SQL: '+mark+' / '+sql.slice(0,110));
        }
      }};
      return await operation(fake as unknown as OrderStockTransaction);
    }catch(err){this.state=old;throw err;}finally{unlock();}
  }
}

test('5 physical -> reserve 5 -> hand over 2 -> hand over 3, immutable movements and replay',async()=>{
  const db=new FakeStockDb();db.invoice('inv');db.product('p',5);db.line('inv','line','p','5.000');
  const reserved=await db.tx(tx=>reserveTrackedOrderStock(tx,'shop','inv'));
  assert.equal(reserved.reservedByLine[0].pieces,5);
  assert.deepEqual(await db.tx(tx=>getLockedStockAvailability(tx,'shop','p')),
    {productId:'p',physicalPieces:5,reservedPieces:5,availablePieces:0});
  db.state.invoices.inv.delivery_stage='READY';
  db.state.invoices.inv.paid_minor='5000'; // payment collection is separate; it changes no stock
  db.event('hand1','inv');
  const first=await db.tx(tx=>handoverTrackedOrderStock(tx,'shop','inv','hand1',[{invoiceLineId:'line',quantity:'2'}],'actor'));
  assert.equal(first.replayed,false);
  assert.deepEqual(await db.tx(tx=>getLockedStockAvailability(tx,'shop','p')),
    {productId:'p',physicalPieces:3,reservedPieces:3,availablePieces:0});
  const repeat=await db.tx(tx=>handoverTrackedOrderStock(tx,'shop','inv','hand1',[{invoiceLineId:'line',quantity:'2.000'}],'actor'));
  assert.equal(repeat.replayed,true);
  assert.equal(db.state.movements.length,1);
  db.event('hand2','inv');
  await db.tx(tx=>handoverTrackedOrderStock(tx,'shop','inv','hand2',[{invoiceLineId:'line',quantity:'3'}],'actor'));
  assert.deepEqual(await db.tx(tx=>getLockedStockAvailability(tx,'shop','p')),
    {productId:'p',physicalPieces:0,reservedPieces:0,availablePieces:0});
  assert.equal(db.state.lines.line.delivered_quantity,'5');
  assert.deepEqual(db.state.movements.map(m=>[m.delta_pieces,m.before_pieces,m.after_pieces]),[[-2,5,3],[-3,3,0]]);
  assert.equal(new Set(db.state.movements.map(m=>m.handover_line_id)).size,2);
  assert.equal(db.state.handoverLines.length,2);
  await assert.rejects(db.tx(tx=>handoverTrackedOrderStock(tx,'shop','inv','hand1',[{invoiceLineId:'line',quantity:'3'}],'actor')),/ভিন্ন/);
  assert.equal(db.state.movements.length,2);
});

test('unpaid untouched order cancellation releases 5 just once, physical unchanged',async()=>{
  const db=new FakeStockDb();db.invoice('inv');db.product('p',5);db.line('inv','line','p','5');
  await db.tx(tx=>reserveTrackedOrderStock(tx,'shop','inv'));
  const one=await db.tx(tx=>releaseUnpaidUndeliveredOrderStock(tx,'shop','inv'));
  assert.deepEqual(one.releasedByProduct,[{productId:'p',pieces:5}]);
  const twice=await db.tx(tx=>releaseUnpaidUndeliveredOrderStock(tx,'shop','inv'));
  assert.equal(twice.alreadyReleased,true);
  assert.equal(db.state.products.p.stock_on_hand,'5');
  assert.equal(db.state.products.p.reserved_pieces,'0');
  assert.equal(db.state.movements.length,0);
});

test('cannot cancel when payment exists or after partial delivery',async()=>{
  const db=new FakeStockDb();db.invoice('inv');db.product('p',5);db.line('inv','line','p','5');
  await db.tx(tx=>reserveTrackedOrderStock(tx,'shop','inv'));
  db.state.invoices.inv.paid_minor='100';
  await assert.rejects(db.tx(tx=>releaseUnpaidUndeliveredOrderStock(tx,'shop','inv')),/টাকা/);
  db.state.invoices.inv.paid_minor='0';
  db.event('h','inv');await db.tx(tx=>handoverTrackedOrderStock(tx,'shop','inv','h',[{invoiceLineId:'line',quantity:'2'}],'actor'));
  await assert.rejects(db.tx(tx=>releaseUnpaidUndeliveredOrderStock(tx,'shop','inv')),/পণ্য/);
  assert.equal(db.state.products.p.reserved_pieces,'3');
});

test('service and untracked lines allow fractional delivery without phantom stock',async()=>{
  const db=new FakeStockDb();db.invoice('inv');db.product('p',0,false);
  db.line('inv','free',null,'2.500');db.line('inv','service','p','1.000',false);
  await db.tx(tx=>reserveTrackedOrderStock(tx,'shop','inv'));
  db.event('h','inv');
  const out=await db.tx(tx=>handoverTrackedOrderStock(tx,'shop','inv','h',[{invoiceLineId:'free',quantity:'1.250'}],'actor'));
  assert.equal(out.items[0].stockPieces,0);
  assert.equal(db.state.lines.free.delivered_quantity,'1.25');
  assert.equal(db.state.movements.length,0);
  await assert.rejects(db.tx(tx=>handoverTrackedOrderStock(tx,'shop','inv','second',[{invoiceLineId:'service',quantity:'1'}],'actor')));
});

test('same product on two lines aggregates available and rolls back failed attempt',async()=>{
  const db=new FakeStockDb();db.invoice('inv');db.product('p',5);
  db.line('inv','l1','p','3');db.line('inv','l2','p','3');
  await assert.rejects(db.tx(tx=>reserveTrackedOrderStock(tx,'shop','inv')),/পর্যাপ্ত/);
  assert.equal(db.state.products.p.reserved_pieces,'0');
  assert.equal(db.state.lines.l1.reserved_pieces,'0');
  db.state.lines.l2.quantity='2';
  await db.tx(tx=>reserveTrackedOrderStock(tx,'shop','inv'));
  assert.equal(db.state.products.p.reserved_pieces,'5');
});

test('legacy sale cannot resell reserved goods; stock OUT cannot breach reservation',async()=>{
  const db=new FakeStockDb();db.invoice('inv');db.product('p',5);db.line('inv','line','p','3');
  await db.tx(tx=>reserveTrackedOrderStock(tx,'shop','inv'));
  await assert.rejects(db.tx(tx=>applyReservationAwareImmediateSale(tx,'shop','actor',[
    {invoiceLineId:'legacy1',productId:'p',description:'পণ্য p',quantity:'3'}
  ])),/পর্যাপ্ত/);
  await assert.rejects(db.tx(tx=>assertPhysicalStockAdjustmentAllowed(tx,'shop','p',2)),/রিজার্ভ/);
  await db.tx(tx=>applyReservationAwareImmediateSale(tx,'shop','actor',[
    {invoiceLineId:'legacy2',productId:'p',description:'পণ্য p',quantity:'2'}
  ]));
  assert.equal(db.state.products.p.stock_on_hand,'3');
  assert.equal(db.state.products.p.reserved_pieces,'3');
  assert.equal(db.state.movements.at(-1)?.handover_line_id,null);
});

test('overdelivery of 6/5 and cross-invoice handover reject without side effects',async()=>{
  const db=new FakeStockDb();db.invoice('inv');db.product('p',5);db.line('inv','line','p','5');
  db.invoice('other');db.line('other','otherline','p','1');
  await db.tx(tx=>reserveTrackedOrderStock(tx,'shop','inv'));
  db.event('h','inv');
  await assert.rejects(db.tx(tx=>handoverTrackedOrderStock(tx,'shop','inv','h',[{invoiceLineId:'line',quantity:'6'}],'actor')),/বেশি/);
  await assert.rejects(db.tx(tx=>handoverTrackedOrderStock(tx,'shop','inv','h',[{invoiceLineId:'otherline',quantity:'1'}],'actor')),/পণ্য/);
  assert.equal(db.state.handoverLines.length,0);
  assert.equal(db.state.movements.length,0);
  assert.equal(db.state.products.p.stock_on_hand,'5');
  assert.equal(db.state.products.p.reserved_pieces,'5');
});

test('second reserve rejects and incorrect stock piece amount rejects',async()=>{
  const db=new FakeStockDb();db.invoice('inv');db.product('p',5);db.line('inv','line','p','5');
  await db.tx(tx=>reserveTrackedOrderStock(tx,'shop','inv'));
  await assert.rejects(db.tx(tx=>reserveTrackedOrderStock(tx,'shop','inv')),/আগেই/);
  db.invoice('fraction');db.line('fraction','line2','p','1.5');
  await assert.rejects(db.tx(tx=>reserveTrackedOrderStock(tx,'shop','fraction')),/পূর্ণ পিস/);
});
test('tracking switched ON after untracked deferred sale cannot bypass reservation',async()=>{
  const db=new FakeStockDb();db.invoice('inv');db.product('p',5,false);db.line('inv','line','p','2');
  await db.tx(tx=>reserveTrackedOrderStock(tx,'shop','inv'));
  assert.equal(db.state.products.p.reserved_pieces,'0');
  db.state.products.p.track_stock=true;db.event('h','inv');
  await assert.rejects(db.tx(tx=>handoverTrackedOrderStock(tx,'shop','inv','h',[{invoiceLineId:'line',quantity:'2'}],'actor')),/রিজার্ভ/);
  assert.equal(db.state.movements.length,0);
  assert.equal(db.state.lines.line.delivered_quantity,'0');
});

test('tracking switched OFF after reservation still consumes physical pieces',async()=>{
  const db=new FakeStockDb();db.invoice('inv');db.product('p',5);db.line('inv','line','p','5');
  await db.tx(tx=>reserveTrackedOrderStock(tx,'shop','inv'));
  db.state.products.p.track_stock=false;db.event('h','inv');
  await db.tx(tx=>handoverTrackedOrderStock(tx,'shop','inv','h',[{invoiceLineId:'line',quantity:'2'}],'actor'));
  assert.equal(db.state.products.p.stock_on_hand,'3');
  assert.equal(db.state.products.p.reserved_pieces,'3');
  assert.equal(db.state.movements.length,1);
});

test('MUS-02A carton+box+piece share exactly one stock balance through reservation and handover replay',async()=>{
  const db=new FakeStockDb();db.invoice('mix');db.product('soap',240);
  db.line('mix','carton','soap','1');
  db.line('mix','box','soap','1');
  db.line('mix','piece','soap','3');
  Object.assign(db.state.lines.carton,{selling_factor:'120',selling_unit_id:'u-carton'});
  Object.assign(db.state.lines.box,{selling_factor:'12',selling_unit_id:'u-box'});
  Object.assign(db.state.lines.piece,{selling_factor:'1',selling_unit_id:'u-piece'});
  const reserved=await db.tx(tx=>reserveTrackedOrderStock(tx,'shop','mix'));
  assert.deepEqual(reserved.reservedByLine.map(x=>x.pieces).sort((a,b)=>a-b),[3,12,120]);
  assert.equal(db.state.products.soap.stock_on_hand,'240');
  assert.equal(db.state.products.soap.reserved_pieces,'135');
  db.event('handover-carton','mix');
  await db.tx(tx=>handoverTrackedOrderStock(tx,'shop','mix','handover-carton',
    [{invoiceLineId:'carton',quantity:'1'}],'actor'));
  assert.equal(db.state.products.soap.stock_on_hand,'120');
  const replay=await db.tx(tx=>handoverTrackedOrderStock(tx,'shop','mix','handover-carton',
    [{invoiceLineId:'carton',quantity:'1'}],'actor'));
  assert.equal(replay.replayed,true);
  db.event('handover-rest','mix');
  await db.tx(tx=>handoverTrackedOrderStock(tx,'shop','mix','handover-rest',
    [{invoiceLineId:'box',quantity:'1'},{invoiceLineId:'piece',quantity:'3'}],'actor'));
  assert.equal(db.state.products.soap.stock_on_hand,'105');
  assert.equal(db.state.products.soap.reserved_pieces,'0');
  assert.deepEqual(db.state.movements.map(x=>x.delta_pieces).sort((a,b)=>a-b),[-120,-12,-3]);
  assert.equal(db.state.movements.length,3);
});

test('MUS-02A same-product mixed-unit insufficient stock never writes partial movements',async()=>{
  const db=new FakeStockDb();db.invoice('mix');db.product('soap',130);
  db.line('mix','carton','soap','1');
  db.line('mix','box','soap','1');
  Object.assign(db.state.lines.carton,{selling_factor:'120',selling_unit_id:'carton'});
  Object.assign(db.state.lines.box,{selling_factor:'12',selling_unit_id:'box'});
  await assert.rejects(db.tx(tx=>reserveTrackedOrderStock(tx,'shop','mix')),/পর্যাপ্ত/);
  assert.equal(db.state.products.soap.stock_on_hand,'130');
  assert.equal(db.state.products.soap.reserved_pieces,'0');
  assert.equal(db.state.movements.length,0);
});
