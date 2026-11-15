import test from 'node:test';
import assert from 'node:assert/strict';
import type {PoolClient} from 'pg';
import {resolveSellingUnitCheckoutLinesTx,resolveSellingUnitBarcodeTx} from '../src/selling-unit-checkout.js';
import {canonicalSellingBaseUnits} from '../src/selling-unit-stock.js';
import {sellingQuantityLabel,sellingPriceSuffix,remainingSellingQuantity} from '../web/selling-unit-display.js';
import {quoteSellingUnit,type NormalizedSellingUnit} from '../shared/selling-units.js';

const shop='11111111-1111-4111-8111-111111111111';
const other='22222222-2222-4222-8222-222222222222';
const actor='33333333-3333-4333-8333-333333333333';
const product='44444444-4444-4444-8444-444444444444';
const box='55555555-5555-4555-8555-555555555555';
const carton='66666666-6666-4666-8666-666666666666';
const row=(id:string,code:string,factor:string,unitPrice:string,active=true)=>({
 id,product_id:product,code,label:code,base_units_per_unit:factor,retail_price_minor:unitPrice,
 wholesale_price_minor:'11000',wholesale_min_quantity:'5',barcode_code:code+'-QR',version:3,
 active,name:'Soap',product_active:true,unit_code:'PCS'
});
function transaction({role='OWNER',active=true,records=[row(box,'BOX','12','14999'),row(carton,'CARTON','120','140000')],
 membership=true}:{role?:string;active?:boolean;records?:Array<ReturnType<typeof row>>;membership?:boolean}={}){
 const queries:Array<{sql:string;params:unknown[]}>= [];
 const tx={
  async query(sql:string,params:unknown[]=[]){
    queries.push({sql,params});
    if(sql.startsWith('SELECT role,active FROM memberships'))
      return {rows:membership?[{role,active}]:[],rowCount:membership?1:0};
    if(sql.includes('FROM product_selling_units u')){
      const selected=records.find(r=>r.id===params[1]&&r.product_id===params[2]&&params[0]===shop);
      return {rows:selected?[selected]:[],rowCount:selected?1:0};
    }
    throw new Error('UNEXPECTED_QUERY '+sql);
  }
 };
 return {tx:tx as unknown as PoolClient,queries};
}
const choose=(id:string,quantity:string,unitPriceMinor:number,mode?:'RETAIL'|'WHOLESALE')=>({
 description:'Soap',productId:product,sellingUnitId:id,quantity,unitPriceMinor,
 ...(mode?{sellingPriceMode:mode}:{})
});
const unit=(code:string,factor:string,price:string):NormalizedSellingUnit=>({
 code,label:code,baseUnitsPerUnit:factor,retailPriceMinor:price,
 wholesalePriceMinor:null,wholesaleMinQuantity:null,parentCode:null,barcode:null,active:true
});

test('one physical base-stock: 2 cartons received, carton+box+three pieces leave 105',async()=>{
 const {tx}=transaction();
 const posted=await resolveSellingUnitCheckoutLinesTx(tx,shop,actor,[
   choose(carton,'1',140000),choose(box,'1',14999)
 ]);
 const consumed=posted.reduce((a,b)=>a+Number(b.sellingSnapshot!.baseStockUnits),0)
    +canonicalSellingBaseUnits('3','PCS');
 assert.equal(consumed,135);
 assert.equal(2*120-consumed,105);
 assert.equal(posted[0].sellingSnapshot!.sellingFactor,'120');
 assert.equal(posted[1].sellingSnapshot!.sellingFactor,'12');
 assert.equal(posted[1].sellingSnapshot!.sellingUnitVersion,3);
});
test('box price is not inferred by dividing into pieces, all money exact integer',()=>{
 const boxed=quoteSellingUnit({unit:unit('BOX','12','14999'),quantity:'1'});
 const pieces=quoteSellingUnit({unit:unit('PCS','1','1500'),quantity:'12'});
 assert.equal(boxed.lineTotalMinor,'14999');
 assert.equal(pieces.lineTotalMinor,'18000');
 assert.equal(boxed.baseStockUnits,pieces.baseStockUnits);
});
test('cashier cannot authorize wholesale; owner must meet minimum quantity',async()=>{
 const cashier=transaction({role:'CASHIER'});
 await assert.rejects(
  resolveSellingUnitCheckoutLinesTx(cashier.tx,shop,actor,[choose(box,'5',11000,'WHOLESALE')]),
  {code:'WHOLESALE_UNAUTHORIZED',statusCode:403}
 );
 const owner=transaction();
 await assert.rejects(
  resolveSellingUnitCheckoutLinesTx(owner.tx,shop,actor,[choose(box,'4',11000,'WHOLESALE')]),
  {code:'WHOLESALE_MIN_QUANTITY'}
 );
 const approved=await resolveSellingUnitCheckoutLinesTx(owner.tx,shop,actor,[choose(box,'5',11000,'WHOLESALE')]);
 assert.equal(approved[0].sellingSnapshot!.sellingPriceTier,'WHOLESALE');
 assert.equal(approved[0].sellingSnapshot!.baseStockUnits,'60');
});
test('client price, cross-tenant identity, revoked actor, and inactive unit fail closed',async()=>{
 await assert.rejects(resolveSellingUnitCheckoutLinesTx(transaction().tx,shop,actor,[choose(box,'1',1)]),{code:'SELLING_UNIT_PRICE_STALE'});
 await assert.rejects(resolveSellingUnitCheckoutLinesTx(transaction().tx,other,actor,[choose(box,'1',14999)]),{code:'SELLING_UNIT_UNAVAILABLE'});
 await assert.rejects(resolveSellingUnitCheckoutLinesTx(transaction({active:false}).tx,shop,actor,[choose(box,'1',14999)]),{code:'SELLING_UNIT_ACTOR_REVOKED'});
 await assert.rejects(resolveSellingUnitCheckoutLinesTx(transaction({records:[row(box,'BOX','12','14999',false)]}).tx,shop,actor,[choose(box,'1',14999)]),{code:'SELLING_UNIT_UNAVAILABLE'});
});
test('legacy Piece/KG/L and old invoice lines do not require selling-unit table',async()=>{
 const {tx,queries}=transaction({membership:false});
 const old=await resolveSellingUnitCheckoutLinesTx(tx,shop,actor,[{description:'Rice',quantity:'0.125',unitPriceMinor:8000}]);
 assert.equal(old[0].sellingSnapshot,null);
 assert.equal(queries.length,0);
 assert.equal(canonicalSellingBaseUnits('0.125','KG'),125);
 assert.equal(canonicalSellingBaseUnits('0.250','L'),250);
 assert.equal(canonicalSellingBaseUnits('2','PCS'),2);
});
test('fractional piece, incomplete snapshot and malformed factors reject before mutations',()=>{
 assert.throws(()=>canonicalSellingBaseUnits('0.001','PCS'),{code:'WHOLE_PIECES_REQUIRED'});
 assert.throws(()=>canonicalSellingBaseUnits('1','PCS',undefined,box),{code:'SELLING_SNAPSHOT_MISSING'});
 assert.throws(()=>canonicalSellingBaseUnits('0.001','PCS','12',box),{code:'FRACTIONAL_BASE_UNIT_NOT_SUPPORTED'});
 assert.throws(()=>canonicalSellingBaseUnits('2','PCS','0',box),{code:'SELLING_FACTOR_INVALID'});
 assert.equal(canonicalSellingBaseUnits('0.5','PCS','12',box),6);
});

test('receipt and handover display preserve original sold units and legacy measured units',()=>{
 const boxLine={quantity:'1',unitCode:'PCS' as const,sellingUnitCode:'BOX'};
 assert.equal(sellingQuantityLabel(boxLine),'1 BOX');
 assert.equal(sellingPriceSuffix(boxLine),' / BOX');
 assert.equal(remainingSellingQuantity('1.25','0.5'),'0.75');
 assert.equal(sellingQuantityLabel({...boxLine,quantity:remainingSellingQuantity('1.25','0.5')}),'0.75 BOX');
 assert.equal(sellingQuantityLabel({quantity:'0.25',unitCode:'KG'}),'250 গ্রাম');
 assert.throws(()=>remainingSellingQuantity('1','1.001'),/OVER_DELIVERY/);
});

test('barcode lookup is shop scoped, quote-only and preserves legacy scan when schema absent',async()=>{
 const lookup=(ready:boolean,tenant:string,collision=false)=>({
   query:async(sql:string,params:unknown[]=[])=>{
     if(sql.includes('to_regclass'))return {rows:[{ready}],rowCount:1};
     if(sql.includes('FROM product_selling_units u JOIN catalog_products p')){
       if(tenant!==shop||params[0]!==shop)return {rows:[],rowCount:0};
       return {rows:[{...row(box,'BOX','12','14999'),sku:'SKU',track_stock:true,
         stock_on_hand:'240',reserved_pieces:'24',product_barcode:null}],rowCount:1};
     }
     if(sql.includes('LEFT JOIN product_barcode_aliases'))
       return {rows:collision?[{id:product}]:[],rowCount:collision?1:0};
     throw Error('UNEXPECTED '+sql);
   }
 });
 const none=await resolveSellingUnitBarcodeTx(lookup(false,shop) as unknown as PoolClient,shop,'BOX-QR');
 assert.equal(none,null);
 const match=await resolveSellingUnitBarcodeTx(lookup(true,shop) as unknown as PoolClient,shop,'BOX-QR');
 assert.equal(match?.sellingUnit.baseStockUnits,'12');
 assert.equal(match?.sellingUnit.sellingFactor,'12');
 assert.equal(match?.product.availablePieces,216);
 assert.equal(await resolveSellingUnitBarcodeTx(lookup(true,other) as unknown as PoolClient,other,'BOX-QR'),null);
 await assert.rejects(resolveSellingUnitBarcodeTx(lookup(true,shop,true) as unknown as PoolClient,shop,'BOX-QR'),
   {code:'SELLING_UNIT_BARCODE_COLLISION'});
});
