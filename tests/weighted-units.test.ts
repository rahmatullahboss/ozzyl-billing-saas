import {test} from 'node:test';
import assert from 'node:assert/strict';
import {piecesFromQuantity,StockError} from '../src/stock.js';
import {formatSaleQuantity} from '../shared/quantity-units.js';

test('5 kg loose dates sell in grams against one canonical stock',()=>{
  const initial=piecesFromQuantity('5','KG');
  assert.equal(initial,5000);
  const after100=initial-piecesFromQuantity('0.100','KG');
  const after200=after100-piecesFromQuantity('0.200','KG');
  const after500=after200-piecesFromQuantity('0.500','KG');
  const afterKg=after500-piecesFromQuantity('1','KG');
  assert.equal(afterKg,3200);
});
test('litres and metres convert to exact base millilitres and millimetres',()=>{
  assert.equal(piecesFromQuantity('2.250','L'),2250);
  assert.equal(piecesFromQuantity('0.125','M'),125);
  assert.equal(piecesFromQuantity('50','CM'),500);
});
test('receipt shows measured quantity and conversion without float drift',()=>{
  assert.equal(formatSaleQuantity('0.100','KG'),'100 গ্রাম');
  assert.equal(formatSaleQuantity('1.250','KG'),'1.25 কেজি');
  assert.equal(formatSaleQuantity('0.250','L'),'250 মিলিলিটার');
  assert.equal(formatSaleQuantity('0.120','M'),'12 সেন্টিমিটার');
  assert.equal(formatSaleQuantity('2','PCS'),'2');
});
test('legacy pieces remain integral; unrepresentable fractional base units fail closed',()=>{
  assert.equal(piecesFromQuantity('2'),2);
  assert.throws(()=>piecesFromQuantity('0.1'),(e:unknown)=>e instanceof StockError && e.code==='WHOLE_PIECES_REQUIRED');
  assert.throws(()=>piecesFromQuantity('0.0001','KG'),Error);
  assert.throws(()=>piecesFromQuantity('0.001','G'),(e:unknown)=>e instanceof StockError);
});
