import {test} from 'node:test';
import assert from 'node:assert/strict';
import {serialPieceCountForUi} from '../web/serial-physical-quantity.js';

test('Carton / Box / Piece UI chooses one serial per immutable physical piece',()=>{
  assert.equal(serialPieceCountForUi('1','12'),12);
  assert.equal(serialPieceCountForUi('2','4'),8);
  assert.equal(serialPieceCountForUi('1','1'),1);
  assert.equal(serialPieceCountForUi('1'),1);
  assert.equal(serialPieceCountForUi('0.5','2'),1);
  assert.equal(serialPieceCountForUi('25','2'),50);
});
test('rejects unsafe serial quantities and missing/invalid conversions',()=>{
  for(const [qty,factor] of [
    ['2','0'],['1',''],['0','2'],['0.5','3'],['1.001','1'],
    ['51','1'],['-1','1'],['1.5','1'],['1.0001','2'],
    ['2','NaN'],['2','1.5'],['999999999999999','3']
  ])assert.equal(serialPieceCountForUi(qty,factor),null,qty+' '+factor);
});
