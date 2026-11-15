import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defineSellingUnits,quoteSellingUnit} from '../shared/selling-units.js';

function biscuit(){
  return defineSellingUnits({
    defaultUnitCode:'PCS',defaultRetailPriceMinor:'1500',extraUnits:[
      {code:'BOX',label:'Box',baseUnitsPerUnit:'12',retailPriceMinor:'15000',
       wholesalePriceMinor:'13000',wholesaleMinQuantity:'5',parentCode:'PCS',barcode:'BOX-123'},
      {code:'CARTON',label:'Carton',baseUnitsPerUnit:'120',retailPriceMinor:'140000',
       parentCode:'BOX',barcode:'CARTON-123'}
    ]
  });
}
test('carton -> box -> piece uses one canonical base-stock total',()=>{
  const [piece,box,carton]=biscuit();
  assert.equal(piece.baseUnitsPerUnit,'1');
  assert.equal(box.baseUnitsPerUnit,'12');
  assert.equal(carton.baseUnitsPerUnit,'120');
  assert.deepEqual(quoteSellingUnit({unit:box,quantity:'1'}),{
    code:'BOX',quantity:'1',baseStockUnits:'12',unitPriceMinor:'15000',
    lineTotalMinor:'15000',priceMode:'RETAIL'
  });
  assert.equal(quoteSellingUnit({unit:carton,quantity:'2'}).baseStockUnits,'240');
  assert.equal(quoteSellingUnit({unit:piece,quantity:'5'}).baseStockUnits,'5');
  assert.equal(240+5+12,257);
});
test('same product supports retail and server-authorized wholesale tier',()=>{
  const box=biscuit()[1];
  assert.throws(()=>quoteSellingUnit({unit:box,quantity:'5',mode:'WHOLESALE'}),/WHOLESALE_UNAUTHORIZED/);
  assert.throws(()=>quoteSellingUnit({unit:box,quantity:'4',mode:'WHOLESALE',wholesaleAuthorized:true}),/WHOLESALE_MIN_QUANTITY/);
  const q=quoteSellingUnit({unit:box,quantity:'5',mode:'WHOLESALE',wholesaleAuthorized:true});
  assert.deepEqual(q,{code:'BOX',quantity:'5',baseStockUnits:'60',unitPriceMinor:'13000',
    lineTotalMinor:'65000',priceMode:'WHOLESALE'});
  assert.equal(quoteSellingUnit({unit:box,quantity:'5',mode:'RETAIL'}).lineTotalMinor,'75000');
});
test('measured products retain existing stock base precision across kg/g and litre/ml',()=>{
  const rice=defineSellingUnits({defaultUnitCode:'KG',defaultRetailPriceMinor:'7000',extraUnits:[
    {code:'G',label:'Gram',baseUnitsPerUnit:'1',retailPriceMinor:'7'}
  ]});
  assert.equal(quoteSellingUnit({unit:rice[0],quantity:'0.125'}).baseStockUnits,'125');
  assert.equal(quoteSellingUnit({unit:rice[1],quantity:'125'}).baseStockUnits,'125');
  const oil=defineSellingUnits({defaultUnitCode:'L',defaultRetailPriceMinor:'20000',extraUnits:[
    {code:'ML',label:'Millilitre',baseUnitsPerUnit:'1',retailPriceMinor:'20'}
  ]});
  assert.equal(quoteSellingUnit({unit:oil[0],quantity:'0.5'}).baseStockUnits,'500');
  assert.equal(quoteSellingUnit({unit:oil[1],quantity:'500'}).baseStockUnits,'500');
});
test('fractional package allowed only when canonical stock remains whole',()=>{
  const [piece,box,carton]=biscuit();
  assert.equal(quoteSellingUnit({unit:box,quantity:'0.5'}).baseStockUnits,'6');
  assert.equal(quoteSellingUnit({unit:carton,quantity:'0.025'}).baseStockUnits,'3');
  assert.throws(()=>quoteSellingUnit({unit:box,quantity:'0.001'}),/FRACTIONAL_BASE_UNIT/);
  assert.throws(()=>quoteSellingUnit({unit:piece,quantity:'0.5'}),/FRACTIONAL_BASE_UNIT/);
});
test('poisha half-up rounding uses integer arithmetic, not binary float',()=>{
  const pair=defineSellingUnits({defaultUnitCode:'PCS',defaultRetailPriceMinor:'1',extraUnits:[
    {code:'PAIR',label:'Pair',baseUnitsPerUnit:'2',retailPriceMinor:'1',parentCode:'PCS'}
  ]})[1];
  const q=quoteSellingUnit({unit:pair,quantity:'1.5'});
  assert.equal(q.baseStockUnits,'3');
  assert.equal(q.lineTotalMinor,'2'); // 1.5 poisha rounded once to 2
});
test('reject broken parent ratios, duplicate units/barcodes, overflow and malformed decimals',()=>{
  assert.throws(()=>defineSellingUnits({defaultUnitCode:'PCS',defaultRetailPriceMinor:'100',extraUnits:[
    {code:'BOX',label:'Box',baseUnitsPerUnit:'12',retailPriceMinor:'1000',parentCode:'MISSING'}
  ]}),/PARENT_MISSING/);
  assert.throws(()=>defineSellingUnits({defaultUnitCode:'PCS',defaultRetailPriceMinor:'100',extraUnits:[
    {code:'BOX',label:'Box',baseUnitsPerUnit:'12',retailPriceMinor:'1000',parentCode:'CARTON'},
    {code:'CARTON',label:'Carton',baseUnitsPerUnit:'120',retailPriceMinor:'10000',parentCode:'BOX'}
  ]}),/PARENT_RATIO_INVALID/);
  assert.throws(()=>defineSellingUnits({defaultUnitCode:'PCS',defaultRetailPriceMinor:'100',extraUnits:[
    {code:'Box',label:'Box',baseUnitsPerUnit:'12',retailPriceMinor:'1000'},
    {code:'BOX',label:'Box2',baseUnitsPerUnit:'24',retailPriceMinor:'2000'}
  ]}),/DUPLICATE/);
  assert.throws(()=>defineSellingUnits({defaultUnitCode:'PCS',defaultRetailPriceMinor:'100',extraUnits:[
    {code:'BOX',label:'Box',baseUnitsPerUnit:'12',retailPriceMinor:'1000',barcode:'12345'},
    {code:'CARTON',label:'Carton',baseUnitsPerUnit:'120',retailPriceMinor:'10000',barcode:'12345'}
  ]}),/BARCODE_DUPLICATE/);
  const piece=biscuit()[0];
  for(const quantity of ['0','-1','1.0009','1e3','00.5','0.001','10000000'])
    assert.throws(()=>quoteSellingUnit({unit:piece,quantity}));
  assert.throws(()=>quoteSellingUnit({unit:biscuit()[2],quantity:'9999999'}),/SELLING_STOCK_LIMIT/);
  assert.throws(()=>defineSellingUnits({defaultUnitCode:'PCS',defaultRetailPriceMinor:'100',extraUnits:[
    {code:'BOX',label:'Box',baseUnitsPerUnit:'12',retailPriceMinor:'1000',wholesalePriceMinor:'900'}
  ]}),/PAIR_REQUIRED/);
  assert.throws(()=>quoteSellingUnit({unit:{...piece,active:false},quantity:'1'}),/INACTIVE/);
});
