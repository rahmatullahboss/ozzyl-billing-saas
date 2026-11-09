import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formatReturnStockCounts} from '../web/retail/return-stock-summary.js';

test('piece-only refund preserves exact old result text',()=>{
  assert.equal(formatReturnStockCounts([{baseUnits:1,unitCode:'PCS'}]),'1 পিস');
  assert.equal(formatReturnStockCounts([{baseUnits:0,unitCode:'PCS'}]),'0 পিস');
});
test('different product units never sum grams with pieces or millilitres',()=>{
  assert.equal(formatReturnStockCounts([{baseUnits:500,unitCode:'KG'},{baseUnits:2,unitCode:'PCS'},
    {baseUnits:125,unitCode:'L'}]),'0.5 কেজি · 2 পিস · 0.125 লিটার');
});
test('same unit groups exact stock across multiple lines, malformed results fail closed',()=>{
  assert.equal(formatReturnStockCounts([{baseUnits:100,unitCode:'KG'},{baseUnits:200,unitCode:'KG'}]),'0.3 কেজি');
  assert.equal(formatReturnStockCounts([{baseUnits:-1,unitCode:'PCS'}]),'পরিমাণ যাচাই করুন');
});
