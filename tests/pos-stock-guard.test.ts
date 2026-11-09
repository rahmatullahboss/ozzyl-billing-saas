import {test} from 'node:test';
import assert from 'node:assert/strict';
import {availableStock,hasRoomForOne,stockLimitError} from '../web/retail/pos-stock-guard.js';

const tracked={id:'item-a',name:'A পণ্য',trackStock:true,stockOnHand:2};
test('stock guard allows first and second scans, rejects third',()=>{
  assert.equal(hasRoomForOne([],tracked),true);
  assert.equal(hasRoomForOne([{productId:'item-a',quantity:'1'}],tracked),true);
  assert.equal(hasRoomForOne([{productId:'item-a',quantity:'2'}],tracked),false);
});
test('stock guard adds quantities across duplicate cart lines',()=>{
  assert.equal(hasRoomForOne([
    {productId:'item-a',quantity:'1'},
    {productId:'other',quantity:'100'},
    {productId:'item-a',quantity:'1'}
  ],tracked),false);
});
test('stock guard rejects zero, negative and invalid quantity in tracked line',()=>{
  assert.equal(hasRoomForOne([], {...tracked,stockOnHand:0}),false);
  assert.equal(hasRoomForOne([{productId:'item-a',quantity:'oops'}],tracked),false);
  assert.equal(hasRoomForOne([{productId:'item-a',quantity:'-1'}],tracked),false);
});
test('untracked products are not limited by stock',()=>{
  assert.equal(hasRoomForOne([{productId:'item-a',quantity:'999'}],{...tracked,trackStock:false,stockOnHand:0}),true);
});
test('reserved stock is excluded from available scanner stock',()=>{
  const reserved={...tracked,stockOnHand:10,reservedPieces:8,availablePieces:2};
  assert.equal(availableStock(reserved),2);
  assert.equal(hasRoomForOne([{productId:'item-a',quantity:'1'}],reserved),true);
  assert.equal(hasRoomForOne([{productId:'item-a',quantity:'2'}],reserved),false);
  assert.match(stockLimitError(reserved),/2 পিস/);
});
test('reserved fallback and invalid available counts fail closed',()=>{
  assert.equal(availableStock({...tracked,stockOnHand:5,reservedPieces:4}),1);
  assert.equal(hasRoomForOne([{productId:'item-a',quantity:'1'}],{...tracked,stockOnHand:5,reservedPieces:4}),false);
  assert.equal(hasRoomForOne([],{...tracked,availablePieces:-1}),false);
});
test('weighted quick add keeps one gram-based inventory and refuses overstock',()=>{
  const dates={...tracked,name:'খেজুর',unitCode:'KG' as const,stockOnHand:5000};
  assert.equal(hasRoomForOne([],dates),true);
  assert.equal(hasRoomForOne([{productId:'item-a',quantity:'4.900'}],dates),true);
  assert.equal(hasRoomForOne([{productId:'item-a',quantity:'5'}],dates),false);
  assert.match(stockLimitError(dates),/5 কেজি/);
});
test('tracked guard emits actionable Bengali text',()=>{
  assert.match(stockLimitError(tracked),/পর্যাপ্ত স্টক নেই/);
  assert.match(stockLimitError(tracked),/2 পিস/);
});
