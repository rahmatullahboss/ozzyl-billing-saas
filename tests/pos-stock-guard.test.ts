import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hasRoomForOne,stockLimitError} from '../web/retail/pos-stock-guard.js';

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
test('tracked guard emits actionable Bengali text',()=>{
  assert.match(stockLimitError(tracked),/পর্যাপ্ত স্টক নেই/);
  assert.match(stockLimitError(tracked),/2 পিস/);
});
