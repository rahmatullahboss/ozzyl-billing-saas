import test from 'node:test';
import assert from 'node:assert/strict';
import {
  planExactSerialPackSale,selectExactSerialPackHandover,
  type SerialPackSnapshot,type PackContainer,type PackPiece,
  type SerialPackSellingLine,SerialPackInvariantError
} from '../shared/serial-physical-pack-plan.js';
const origin={shopId:'shop-a',productId:'product-a',locationId:'loc-a',
  receiptLineId:'receipt-a',batchKey:'batch-a',expiryDate:'2028-01-01'};
const container=(id:string,kind:PackContainer['kind'],capacity:number,parentCartonId:string|null):PackContainer=>
  ({...origin,id,kind,capacity,parentCartonId,state:'SEALED'});
const piece=(id:string,boxId:string|null):PackPiece=>
  ({...origin,unitId:id,serialKey:'serial-'+id,boxId,state:'AVAILABLE'});
const fixture=():SerialPackSnapshot=>({...origin,
  containers:[container('c','CARTON',2,null),container('b1','BOX',2,'c'),
    container('b2','BOX',2,'c'),container('b3','BOX',2,null),container('b4','BOX',2,null)],
  pieces:[piece('1','b1'),piece('2','b1'),piece('3','b2'),piece('4','b2'),
    piece('5','b3'),piece('6','b3'),piece('7','b4'),piece('8','b4'),piece('9',null)]});
const line=(lineId:string,kind:SerialPackSellingLine['kind'],baseFactor:number,...physicalIds:string[]):SerialPackSellingLine=>
  ({lineId,kind,baseFactor,quantity:physicalIds.length,physicalIds});
const rejects=(fn:()=>unknown,code:string)=>assert.throws(fn,
  (e:unknown)=>e instanceof SerialPackInvariantError&&e.code===code);
test('mixed carton, box and loose sale derives exact original serials without mutation',()=>{
  const s=fixture(),before=structuredClone(s);
  const plan=planExactSerialPackSale(s,[line('a','CARTON',4,'c'),line('b','BOX',2,'b3'),line('p','PIECE',1,'9')]);
  assert.deepEqual(plan.map(x=>x.basePieces),[4,2,1]);
  assert.deepEqual(plan[0].groups[0].containerIds,['b1','b2','c']);
  assert.deepEqual(plan[0].groups[0].unitIds,['1','2','3','4']);
  assert.deepEqual(plan[1].groups[0].serialKeys,['SERIAL-5','SERIAL-6']);
  assert.deepEqual(plan[2].groups[0].unitIds,['9']);
  assert.equal(new Set(plan.flatMap(l=>l.groups.flatMap(g=>g.unitIds))).size,7);
  assert.deepEqual(s,before);
  assert(Object.isFrozen(plan)&&Object.isFrozen(plan[0].groups[0].unitIds));
});
test('reject boxed child, nested box, unknown IDs and incorrect selling factors',()=>{
  const s=fixture();
  rejects(()=>planExactSerialPackSale(s,[line('a','BOX',2,'b1')]),'SERIAL_PACK_SALE_CONTAINER_NOT_AVAILABLE');
  rejects(()=>planExactSerialPackSale(s,[line('a','PIECE',1,'1')]),'SERIAL_PACK_PIECE_NOT_LOOSE_AVAILABLE');
  rejects(()=>planExactSerialPackSale(s,[line('a','CARTON',2,'c')]),'SERIAL_PACK_SALE_FACTOR_OR_AVAILABILITY_MISMATCH');
  rejects(()=>planExactSerialPackSale(s,[line('a','BOX',4,'b3')]),'SERIAL_PACK_SALE_FACTOR_OR_AVAILABILITY_MISMATCH');
  rejects(()=>planExactSerialPackSale(s,[line('a','BOX',2,'absent')]),'SERIAL_PACK_SALE_CONTAINER_NOT_AVAILABLE');
  rejects(()=>planExactSerialPackSale(s,[line('a','PIECE',2,'9')]),'SERIAL_PACK_SALE_FACTOR_INVALID');
});
test('reject duplicate containers, duplicate serial selections and duplicate lines',()=>{
  const s=fixture();
  rejects(()=>planExactSerialPackSale(s,[line('a','BOX',2,'b3','b3')]),'SERIAL_PACK_SALE_SELECTION_COUNT');
  rejects(()=>planExactSerialPackSale(s,[line('a','BOX',2,'b3'),line('b','BOX',2,'b3')]),'SERIAL_PACK_SALE_DUPLICATE_CONTAINER');
  rejects(()=>planExactSerialPackSale(s,[line('a','PIECE',1,'9'),line('b','PIECE',1,'9')]),'SERIAL_PACK_SALE_DUPLICATE_UNIT');
  rejects(()=>planExactSerialPackSale(s,[line('a','BOX',2,'b3'),line('a','BOX',2,'b4')]),'SERIAL_PACK_SALE_DUPLICATE_LINE');
});
test('reject foreign provenance, non-available or incomplete membership',()=>{
  const s=fixture();
  rejects(()=>planExactSerialPackSale({...s,pieces:s.pieces.map(p=>p.unitId==='9'?{...p,locationId:'foreign'}:p)},[line('a','PIECE',1,'9')]),'SERIAL_PACK_PIECE_SCOPE');
  rejects(()=>planExactSerialPackSale({...s,pieces:s.pieces.map(p=>p.unitId==='5'?{...p,state:'ALLOCATED'}:p)},[line('a','BOX',2,'b3')]),'SERIAL_PACK_BOX_CONTENTS');
  rejects(()=>planExactSerialPackSale({...s,pieces:s.pieces.filter(p=>p.unitId!=='5')},[line('a','BOX',2,'b3')]),'SERIAL_PACK_BOX_CONTENTS');
  rejects(()=>planExactSerialPackSale({...s,pieces:s.pieces.map(p=>p.unitId==='9'?{...p,state:'DELIVERED'}:p)},[line('a','PIECE',1,'9')]),'SERIAL_PACK_PIECE_NOT_LOOSE_AVAILABLE');
});
test('partial handover and release require complete original allocated packs',()=>{
  const [original]=planExactSerialPackSale(fixture(),[line('a','BOX',2,'b3','b4')]);
  assert.deepEqual(selectExactSerialPackHandover(original,['b3'],1,['5','6','7','8']),['5','6']);
  assert.deepEqual(selectExactSerialPackHandover(original,['b4'],1,['7','8']),['7','8']);
  rejects(()=>selectExactSerialPackHandover(original,['b3'],1,['7','8']),'SERIAL_PACK_HANDOVER_ORIGINAL_ALLOCATION_REQUIRED');
  rejects(()=>selectExactSerialPackHandover(original,['b4'],1,['7']),'SERIAL_PACK_HANDOVER_ORIGINAL_ALLOCATION_REQUIRED');
  rejects(()=>selectExactSerialPackHandover(original,['b1'],1,['1','2']),'SERIAL_PACK_HANDOVER_ORIGINAL_ALLOCATION_REQUIRED');
  rejects(()=>selectExactSerialPackHandover(original,['b3','b3'],2,['5','6']),'SERIAL_PACK_HANDOVER_SELECTION_COUNT');
  rejects(()=>selectExactSerialPackHandover(original,['b3'],1,['5','5','6']),'SERIAL_PACK_HANDOVER_DUPLICATE_ALLOCATION');
});
test('lost packs and disposed loose members are preserved but excluded from sale and mixed selections',()=>{
  const s=fixture();
  const history:SerialPackSnapshot={...s,pieces:s.pieces.map(p=>p.boxId==='b1'||p.boxId==='b2'||p.boxId==='b3'?{...p,state:'TRANSFER_LOST'}:p.unitId==='9'?{...p,state:'STOCK_DISPOSED'}:p)};
  assert.deepEqual(planExactSerialPackSale(history,[line('a','BOX',2,'b4')])[0].groups[0].unitIds,['7','8']);
  rejects(()=>planExactSerialPackSale(history,[line('a','CARTON',4,'c')]),'SERIAL_PACK_SALE_FACTOR_OR_AVAILABILITY_MISMATCH');
  rejects(()=>planExactSerialPackSale(history,[line('a','BOX',2,'b3','b4')]),'SERIAL_PACK_SALE_FACTOR_OR_AVAILABILITY_MISMATCH');
  rejects(()=>planExactSerialPackSale(history,[line('a','PIECE',1,'9')]),'SERIAL_PACK_PIECE_NOT_LOOSE_AVAILABLE');
  const broken:SerialPackSnapshot={...history,pieces:history.pieces.map(p=>p.unitId==='5'?{...p,state:'AVAILABLE'}:p)};
  rejects(()=>planExactSerialPackSale(broken,[line('a','BOX',2,'b4')]),'SERIAL_PACK_BOX_CONTENTS');
});

test('reserved or delivered intact packs remain unselectable without disabling sibling sales',()=>{
  const s=fixture();
  const occupied:SerialPackSnapshot={...s,pieces:s.pieces.map(p=>
    p.boxId==='b1'||p.boxId==='b2'?{...p,state:'DELIVERED'}:
    p.boxId==='b3'?{...p,state:'ALLOCATED'}:p)};
  assert.deepEqual(planExactSerialPackSale(occupied,[line('a','BOX',2,'b4')])[0].groups[0].unitIds,['7','8']);
  rejects(()=>planExactSerialPackSale(occupied,[line('a','CARTON',4,'c')]),'SERIAL_PACK_SALE_FACTOR_OR_AVAILABILITY_MISMATCH');
  rejects(()=>planExactSerialPackSale(occupied,[line('a','BOX',2,'b3')]),'SERIAL_PACK_SALE_FACTOR_OR_AVAILABILITY_MISMATCH');
  const broken:SerialPackSnapshot={...s,pieces:s.pieces.map(p=>p.boxId==='b1'?{...p,state:'DELIVERED'}:p)};
  rejects(()=>planExactSerialPackSale(broken,[line('a','BOX',2,'b4')]),'SERIAL_PACK_CARTON_CONTENTS');
});
