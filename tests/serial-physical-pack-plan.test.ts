import test from 'node:test';
import assert from 'node:assert/strict';
import {
  planSerialPackOperation,assertSerialPackSnapshot,assertLooseSerialSaleable,
  type SerialPackSnapshot,type PackPiece,type PackContainer,
  SerialPackInvariantError
} from '../shared/serial-physical-pack-plan.js';
const origin={shopId:'shop-a',productId:'product-a',locationId:'location-a',
  receiptLineId:'grn-a',batchKey:'batch-a',expiryDate:'2028-01-31'};
function fixture():SerialPackSnapshot{
  const carton:PackContainer={...origin,id:'carton-a',kind:'CARTON',state:'SEALED',
    capacity:2,parentCartonId:null};
  const boxes:PackContainer[]=['box-a','box-b'].map(id=>({
    ...origin,id,kind:'BOX',state:'SEALED',capacity:2,parentCartonId:carton.id
  }));
  const pieces:PackPiece[]=['imei-01','imei-02','imei-03','imei-04'].map((serialKey,i)=>({
    ...origin,unitId:'unit-'+(i+1),serialKey,boxId:i<2?'box-a':'box-b',
    state:'AVAILABLE'
  }));
  return {...origin,containers:[carton,...boxes],pieces};
}
const fail=(fn:()=>unknown,code:string)=>
  assert.throws(fn,(e:unknown)=>e instanceof SerialPackInvariantError&&e.code===code);

test('multiple sealed boxes inside a carton, open carton then one selected box',()=>{
  const start=fixture();
  const a=planSerialPackOperation(start,{kind:'OPEN_CARTON',containerId:'carton-a'});
  assert.equal(a.canonicalStockDelta,'0');
  assert.equal(a.after.pieces.length,4);
  assert.deepEqual(a.affectedContainerIds,['box-a','box-b','carton-a']);
  fail(()=>assertLooseSerialSaleable(a.after,'unit-1'),'SERIAL_PACK_PIECE_NOT_LOOSE_AVAILABLE');
  const b=planSerialPackOperation(a.after,{kind:'OPEN_BOX',containerId:'box-a'});
  assert.deepEqual(b.affectedUnitIds,['unit-1','unit-2']);
  assertLooseSerialSaleable(b.after,'unit-1');
  fail(()=>assertLooseSerialSaleable(b.after,'unit-3'),'SERIAL_PACK_PIECE_NOT_LOOSE_AVAILABLE');
  assert.equal(b.after.pieces.length,4);
});
test('repack requires all exact pieces and restores exact original identity',()=>{
  const start=fixture();
  const carton=planSerialPackOperation(start,{kind:'OPEN_CARTON',containerId:'carton-a'});
  const box=planSerialPackOperation(carton.after,{kind:'OPEN_BOX',containerId:'box-a'});
  fail(()=>planSerialPackOperation(box.after,{kind:'REPACK_BOX',containerId:'box-a',
    unitIds:['unit-1']}),'SERIAL_PACK_REPACK_PIECE_COUNT');
  const repackBox=planSerialPackOperation(box.after,{kind:'REPACK_BOX',containerId:'box-a',
    unitIds:['unit-1','unit-2']});
  const repackCarton=planSerialPackOperation(repackBox.after,{kind:'REPACK_CARTON',
    containerId:'carton-a',boxIds:['box-a','box-b']});
  assert.deepEqual(repackCarton.after.containers,start.containers);
  assert.deepEqual(repackCarton.after.pieces,start.pieces);
});
test('cannot sell packed item or repack allocated item',()=>{
  const a=planSerialPackOperation(fixture(),{kind:'OPEN_CARTON',containerId:'carton-a'});
  const b=planSerialPackOperation(a.after,{kind:'OPEN_BOX',containerId:'box-a'});
  const sold:SerialPackSnapshot={...b.after,pieces:b.after.pieces.map(x=>
    x.unitId==='unit-1'?{...x,state:'ALLOCATED' as const}:x)};
  fail(()=>assertLooseSerialSaleable(sold,'unit-1'),'SERIAL_PACK_PIECE_NOT_LOOSE_AVAILABLE');
  fail(()=>planSerialPackOperation(sold,{kind:'REPACK_BOX',containerId:'box-a',
    unitIds:['unit-1','unit-2']}),'SERIAL_PACK_REPACK_SOURCE_MISMATCH');
});
test('duplicate IMEI and missing piece deny without mutating input',()=>{
  const start=fixture();
  const invalid:SerialPackSnapshot={...start,pieces:start.pieces.map((x,i)=>i===1?
    {...x,serialKey:'imei-01'}:x)};
  fail(()=>assertSerialPackSnapshot(invalid),'SERIAL_PACK_DUPLICATE_UNIT');
  const missing={...start,pieces:start.pieces.slice(1)};
  fail(()=>assertSerialPackSnapshot(missing),'SERIAL_PACK_BOX_CONTENTS');
  assert.equal(start.containers[0].state,'SEALED');
});
test('tenant, location, GRN and batch mismatch fail closed',()=>{
  const start=fixture();
  for(const change of [
    {shopId:'shop-b'},{locationId:'location-b'},
    {receiptLineId:'grn-b'},{batchKey:'batch-b'},{expiryDate:'2029-01-01'}
  ]){
    const wrong={...start,pieces:start.pieces.map((p,i)=>i===0?{...p,...change}:p)};
    fail(()=>assertSerialPackSnapshot(wrong),
      'shopId' in change||'locationId' in change?'SERIAL_PACK_PIECE_SCOPE':'SERIAL_PACK_BOX_CONTENTS');
  }
});
test('sealed carton cannot be opened twice or bypass unopened carton',()=>{
  const start=fixture();
  fail(()=>planSerialPackOperation(start,{kind:'OPEN_BOX',containerId:'box-a'}),
    'SERIAL_PACK_BOX_NOT_ACCESSIBLE');
  const opened=planSerialPackOperation(start,{kind:'OPEN_CARTON',containerId:'carton-a'});
  fail(()=>planSerialPackOperation(opened.after,{kind:'OPEN_CARTON',containerId:'carton-a'}),
    'SERIAL_PACK_CARTON_NOT_SEALED');
});
test('operation evidence is immutable, detached and contains no phantom stock',()=>{
  const input=fixture();
  const plan=planSerialPackOperation(input,{kind:'OPEN_CARTON',containerId:'carton-a'});
  assert(Object.isFrozen(plan));
  assert(Object.isFrozen(plan.before));
  assert(Object.isFrozen(plan.after.containers));
  assert(Object.isFrozen(plan.after.containers[0]));
  assert.notEqual(plan.before.containers[0],input.containers[0]);
  assert.equal(plan.before.containers[0].state,'SEALED');
  assert.equal(plan.after.containers[0].state,'OPEN');
  assert.equal(input.containers[0].state,'SEALED');
  assert.equal(plan.before.pieces.length,plan.after.pieces.length);
});
test('unknown or cross-container pieces cannot be repacked',()=>{
  const a=planSerialPackOperation(fixture(),{kind:'OPEN_CARTON',containerId:'carton-a'});
  const b=planSerialPackOperation(a.after,{kind:'OPEN_BOX',containerId:'box-a'});
  fail(()=>planSerialPackOperation(b.after,{kind:'REPACK_BOX',containerId:'box-a',
    unitIds:['unit-1','unit-3']}),'SERIAL_PACK_REPACK_SOURCE_MISMATCH');
  fail(()=>planSerialPackOperation(b.after,{kind:'REPACK_BOX',containerId:'box-a',
    unitIds:['unit-1','unit-1']}),'SERIAL_PACK_REPACK_PIECE_COUNT');
});

test('lost whole carton remains historical without blocking an unrelated box operation',()=>{
  const start=fixture();
  const extra:PackContainer={...origin,id:'box-c',kind:'BOX',state:'SEALED',capacity:2,parentCartonId:null};
  const history:SerialPackSnapshot={...start,containers:[...start.containers,extra],pieces:[...start.pieces.map(p=>({...p,state:'TRANSFER_LOST' as const})),...['unit-5','unit-6'].map(unitId=>({...origin,unitId,serialKey:unitId,boxId:extra.id,state:'AVAILABLE' as const}))]};
  assertSerialPackSnapshot(history);
  fail(()=>planSerialPackOperation(history,{kind:'OPEN_CARTON',containerId:'carton-a'}),'SERIAL_PACK_SERIAL_NOT_AVAILABLE');
  const open=planSerialPackOperation(history,{kind:'OPEN_BOX',containerId:extra.id});
  assert.equal(open.canonicalStockDelta,'0');
  assert.deepEqual(open.after.pieces.slice(0,4),history.pieces.slice(0,4));
  assert.deepEqual(open.affectedUnitIds,['unit-5','unit-6']);
  const corrupt:SerialPackSnapshot={...history,pieces:history.pieces.map(p=>p.unitId==='unit-1'?{...p,state:'AVAILABLE'}:p)};
  fail(()=>assertSerialPackSnapshot(corrupt),'SERIAL_PACK_CARTON_CONTENTS');
});

test('returned whole pack remains historical and cannot open or resell, while unrelated available box can open',()=>{
 const a=planSerialPackOperation(fixture(),{kind:'OPEN_CARTON',containerId:'carton-a'}).after;
 const history:SerialPackSnapshot={...a,pieces:a.pieces.map(p=>p.boxId==='box-a'?{...p,state:'SUPPLIER_RETURNED' as const}:p)};
 assertSerialPackSnapshot(history);
 fail(()=>planSerialPackOperation(history,{kind:'OPEN_BOX',containerId:'box-a'}),'SERIAL_PACK_SERIAL_NOT_AVAILABLE');
 fail(()=>assertLooseSerialSaleable(history,'unit-1'),'SERIAL_PACK_PIECE_NOT_LOOSE_AVAILABLE');
 assert.equal(planSerialPackOperation(history,{kind:'OPEN_BOX',containerId:'box-b'}).affectedUnitIds.length,2);
 const mixed:SerialPackSnapshot={...history,pieces:history.pieces.map(p=>p.unitId==='unit-1'?{...p,state:'AVAILABLE' as const}:p)};
 fail(()=>assertSerialPackSnapshot(mixed),'SERIAL_PACK_BOX_CONTENTS');
});
