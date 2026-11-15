import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sellingUnitBody,sellingUnitUpdateBody} from '../src/retail/selling-unit-schema.js';
import {defineSellingUnits,quoteSellingUnit} from '../shared/selling-units.js';

const box={
 code:'BOX',label:'Box',baseUnitsPerUnit:'12',retailPriceMinor:'15000',
 wholesalePriceMinor:'14000',wholesaleMinQuantity:'5',
 parentCode:'PCS',barcode:'BOX-012',active:true
};
const carton={
 code:'CARTON',label:'Carton',baseUnitsPerUnit:'120',retailPriceMinor:'130000',
 wholesalePriceMinor:null,wholesaleMinQuantity:null,
 parentCode:'BOX',barcode:'CARTON-120',active:true
};
test('MUS-01 schema: positive factor, exact minor money, strict no browser privilege flags',()=>{
 const parsed=sellingUnitBody.parse(box);
 assert.equal(parsed.baseUnitsPerUnit,'12');
 assert.equal(parsed.wholesalePriceMinor,'14000');
 for(const bad of [
  {...box,baseUnitsPerUnit:'0'}, {...box,baseUnitsPerUnit:'1.5'},
  {...box,retailPriceMinor:15000}, {...box,retailPriceMinor:'0.1'},
  {...box,wholesaleMinQuantity:null}, {...box,wholesalePriceMinor:null},
  {...box,wholesaleAuthorized:true}, {...box,barcode:'Z\u0000'}
 ])assert.equal(sellingUnitBody.safeParse(bad).success,false,JSON.stringify(bad));
});
test('MUS-01 schema: immutable edition has optimistic version and reason',()=>{
 const parsed=sellingUnitUpdateBody.parse({...box,expectedVersion:3,reason:'Price change'});
 assert.equal(parsed.expectedVersion,3);
 for(const bad of [
  {...box,expectedVersion:0,reason:'Price change'},
  {...box,expectedVersion:2,reason:'x'},
  {...box,expectedVersion:2,reason:'Price change',isDefault:true}
 ])assert.equal(sellingUnitUpdateBody.safeParse(bad).success,false);
});
test('MUS-01 exact carton -> box -> piece, with intentional independent pricing',()=>{
 const units=defineSellingUnits({defaultUnitCode:'PCS',defaultRetailPriceMinor:'1500',
  extraUnits:[box,carton]});
 assert.deepEqual(units.map(u=>u.code),['PCS','BOX','CARTON']);
 assert.equal(quoteSellingUnit({unit:units[1],quantity:'1'}).baseStockUnits,'12');
 assert.equal(quoteSellingUnit({unit:units[1],quantity:'1'}).lineTotalMinor,'15000');
 assert.equal(quoteSellingUnit({unit:units[2],quantity:'2'}).baseStockUnits,'240');
 assert.equal(quoteSellingUnit({unit:units[0],quantity:'12'}).lineTotalMinor,'18000');
 assert.equal(quoteSellingUnit({unit:units[1],quantity:'5',mode:'WHOLESALE',
  wholesaleAuthorized:true}).lineTotalMinor,'70000');
 assert.throws(()=>quoteSellingUnit({unit:units[1],quantity:'4',mode:'WHOLESALE',
   wholesaleAuthorized:true}),/WHOLESALE_MIN_QUANTITY/);
 assert.throws(()=>quoteSellingUnit({unit:units[1],quantity:'5',mode:'WHOLESALE'}),/WHOLESALE_UNAUTHORIZED/);
});
test('MUS-01 nested unit validation rejects ambiguous parents and duplicate product-unit barcode',()=>{
 const valid={defaultUnitCode:'PCS',defaultRetailPriceMinor:'1500',extraUnits:[box,carton]} as const;
 assert.throws(()=>defineSellingUnits({...valid,extraUnits:[box,{...carton,baseUnitsPerUnit:'119'}]}),
  /SELLING_UNIT_PARENT_RATIO_INVALID/);
 assert.throws(()=>defineSellingUnits({...valid,extraUnits:[box,{...carton,barcode:box.barcode}]}),
  /SELLING_UNIT_BARCODE_DUPLICATE/);
 assert.throws(()=>defineSellingUnits({...valid,extraUnits:[box,{...carton,parentCode:'MISSING'}]}),
  /SELLING_UNIT_PARENT_MISSING/);
});
