import {test} from 'node:test';
import assert from 'node:assert/strict';
import {availableStock,hasRoomForOne,scannedLinesFitCart,stockLimitError} from '../web/retail/pos-stock-guard.js';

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
test('scale scanner counts reusable blank row against exact 50-line invoice limit',()=>{
  const full=Array.from({length:50},(_,i)=>({productId:'item-'+i,description:'Product '+i}));
  assert.equal(scannedLinesFitCart(full,1),false,'full cart cannot receive a new scale barcode');
  const draft=[...full.slice(0,49),{description:''}];
  assert.equal(scannedLinesFitCart(draft,1),true,'one blank row can be filled at capacity');
  assert.equal(scannedLinesFitCart(draft,2),false,'two additional weighed barcodes would overrun');
  assert.equal(scannedLinesFitCart([],50),true);
  assert.equal(scannedLinesFitCart([],51),false);
});
test('unit scanner cannot create 51st row, but can reuse the empty draft slot',()=>{
  const rows=Array.from({length:49},(_,i)=>({productId:'item-'+i,description:'P '+i}));
  assert.equal(scannedLinesFitCart(rows,1),true,'new distinct selling unit is one line');
  assert.equal(scannedLinesFitCart([...rows,{productId:'final',description:'Final'}],1),false);
  assert.equal(scannedLinesFitCart([...rows,{description:'   '}],1),true);
  assert.equal(scannedLinesFitCart(rows,0),false);
  assert.equal(scannedLinesFitCart(rows,1.2),false);
});
test('ordinary scan and quick-add may reuse one draft row, but never append the 51st',()=>{
  const cart=Array.from({length:50},(_,i)=>({productId:'sku-'+i,description:'Product '+i}));
  assert.equal(scannedLinesFitCart(cart,1),false,'distinct normal product cannot overrun a full bill');
  assert.equal(scannedLinesFitCart([...cart.slice(0,49),{description:'   '}],1),true,
    'ordinary scan may fill a draft row even at the 50-line boundary');
  assert.equal(scannedLinesFitCart(cart.slice(0,49),1),true,'49 full rows permit one new row');
  assert.equal(scannedLinesFitCart(cart.slice(0,49),2),false,'two new rows would exceed the limit');
});
test('tracked guard emits actionable Bengali text',()=>{
  assert.match(stockLimitError(tracked),/পর্যাপ্ত স্টক নেই/);
  assert.match(stockLimitError(tracked),/2 পিস/);
});
